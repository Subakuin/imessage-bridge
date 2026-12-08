const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

const root = path.resolve(__dirname, "..");
const envPath = path.join(root, ".env");
const backupPath = path.join(root, ".env.provider-migration-backup");
const configRoot = path.join(root, "config");
const providersRoot = path.join(configRoot, "providers");
const env = fs.existsSync(envPath)
  ? dotenv.parse(fs.readFileSync(envPath, "utf8"))
  : {};
const legacyKeys = Object.keys(env).filter((key) => key !== "AI_PROVIDER");

if (!legacyKeys.length) {
  console.log("未发现需要迁移的旧 .env 配置，现有 JSON 配置保持不变。");
  process.exit(0);
}

function stringValue(name, fallback = "") {
  return typeof env[name] === "string" && env[name].length
    ? env[name]
    : fallback;
}

function numberValue(name, fallback) {
  const parsed = Number(env[name]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function booleanValue(name, fallback) {
  if (typeof env[name] !== "string") return fallback;
  return env[name].toLowerCase() === "true";
}

function readExample(name) {
  return JSON.parse(
    fs.readFileSync(path.join(providersRoot, `${name}.example.json`), "utf8")
  );
}

function writePrivateJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600
  });
  fs.chmodSync(filePath, 0o600);
}

fs.mkdirSync(providersRoot, { recursive: true });

if (fs.existsSync(envPath) && !fs.existsSync(backupPath)) {
  fs.copyFileSync(envPath, backupPath);
  fs.chmodSync(backupPath, 0o600);
}

const bundledImsg = path.join(root, "vendor", "imsg", "imsg");
const configuredImsg = stringValue("IMSG_COMMAND", "");
const appConfig = {
  imsg: {
    command:
      configuredImsg === "imsg" && fs.existsSync(bundledImsg)
        ? "./vendor/imsg/imsg"
        : configuredImsg || "./vendor/imsg/imsg",
    rpc_timeout_ms: numberValue("IMSG_RPC_TIMEOUT_MS", 30000),
    watch_debounce_ms: numberValue("IMSG_WATCH_DEBOUNCE_MS", 500),
    watch_buffer_limit: numberValue("IMSG_WATCH_BUFFER_LIMIT", 256),
    reconnect_delay_ms: numberValue("IMSG_RECONNECT_DELAY_MS", 5000)
  },
  messages: {
    target_chat_guid: stringValue("TARGET_CHAT_GUID", ""),
    enable_direct_messages: booleanValue("ENABLE_DIRECT_MESSAGES", false),
    allowed_direct_users: stringValue("ALLOWED_DIRECT_USERS", "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    auto_reply: booleanValue("AUTO_REPLY", false),
    reply_prefix: stringValue("REPLY_PREFIX", "[AI助手]"),
    plain_text: booleanValue("IMESSAGE_PLAIN_TEXT", true),
    include_own_messages: true,
    interrupt_on_new_message: true,
    merge_window_ms: 1500,
    native_group_reply: {
      enabled: false,
      fallback_to_plain_message: true
    },
    trigger: {
      default: {
        enabled: true,
        keywords: ["@AI"],
        case_sensitive: false,
        strip_keyword: true
      },
      routes: []
    }
  },
  forwarding: {
    enabled: false,
    template: "[转发自 {source_group}]\n发送者：{sender}\n消息：{message}",
    routes: []
  },
  history: {
    max_turns: numberValue("MAX_HISTORY_TURNS", 12)
  },
  model: {
    timezone: stringValue("MODEL_TIMEZONE", "Asia/Shanghai"),
    system_prompt: stringValue(
      "MODEL_SYSTEM_PROMPT",
      stringValue("OLLAMA_SYSTEM_PROMPT", "")
    )
  },
  prompts: {
    routes_path: stringValue("PROMPT_ROUTES_PATH", "prompt-routes.json")
  },
  debug_database: {
    enabled: true,
    path: "data/debug.sqlite3"
  },
  web_search: {
    enabled: booleanValue("WEB_SEARCH_ENABLED", false),
    engine: stringValue("WEB_SEARCH_ENGINE", "bing"),
    timeout_ms: numberValue("WEB_SEARCH_TIMEOUT_MS", 30000),
    top_n: numberValue("WEB_SEARCH_TOP_N", 5),
    fetch_pages: booleanValue("WEB_SEARCH_FETCH_PAGES", true)
  }
};
writePrivateJson(path.join(configRoot, "app.json"), appConfig);

const profileNames = [
  "ollama",
  "nvidia",
  "openai",
  "openai-compatible",
  "hermes",
  "qianfan"
];
for (const name of profileNames) {
  const target = path.join(providersRoot, `${name}.json`);
  if (!fs.existsSync(target)) writePrivateJson(target, readExample(name));
}

const selected = stringValue("AI_PROVIDER", "ollama")
  .trim()
  .toLowerCase()
  .replaceAll("_", "-");

if (["nvidia", "openai", "openai-compatible"].includes(selected)) {
  const provider = readExample(selected);
  provider.base_url = stringValue("OPENAI_COMPAT_BASE_URL", provider.base_url);
  provider.api_key = stringValue("OPENAI_COMPAT_API_KEY", "");
  provider.model = stringValue("OPENAI_COMPAT_MODEL", provider.model);
  provider.temperature = numberValue(
    "OPENAI_COMPAT_TEMPERATURE",
    provider.temperature
  );
  provider.top_p = numberValue("OPENAI_COMPAT_TOP_P", provider.top_p);
  provider.max_tokens = numberValue(
    "OPENAI_COMPAT_MAX_TOKENS",
    provider.max_tokens
  );
  provider.timeout_ms = numberValue(
    "OPENAI_COMPAT_TIMEOUT_MS",
    provider.timeout_ms
  );
  provider.max_tool_rounds = numberValue(
    "OPENAI_COMPAT_MAX_TOOL_ROUNDS",
    provider.max_tool_rounds
  );
  provider.tools_enabled = booleanValue(
    "OPENAI_COMPAT_TOOLS_ENABLED",
    provider.tools_enabled
  );
  writePrivateJson(path.join(providersRoot, `${selected}.json`), provider);
}

if (selected === "ollama") {
  const provider = readExample("ollama");
  provider.url = stringValue("OLLAMA_URL", provider.url);
  provider.model = stringValue("OLLAMA_MODEL", provider.model);
  provider.keep_alive = stringValue("OLLAMA_KEEP_ALIVE", provider.keep_alive);
  provider.think = stringValue("OLLAMA_THINK", provider.think);
  provider.num_ctx = numberValue("OLLAMA_NUM_CTX", provider.num_ctx);
  provider.temperature = numberValue(
    "OLLAMA_TEMPERATURE",
    provider.temperature
  );
  provider.timeout_ms = numberValue("OLLAMA_TIMEOUT_MS", provider.timeout_ms);
  provider.max_tool_rounds = numberValue(
    "OLLAMA_MAX_TOOL_ROUNDS",
    provider.max_tool_rounds
  );
  writePrivateJson(path.join(providersRoot, "ollama.json"), provider);
}

if (selected === "qianfan") {
  const provider = readExample("qianfan");
  provider.app_id = stringValue("QIANFAN_APP_ID", "");
  provider.api_key = stringValue("QIANFAN_API_KEY", "");
  writePrivateJson(path.join(providersRoot, "qianfan.json"), provider);
}

fs.writeFileSync(envPath, `AI_PROVIDER=${selected}\n`, { mode: 0o600 });
fs.chmodSync(envPath, 0o600);
console.log(`配置迁移完成：AI_PROVIDER=${selected}`);
console.log("旧 .env 已备份为 .env.provider-migration-backup");
