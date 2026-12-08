#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const dotenv = require("dotenv");
const { normalizeProfileName } = require("../config-loader");
const { parseChatsOutput, parseAppleScriptChats } = require("../chat-directory");
const { createModelRouter } = require("../model-routing");
const { BUILTIN_SYSTEM_PROMPT, promptSource, validatePromptRoutes, createPromptRouter } = require("../prompt-routing");
const { createTriggerRouter } = require("../message-trigger");
const { createForwardingRouter } = require("../message-forwarding");
const { createGroupScope } = require("../message-scope");
const { readServiceLog } = require("../log-reader");
const { createServiceController } = require("../service-control");
const { prepareConfigUi, validatePort } = require("../config-ui-lifecycle");
const promptLibrary = require("../config-ui/prompt-library-core");

const root = path.resolve(__dirname, "..");
const configRoot = path.join(root, "config");
const providersRoot = path.join(configRoot, "providers");
const appPath = path.join(configRoot, "app.json");
const uiRoot = path.join(root, "config-ui");
const host = "127.0.0.1";
const port = validatePort(process.env.BRIDGE_CONFIG_UI_PORT || 4578);
const token = crypto.randomBytes(24).toString("hex");
const serviceController = createServiceController({ root });
const secretSentinel = "__BRIDGE_KEEP_SECRET__";
const secretKeyPattern = /^(api[_-]?key|.*[_-](?:api[_-]?key|token|secret|password)|token|secret|password)$/i;

function readJson(filePath) {
  const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`The top level of ${path.basename(filePath)} must be a JSON object`);
  }
  return value;
}

function selectedProfile() {
  const envPath = path.join(root, ".env");
  const env = fs.existsSync(envPath)
    ? dotenv.parse(fs.readFileSync(envPath, "utf8"))
    : {};
  return normalizeProfileName(env.AI_PROVIDER || process.env.AI_PROVIDER || "ollama");
}

function listProfiles() {
  return fs.readdirSync(providersRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json") && !entry.name.endsWith(".example.json"))
    .map((entry) => entry.name.slice(0, -5))
    .sort();
}

function maskSecrets(value, key = "") {
  if (secretKeyPattern.test(key) && value !== "" && value !== null && value !== undefined) {
    return secretSentinel;
  }
  if (Array.isArray(value)) return value.map((item) => maskSecrets(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, child]) => [childKey, maskSecrets(child, childKey)])
    );
  }
  return value;
}

function preserveSecrets(nextValue, oldValue, key = "") {
  if (secretKeyPattern.test(key) && nextValue === secretSentinel) return oldValue;
  if (Array.isArray(nextValue)) {
    return nextValue.map((item, index) => preserveSecrets(item, oldValue?.[index]));
  }
  if (nextValue && typeof nextValue === "object") {
    return Object.fromEntries(
      Object.entries(nextValue).map(([childKey, child]) => [
        childKey,
        preserveSecrets(child, oldValue?.[childKey], childKey)
      ])
    );
  }
  return nextValue;
}

function assertProviderEndpointLocked(next, current) {
  for (const key of ['base_url', 'url']) {
    if (Object.hasOwn(next, key) !== Object.hasOwn(current, key) || next[key] !== current[key]) {
      throw new Error('The API address is locked and can’t be changed from the web page. Use npm run setup -- --section ai or edit the local config file.');
    }
  }
}

function profileLabels(profiles) {
  return Object.fromEntries(profiles.map(profile => {
    try { return [profile, String(readJson(path.join(providersRoot, `${profile}.json`)).label || profile)]; }
    catch { return [profile, profile]; }
  }));
}

function validateObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
}

function validateConfig(app, provider) {
  validateObject(app, "App config");
  validateObject(provider, "Model config");
  validateObject(app.messages || {}, "messages");
  if (app.messages?.target_chat_guids !== undefined && !Array.isArray(app.messages.target_chat_guids)) throw new Error("target_chat_guids must be an array");
  createGroupScope(app.messages || {});
  if (!["ollama", "openai-compatible", "qianfan"].includes(provider.type)) throw new Error("Invalid model type");
  if (provider.type !== "qianfan" && !String(provider.model || "").trim()) {
    throw new Error("Model config must include model");
  }
  createTriggerRouter(app.messages?.trigger || {});
  createForwardingRouter(app.forwarding || {});
  if (app.model?.routing !== undefined) createModelRouter(app.model.routing);
  if (app.messages?.allowed_direct_users && !Array.isArray(app.messages.allowed_direct_users)) throw new Error("The direct message allowlist must be an array");
  if (app.history?.max_turns !== undefined) {
    const turns = Number(app.history.max_turns);
    if (!Number.isInteger(turns) || turns < 1 || turns > 1000) {
      throw new Error("history.max_turns must be a whole number from 1 to 1000");
    }
  }
}

function writeJsonAtomic(filePath, value) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  const backupPath = `${filePath}.bak`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  if (fs.existsSync(filePath)) {
    fs.copyFileSync(filePath, backupPath);
    fs.chmodSync(backupPath, 0o600);
  }
  fs.renameSync(tempPath, filePath);
  fs.chmodSync(filePath, 0o600);
}

function validateRoutingProviders(app, { profile, provider, load = name => readJson(path.join(providersRoot, `${normalizeProfileName(name)}.json`)) } = {}) {
  const router = createModelRouter(app.model?.routing || {});
  if (!router.config.enabled) return;
  for (const [name, route] of Object.entries(router.config.routes)) {
    let config;
    try { config = route.provider === profile ? provider : load(route.provider); }
    catch { throw new Error(`Model route “${name}”: service ${route.provider} doesn’t exist or can’t be read. Set it up first.`); }
    if (config?.type !== 'openai-compatible' || !String(config.model || '').trim() || !String(config.api_key || '').trim()) {
      throw new Error(`Model route “${name}” needs an openai-compatible service with a model and API key.`);
    }
  }
}

function runImsgChats(limit = 200) {
  const app = readJson(appPath);
  const configured = String(app.imsg?.command || "./vendor/imsg/imsg");
  const command = configured.includes("/") ? path.resolve(root, configured) : configured;
  return new Promise((resolve, reject) => {
    const child = spawn(command, ["chats", "--limit", String(limit), "--json"], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("Timed out loading group chats")); }, 30000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `imsg chats exited with code ${code}`));
        return;
      }
      try { resolve(parseChatsOutput(stdout)); }
      catch (error) { reject(new Error(`Couldn’t parse imsg chats output: ${error.message}`)); }
    });
  });
}

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("Timed out. Check macOS automation permissions.")); }, 30000);
    child.stdout.on("data", (data) => { output += data; });
    child.stderr.on("data", (data) => { errors += data; });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(errors.trim() || `Exit code ${code}`));
      else resolve(output);
    });
  });
}

function promptPath(app) {
  const candidate = path.resolve(root, app.prompts?.routes_path || "prompt-routes.json");
  if (!candidate.startsWith(`${root}${path.sep}`)) throw new Error("Prompt config must be inside the project folder");
  return candidate;
}

function promptFile(name) {
  const directory = fs.realpathSync(path.join(root, "prompts"));
  if (!/^[^/\\]+\.(txt|md)$/.test(name)) throw new Error("Choose a text file in the prompts folder");
  const file = fs.realpathSync(path.join(directory, name));
  if (!file.startsWith(`${directory}${path.sep}`)) throw new Error("Prompt file is outside the project folder");
  return file;
}

function promptLibraryPath() {
  return path.join(root, "data", "prompt-library.json");
}

function readPromptLibrary() {
  const file = promptLibraryPath();
  if (!fs.existsSync(file)) return { prompts: [] };
  return promptLibrary.validateLibrary(readJson(file));
}

function readUiPromptFile(relativePath, projectRoot = root) {
  const directory = fs.realpathSync(projectRoot);
  const file = fs.realpathSync(path.resolve(directory, relativePath));
  if (!file.startsWith(`${directory}${path.sep}`) || !/\.(txt|md)$/i.test(file) || !fs.statSync(file).isFile()) throw new Error('Prompt files must be .txt or .md files inside the project folder');
  return fs.readFileSync(file, 'utf8');
}

function validatePromptFiles(config) {
  const sources = [promptSource(config, true), ...config.routes.filter(route => route.enabled !== false).map(route => promptSource(route))];
  for (const source of sources) {
    if (source.type === 'file' && !readUiPromptFile(source.value).trim()) throw new Error(`Prompt file is empty: ${source.value}`);
  }
}

function jsonResponse(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(body));
}

function readBody(request, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > limit) {
        reject(new Error("Request too large"));
        request.destroy();
      }
    });
    request.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch { reject(new Error("Request isn’t valid JSON")); }
    });
    request.on("error", reject);
  });
}

function contentType(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  return "application/octet-stream";
}

function serveAsset(response, pathname) {
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = path.resolve(uiRoot, requested);
  if (!filePath.startsWith(`${uiRoot}${path.sep}`) || !fs.existsSync(filePath)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  response.writeHead(200, {
    "Content-Type": contentType(filePath),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'"
  });
  fs.createReadStream(filePath).pipe(response);
}

async function handleApi(request, response, url) {
  if (request.headers["x-bridge-token"] !== token) {
    jsonResponse(response, 401, { error: "Invalid access token. Use the full URL printed when the config center started." });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/logs') {
    const secrets = [];
    function collect(value) {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (secretKeyPattern.test(key) && typeof child === 'string') secrets.push(child);
        else if (child && typeof child === 'object') collect(child);
      }
    }
    try { collect(readJson(appPath)); } catch { /* Logs must remain available when app config is broken. */ }
    for (const profile of listProfiles()) {
      try { collect(readJson(path.join(providersRoot, `${profile}.json`))); } catch { /* A broken inactive profile must not hide diagnostics. */ }
    }
    jsonResponse(response, 200, readServiceLog({ source: url.searchParams.get('source') || 'stdout', lines: url.searchParams.get('lines') || 300, secrets }));
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/config") {
    const profile = selectedProfile();
    const providerPath = path.join(providersRoot, `${profile}.json`);
    jsonResponse(response, 200, {
      app: maskSecrets(readJson(appPath)),
      provider: maskSecrets(readJson(providerPath)),
      profile,
      profiles: listProfiles(),
      profile_labels: profileLabels(listProfiles()),
      prompt_routes: fs.existsSync(promptPath(readJson(appPath))) ? readJson(promptPath(readJson(appPath))) : { routes: [] },
      secret_sentinel: secretSentinel
    });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/provider") {
    const profile = normalizeProfileName(url.searchParams.get("profile"));
    if (!listProfiles().includes(profile)) throw new Error("Model config not found");
    jsonResponse(response, 200, { profile, provider: maskSecrets(readJson(path.join(providersRoot, `${profile}.json`))) });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/prompts") {
    jsonResponse(response, 200, { files: fs.readdirSync(path.join(root, "prompts")).filter(name => /\.(txt|md)$/.test(name)) });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/prompt") {
    jsonResponse(response, 200, { text: fs.readFileSync(promptFile(url.searchParams.get("name") || ""), "utf8") });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/prompt") {
    const body = await readBody(request);
    const file = promptFile(String(body.name || ""));
    if (typeof body.text !== "string" || !body.text.trim()) throw new Error("Prompt file text can’t be empty");
    fs.copyFileSync(file, `${file}.bak`); fs.chmodSync(`${file}.bak`, 0o600);
    fs.writeFileSync(`${file}.${process.pid}.tmp`, body.text, { mode: 0o600 });
    fs.renameSync(`${file}.${process.pid}.tmp`, file);
    jsonResponse(response, 200, { message: "Prompt file saved." });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/prompt-library") {
    jsonResponse(response, 200, readPromptLibrary());
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/prompt-library") {
    const body = await readBody(request);
    const { prompts, prompt } = promptLibrary.upsertPrompt(readPromptLibrary(), { name: body.name, text: body.text }, { id: body.id ? String(body.id) : null });
    writeJsonAtomic(promptLibraryPath(), { prompts });
    jsonResponse(response, 200, { message: "Prompt saved.", prompt, prompts });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/prompt-library/delete") {
    const body = await readBody(request);
    const { prompts } = promptLibrary.removePrompt(readPromptLibrary(), String(body.id || ""));
    writeJsonAtomic(promptLibraryPath(), { prompts });
    jsonResponse(response, 200, { message: "Prompt deleted.", prompts });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/prompt-preview') {
    const body = await readBody(request);
    validatePromptRoutes(body.prompt_routes);
    const warnings = [];
    const router = createPromptRouter(body.prompt_routes, {
      defaultPrompt: String(body.system_prompt || '').trim() || BUILTIN_SYSTEM_PROMPT,
      readFile: readUiPromptFile,
      warn: message => warnings.push(message)
    });
    jsonResponse(response, 200, { ...router.select(body.message), warnings });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/status") {
    jsonResponse(response, 200, await serviceController.status());
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/health') {
    jsonResponse(response, 200, { ok: true, pid: process.pid, root });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/service/restart") {
    jsonResponse(response, 200, await serviceController.restart());
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/service/stop") {
    jsonResponse(response, 200, await serviceController.stop());
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/chats/applescript") {
    const output = await runCommand("/usr/bin/osascript", [path.join(root, "scripts/list-message-chats.applescript")]);
    jsonResponse(response, 200, { chats: parseAppleScriptChats(output) });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/chats") {
    jsonResponse(response, 200, { chats: await runImsgChats(200) });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/config") {
    const body = await readBody(request);
    const profile = normalizeProfileName(body.profile || selectedProfile());
    if (!listProfiles().includes(profile)) throw new Error("Model config not found");
    const providerPath = path.join(providersRoot, `${profile}.json`);
    validateObject(body.provider, 'Model config');
    const currentProvider = readJson(providerPath);
    assertProviderEndpointLocked(body.provider, currentProvider);
    const provider = preserveSecrets(body.provider, currentProvider);
    const app = preserveSecrets(body.app, readJson(appPath));
    validateConfig(app, provider);
    validateRoutingProviders(app, { profile, provider });
    const routesFile = promptPath(app);
    if (body.prompt_routes) { validatePromptRoutes(body.prompt_routes); validatePromptFiles(body.prompt_routes); }
    writeJsonAtomic(appPath, app);
    writeJsonAtomic(providerPath, provider);
    if (body.prompt_routes) writeJsonAtomic(routesFile, body.prompt_routes);
    if (profile !== selectedProfile()) {
      const envPath = path.join(root, ".env");
      const env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
      const next = /^AI_PROVIDER=.*$/m.test(env) ? env.replace(/^AI_PROVIDER=.*$/m, `AI_PROVIDER=${profile}`) : `${env}\nAI_PROVIDER=${profile}\n`;
      const temp = `${envPath}.${process.pid}.tmp`;
      fs.writeFileSync(temp, next, { mode: 0o600 });
      if (fs.existsSync(envPath)) { fs.copyFileSync(envPath, `${envPath}.bak`); fs.chmodSync(`${envPath}.bak`, 0o600); }
      fs.renameSync(temp, envPath);
    }
    jsonResponse(response, 200, { ok: true, message: "Settings saved." });
    return;
  }
  jsonResponse(response, 404, { error: "Not found" });
}

function createServer() {
  return http.createServer(async (request, response) => {
    if (request.headers.host !== `${host}:${port}`) { jsonResponse(response, 403, { error: "Local access only" }); return; }
    const url = new URL(request.url, `http://${host}:${port}`);
    try {
      if (url.pathname.startsWith("/api/")) await handleApi(request, response, url);
      else serveAsset(response, url.pathname);
    } catch (error) {
      jsonResponse(response, 400, { error: error.message });
    }
  });
}

if (require.main === module) {
  (async () => {
    const instance = await prepareConfigUi({ root, port });
    const server = createServer();
    try {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
      const url = `http://${host}:${port}/?token=${token}`;
      instance.record(url);
      if (instance.stopped.length) console.log(`Stopped the previous config center: PID ${instance.stopped.join(', ')}`);
      console.log(`iMessage Bridge config center started (local access only, PID ${process.pid})`);
      console.log(url);
      console.log('Double-click “关闭配置中心.command” to stop this page server; the Bridge background service runs separately.');
      if (process.env.BRIDGE_CONFIG_UI_OPEN === '1') {
        const opener = spawn('/usr/bin/open', [url], { stdio: 'ignore' });
        opener.on('error', error => console.warn(`Couldn’t open the browser automatically; open the address above manually: ${error.message}`));
      }
    } catch (error) { server.close(); throw error; }
    finally { instance.release(); }
  })().catch(error => { console.error(`Config center failed to start: ${error.message}`); process.exitCode = 1; });
}

module.exports = {
  maskSecrets,
  parseChatsOutput,
  preserveSecrets,
  assertProviderEndpointLocked,
  secretSentinel,
  validateConfig,
  validateRoutingProviders,
  writeJsonAtomic,
  promptPath,
  promptLibraryPath,
  readPromptLibrary,
  selectedProfile,
  readJson,
  readUiPromptFile,
  parseAppleScriptChats
};
