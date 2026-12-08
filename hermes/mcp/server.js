#!/usr/bin/env node
// MCP server that lets Hermes Agent manage an iMessage Bridge install over stdio.
// It reuses the Bridge's own modules, so checks and restarts behave like the config center.
const fs = require('node:fs');
const path = require('node:path');

// stdout carries JSON-RPC only; route any module logging to stderr.
console.log = (...args) => console.error(...args);

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

const VERSION = require('./package.json').version;
const root = path.resolve(process.env.IMESSAGE_BRIDGE_ROOT || path.join(__dirname, '..', '..'));
if (!fs.existsSync(path.join(root, 'bridge.js')) || !fs.existsSync(path.join(root, 'service-control.js'))) {
  console.error(`iMessage Bridge not found at ${root}. Set IMESSAGE_BRIDGE_ROOT to the Bridge folder.`);
  process.exit(1);
}

const bridge = file => require(path.join(root, file));
const { createServiceController } = bridge('service-control.js');
const { readServiceLog } = bridge('log-reader.js');
const { queryGroupChats } = bridge('chat-directory.js');
const { BUILTIN_SYSTEM_PROMPT, createPromptRouter } = bridge('prompt-routing.js');
const { startUiBackground, startBridgeBackground } = bridge('background-start.js');
const ui = bridge('scripts/config-ui.js');

const appPath = path.join(root, 'config', 'app.json');
const providersRoot = path.join(root, 'config', 'providers');
const controller = createServiceController({ root });
const secretKeyPattern = /^(api[_-]?key|.*[_-](?:api[_-]?key|token|secret|password)|token|secret|password)$/i;

function readApp() {
  if (!fs.existsSync(appPath)) throw new Error('config/app.json does not exist yet. Run the Bridge setup (npm run setup or install.command) first.');
  return ui.readJson(appPath);
}

function readProvider(profile = ui.selectedProfile()) {
  const file = path.join(providersRoot, `${profile}.json`);
  if (!fs.existsSync(file)) throw new Error(`Model profile ${profile} has no config file (config/providers/${profile}.json).`);
  return ui.readJson(file);
}

function mask(value) {
  return JSON.parse(JSON.stringify(ui.maskSecrets(value)).replaceAll(JSON.stringify(ui.secretSentinel), '"***"'));
}

function knownSecrets() {
  const secrets = [];
  const collect = value => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (secretKeyPattern.test(key) && typeof child === 'string' && child) secrets.push(child);
      else collect(child);
    }
  };
  try { collect(readApp()); } catch { /* Logs stay readable when config is broken. */ }
  try {
    for (const name of fs.readdirSync(providersRoot)) {
      if (name.endsWith('.json') && !name.endsWith('.example.json')) {
        try { collect(ui.readJson(path.join(providersRoot, name))); } catch { /* Skip unreadable profiles. */ }
      }
    }
  } catch { /* No providers folder yet. */ }
  return secrets;
}

// RFC 7396 JSON merge patch: objects merge, null deletes, anything else replaces.
function mergePatch(target, patch, trail = [], changed = []) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { value: patch, changed: [...changed, trail.join('.') || '(root)'] };
  const result = target && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (secretKeyPattern.test(key)) throw new Error(`${[...trail, key].join('.')} looks like a secret. Change keys and passwords in the config center, not through Hermes.`);
    const keyPath = [...trail, key];
    if (value === null) { if (key in result) { delete result[key]; changed.push(keyPath.join('.')); } }
    else if (typeof value === 'object' && !Array.isArray(value)) result[key] = mergePatch(result[key], value, keyPath, changed).value;
    else if (JSON.stringify(result[key]) !== JSON.stringify(value)) { result[key] = value; changed.push(keyPath.join('.')); }
  }
  return { value: result, changed };
}

function summary(app, profile, provider) {
  const messages = app.messages || {};
  const forwarding = app.forwarding || {};
  return {
    model: { profile, type: provider?.type, model: provider?.model, label: provider?.label, routing_enabled: Boolean(app.model?.routing?.enabled) },
    auto_reply: Boolean(messages.auto_reply),
    direct_messages: { allowed_users: (messages.allowed_direct_users || []).filter(Boolean).length },
    groups: { scope: messages.group_scope || 'selected', selected: (messages.target_chat_guids || []).length },
    default_trigger: messages.trigger?.default || null,
    group_trigger_rules: (messages.trigger?.routes || []).length,
    forwarding: { enabled: Boolean(forwarding.enabled), rules: (forwarding.routes || []).length, active_rules: (forwarding.routes || []).filter(route => route.enabled !== false).length },
    web_search: Boolean(app.web_search?.enabled)
  };
}

// Only touch a running service that belongs to this Bridge folder.
const ownsRunning = status => status.running && status.matchesProject !== false;

function reply(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}

function tool(handler) {
  return async args => {
    try { return reply(await handler(args || {})); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
  };
}

const server = new McpServer({ name: 'imessage-bridge', version: VERSION });

server.registerTool('bridge_status', {
  title: 'Bridge status',
  description: 'Show whether the iMessage Bridge background service is running (PID, folder) and a summary of its settings: model, auto-reply, which groups get AI replies, triggers and forwarding. A running process does not prove Messages or the model API is connected; check bridge_logs for that.',
  inputSchema: {},
  annotations: { readOnlyHint: true, openWorldHint: false }
}, tool(async () => {
  const status = await controller.status();
  let settings = null, settingsError = null;
  try { const profile = ui.selectedProfile(); settings = summary(readApp(), profile, readProvider(profile)); }
  catch (error) { settingsError = error.message; }
  return { bridge_root: root, service: status, settings, settings_error: settingsError };
}));

server.registerTool('bridge_service', {
  title: 'Start, stop or restart the Bridge',
  description: 'Control the Bridge background service (a macOS LaunchAgent). "start" installs the service on first use and starts it; "restart" reloads config; "stop" stops receiving messages, AI replies and forwarding until started again. Each action waits until the process is confirmed.',
  inputSchema: { action: z.enum(['start', 'stop', 'restart']).describe('What to do with the background service') },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
}, tool(async ({ action }) => {
  if (action === 'start') return startBridgeBackground({ root, controller });
  if (action === 'stop') return controller.stop();
  const status = await controller.status();
  if (status.loaded && status.matchesProject === false) throw new Error(status.detail);
  if (!status.running) return startBridgeBackground({ root, controller });
  return controller.restart();
}));

server.registerTool('bridge_logs', {
  title: 'Read Bridge logs',
  description: 'Read the end of the Bridge background service log (stdout) or error log (stderr) from ~/Library/Logs/imessage-hermes-bridge/. API keys and tokens are masked. Use filter to keep only lines containing a word.',
  inputSchema: {
    source: z.enum(['stdout', 'stderr']).default('stdout').describe('stdout = run log, stderr = error log'),
    lines: z.number().int().min(1).max(1000).default(100).describe('How many lines from the end'),
    filter: z.string().optional().describe('Only return lines containing this text (case-insensitive)')
  },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, tool(async ({ source = 'stdout', lines = 100, filter }) => {
  const log = readServiceLog({ source, lines, secrets: knownSecrets() });
  if (!log.exists) return `No ${source} log yet at ${log.path}. It appears once the background service has run.`;
  const needle = filter?.trim().toLowerCase();
  const text = needle ? log.text.split('\n').filter(line => line.toLowerCase().includes(needle)).join('\n') : log.text;
  return `${log.path} (modified ${log.modifiedAt}${log.truncated ? ', tail only' : ''})\n\n${text || '(no matching lines)'}`;
}));

server.registerTool('bridge_list_groups', {
  title: 'List Messages group chats',
  description: 'List group chats from Messages with their name, GUID and member count, and whether each currently gets AI replies or is used by a forwarding rule. Use the GUIDs with bridge_update_config. Needs Automation or Full Disk Access permission on this Mac.',
  inputSchema: { query: z.string().optional().describe('Only return groups whose name contains this text') },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, tool(async ({ query }) => {
  const app = readApp();
  const chats = await queryGroupChats({ root, app });
  const targets = new Set((app.messages?.target_chat_guids || []).map(guid => guid.toLowerCase()));
  const sources = new Set((app.forwarding?.routes || []).flatMap(route => route.source_chat_guids || []).map(guid => guid.toLowerCase()));
  const forwardTargets = new Set((app.forwarding?.routes || []).flatMap(route => route.target_chat_guids || []).map(guid => guid.toLowerCase()));
  const needle = query?.trim().toLowerCase();
  return chats
    .filter(chat => !needle || String(chat.name || '').toLowerCase().includes(needle))
    .map(chat => {
      const guid = String(chat.guid || chat.identifier || '');
      const key = guid.toLowerCase();
      return { name: chat.name || '(unnamed)', guid, members: chat.participant_count || chat.participants?.length || null,
        ai_replies: app.messages?.group_scope === 'all' || targets.has(key), forwarding_source: sources.has(key), forwarding_target: forwardTargets.has(key) };
    });
}));

server.registerTool('bridge_get_config', {
  title: 'Read Bridge config',
  description: 'Read the Bridge settings (config/app.json) and the active model profile, with API keys masked as ***. Pass section (for example "messages", "messages.trigger" or "forwarding") to read only part of it.',
  inputSchema: { section: z.string().optional().describe('Dotted path inside config/app.json, e.g. "forwarding.routes"') },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, tool(async ({ section }) => {
  const app = mask(readApp());
  if (section) {
    const value = section.split('.').reduce((node, key) => (node == null ? undefined : node[key]), app);
    if (value === undefined) throw new Error(`config/app.json has no "${section}"`);
    return { section, value };
  }
  const profile = ui.selectedProfile();
  let provider = null;
  try { provider = mask(readProvider(profile)); } catch (error) { provider = { error: error.message }; }
  return { app, active_profile: profile, provider };
}));

server.registerTool('bridge_update_config', {
  title: 'Change Bridge settings',
  description: 'Change config/app.json with a JSON merge patch: objects merge, null deletes a key, arrays and values replace. It is validated exactly like the config center, the old file is kept as app.json.bak, and a running Bridge is restarted to apply it (set apply=false to skip). Read the current value with bridge_get_config first, because arrays such as target_chat_guids are replaced as a whole. API keys and the model address cannot be changed here.',
  inputSchema: {
    changes: z.record(z.string(), z.any()).describe('JSON merge patch for config/app.json, e.g. {"messages": {"auto_reply": true}}'),
    apply: z.boolean().default(true).describe('Restart a running Bridge so the change takes effect')
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
}, tool(async ({ changes, apply = true }) => {
  const current = readApp();
  const { value: next, changed } = mergePatch(current, changes);
  if (!changed.length) return { changed: [], message: 'Nothing changed; the settings already have these values.' };
  const profile = ui.selectedProfile();
  const provider = readProvider(profile);
  ui.validateConfig(next, provider);
  ui.validateRoutingProviders(next, { profile, provider });
  ui.writeJsonAtomic(appPath, next);
  const result = { changed, saved: appPath, backup: `${appPath}.bak` };
  const status = await controller.status();
  if (!apply) return { ...result, message: 'Saved. Restart the Bridge to apply it.' };
  if (status.loaded && status.matchesProject === false) return { ...result, message: `Saved, but not restarted: ${status.detail}` };
  if (!ownsRunning(status)) return { ...result, message: 'Saved. The Bridge is stopped, so it applies the next time it starts.' };
  const restart = await controller.restart();
  return { ...result, restarted: true, pid: restart.pid, message: 'Saved and the Bridge restarted to apply it.' };
}));

server.registerTool('bridge_check_prompt', {
  title: 'Check which prompt a chat gets',
  description: 'Show which system prompt the Bridge would use for a sender or group chat, using the saved prompt rules. Read-only: it does not call the model or send anything.',
  inputSchema: {
    is_group_chat: z.boolean().describe('true for a group chat, false for a direct message'),
    sender: z.string().optional().describe('Sender phone number or email'),
    chat_guid: z.string().optional().describe('Group chat GUID (from bridge_list_groups)')
  },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, tool(async ({ is_group_chat, sender = '', chat_guid = '' }) => {
  const app = readApp();
  const routesFile = ui.promptPath(app);
  const routes = fs.existsSync(routesFile) ? ui.readJson(routesFile) : {};
  const warnings = [];
  const router = createPromptRouter(routes, {
    defaultPrompt: String(app.model?.system_prompt || '').trim() || BUILTIN_SYSTEM_PROMPT,
    readFile: file => ui.readUiPromptFile(file, root),
    warn: message => warnings.push(message)
  });
  const match = router.select({ sender, chat_guid: is_group_chat ? chat_guid : '', is_group_chat });
  return { rule: match.index === null ? 'default prompt' : match.name, source: match.source, prompt: match.prompt, warnings };
}));

server.registerTool('bridge_open_settings', {
  title: 'Open the Bridge config center',
  description: 'Start the local config center web page (127.0.0.1 only) in the background and return its address, which includes a one-time access token. Use it when the user wants to edit settings visually, such as API keys or prompts.',
  inputSchema: { open_browser: z.boolean().default(false).describe('Also open it in the default browser on this Mac') },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
}, tool(async ({ open_browser = false }) => {
  const record = await startUiBackground({ root, env: { ...process.env, BRIDGE_CONFIG_UI_OPEN: open_browser ? '1' : '0' } });
  return { url: record.url, pid: record.pid, log: record.logPath, warning: record.browserWarning || undefined };
}));

async function selfCheck() {
  const checks = { node: process.version, bridge_root: root, sdk: require('@modelcontextprotocol/sdk/package.json').version };
  checks.service = await controller.status().then(status => status.detail, error => `error: ${error.message}`);
  try { readApp(); checks.config = 'config/app.json readable'; } catch (error) { checks.config = error.message; }
  checks.tools = Object.keys(server._registeredTools);
  console.error(JSON.stringify(checks, null, 2));
}

if (process.argv.includes('--check')) selfCheck().catch(error => { console.error(error.message); process.exitCode = 1; });
else server.connect(new StdioServerTransport()).catch(error => { console.error(`MCP server failed: ${error.message}`); process.exit(1); });
