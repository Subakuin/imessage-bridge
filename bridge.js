const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const dotenv = require("dotenv");
const { closeBrowser, searchWeb } = require("./local-web-search");
const { formatForIMessage } = require("./imessage-format");
const { ImsgRpcClient } = require("./imsg-rpc");
const { buildReplyMessages, createSentTextTracker } = require("./reply-parts");
const { describeFetchError, fullDiskAccessHint } = require("./connection-diagnostics");
const { loadProviderConfig, loadRuntimeConfig } = require("./config-loader");
const { createModelRouter } = require("./model-routing");
const { BUILTIN_SYSTEM_PROMPT, createPromptRouter } = require("./prompt-routing");
const {
  isBridgeGeneratedMessage,
  mergeConversationMessages
} = require("./message-batching");
const { parseChatCompletionsSse } = require("./openai-sse");
const {
  createForwardingRouter,
  renderForwardedMessage
} = require("./message-forwarding");
const {
  createTriggerRouter,
  findTriggerKeyword,
  stripTriggerKeywords
} = require("./message-trigger");
const { DebugStore } = require("./debug-store");

const envPath = path.resolve(__dirname, ".env");
const envResult = dotenv.config({ path: envPath });

if (envResult.error) {
  console.error(`无法加载 .env：${envResult.error.message}`);
  process.exit(1);
}

function configNumber(value, fallback, minimum, maximum) {
  const parsed = Number(value);
  const normalized = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(maximum, Math.max(minimum, normalized));
}

function configBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

const SELECTED_PROVIDER = (process.env.AI_PROVIDER || "ollama")
  .trim()
  .toLowerCase();
const CHECK_CONFIG_ONLY = process.argv.includes("--check-config");
const runtimeConfig = loadRuntimeConfig(SELECTED_PROVIDER);
const APP_CONFIG = runtimeConfig.app;
const PROVIDER_CONFIG = runtimeConfig.provider;
const AI_PROVIDER = PROVIDER_CONFIG.type;
const PROVIDER_LABEL =
  String(PROVIDER_CONFIG.label || "").trim() || SELECTED_PROVIDER;
const IMSG_CONFIG = APP_CONFIG.imsg || {};
const MESSAGE_CONFIG = APP_CONFIG.messages || {};
const HISTORY_CONFIG = APP_CONFIG.history || {};
const MODEL_CONFIG = APP_CONFIG.model || {};
const MODEL_ROUTING_CONFIG = MODEL_CONFIG.routing || {};
const PROMPTS_CONFIG = APP_CONFIG.prompts || {};
const WEB_SEARCH_CONFIG = APP_CONFIG.web_search || {};
const DEBUG_DATABASE_CONFIG = APP_CONFIG.debug_database || {};
const FORWARDING_CONFIG = APP_CONFIG.forwarding || {};
const LOGGING_CONFIG = APP_CONFIG.logging || {};
const VERBOSE_LOGS = configBoolean(LOGGING_CONFIG.verbose, false);

const BUNDLED_IMSG_COMMAND = path.resolve(__dirname, "vendor", "imsg", "imsg");
const configuredImsgCommand = String(IMSG_CONFIG.command || "").trim();
const IMSG_COMMAND =
  configuredImsgCommand ||
  (fs.existsSync(BUNDLED_IMSG_COMMAND) ? BUNDLED_IMSG_COMMAND : "imsg");
const IMSG_RPC_TIMEOUT_MS = Math.max(
  1000,
  configNumber(IMSG_CONFIG.rpc_timeout_ms, 30000, 1000, 600000)
);
const IMSG_WATCH_DEBOUNCE_MS = Math.max(
  0,
  configNumber(IMSG_CONFIG.watch_debounce_ms, 500, 0, 60000)
);
const IMSG_WATCH_BUFFER_LIMIT = Math.min(
  4096,
  configNumber(IMSG_CONFIG.watch_buffer_limit, 256, 1, 4096)
);
const IMSG_RECONNECT_DELAY_MS = Math.max(
  1000,
  configNumber(IMSG_CONFIG.reconnect_delay_ms, 5000, 1000, 600000)
);
const GROUP_SCOPE = require("./message-scope").createGroupScope(MESSAGE_CONFIG);

const ENABLE_DIRECT_MESSAGES = configBoolean(
  MESSAGE_CONFIG.enable_direct_messages,
  false
);

const ALLOWED_DIRECT_USERS = (Array.isArray(MESSAGE_CONFIG.allowed_direct_users)
  ? MESSAGE_CONFIG.allowed_direct_users
  : [])
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean);

const QIANFAN_APP_ID = String(PROVIDER_CONFIG.app_id || "").trim();
const QIANFAN_API_KEY = String(PROVIDER_CONFIG.api_key || "").trim();

const QIANFAN_RUN_URL =
  "https://qianfan.baidubce.com/v2/app/conversation/runs";

const QIANFAN_CREATE_CONVERSATION_URL =
  "https://qianfan.baidubce.com/v2/app/conversation";

const OPENAI_COMPAT_BASE_URL = (
  PROVIDER_CONFIG.base_url || "https://integrate.api.nvidia.com/v1"
).replace(/\/+$/, "");
const OPENAI_COMPAT_CHAT_URL = OPENAI_COMPAT_BASE_URL.endsWith(
  "/chat/completions"
)
  ? OPENAI_COMPAT_BASE_URL
  : `${OPENAI_COMPAT_BASE_URL}/chat/completions`;
const OPENAI_COMPAT_API_KEY = String(PROVIDER_CONFIG.api_key || "").trim();
const OPENAI_COMPAT_MODEL = String(PROVIDER_CONFIG.model || "").trim();
const OPENAI_COMPAT_TEMPERATURE = configNumber(
  PROVIDER_CONFIG.temperature,
  1,
  0,
  2
);
const OPENAI_COMPAT_TOP_P = configNumber(PROVIDER_CONFIG.top_p, 1, 0, 1);
const OPENAI_COMPAT_MAX_TOKENS = configNumber(
  PROVIDER_CONFIG.max_tokens,
  4096,
  1,
  1000000
);
const OPENAI_COMPAT_TIMEOUT_MS = configNumber(
  PROVIDER_CONFIG.timeout_ms,
  300000,
  30000,
  3600000
);
const OPENAI_COMPAT_MAX_TOOL_ROUNDS = configNumber(
  PROVIDER_CONFIG.max_tool_rounds,
  3,
  1,
  5
);
const OPENAI_COMPAT_TOOLS_ENABLED = configBoolean(
  PROVIDER_CONFIG.tools_enabled,
  false
);
const HERMES_SESSION_CONTINUITY = configBoolean(
  PROVIDER_CONFIG.hermes_session_continuity,
  SELECTED_PROVIDER === "hermes"
);

function createOpenAiCompatibleRuntime(name, providerConfig) {
  const baseUrl = String(
    providerConfig.base_url || "https://integrate.api.nvidia.com/v1"
  ).replace(/\/+$/, "");
  return {
    name,
    label: String(providerConfig.label || name).trim(),
    type: String(providerConfig.type || "").trim().toLowerCase(),
    chatUrl: baseUrl.endsWith("/chat/completions")
      ? baseUrl
      : `${baseUrl}/chat/completions`,
    apiKey: String(providerConfig.api_key || "").trim(),
    model: String(providerConfig.model || "").trim(),
    temperature: configNumber(providerConfig.temperature, 1, 0, 2),
    topP: configNumber(providerConfig.top_p, 1, 0, 1),
    maxTokens: configNumber(providerConfig.max_tokens, 4096, 1, 1000000),
    timeoutMs: configNumber(providerConfig.timeout_ms, 300000, 30000, 3600000),
    maxToolRounds: configNumber(providerConfig.max_tool_rounds, 3, 1, 5),
    toolsEnabled: configBoolean(providerConfig.tools_enabled, false),
    hermesSessionContinuity: configBoolean(
      providerConfig.hermes_session_continuity,
      name.startsWith("hermes")
    )
  };
}

const DEFAULT_OPENAI_RUNTIME = createOpenAiCompatibleRuntime(
  SELECTED_PROVIDER,
  PROVIDER_CONFIG
);
const MODEL_ROUTER = createModelRouter(MODEL_ROUTING_CONFIG);
const ROUTED_PROVIDER_RUNTIMES = new Map();

if (MODEL_ROUTER.config.enabled) {
  for (const route of Object.values(MODEL_ROUTER.config.routes)) {
    if (ROUTED_PROVIDER_RUNTIMES.has(route.provider)) continue;
    const loaded = loadProviderConfig(route.provider, {
      configRoot: runtimeConfig.configRoot
    });
    if (loaded.provider.type !== "openai-compatible") {
      throw new Error(
        `语义路由 provider ${route.provider} 必须使用 openai-compatible 类型`
      );
    }
    const providerRuntime = createOpenAiCompatibleRuntime(
      loaded.profileName,
      loaded.provider
    );
    if (!providerRuntime.apiKey || !providerRuntime.model) {
      throw new Error(
        `语义路由 provider ${route.provider} 缺少 api_key 或 model`
      );
    }
    ROUTED_PROVIDER_RUNTIMES.set(route.provider, providerRuntime);
  }
}

const OLLAMA_URL = (PROVIDER_CONFIG.url || "http://127.0.0.1:11434")
  .replace(/\/+$/, "");
const OLLAMA_CHAT_URL = OLLAMA_URL.endsWith("/api")
  ? `${OLLAMA_URL}/chat`
  : `${OLLAMA_URL}/api/chat`;
const OLLAMA_MODEL = String(PROVIDER_CONFIG.model || "").trim();
const OLLAMA_KEEP_ALIVE = String(PROVIDER_CONFIG.keep_alive || "10m");
const OLLAMA_THINK = String(PROVIDER_CONFIG.think || "low");
const OLLAMA_NUM_CTX = configNumber(
  PROVIDER_CONFIG.num_ctx,
  65536,
  2048,
  10000000
);
const OLLAMA_TEMPERATURE = configNumber(
  PROVIDER_CONFIG.temperature,
  0.7,
  0,
  2
);
const OLLAMA_TIMEOUT_MS = configNumber(
  PROVIDER_CONFIG.timeout_ms,
  300000,
  30000,
  3600000
);
const OLLAMA_MAX_TOOL_ROUNDS = configNumber(
  PROVIDER_CONFIG.max_tool_rounds,
  3,
  1,
  5
);
const WEB_SEARCH_ENABLED = configBoolean(WEB_SEARCH_CONFIG.enabled, false);
const IMESSAGE_PLAIN_TEXT = configBoolean(MESSAGE_CONFIG.plain_text, true);
const SPLIT_CODE_BLOCKS = configBoolean(MESSAGE_CONFIG.split_code_blocks, false);
const DEFAULT_SYSTEM_PROMPT =
  String(MODEL_CONFIG.system_prompt || "").trim() ||
  BUILTIN_SYSTEM_PROMPT;
const MODEL_TIMEZONE = String(MODEL_CONFIG.timezone || "Asia/Shanghai");
const PROMPT_ROUTES_PATH = path.resolve(
  __dirname,
  PROMPTS_CONFIG.routes_path || "prompt-routes.json"
);

const AUTO_REPLY = configBoolean(MESSAGE_CONFIG.auto_reply, false);
const REPLY_PREFIX = String(MESSAGE_CONFIG.reply_prefix || "[AI助手]");
const INCLUDE_OWN_MESSAGES = configBoolean(
  MESSAGE_CONFIG.include_own_messages,
  true
);
const INTERRUPT_ON_NEW_MESSAGE = configBoolean(
  MESSAGE_CONFIG.interrupt_on_new_message,
  true
);
const MESSAGE_MERGE_WINDOW_MS = configNumber(
  MESSAGE_CONFIG.merge_window_ms,
  1500,
  100,
  10000
);
const TRIGGER_CONFIG = MESSAGE_CONFIG.trigger || {};
const TRIGGER_ROUTER = createTriggerRouter(TRIGGER_CONFIG);
const DEFAULT_TRIGGER_SETTINGS = TRIGGER_ROUTER.defaultSettings;
const FORWARDING_ROUTER = createForwardingRouter(FORWARDING_CONFIG);
const NATIVE_GROUP_REPLY_CONFIG = MESSAGE_CONFIG.native_group_reply || {};
const NATIVE_GROUP_REPLY_ENABLED = configBoolean(
  NATIVE_GROUP_REPLY_CONFIG.enabled,
  false
);
const NATIVE_GROUP_REPLY_FALLBACK = configBoolean(
  NATIVE_GROUP_REPLY_CONFIG.fallback_to_plain_message,
  true
);
const DEBUG_DATABASE_ENABLED = configBoolean(
  DEBUG_DATABASE_CONFIG.enabled,
  false
);
const DEBUG_DATABASE_PATH = path.resolve(
  __dirname,
  String(DEBUG_DATABASE_CONFIG.path || "data/debug.sqlite3")
);
const MAX_HISTORY_TURNS = configNumber(
  HISTORY_CONFIG.max_turns,
  12,
  1,
  1000
);
const CONVERSATION_TTL_MS = 6.5 * 24 * 60 * 60 * 1000;
const RESET_COMMAND = "/reset";

const OPENAI_COMPAT_PROVIDER_ALIASES = new Set(["openai-compatible"]);

if (
  AI_PROVIDER === "qianfan" &&
  (!QIANFAN_APP_ID || !QIANFAN_API_KEY)
) {
  throw new Error(`请在 ${runtimeConfig.providerPath} 配置 app_id 和 api_key`);
}

if (
  OPENAI_COMPAT_PROVIDER_ALIASES.has(AI_PROVIDER) &&
  (!OPENAI_COMPAT_API_KEY || !OPENAI_COMPAT_MODEL)
) {
  throw new Error(
    `请在 ${runtimeConfig.providerPath} 配置 api_key 和 model`
  );
}

if (AI_PROVIDER === "ollama" && !OLLAMA_MODEL) {
  throw new Error(`请在 ${runtimeConfig.providerPath} 配置 model`);
}

console.log("桥接程序已启动");
console.log(`iMessage 接入：imsg rpc（${IMSG_COMMAND}）`);
if (CHECK_CONFIG_ONLY) {
  console.log("消息范围：已加载（检查模式不显示联系人或群聊标识）");
} else {
  console.log(`目标群：${GROUP_SCOPE.mode === "all" ? "所有群聊" : GROUP_SCOPE.targets.join("、") || "未选择（不处理群聊 AI 请求）"}`);
  console.log(`单聊功能：${ENABLE_DIRECT_MESSAGES ? "开启" : "关闭"}`);
  console.log(
    `单聊白名单：${
      ALLOWED_DIRECT_USERS.length ? ALLOWED_DIRECT_USERS.join(", ") : "未限制"
    }`
  );
}
console.log(`自动回复：${AUTO_REPLY ? "开启" : "关闭"}`);
console.log(`iMessage 纯文本整理：${IMESSAGE_PLAIN_TEXT ? "开启" : "关闭"}`);
console.log(`代码单独发送：${SPLIT_CODE_BLOCKS ? "开启" : "关闭"}`);
console.log(`纳入我方手动消息：${INCLUDE_OWN_MESSAGES ? "开启" : "关闭"}`);
console.log(`新消息打断生成：${INTERRUPT_ON_NEW_MESSAGE ? "开启" : "关闭"}`);
console.log(`连续消息合并窗口：${MESSAGE_MERGE_WINDOW_MS} ms`);
console.log(
  `关键词触发默认：${
    DEFAULT_TRIGGER_SETTINGS.enabled
      ? `开启（${DEFAULT_TRIGGER_SETTINGS.keywords.join("、")}）`
      : "关闭"
  }；覆盖规则=${TRIGGER_ROUTER.routes.length}`
);
console.log(
  `群聊原生引用回复：${
    NATIVE_GROUP_REPLY_ENABLED
      ? `开启（失败时${NATIVE_GROUP_REPLY_FALLBACK ? "普通回复" : "报错停止"}）`
      : "关闭"
  }`
);
console.log(
  `群聊消息转发：${
    FORWARDING_ROUTER.enabled
      ? `开启（${FORWARDING_ROUTER.routes.length} 条规则）`
      : "关闭"
  }`
);
console.log(
  `调试数据库：${
    DEBUG_DATABASE_ENABLED ? DEBUG_DATABASE_PATH : "关闭"
  }`
);
console.log(`本地历史保留：最近 ${MAX_HISTORY_TURNS} 轮`);
console.log(`模型配置：${SELECTED_PROVIDER}（${PROVIDER_LABEL}）`);
console.log(`模型后端类型：${AI_PROVIDER}`);
if (MODEL_ROUTER.config.enabled) {
  const routeSummary = Object.entries(MODEL_ROUTER.config.routes)
    .map(([name, route]) => `${name}→${route.provider}`)
    .join("，");
  console.log(`语义模型路由：开启（${routeSummary}）`);
} else {
  console.log("语义模型路由：关闭");
}
if (AI_PROVIDER === "ollama") {
  console.log(`Ollama 模型：${OLLAMA_MODEL}`);
  console.log(`Ollama 地址：${OLLAMA_URL}`);
  console.log(`本地浏览器搜索：${WEB_SEARCH_ENABLED ? "开启" : "关闭"}`);
}
if (OPENAI_COMPAT_PROVIDER_ALIASES.has(AI_PROVIDER)) {
  console.log(`兼容 API 模型：${OPENAI_COMPAT_MODEL}`);
  console.log(`兼容 API 地址：${OPENAI_COMPAT_BASE_URL}`);
  console.log(
    `Hermes 会话连续性：${HERMES_SESSION_CONTINUITY ? "开启" : "关闭"}`
  );
  console.log(
    `兼容 API 本地浏览器搜索：${
      OPENAI_COMPAT_TOOLS_ENABLED && WEB_SEARCH_ENABLED ? "开启" : "关闭"
    }`
  );
}
console.log(`模型时区：${MODEL_TIMEZONE}`);
console.log("iMessage 发送方式：imsg RPC / Messages.app AppleScript");

// 去重集合只保留最近的 ID，避免长时间运行时无限增长。
const MAX_REMEMBERED_MESSAGE_IDS = 5000;
const processedMessageIds = new Set();
const sentBridgeMessageIds = new Set();
const sentBridgeTexts = createSentTextTracker();

function rememberMessageId(ids, id) {
  ids.delete(id);
  ids.add(id);
  if (ids.size > MAX_REMEMBERED_MESSAGE_IDS) {
    ids.delete(ids.values().next().value);
  }
}

// 默认只输出摘要；logging.verbose 为 true 时输出完整 JSON（含消息原文）。
function logPayload(value) {
  if (VERBOSE_LOGS) {
    console.log(JSON.stringify(value, null, 2));
    return;
  }
  const summary = {};
  for (const key of ["message_id", "chat_guid", "chat_id", "sender", "guid", "id"]) {
    if (value?.[key] !== undefined && value[key] !== null && value[key] !== "") {
      summary[key] = value[key];
    }
  }
  if (typeof value?.text === "string") summary.text_chars = value.text.length;
  console.log(JSON.stringify(summary));
}
const conversationStates = new Map();
const conversationStorePath = path.resolve(__dirname, "conversations.json");
const debugStore = new DebugStore(DEBUG_DATABASE_PATH, {
  enabled: DEBUG_DATABASE_ENABLED && !CHECK_CONFIG_ONLY
});

class QianfanApiError extends Error {
  constructor(message, status, responseBody) {
    super(message);
    this.name = "QianfanApiError";
    this.status = status;
    this.responseBody = responseBody;
  }
}

function parseResponseText(rawText) {
  if (!rawText) return {};

  try {
    return JSON.parse(rawText);
  } catch {
    return { raw: rawText };
  }
}

function readPromptFile(promptFile) {
  const promptPath = path.resolve(__dirname, promptFile);
  return fs.readFileSync(promptPath, "utf8").trim();
}

function loadPromptRoutes() {
  const options = { defaultPrompt: DEFAULT_SYSTEM_PROMPT, readFile: readPromptFile, warn: message => console.warn(message) };
  if (!fs.existsSync(PROMPT_ROUTES_PATH)) {
    console.log("提示词分流：未配置，使用全局默认提示词");
    return createPromptRouter({}, options);
  }

  try {
    const config = JSON.parse(fs.readFileSync(PROMPT_ROUTES_PATH, "utf8"));
    const router = createPromptRouter(config, options);
    console.log(`提示词分流：已加载 ${router.routes.length} 条规则`);
    return router;
  } catch (error) {
    console.warn(`读取提示词分流配置失败：${error.message}`);
    return createPromptRouter({}, options);
  }
}

function loadConversationStore() {
  try {
    if (!fs.existsSync(conversationStorePath)) {
      return {};
    }

    return JSON.parse(fs.readFileSync(conversationStorePath, "utf8"));
  } catch (error) {
    console.warn(`读取 conversations.json 失败：${error.message}`);
    return {};
  }
}

function saveConversationStore(store) {
  const tempFile = `${conversationStorePath}.tmp`;

  fs.writeFileSync(tempFile, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(tempFile, conversationStorePath);
}

const conversationStore = loadConversationStore();
const promptRouteConfig = loadPromptRoutes();

function selectSystemPrompt(message) {
  const { name, prompt } = promptRouteConfig.select(message);
  return { name, prompt };
}

function normalizeMessage(payload) {
  const msg = payload?.data ?? payload?.message ?? payload ?? {};
  const chat = Array.isArray(msg.chats) ? msg.chats[0] : {};

  const chatId = Number.isInteger(msg.chat_id) && msg.chat_id > 0
    ? msg.chat_id
    : null;

  const chatGuid =
    chat?.guid ||
    msg.chatGuid ||
    msg.chat_guid ||
    msg.chat?.guid ||
    msg.chatIdentifier ||
    "";

  const groupName =
    msg.group_name ||
    chat?.displayName ||
    msg.chat?.displayName ||
    msg.chat?.name ||
    msg.chatName ||
    "";

  const sender =
    msg.handle?.address ||
    msg.handle?.id ||
    msg.sender ||
    msg.from ||
    "unknown";

  /*
    群聊示例：iMessage;+;chat1234567890
    单聊示例：iMessage;-;contact@example.com

    只要 GUID 中有 `;+;`，才是群聊。
    不用 "chat" 字样判断，避免邮箱域名中带 chat 时误判。
  */
  const isGroupChat =
    typeof msg.is_group_chat === "boolean"
      ? msg.is_group_chat
      : typeof msg.is_group === "boolean"
        ? msg.is_group
        : chatGuid.includes(";+;");

  console.log(
    `聊天类型判断：chat_guid=${chatGuid}，is_group_chat=${isGroupChat}`
  );

  return {
    event_id:
      msg.event_id ||
      msg.guid ||
      msg.messageGuid ||
      msg.id ||
      `event-${Date.now()}-${Math.random().toString(36).slice(2)}`,

    message_id:
      msg.message_id || msg.guid || msg.messageGuid || msg.id || "",
    chat_id: chatId,
    chat_guid: chatGuid,
    group_name: groupName,
    sender,
    text: msg.text || msg.body || msg.message || "",
    sent_at:
      msg.sent_at ||
      msg.created_at ||
      msg.dateCreated ||
      msg.date ||
      new Date().toISOString(),
    is_from_me: Boolean(msg.isFromMe ?? msg.is_from_me ?? false),
    is_group_chat: isGroupChat
  };
}

function getConversationKey(message) {
  const chatGuid = String(message.chat_guid || "").trim().toLowerCase();

  if (message.is_group_chat) {
    return `imessage:chat:${chatGuid}`;
  }

  if (chatGuid) {
    return `imessage:direct:${chatGuid}`;
  }

  return `imessage:direct:${String(message.sender || "unknown")
    .trim()
    .toLowerCase()}`;
}

function getLegacyConversationKey(message) {
  if (message.is_group_chat) {
    return `imessage:chat:${String(message.chat_guid || "").trim()}`;
  }

  return `imessage:user:${String(message.sender || "unknown")
    .trim()
    .toLowerCase()}`;
}

function getEndUserId(message) {
  const digest = crypto
    .createHash("sha256")
    .update(getConversationKey(message))
    .digest("hex");

  return `imsg_${digest.slice(0, 32)}`;
}

function getHermesSessionKey(message, routeName = "default", fresh = false) {
  const scope = MODEL_ROUTER.config.enabled ? `${getConversationKey(message)}:${routeName}` : getConversationKey(message);
  const digest = crypto
    .createHash("sha256")
    .update(fresh ? `${scope}:${crypto.randomBytes(16).toString('hex')}` : scope)
    .digest("hex");

  return `imsg_${digest.slice(0, 48)}`;
}

function buildAgentQuery(message) {
  return JSON.stringify({
    event_id: message.event_id,
    message_id: message.message_id,
    chat_id: message.chat_id,
    chat_guid: message.chat_guid,
    group_name: message.group_name,
    sender: message.sender,
    text: message.text,
    sent_at: message.sent_at,
    is_from_me: message.is_from_me,
    is_group_chat: message.is_group_chat
  });
}

function parseStoredMessage(query) {
  if (query && typeof query === "object") {
    return query;
  }

  if (typeof query !== "string") {
    return { text: String(query || "") };
  }

  try {
    const parsed = JSON.parse(query);
    return parsed && typeof parsed === "object" ? parsed : { text: query };
  } catch {
    return { text: query };
  }
}

function buildOllamaUserContent(message) {
  const text = String(message?.text || "").trim();
  const sender = String(message?.sender || "").trim();

  if (message?.is_group_chat) {
    const group = String(
      message.group_name || message.chat_guid || "未命名群聊"
    ).trim();
    return `[群聊：${group}]\n[发送者：${sender || "unknown"}]\n${text}`;
  }

  return sender ? `[发送者：${sender}]\n${text}` : text;
}

function getRuntimeTimeContext() {
  const now = new Date();
  let localTime;

  try {
    localTime = new Intl.DateTimeFormat("zh-CN", {
      timeZone: MODEL_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset"
    }).format(now);
  } catch (error) {
    throw new Error(`MODEL_TIMEZONE 无效：${MODEL_TIMEZONE}（${error.message}）`);
  }

  return [
    "",
    "[可信运行时信息]",
    `当前时间：${localTime}`,
    `时区：${MODEL_TIMEZONE}`,
    `UTC：${now.toISOString()}`,
    "涉及当前日期或时间时，以这里的信息为准，不要猜测。"
  ].join("\n");
}

function buildChatMessages(
  imessageEvent,
  history,
  systemPrompt,
  { toolsEnabled = false } = {}
) {
  const toolInstructions = toolsEnabled
    ? [
        "",
        "当问题需要当前或可能变化的互联网信息时，调用 web_search 工具。",
        "工具返回标题、摘要、链接，部分结果还包含页面正文。取得相关结果后应直接回答；若无法确认精确值，要明确说明，不要仅因 source 名称不同而反复搜索。",
        "回答中附上实际使用的来源链接，并提醒价格、行情等数据可能存在延迟。",
        "不要只输出工具调用，不要声称已经浏览未实际取得的网页。"
      ].join("\n")
    : "";
  const messages = [
    {
      role: "system",
      content: `${systemPrompt}${getRuntimeTimeContext()}${toolInstructions}`
    }
  ];

  for (const turn of history.slice(-MAX_HISTORY_TURNS)) {
    const storedMessage = parseStoredMessage(turn?.query);
    const userContent = buildOllamaUserContent(storedMessage);
    const assistantContent =
      typeof turn?.answer === "string"
        ? turn.answer.trim()
        : JSON.stringify(turn?.answer || "");

    if (userContent) {
      messages.push({ role: "user", content: userContent });
    }

    if (assistantContent) {
      messages.push({ role: "assistant", content: assistantContent });
    }
  }

  messages.push({
    role: "user",
    content: buildOllamaUserContent(imessageEvent)
  });

  return messages;
}

const WEB_SEARCH_TOOL = {
  type: "function",
  function: {
    name: "web_search",
    description:
      "使用本机隔离的无头浏览器查询互联网。适用于新闻、价格、股价、天气、时效性事实等可能变化的信息。",
    parameters: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          description: "简洁、明确的搜索关键词"
        },
        topn: {
          type: "integer",
          minimum: 1,
          maximum: 10,
          description: "返回结果数量，默认 5"
        },
        source: {
          type: "string",
          enum: ["web", "news"],
          description: "搜索类型，默认 web"
        }
      }
    }
  }
};

function parseToolArguments(value) {
  if (value && typeof value === "object") {
    return value;
  }

  if (typeof value !== "string" || !value.trim()) {
    return {};
  }

  try {
    return JSON.parse(value);
  } catch {
    return { query: value.trim() };
  }
}

async function executeModelTool(toolCall) {
  const name = String(toolCall?.function?.name || "").trim();
  const args = parseToolArguments(toolCall?.function?.arguments);

  if (!["web_search", "browser.run"].includes(name)) {
    return {
      toolName: name || "unknown",
      content: JSON.stringify({
        ok: false,
        error: `不支持的工具：${name || "unknown"}`
      })
    };
  }

  if (!WEB_SEARCH_ENABLED) {
    return {
      toolName: name,
      content: JSON.stringify({
        ok: false,
        error: "本地浏览器搜索已关闭"
      })
    };
  }

  console.log(
    `执行本地浏览器搜索：tool=${name}，query=${JSON.stringify(args.query || "")}`
  );

  try {
    const result = await searchWeb(args, {
      engine: WEB_SEARCH_CONFIG.engine,
      timeoutMs: WEB_SEARCH_CONFIG.timeout_ms,
      defaultTopN: WEB_SEARCH_CONFIG.top_n,
      fetchPages: WEB_SEARCH_CONFIG.fetch_pages
    });
    console.log(
      `本地浏览器搜索完成：engine=${result.engine}，results=${result.results.length}`
    );
    return {
      toolName: name,
      content: JSON.stringify({ ok: true, ...result })
    };
  } catch (error) {
    console.warn(`本地浏览器搜索失败：${error.message}`);
    return {
      toolName: name,
      content: JSON.stringify({
        ok: false,
        query: String(args.query || ""),
        error: error.message
      })
    };
  }
}

function migrateLegacyConversation(message) {
  const conversationKey = getConversationKey(message);
  const legacyKey = getLegacyConversationKey(message);

  if (
    !conversationStore[conversationKey] &&
    legacyKey &&
    conversationStore[legacyKey]
  ) {
    conversationStore[conversationKey] = conversationStore[legacyKey];
    delete conversationStore[legacyKey];
    saveConversationStore(conversationStore);
    console.log(`已迁移旧单聊会话键：${legacyKey} -> ${conversationKey}`);
  }

  return conversationKey;
}

function isConversationStale(entry) {
  const timestamp = entry?.conversation_created_at || entry?.created_at;

  if (!entry?.conversation_id || !timestamp) {
    return false;
  }

  const createdAt = Date.parse(timestamp);

  return (
    Number.isFinite(createdAt) && Date.now() - createdAt >= CONVERSATION_TTL_MS
  );
}

function isInvalidConversationError(error) {
  if (!(error instanceof QianfanApiError)) {
    return false;
  }

  const details = JSON.stringify(error.responseBody || {}).toLowerCase();
  const mentionsConversation =
    details.includes("conversation") || details.includes("会话");
  const mentionsInvalidity = [
    "invalid",
    "expired",
    "not found",
    "not exist",
    "无效",
    "过期",
    "不存在"
  ].some((word) => details.includes(word));

  return mentionsConversation && mentionsInvalidity;
}

function isAllowedDirectUser(sender) {
  if (!ENABLE_DIRECT_MESSAGES) {
    return false;
  }

  if (!ALLOWED_DIRECT_USERS.length) {
    return true;
  }

  return ALLOWED_DIRECT_USERS.includes(sender.toLowerCase());
}

async function qianfanPost(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${QIANFAN_API_KEY}`
    },
    body: JSON.stringify(body)
  });

  const rawText = await response.text();
  const result = parseResponseText(rawText);

  const hasErrorCode =
    result.code !== undefined && String(result.code).trim() !== "0";

  if (!response.ok || hasErrorCode) {
    throw new QianfanApiError(
      `千帆调用失败，HTTP ${response.status}: ${JSON.stringify(result)}`,
      response.status,
      result
    );
  }

  return result;
}

async function createQianfanConversation() {
  const result = await qianfanPost(QIANFAN_CREATE_CONVERSATION_URL, {
    app_id: QIANFAN_APP_ID
  });

  if (!result.conversation_id) {
    throw new Error(
      `千帆新建会话未返回 conversation_id: ${JSON.stringify(result)}`
    );
  }

  return result.conversation_id;
}

async function callQianfan(imessageEvent) {
  const conversationKey = migrateLegacyConversation(imessageEvent);
  const endUserId = getEndUserId(imessageEvent);
  const entry = conversationStore[conversationKey] || {};
  let conversationId = entry.conversation_id;
  let shouldSeedHistory = Boolean(entry.needs_history_seed);
  let conversationCreatedAt = entry.conversation_created_at || entry.created_at;

  if (isConversationStale(entry)) {
    console.log(`千帆会话接近或超过 7 天有效期，准备重建：${conversationKey}`);
    conversationId = "";
    shouldSeedHistory = true;
  }

  if (!conversationId) {
    shouldSeedHistory =
      shouldSeedHistory ||
      (Array.isArray(entry.history) && entry.history.length > 0);
    console.log(`正在创建千帆会话：${conversationKey}`);

    conversationId = await createQianfanConversation();
    conversationCreatedAt = new Date().toISOString();

    conversationStore[conversationKey] = {
      ...entry,
      conversation_id: conversationId,
      end_user_id: endUserId,
      created_at: entry.created_at || new Date().toISOString(),
      conversation_created_at: conversationCreatedAt,
      needs_history_seed:
        shouldSeedHistory && Array.isArray(entry.history) && entry.history.length > 0,
      updated_at: new Date().toISOString()
    };

    saveConversationStore(conversationStore);
    console.log(`已保存新会话：${conversationKey}`);
  } else {
    console.log(`复用千帆会话：${conversationKey}`);
  }

  const buildRunBody = (id, includeHistory) => {
    const body = {
      app_id: QIANFAN_APP_ID,
      conversation_id: id,
      end_user_id: endUserId,
      query: buildAgentQuery(imessageEvent),
      stream: false
    };

    if (includeHistory && Array.isArray(entry.history) && entry.history.length) {
      body.chat_history = entry.history.slice(-MAX_HISTORY_TURNS);
      console.log(`使用本地最近 ${body.chat_history.length} 轮历史恢复上下文`);
    }

    return body;
  };

  let result;

  try {
    result = await qianfanPost(
      QIANFAN_RUN_URL,
      buildRunBody(conversationId, shouldSeedHistory)
    );
  } catch (error) {
    if (!isInvalidConversationError(error)) {
      throw error;
    }

    console.warn(`千帆会话已失效，自动新建并恢复本地历史：${conversationKey}`);
    conversationId = await createQianfanConversation();
    conversationCreatedAt = new Date().toISOString();
    result = await qianfanPost(
      QIANFAN_RUN_URL,
      buildRunBody(conversationId, true)
    );
  }

  const returnedConversationId =
    result.conversation_id ||
    result.result?.conversation_id ||
    result.data?.conversation_id;

  conversationStore[conversationKey] = {
    ...entry,
    ...conversationStore[conversationKey],
    conversation_id: returnedConversationId || conversationId,
    end_user_id: endUserId,
    conversation_created_at: conversationCreatedAt,
    needs_history_seed: false,
    updated_at: new Date().toISOString()
  };

  saveConversationStore(conversationStore);

  return result;
}

async function ollamaChatRequest(messages, think) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  try {
    const requestBody = {
      model: OLLAMA_MODEL,
      messages,
      stream: false,
      think,
      keep_alive: OLLAMA_KEEP_ALIVE,
      options: {
        num_ctx: OLLAMA_NUM_CTX,
        temperature: OLLAMA_TEMPERATURE
      }
    };

    if (WEB_SEARCH_ENABLED) {
      requestBody.tools = [WEB_SEARCH_TOOL];
    }

    const response = await fetch(OLLAMA_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });

    const rawText = await response.text();
    const result = parseResponseText(rawText);

    if (!response.ok || result.error) {
      throw new Error(
        `Ollama 调用失败，HTTP ${response.status}: ${JSON.stringify(result)}`
      );
    }

    return result;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`Ollama 调用超时（${OLLAMA_TIMEOUT_MS} ms）`);
    }

    throw describeFetchError(error, { label: "Ollama", url: OLLAMA_CHAT_URL });
  } finally {
    clearTimeout(timeout);
  }
}

async function callOllama(imessageEvent) {
  const conversationKey = migrateLegacyConversation(imessageEvent);
  const entry = conversationStore[conversationKey] || {};
  const history = Array.isArray(entry.history) ? entry.history : [];
  const think =
    ["low", "medium", "high"].includes(OLLAMA_THINK.toLowerCase())
      ? OLLAMA_THINK.toLowerCase()
      : false;
  const promptRoute = selectSystemPrompt(imessageEvent);
  const messages = buildChatMessages(
    imessageEvent,
    history,
    promptRoute.prompt,
    { toolsEnabled: WEB_SEARCH_ENABLED }
  );

  console.log(
    `正在调用本地 Ollama：model=${OLLAMA_MODEL}，history=${history.length}，prompt_route=${promptRoute.name}`
  );

  let result;

  for (let round = 0; round <= OLLAMA_MAX_TOOL_ROUNDS; round += 1) {
    result = await ollamaChatRequest(messages, think);
    const toolCalls = Array.isArray(result?.message?.tool_calls)
      ? result.message.tool_calls
      : [];

    if (!toolCalls.length) {
      break;
    }

    if (round >= OLLAMA_MAX_TOOL_ROUNDS) {
      console.warn(`Ollama 工具调用超过 ${OLLAMA_MAX_TOOL_ROUNDS} 轮，停止执行`);
      result = {
        ...result,
        message: {
          role: "assistant",
          content: "网页查询次数超过限制，请缩小查询范围后再试。"
        }
      };
      break;
    }

    console.log(
      `Ollama 请求调用工具：round=${round + 1}，count=${toolCalls.length}`
    );
    messages.push(result.message);

    for (const toolCall of toolCalls) {
      const toolResult = await executeModelTool(toolCall);
      messages.push({
        role: "tool",
        tool_name: toolResult.toolName,
        content: toolResult.content
      });
    }
  }

  conversationStore[conversationKey] = {
    ...entry,
    provider: "ollama",
    model: OLLAMA_MODEL,
    end_user_id: entry.end_user_id || getEndUserId(imessageEvent),
    created_at: entry.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  saveConversationStore(conversationStore);

  return result;
}

async function openAiCompatibleChatRequest(
  messages,
  {
    providerRuntime = DEFAULT_OPENAI_RUNTIME,
    hermesSessionKey = "",
    hermesSessionId = "",
    abortSignal = null
  } = {}
) {
  const controller = new AbortController();
  let didTimeOut = false;
  let returnedHermesSessionId = "";
  const externalAbortHandler = () => controller.abort();
  if (abortSignal) {
    if (abortSignal.aborted) controller.abort();
    else abortSignal.addEventListener("abort", externalAbortHandler, { once: true });
  }
  const timeout = setTimeout(
    () => {
      didTimeOut = true;
      controller.abort();
    },
    providerRuntime.timeoutMs
  );

  try {
    const requestBody = {
      model: providerRuntime.model,
      messages,
      temperature: providerRuntime.temperature,
      top_p: providerRuntime.topP,
      max_tokens: providerRuntime.maxTokens,
      stream: providerRuntime.hermesSessionContinuity
    };

    if (providerRuntime.toolsEnabled && WEB_SEARCH_ENABLED) {
      requestBody.tools = [WEB_SEARCH_TOOL];
    }

    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${providerRuntime.apiKey}`
    };

    if (providerRuntime.hermesSessionContinuity && hermesSessionKey) {
      headers["X-Hermes-Session-Key"] = hermesSessionKey;
    }

    if (providerRuntime.hermesSessionContinuity && hermesSessionId) {
      headers["X-Hermes-Session-Id"] = hermesSessionId;
    }

    const response = await fetch(providerRuntime.chatUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
    returnedHermesSessionId =
      response.headers.get("x-hermes-session-id")?.trim() || "";

    let result;
    if (!response.ok || !providerRuntime.hermesSessionContinuity) {
      const rawText = await response.text();
      result = parseResponseText(rawText);
    } else {
      result = await parseChatCompletionsSse(response);
    }

    if (!response.ok || result.error) {
      const requestError = new Error(
        `OpenAI-compatible 调用失败，HTTP ${response.status}: ${JSON.stringify(
          result
        )}`
      );
      requestError.status = response.status;
      requestError.responseBody = result;
      throw requestError;
    }

    return {
      result,
      hermesSessionId: returnedHermesSessionId
    };
  } catch (error) {
    if (controller.signal.aborted && abortSignal?.aborted && !didTimeOut) {
      const interrupted = new Error("Hermes 生成已被新 iMessage 打断");
      interrupted.name = "ModelRequestInterruptedError";
      interrupted.interrupted = true;
      interrupted.hermesSessionId = returnedHermesSessionId;
      interrupted.sessionAccepted = Boolean(returnedHermesSessionId);
      throw interrupted;
    }
    if (controller.signal.aborted || error.name === "AbortError") {
      throw new Error(
        `OpenAI-compatible 调用超时（${providerRuntime.timeoutMs} ms）`
      );
    }
    throw describeFetchError(error, {
      label: providerRuntime.label || providerRuntime.name,
      url: providerRuntime.chatUrl
    });
  } finally {
    clearTimeout(timeout);
    abortSignal?.removeEventListener("abort", externalAbortHandler);
  }
}

async function callOpenAiCompatible(
  imessageEvent,
  {
    abortSignal = null,
    providerRuntime = DEFAULT_OPENAI_RUNTIME,
    routeName = SELECTED_PROVIDER
  } = {}
) {
  const conversationKey = migrateLegacyConversation(imessageEvent);
  const entry = conversationStore[conversationKey] || {};
  const history = Array.isArray(entry.history) ? entry.history : [];
  const promptRoute = selectSystemPrompt(imessageEvent);
  const toolsEnabled = providerRuntime.toolsEnabled && WEB_SEARCH_ENABLED;
  const hermesSessions =
    entry.hermes_sessions && typeof entry.hermes_sessions === "object"
      ? entry.hermes_sessions
      : {};
  // A worker session only contains turns previously sent to that worker.
  // When routing switches, start a fresh Hermes session seeded from the
  // bridge's shared history so the new worker sees intervening turns too.
  const sameRouteAsPrevious = entry.model_route === routeName;
  const routeSession = sameRouteAsPrevious
    ? hermesSessions[routeName] || {}
    : {};
  const canUseLegacySession =
    routeName === SELECTED_PROVIDER &&
    (!entry.model_route || sameRouteAsPrevious);
  const hermesSessionKey = providerRuntime.hermesSessionContinuity
    ? String(
        routeSession.key ||
        (canUseLegacySession ? entry.hermes_session_key : "") ||
        getHermesSessionKey(imessageEvent, routeName, Boolean(entry.model_route && !sameRouteAsPrevious))
      )
    : "";
  let hermesSessionId = providerRuntime.hermesSessionContinuity
    ? String(
        routeSession.id ||
        (canUseLegacySession ? entry.hermes_session_id : "") ||
        ""
      ).trim()
    : "";
  let messages = buildChatMessages(
    imessageEvent,
    hermesSessionId ? [] : history,
    promptRoute.prompt,
    { toolsEnabled }
  );

  console.log(
    `正在调用模型路由：route=${routeName}，provider=${providerRuntime.name}，model=${providerRuntime.model}，history=${history.length}，history_source=${hermesSessionId ? "hermes" : "bridge"}，prompt_route=${promptRoute.name}`
  );

  let result;
  let sessionRecoveryAttempted = false;
  for (let round = 0; round <= providerRuntime.maxToolRounds; round += 1) {
    let response;

    try {
      response = await openAiCompatibleChatRequest(messages, {
        providerRuntime,
        hermesSessionKey,
        hermesSessionId,
        abortSignal
      });
    } catch (error) {
      if (error.interrupted) {
        if (error.hermesSessionId) {
          hermesSessionId = error.hermesSessionId;
          conversationStore[conversationKey] = {
            ...conversationStore[conversationKey],
            model_route: routeName,
            model_route_at: new Date().toISOString(),
            hermes_sessions: {
              ...hermesSessions,
              [routeName]: {
                key: hermesSessionKey,
                id: hermesSessionId
              }
            },
            updated_at: new Date().toISOString()
          };
          saveConversationStore(conversationStore);
        }
        throw error;
      }

      const canRecoverSession =
        providerRuntime.hermesSessionContinuity &&
        hermesSessionId &&
        !sessionRecoveryAttempted &&
        [400, 403, 404].includes(error.status);

      if (!canRecoverSession) {
        throw error;
      }

      console.warn(
        `Hermes 会话已失效（HTTP ${error.status}），正在用 Bridge 历史重建`
      );
      sessionRecoveryAttempted = true;
      hermesSessionId = "";
      messages = buildChatMessages(
        imessageEvent,
        history,
        promptRoute.prompt,
        { toolsEnabled }
      );
      response = await openAiCompatibleChatRequest(messages, {
        providerRuntime,
        hermesSessionKey,
        abortSignal
      });
    }

    result = response.result;
    if (response.hermesSessionId) {
      hermesSessionId = response.hermesSessionId;
    }
    const assistantMessage = result?.choices?.[0]?.message || {};
    const toolCalls = Array.isArray(assistantMessage.tool_calls)
      ? assistantMessage.tool_calls
      : [];

    if (!toolCalls.length) break;

    if (round >= providerRuntime.maxToolRounds) {
      console.warn(
        `OpenAI-compatible 工具调用超过 ${providerRuntime.maxToolRounds} 轮，停止执行`
      );
      result = {
        ...result,
        choices: [
          {
            ...(result?.choices?.[0] || {}),
            message: {
              role: "assistant",
              content: "网页查询次数超过限制，请缩小查询范围后再试。"
            }
          }
        ]
      };
      break;
    }

    messages.push({
      role: "assistant",
      content: assistantMessage.content || null,
      tool_calls: toolCalls
    });

    for (const toolCall of toolCalls) {
      const toolResult = await executeModelTool(toolCall);
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: toolResult.content
      });
    }
  }

  conversationStore[conversationKey] = {
    ...entry,
    provider: providerRuntime.name,
    model: providerRuntime.model,
    model_route: routeName,
    model_route_at: new Date().toISOString(),
    ...(providerRuntime.hermesSessionContinuity
      ? {
          hermes_sessions: {
            ...hermesSessions,
            [routeName]: {
              key: hermesSessionKey,
              id: hermesSessionId
            }
          }
        }
      : {}),
    end_user_id: entry.end_user_id || getEndUserId(imessageEvent),
    created_at: entry.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  saveConversationStore(conversationStore);

  return result;
}

function decideModelRoute(imessageEvent) {
  if (!MODEL_ROUTER.config.enabled) {
    return {
      route: SELECTED_PROVIDER,
      provider: SELECTED_PROVIDER,
      candidates: [SELECTED_PROVIDER],
      text: imessageEvent.text,
      reason: "routing-disabled"
    };
  }

  const entry = conversationStore[getConversationKey(imessageEvent)] || {};
  return MODEL_ROUTER.decide({
    text: imessageEvent.text,
    previousRoute: entry.model_route,
    previousRouteAt: entry.model_route_at
  });
}

async function callConfiguredModel(imessageEvent, options = {}) {
  const decision = options.routingDecision || decideModelRoute(imessageEvent);

  if (MODEL_ROUTER.config.enabled) {
    const errors = [];
    for (const routeName of decision.candidates) {
      if (options.abortSignal?.aborted) throw createSupersededError(true);
      const routeConfig = MODEL_ROUTER.config.routes[routeName];
      const providerRuntime = ROUTED_PROVIDER_RUNTIMES.get(routeConfig.provider);
      const routedEvent = {
        ...imessageEvent,
        text: decision.text,
        model_route: routeName
      };

      try {
        const result = await callOpenAiCompatible(routedEvent, {
          abortSignal: options.abortSignal,
          providerRuntime,
          routeName
        });
        return {
          result,
          route: routeName,
          provider: providerRuntime.name,
          reason: decision.reason,
          fallbackUsed: routeName !== decision.route
        };
      } catch (error) {
        if (error.interrupted) throw error;
        errors.push(`${routeName}: ${error.message}`);
        console.warn(`模型路由 ${routeName} 失败，尝试降级：${error.message}`);
      }
    }

    throw new Error(`所有模型路由均失败：${errors.join(" | ")}`);
  }

  if (AI_PROVIDER === "ollama") {
    return { result: await callOllama(imessageEvent), route: SELECTED_PROVIDER };
  }

  if (OPENAI_COMPAT_PROVIDER_ALIASES.has(AI_PROVIDER)) {
    return {
      result: await callOpenAiCompatible(imessageEvent, options),
      route: SELECTED_PROVIDER
    };
  }

  return { result: await callQianfan(imessageEvent), route: SELECTED_PROVIDER };
}

function recordConversationTurn(imessageEvent, answer) {
  const conversationKey = getConversationKey(imessageEvent);
  const entry = conversationStore[conversationKey] || {};
  const history = Array.isArray(entry.history) ? entry.history : [];

  history.push({
    query: buildAgentQuery(imessageEvent),
    answer
  });

  conversationStore[conversationKey] = {
    ...entry,
    end_user_id: entry.end_user_id || getEndUserId(imessageEvent),
    history: history.slice(-MAX_HISTORY_TURNS),
    updated_at: new Date().toISOString()
  };

  saveConversationStore(conversationStore);
}

function resetConversation(imessageEvent) {
  const conversationKey = getConversationKey(imessageEvent);
  const legacyKey = getLegacyConversationKey(imessageEvent);

  delete conversationStore[conversationKey];

  if (legacyKey) {
    delete conversationStore[legacyKey];
  }

  saveConversationStore(conversationStore);
  console.log(`已重置会话：${conversationKey}`);
}

function getModelAnswer(result) {
  const answer =
    result?.choices?.[0]?.message?.content ||
    result?.message?.content ||
    result?.result?.answer ||
    result?.result?.content ||
    result?.answer ||
    result?.data?.answer ||
    result?.content ||
    "";

  if (typeof answer === "string") {
    return answer.trim();
  }

  if (answer) {
    return JSON.stringify(answer);
  }

  return "";
}

function recordDebug(sender, event) {
  try {
    debugStore.record(sender, event);
  } catch (error) {
    console.warn(`写入调试数据库失败：${error.message}`);
  }
}

function getStoredHermesSessionId(message) {
  const entry = conversationStore[getConversationKey(message)] || {};
  const routeName = String(entry.model_route || "").trim();
  const routedSession = routeName && entry.hermes_sessions?.[routeName];
  if (routedSession?.id) {
    return String(routedSession.id).trim();
  }
  return String(entry.hermes_session_id || "").trim();
}

async function sendIMessage(message, text, debug = {}) {
  console.log("========== imsg RPC 发送请求 ==========");
  logPayload({
    chat_id: message.chat_id || null,
    chat_guid: message.chat_guid,
    text
  });
  const replyToGuid = String(
    message.reply_to_message_id || message.message_id || ""
  ).trim();
  const shouldUseNativeGroupReply =
    NATIVE_GROUP_REPLY_ENABLED &&
    message.is_group_chat &&
    !message.is_from_me &&
    Boolean(replyToGuid);
  let result;
  sentBridgeTexts.remember(message.chat_guid, text);

  if (shouldUseNativeGroupReply) {
    try {
      result = await imsgClient.sendThreadedReply(message, text, replyToGuid);
      console.log(`已使用原生引用回复：reply_to=${replyToGuid}`);
    } catch (error) {
      if (!NATIVE_GROUP_REPLY_FALLBACK) throw error;
      console.warn(`原生引用回复不可用，改用普通群消息：${error.message}`);
      result = await imsgClient.sendMessage(message, text);
    }
  } else {
    result = await imsgClient.sendMessage(message, text);
  }
  for (const id of [result?.guid, result?.message_id, result?.id]) {
    if (id !== undefined && id !== null && String(id).trim()) {
      rememberMessageId(sentBridgeMessageIds, String(id).trim());
    }
  }
  recordDebug(message.sender, {
    eventType: debug.eventType || "message",
    direction: "outgoing",
    messageId: result?.guid || result?.message_id || result?.id,
    chatGuid: message.chat_guid,
    text,
    promptRoute: debug.promptRoute,
    hermesSessionId: getStoredHermesSessionId(message),
    status: debug.status,
    metadata: {
      ...debug.metadata,
      native_group_reply: shouldUseNativeGroupReply,
      reply_to_message_id: shouldUseNativeGroupReply ? replyToGuid : null
    }
  });
  return result;
}

async function forwardGroupMessage(message) {
  const routes = FORWARDING_ROUTER.match(message);
  if (!routes.length) return;

  for (const route of routes) {
    const text = renderForwardedMessage(message, route);
    for (const targetChatGuid of route.targetChatGuids) {
      const target = {
        chat_guid: targetChatGuid,
        sender: message.sender,
        is_group_chat: true,
        is_from_me: true
      };

      try {
        await sendIMessage(target, text, {
          eventType: "forward",
          status: "completed",
          metadata: {
            forwarding_route: route.name,
            source_chat_guid: message.chat_guid,
            source_message_id: message.message_id,
            target_chat_guid: targetChatGuid
          }
        });
        console.log(`群聊消息已转发：${route.name} → ${targetChatGuid}`);
      } catch (error) {
        recordDebug(message.sender, {
          eventType: "forward_error",
          direction: "internal",
          messageId: message.message_id,
          chatGuid: message.chat_guid,
          text: message.text,
          status: "failed",
          metadata: {
            forwarding_route: route.name,
            target_chat_guid: targetChatGuid,
            message: error.message
          }
        });
        console.error(`群聊转发失败：${route.name} → ${targetChatGuid}：${error.message}`);
      }
    }
  }
}

function createSupersededError(sessionAccepted = true) {
  const error = new Error("Hermes 生成已被新 iMessage 打断");
  error.name = "ModelRequestInterruptedError";
  error.interrupted = true;
  error.sessionAccepted = sessionAccepted;
  return error;
}

async function handleNewMessage(message, { abortSignal = null } = {}) {
  console.log("\n========== 处理消息批次 ==========");
  logPayload(message);
  const promptRoute = selectSystemPrompt(message);
  const routingDecision = decideModelRoute(message);
  const routedMessage = {
    ...message,
    text: routingDecision.text
  };

  try {
    recordDebug(message.sender, {
      eventType: "model_request",
      direction: "internal",
      chatGuid: message.chat_guid,
      text: message.text,
      triggerKeyword: message.trigger_keyword,
      promptRoute: promptRoute.name,
      hermesSessionId: getStoredHermesSessionId(message),
      status: "started",
      metadata: {
        batched_message_count: message.batched_message_count || 1,
        model_route: routingDecision.route,
        model_route_reason: routingDecision.reason
      }
    });
    console.log(
      `正在调用模型路由：${routingDecision.route}（${routingDecision.reason}）...`
    );
    const routedResult = await callConfiguredModel(routedMessage, {
      abortSignal,
      routingDecision
    });
    const modelResult = routedResult.result;

    if (abortSignal?.aborted) {
      throw createSupersededError(true);
    }

    const rawAnswer = getModelAnswer(modelResult);
    // Cleanup would strip the fences and collapse code indentation, so when
    // splitting it runs on the text parts only.
    const answer = IMESSAGE_PLAIN_TEXT && !SPLIT_CODE_BLOCKS
      ? formatForIMessage(rawAnswer)
      : rawAnswer;

    // 取不到回答时总是输出原始返回，方便排查。
    if (VERBOSE_LOGS || !answer) {
      console.log(
        `========== ${routedResult.route || AI_PROVIDER} 原始返回 ==========`
      );
      console.log(JSON.stringify(modelResult, null, 2));
    } else {
      console.log(
        `${routedResult.route || AI_PROVIDER} 返回回答：${answer.length} 字`
      );
    }

    if (!answer) {
      console.log(
        `${routedResult.route || AI_PROVIDER} 未找到可发送的文本字段，请查看原始返回。`
      );
      recordDebug(message.sender, {
        eventType: "model_response",
        direction: "internal",
        chatGuid: message.chat_guid,
        promptRoute: promptRoute.name,
        hermesSessionId: getStoredHermesSessionId(message),
        status: "empty"
      });
      return;
    }

    if (abortSignal?.aborted) {
      throw createSupersededError(true);
    }

    console.log("========== 解析出的回答 ==========");
    console.log(answer);

    recordConversationTurn(routedMessage, answer);
    recordDebug(message.sender, {
      eventType: "model_response",
      direction: "internal",
      chatGuid: message.chat_guid,
      text: answer,
      promptRoute: promptRoute.name,
      hermesSessionId: getStoredHermesSessionId(message),
      status: "completed",
      metadata: {
        model_route: routedResult.route,
        model_provider: routedResult.provider,
        model_route_reason: routedResult.reason,
        fallback_used: Boolean(routedResult.fallbackUsed)
      }
    });
    if (!AUTO_REPLY) {
      console.log("AUTO_REPLY=false：仅打印模型回答，不发送 iMessage");
      return;
    }

    const replies = buildReplyMessages(answer, {
      prefix: REPLY_PREFIX,
      splitCode: SPLIT_CODE_BLOCKS,
      formatText: IMESSAGE_PLAIN_TEXT && SPLIT_CODE_BLOCKS ? formatForIMessage : undefined
    });

    console.log("正在通过 imsg RPC 发送 iMessage 回复...");
    // One at a time: the explanation must arrive before its code.
    for (const [index, reply] of replies.entries()) {
      const sendResult = await sendIMessage(message, reply.text, {
        eventType: "answer",
        promptRoute: promptRoute.name,
        status: "completed",
        metadata: { part: index + 1, parts: replies.length, part_type: reply.type }
      });

      console.log("========== iMessage 已发送 ==========");
      logPayload(sendResult);
    }
  } catch (error) {
    recordDebug(message.sender, {
      eventType: error.interrupted ? "model_interrupted" : "error",
      direction: "internal",
      chatGuid: message.chat_guid,
      promptRoute: promptRoute.name,
      hermesSessionId: error.hermesSessionId || getStoredHermesSessionId(message),
      status: error.interrupted ? "interrupted" : "failed",
      metadata: { message: error.message }
    });
    if (error.interrupted) {
      throw error;
    }
    console.error("处理消息失败：", error.message);
  }
}

function getDirectChatIdentifier(message) {
  const chatGuid = String(message?.chat_guid || "").trim().toLowerCase();
  const separatorIndex = chatGuid.indexOf(";-;");
  return separatorIndex >= 0 ? chatGuid.slice(separatorIndex + 3) : "";
}

function isMessageInScope(message) {
  if (message.is_group_chat) {
    return GROUP_SCOPE.includes(message.chat_guid);
  }

  if (!ENABLE_DIRECT_MESSAGES) return false;
  if (!ALLOWED_DIRECT_USERS.length) return true;

  const sender = String(message.sender || "").trim().toLowerCase();
  const directIdentifier = getDirectChatIdentifier(message);
  return (
    ALLOWED_DIRECT_USERS.includes(sender) ||
    (directIdentifier && ALLOWED_DIRECT_USERS.includes(directIdentifier))
  );
}

function getConversationState(conversationKey) {
  if (!conversationStates.has(conversationKey)) {
    conversationStates.set(conversationKey, {
      pending: [],
      needsReply: false,
      timer: null,
      active: null,
      version: 0
    });
  }
  return conversationStates.get(conversationKey);
}

function scheduleConversationDrain(conversationKey, state) {
  if (!state.needsReply || state.active) return;
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = null;
    drainConversation(conversationKey).catch((error) => {
      console.error(`合并消息处理失败：${error.message}`);
    });
  }, MESSAGE_MERGE_WINDOW_MS);
}

async function drainConversation(conversationKey) {
  const state = conversationStates.get(conversationKey);
  if (!state || state.active || !state.needsReply) return;

  const batch = state.pending.splice(0);
  const mergedMessage = mergeConversationMessages(batch);
  if (!mergedMessage) return;

  state.needsReply = false;
  const controller = new AbortController();
  const runVersion = state.version;
  const run = { controller, batch, runVersion };
  state.active = run;

  console.log(`准备处理 ${batch.length} 条合并消息`);
  try {
    await handleNewMessage(mergedMessage, { abortSignal: controller.signal });
  } catch (error) {
    if (!error.interrupted) throw error;

    console.log("已中断旧回答，将等待新消息合并后重新生成");
    if (state.version === runVersion) {
      if (!error.sessionAccepted) {
        state.pending.unshift(...batch);
      }
      state.needsReply = true;
    }
  } finally {
    if (state.active === run) state.active = null;

    if (state.needsReply) {
      scheduleConversationDrain(conversationKey, state);
    } else if (!state.pending.length && !state.timer) {
      conversationStates.delete(conversationKey);
    }
  }
}

function cancelConversationWork(conversationKey) {
  const state = conversationStates.get(conversationKey);
  if (!state) return;
  state.version += 1;
  state.needsReply = false;
  state.pending.length = 0;
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  state.active?.controller.abort();
  if (!state.active) conversationStates.delete(conversationKey);
}

async function enqueueMessage(payload) {
  const message = normalizeMessage(payload);
  console.log("\n========== 收到新 iMessage ==========");
  logPayload(message);

  if (!message.text.trim()) {
    console.log("跳过：不是文本消息");
    return;
  }
  if (!message.chat_guid) {
    console.log("跳过：未识别到 chat_guid");
    return;
  }
  if (message.message_id && processedMessageIds.has(message.message_id)) {
    console.log("跳过：重复消息");
    return;
  }
  if (message.message_id) rememberMessageId(processedMessageIds, message.message_id);

  if (
    isBridgeGeneratedMessage(
      message,
      [REPLY_PREFIX, "[转发自 "],
      sentBridgeMessageIds
    ) ||
    sentBridgeTexts.has(message.chat_guid, message.text)
  ) {
    console.log("跳过：Bridge 自己发出的 AI 回复");
    return;
  }

  await forwardGroupMessage(message);

  if (!isMessageInScope(message)) {
    console.log("跳过 AI 处理：消息不在已配置的群聊或单聊范围内");
    return;
  }

  const conversationKey = getConversationKey(message);
  if (message.text.trim().toLowerCase() === RESET_COMMAND) {
    recordDebug(message.sender, {
      eventType: "reset",
      direction: message.is_from_me ? "outgoing_manual" : "incoming",
      messageId: message.message_id,
      chatGuid: message.chat_guid,
      text: message.text,
      status: "completed"
    });
    cancelConversationWork(conversationKey);
    resetConversation(message);
    if (!message.is_from_me && AUTO_REPLY) {
      await sendIMessage(
        message,
        `${REPLY_PREFIX}\n会话上下文已重置，下一条消息会开始新对话。`
      );
    }
    return;
  }

  if (message.is_from_me && !INCLUDE_OWN_MESSAGES) {
    console.log("跳过：我方手动消息纳入功能已关闭");
    return;
  }

  const triggerSettings = TRIGGER_ROUTER.resolve(message);
  const triggerKeyword = message.is_from_me
    ? ""
    : findTriggerKeyword(message.text, triggerSettings.keywords, {
        caseSensitive: triggerSettings.caseSensitive
      });
  const shouldReply =
    !message.is_from_me &&
    (!triggerSettings.enabled || Boolean(triggerKeyword));
  let modelMessage = {
    ...message,
    trigger_keyword: triggerKeyword,
    trigger_route: triggerSettings.name
  };

  if (shouldReply && triggerSettings.stripKeyword && triggerKeyword) {
    const stripped = stripTriggerKeywords(message.text, triggerSettings.keywords, {
      caseSensitive: triggerSettings.caseSensitive
    });
    modelMessage.text = stripped || "请根据当前对话作出回应。";
  }

  recordDebug(message.sender, {
    eventType: "message",
    direction: message.is_from_me ? "outgoing_manual" : "incoming",
    messageId: message.message_id,
    chatGuid: message.chat_guid,
    text: message.text,
    triggerKeyword,
    status: shouldReply
      ? "triggered"
      : message.is_from_me
        ? "context"
        : "no_trigger",
    metadata: {
      is_group_chat: message.is_group_chat,
      sent_at: message.sent_at,
      trigger_route: triggerSettings.name
    }
  });

  const state = getConversationState(conversationKey);
  state.pending.push(modelMessage);
  if (state.pending.length > 50) state.pending.splice(0, state.pending.length - 50);

  if (shouldReply) state.needsReply = true;

  if (
    state.active &&
    INTERRUPT_ON_NEW_MESSAGE &&
    (shouldReply || message.is_from_me)
  ) {
    state.needsReply = true;
    console.log("新消息到达，正在中断当前 Hermes 生成");
    state.active.controller.abort();
    return;
  }

  if (message.is_from_me) {
    console.log("已记录我方手动消息，将在对方下次来信时一并告诉 Hermes");
  } else if (!shouldReply) {
    console.log(
      `已记录为上下文但不回复：触发规则=${triggerSettings.name}，关键词=${triggerSettings.keywords.join("、")}`
    );
  }
  scheduleConversationDrain(conversationKey, state);
}

const imsgClient = new ImsgRpcClient({
  command: IMSG_COMMAND,
  requestTimeoutMs: IMSG_RPC_TIMEOUT_MS,
  debounceMs: IMSG_WATCH_DEBOUNCE_MS,
  bufferLimit: IMSG_WATCH_BUFFER_LIMIT
});
let imsgReconnectTimer = null;
let isShuttingDown = false;

function scheduleImsgReconnect() {
  if (isShuttingDown || imsgReconnectTimer) return;
  console.log(`将在 ${IMSG_RECONNECT_DELAY_MS} ms 后重连 imsg RPC`);
  imsgReconnectTimer = setTimeout(() => {
    imsgReconnectTimer = null;
    connectImsg().catch((error) => {
      console.error(`imsg RPC 重连失败：${error.message}`);
    });
  }, IMSG_RECONNECT_DELAY_MS);
}

async function connectImsg() {
  console.log("正在启动 imsg RPC...");
  try {
    const status = await imsgClient.start();
    console.log(
      `imsg RPC 已连接：version=${status.version || "unknown"}，database=${
        status.database?.path || "unknown"
      }`
    );
  } catch (error) {
    console.error(
      `imsg RPC 启动失败：${error.message}。${fullDiskAccessHint()}。`
    );
    await imsgClient.stop();
    scheduleImsgReconnect();
  }
}

imsgClient.on("message", (message) => {
  enqueueMessage(message).catch((error) => {
    console.error("处理 imsg message 出错：", error.message);
  });
});

imsgClient.on("diagnostic", (message) => {
  console.warn(`[imsg] ${message}`);
});

imsgClient.on("protocol-error", (error) => {
  console.error(`imsg RPC 协议错误：${error.message}`);
});

imsgClient.on("process-error", (error) => {
  console.error(`imsg RPC 进程错误：${error.message}`);
});

imsgClient.on("exit", ({ code, signal }) => {
  console.warn(
    `imsg RPC 已断开：code=${code ?? "null"}，signal=${signal || "none"}`
  );
  scheduleImsgReconnect();
});

imsgClient.on("overflow", (details) => {
  const cursor = details.resume_after_rowid;
  console.warn(`imsg 监听缓冲区溢出，准备从 ROWID ${cursor} 恢复`);
  imsgClient.subscribe(cursor).catch((error) => {
    console.error(`imsg 监听恢复失败：${error.message}`);
    imsgClient.stop().finally(scheduleImsgReconnect);
  });
});

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`收到 ${signal}，正在关闭 imsg RPC...`);
  if (imsgReconnectTimer) clearTimeout(imsgReconnectTimer);
  await imsgClient.stop();
  await closeBrowser();
  debugStore.close();
}

process.on("SIGINT", () => {
  shutdown("SIGINT").finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
  shutdown("SIGTERM").finally(() => process.exit(0));
});

if (CHECK_CONFIG_ONLY) {
  console.log(
    `配置检查通过：app=${runtimeConfig.appPath}，provider=${runtimeConfig.providerPath}`
  );
} else {
  connectImsg().catch((error) => {
    console.error(`连接 imsg RPC 失败：${error.message}`);
    scheduleImsgReconnect();
  });
}
