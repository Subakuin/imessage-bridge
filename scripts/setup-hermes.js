const fs = require("fs");
const os = require("os");
const path = require("path");
const dns = require("dns").promises;
const { spawnSync } = require("child_process");
const dotenv = require("dotenv");

const root = path.resolve(__dirname, "..");
const hermesHome = path.resolve(
  process.env.HERMES_HOME || path.join(os.homedir(), ".hermes")
);
const hermesEnvPath = path.join(hermesHome, ".env");
const hermesConfigPath = path.join(hermesHome, "config.yaml");
const providerExamplePath = path.join(
  root,
  "config",
  "providers",
  "hermes.example.json"
);
const providerPath = path.join(root, "config", "providers", "hermes.json");
const appPath = path.join(root, "config", "app.json");
const routesPath = path.join(root, "prompt-routes.json");
const envPath = path.join(root, ".env");
const dryRun = process.argv.includes("--dry-run");
const webOnly = process.argv.includes("--web-only");
const noRestart = process.argv.includes("--no-restart");
const proxyDns = process.argv.includes("--proxy-dns");

function fail(message) {
  throw new Error(message);
}

function readJson(filePath, description) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    fail(`无法读取${description}：${filePath}（${error.message}）`);
  }
}

function writePrivate(filePath, content) {
  if (dryRun) {
    console.log(`[dry-run] 写入私有配置：${filePath}`);
    return;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(temporaryPath, content, { mode: 0o600 });
  fs.renameSync(temporaryPath, filePath);
  fs.chmodSync(filePath, 0o600);
}

function copyPrivateIfMissing(sourcePath, targetPath) {
  if (fs.existsSync(targetPath)) {
    console.log(`保留现有配置：${path.relative(root, targetPath)}`);
    return;
  }

  const content = fs.readFileSync(sourcePath, "utf8");
  writePrivate(targetPath, content);
}

function selectHermesProvider() {
  const line = "AI_PROVIDER=hermes";
  let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";

  if (/^[ \t]*AI_PROVIDER[ \t]*=/m.test(content)) {
    content = content.replace(/^[ \t]*AI_PROVIDER[ \t]*=.*$/m, line);
  } else {
    content = `${content.trimEnd()}${content.trim() ? "\n" : ""}${line}\n`;
  }

  if (!content.endsWith("\n")) content += "\n";
  writePrivate(envPath, content);
}

function findHermesBinary() {
  const candidates = [
    process.env.HERMES_BIN,
    path.join(os.homedir(), ".local", "bin", "hermes"),
    "hermes"
  ].filter(Boolean);

  for (const candidate of candidates) {
    const result = spawnSync(candidate, ["config", "get", "platform_toolsets.api_server"], {
      encoding: "utf8",
      timeout: 10_000
    });
    if (!result.error && result.status === 0) {
      return { binary: candidate, toolsetsOutput: result.stdout };
    }
  }

  fail("未找到可用的 Hermes CLI；请先安装 Hermes Agent");
}

function runHermes(binary, args, timeoutMs = 60_000) {
  if (dryRun) {
    console.log(`[dry-run] ${binary} ${args.join(" ")}`);
    return "";
  }

  const result = spawnSync(binary, args, {
    encoding: "utf8",
    timeout: timeoutMs
  });
  if (result.error) fail(`Hermes 命令失败：${result.error.message}`);
  if (result.status !== 0) {
    fail(
      `Hermes 命令失败：hermes ${args.join(" ")}\n${
        result.stderr.trim() || result.stdout.trim()
      }`
    );
  }
  return result.stdout.trim();
}

function parseToolsets(output) {
  return String(output)
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*-\s+([a-z0-9_-]+)\s*$/i)?.[1])
    .filter(Boolean);
}

function isProxyDnsAddress(address) {
  const parts = String(address).split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return false;
  }

  return (
    (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) ||
    (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
  );
}

async function detectProxyDns() {
  try {
    const addresses = await dns.lookup("example.com", { all: true, family: 4 });
    return addresses.some(({ address }) => isProxyDnsAddress(address));
  } catch {
    return false;
  }
}

function backupHermesConfig() {
  if (dryRun || !fs.existsSync(hermesConfigPath)) return "";

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${hermesConfigPath}.imessage-bridge-${timestamp}.bak`;
  fs.copyFileSync(hermesConfigPath, backupPath);
  fs.chmodSync(backupPath, 0o600);
  return backupPath;
}

function backupPrivateFile(filePath, label) {
  if (dryRun || !fs.existsSync(filePath)) return "";

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${filePath}.imessage-bridge-${timestamp}.bak`;
  fs.copyFileSync(filePath, backupPath);
  fs.chmodSync(backupPath, 0o600);
  console.log(`${label}备份：${backupPath}`);
  return backupPath;
}

function findChromiumExecutable(hermesEnv) {
  const candidates = [
    process.env.AGENT_BROWSER_EXECUTABLE_PATH,
    hermesEnv.AGENT_BROWSER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    path.join(
      os.homedir(),
      "Applications",
      "Google Chrome.app",
      "Contents",
      "MacOS",
      "Google Chrome"
    )
  ].filter(Boolean);

  const cacheRoots = [
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright")
  ];
  const executableNames = new Set([
    "chrome",
    "chrome-headless-shell",
    "Chromium",
    "Google Chrome for Testing"
  ]);

  function visit(directory, depth = 0) {
    if (depth > 5 || !fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(entryPath, depth + 1);
      else if (executableNames.has(entry.name)) candidates.push(entryPath);
    }
  }

  for (const cacheRoot of cacheRoots) visit(cacheRoot);
  return candidates.find((candidate) => {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function configureBrowserExecutable(hermesEnv) {
  const executablePath = findChromiumExecutable(hermesEnv);
  if (!executablePath) return "";
  if (hermesEnv.AGENT_BROWSER_EXECUTABLE_PATH === executablePath) {
    return executablePath;
  }

  const original = fs.readFileSync(hermesEnvPath, "utf8");
  const line = `AGENT_BROWSER_EXECUTABLE_PATH=${JSON.stringify(executablePath)}`;
  const expression = /^[ \t]*AGENT_BROWSER_EXECUTABLE_PATH[ \t]*=.*$/m;
  const updated = expression.test(original)
    ? original.replace(expression, line)
    : `${original.trimEnd()}${original.trim() ? "\n" : ""}${line}\n`;

  backupPrivateFile(hermesEnvPath, "Hermes 环境配置");
  writePrivate(hermesEnvPath, updated.endsWith("\n") ? updated : `${updated}\n`);
  return executablePath;
}

async function waitForGateway(baseUrl, apiKey) {
  const origin = new URL(baseUrl).origin;
  let lastError;

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const healthResponse = await fetch(`${origin}/health`);
      if (!healthResponse.ok) {
        throw new Error(`health HTTP ${healthResponse.status}`);
      }

      const capabilitiesResponse = await fetch(`${origin}/v1/capabilities`, {
        headers: { Authorization: `Bearer ${apiKey}` }
      });
      if (!capabilitiesResponse.ok) {
        throw new Error(`capabilities HTTP ${capabilitiesResponse.status}`);
      }

      const capabilities = await capabilitiesResponse.json();
      if (capabilities?.runtime?.tool_execution !== "server") {
        throw new Error("Gateway 未启用服务端工具执行");
      }
      return capabilities;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  fail(`Hermes Gateway 验证超时：${lastError?.message || "unknown error"}`);
}

async function main() {
  if (!fs.existsSync(hermesEnvPath)) {
    fail(`Hermes 环境文件不存在：${hermesEnvPath}`);
  }

  const hermesEnv = dotenv.parse(fs.readFileSync(hermesEnvPath, "utf8"));
  const apiKey = String(hermesEnv.API_SERVER_KEY || "").trim();
  if (!apiKey) {
    fail(`请先在 ${hermesEnvPath} 配置 API_SERVER_KEY`);
  }

  copyPrivateIfMissing(path.join(root, "config", "app.example.json"), appPath);
  copyPrivateIfMissing(path.join(root, "prompt-routes.example.json"), routesPath);
  selectHermesProvider();

  const provider = fs.existsSync(providerPath)
    ? readJson(providerPath, "Hermes provider 配置")
    : readJson(providerExamplePath, "Hermes provider 模板");
  const gatewayUrl = String(provider.base_url || "http://127.0.0.1:8642/v1");
  const hostname = new URL(gatewayUrl).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(hostname)) {
    fail("出于安全考虑，自动启用浏览器工具只允许连接本机 Hermes Gateway");
  }
  provider.api_key = apiKey;
  writePrivate(providerPath, `${JSON.stringify(provider, null, 2)}\n`);

  const { binary, toolsetsOutput } = findHermesBinary();
  const toolsets = parseToolsets(toolsetsOutput);
  for (const required of webOnly ? ["web"] : ["web", "browser"]) {
    if (!toolsets.includes(required)) toolsets.push(required);
  }

  const backupPath = backupHermesConfig();

  const proxyDnsDetected = await detectProxyDns();
  if (proxyDnsDetected && !proxyDns) {
    const message =
      "检测到代理 DNS 将公网域名映射到 198.18/15 或 100.64/10；" +
      "实际运行时需添加 --proxy-dns。该选项会允许 Hermes 访问私有地址，" +
      "但云元数据地址仍会被强制阻止";
    if (dryRun) console.log(`[dry-run] ${message}`);
    else fail(message);
  }

  runHermes(binary, [
    "config",
    "set",
    "platform_toolsets.api_server",
    JSON.stringify(toolsets)
  ]);

  if (!webOnly) {
    // browser-use exposes browser_exec, which can run arbitrary Python and is
    // intentionally removed unless the terminal toolset is also enabled.
    // The constrained built-in browser is safer for untrusted message input.
    runHermes(binary, ["config", "set", "browser.backend", "off"]);
  }

  if (proxyDns) {
    console.log(
      "正在启用 Hermes 代理 DNS 兼容模式（云元数据地址仍保持禁止）…"
    );
    runHermes(binary, [
      "config",
      "set",
      "security.allow_private_urls",
      "true"
    ]);
  }

  if (!webOnly) {
    console.log("正在安装或检查 Hermes 受限浏览器与 Chromium…");
    runHermes(binary, ["tools", "post-setup", "agent_browser"], 11 * 60_000);
    const executablePath = configureBrowserExecutable(hermesEnv);
    if (executablePath) {
      console.log("已为 Hermes 绑定现有 Chromium 运行时。");
    }
  }

  if (!noRestart) {
    console.log(dryRun ? "计划重启 Hermes Gateway…" : "正在重启 Hermes Gateway…");
    runHermes(binary, ["gateway", "restart"], 90_000);
  }

  if (!dryRun && !noRestart) {
    const capabilities = await waitForGateway(gatewayUrl, apiKey);
    console.log(
      `Hermes Gateway ${capabilities.platform || ""} 已启用服务端工具执行。`
    );
  }

  console.log(`API Server 工具集：${toolsets.join(", ")}`);
  console.log("桥接配置：AI_PROVIDER=hermes，Gateway Key 已安全写入（未显示）。");
  if (backupPath) console.log(`Hermes 配置备份：${backupPath}`);
  if (dryRun) console.log("dry-run 完成，未修改任何文件或服务。");
}

main().catch((error) => {
  console.error(`Hermes 设置失败：${error.message}`);
  process.exitCode = 1;
});
