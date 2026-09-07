const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const dotenv = require("dotenv");
const { searchWeb } = require("./local-web-search");
const { formatForIMessage } = require("./imessage-format");
const { ImsgRpcClient } = require("./imsg-rpc");
const { loadRuntimeConfig } = require("./config-loader");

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
const PROMPTS_CONFIG = APP_CONFIG.prompts || {};
const WEB_SEARCH_CONFIG = APP_CONFIG.web_search || {};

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
const TARGET_CHAT_GUID = String(MESSAGE_CONFIG.target_chat_guid || "");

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
const DEFAULT_SYSTEM_PROMPT =
  String(MODEL_CONFIG.system_prompt || "").trim() ||
  "你是通过 iMessage 与用户交流的本地 AI 助手。请结合给出的历史对话，直接、自然地回答当前消息。不要复述消息元数据，不要展示思考过程，只输出适合直接发送给用户的最终回复。";
const MODEL_TIMEZONE = String(MODEL_CONFIG.timezone || "Asia/Shanghai");
const PROMPT_ROUTES_PATH = path.resolve(
  __dirname,
  PROMPTS_CONFIG.routes_path || "prompt-routes.json"
);

const AUTO_REPLY = configBoolean(MESSAGE_CONFIG.auto_reply, false);
const REPLY_PREFIX = String(MESSAGE_CONFIG.reply_prefix || "[AI助手]");
const MAX_HISTORY_TURNS = configNumber(
  HISTORY_CONFIG.max_turns,
  12,
  1,
  1000
);
const CONVERSATION_TTL_MS = 6.5 * 24 * 60 * 60 * 1000;
const RESET_COMMAND = "/reset";

const OPENAI_COMPAT_PROVIDER_ALIASES = new Set(["openai-compatible"]);
const API_KEY_REQUIRED_PROFILES = new Set(["hermes", "nvidia", "openai"]);

if (
  AI_PROVIDER === "qianfan" &&
  (!QIANFAN_APP_ID || !QIANFAN_API_KEY)
) {
  throw new Error(`请在 ${runtimeConfig.providerPath} 配置 app_id 和 api_key`);
}

if (
  OPENAI_COMPAT_PROVIDER_ALIASES.has(AI_PROVIDER) &&
  (!OPENAI_COMPAT_MODEL ||
    (API_KEY_REQUIRED_PROFILES.has(SELECTED_PROVIDER) &&
      !OPENAI_COMPAT_API_KEY))
) {
  throw new Error(
    `请在 ${runtimeConfig.providerPath} 配置 ${
      API_KEY_REQUIRED_PROFILES.has(SELECTED_PROVIDER)
        ? "api_key 和 model"
        : "model"
    }`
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
  console.log(`目标群：${TARGET_CHAT_GUID || "未限制"}`);
  console.log(`单聊功能：${ENABLE_DIRECT_MESSAGES ? "开启" : "关闭"}`);
  console.log(
    `单聊白名单：${
      ALLOWED_DIRECT_USERS.length ? ALLOWED_DIRECT_USERS.join(", ") : "未限制"
    }`
  );
}
console.log(`自动回复：${AUTO_REPLY ? "开启" : "关闭"}`);
console.log(`iMessage 纯文本整理：${IMESSAGE_PLAIN_TEXT ? "开启" : "关闭"}`);
console.log(`本地历史保留：最近 ${MAX_HISTORY_TURNS} 轮`);
console.log(`模型配置：${SELECTED_PROVIDER}（${PROVIDER_LABEL}）`);
console.log(`模型后端类型：${AI_PROVIDER}`);
if (AI_PROVIDER === "ollama") {
  console.log(`Ollama 模型：${OLLAMA_MODEL}`);
  console.log(`Ollama 地址：${OLLAMA_URL}`);
  console.log(`本地浏览器搜索：${WEB_SEARCH_ENABLED ? "开启" : "关闭"}`);
}
if (OPENAI_COMPAT_PROVIDER_ALIASES.has(AI_PROVIDER)) {
  console.log(`兼容 API 模型：${OPENAI_COMPAT_MODEL}`);
  console.log(`兼容 API 地址：${OPENAI_COMPAT_BASE_URL}`);
  console.log(
    `兼容 API 本地浏览器搜索：${
      OPENAI_COMPAT_TOOLS_ENABLED && WEB_SEARCH_ENABLED ? "开启" : "关闭"
    }`
  );
}
console.log(`模型时区：${MODEL_TIMEZONE}`);
console.log("iMessage 发送方式：imsg RPC / Messages.app AppleScript");

const processedMessageIds = new Set();
const conversationQueues = new Map();
const conversationStorePath = path.resolve(__dirname, "conversations.json");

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

function resolveRoutePrompt(route) {
  if (typeof route.system_prompt === "string" && route.system_prompt.trim()) {
    return route.system_prompt.trim();
  }

  if (typeof route.prompt_file === "string" && route.prompt_file.trim()) {
    return readPromptFile(route.prompt_file.trim());
  }

  return "";
}

function loadPromptRoutes() {
  if (!fs.existsSync(PROMPT_ROUTES_PATH)) {
    console.log("提示词分流：未配置，使用全局默认提示词");
    return {
      defaultPrompt: DEFAULT_SYSTEM_PROMPT,
      routes: []
    };
  }

  try {
    const config = JSON.parse(fs.readFileSync(PROMPT_ROUTES_PATH, "utf8"));
    let defaultPrompt = DEFAULT_SYSTEM_PROMPT;

    if (
      typeof config.default_prompt_file === "string" &&
      config.default_prompt_file.trim()
    ) {
      defaultPrompt = readPromptFile(config.default_prompt_file.trim());
    } else if (
      typeof config.default_system_prompt === "string" &&
      config.default_system_prompt.trim()
    ) {
      defaultPrompt = config.default_system_prompt.trim();
    }

    const routes = [];

    for (const [index, route] of (config.routes || []).entries()) {
      const name = String(route?.name || `route-${index + 1}`).trim();
      const senders = Array.isArray(route?.senders)
        ? route.senders.map((value) => String(value).trim().toLowerCase())
        : [];
      const chatGuids = Array.isArray(route?.chat_guids)
        ? route.chat_guids.map((value) => String(value).trim().toLowerCase())
        : [];
      const hasGroupCondition = typeof route?.is_group_chat === "boolean";
      const hasMatchCondition =
        senders.length > 0 || chatGuids.length > 0 || hasGroupCondition;

      if (!hasMatchCondition) {
        console.warn(`跳过提示词规则 ${name}：没有匹配条件`);
        continue;
      }

      const prompt = resolveRoutePrompt(route);

      if (!prompt) {
        console.warn(`跳过提示词规则 ${name}：没有有效提示词`);
        continue;
      }

      routes.push({
        name,
        senders,
        chatGuids,
        isGroupChat: route.is_group_chat,
        hasGroupCondition,
        prompt
      });
    }

    console.log(`提示词分流：已加载 ${routes.length} 条规则`);
    return { defaultPrompt, routes };
  } catch (error) {
    console.warn(`读取提示词分流配置失败：${error.message}`);
    return {
      defaultPrompt: DEFAULT_SYSTEM_PROMPT,
      routes: []
    };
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
  const sender = String(message?.sender || "").trim().toLowerCase();
  const chatGuid = String(message?.chat_guid || "").trim().toLowerCase();
  const isGroupChat = Boolean(message?.is_group_chat);

  for (const route of promptRouteConfig.routes) {
    if (route.senders.length && !route.senders.includes(sender)) {
      continue;
    }

    if (route.chatGuids.length && !route.chatGuids.includes(chatGuid)) {
      continue;
    }

    if (
      route.hasGroupCondition &&
      route.isGroupChat !== isGroupChat
    ) {
      continue;
    }

    return {
      name: route.name,
      prompt: route.prompt
    };
  }

  return {
    name: "default",
    prompt: promptRouteConfig.defaultPrompt
  };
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

    throw error;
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

async function openAiCompatibleChatRequest(messages) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    OPENAI_COMPAT_TIMEOUT_MS
  );

  try {
    const requestBody = {
      model: OPENAI_COMPAT_MODEL,
      messages,
      temperature: OPENAI_COMPAT_TEMPERATURE,
      top_p: OPENAI_COMPAT_TOP_P,
      max_tokens: OPENAI_COMPAT_MAX_TOKENS,
      stream: false
    };

    if (OPENAI_COMPAT_TOOLS_ENABLED && WEB_SEARCH_ENABLED) {
      requestBody.tools = [WEB_SEARCH_TOOL];
    }

    const headers = { "Content-Type": "application/json" };
    if (OPENAI_COMPAT_API_KEY) {
      headers.Authorization = `Bearer ${OPENAI_COMPAT_API_KEY}`;
    }

    const response = await fetch(OPENAI_COMPAT_CHAT_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
    const rawText = await response.text();
    const result = parseResponseText(rawText);

    if (!response.ok || result.error) {
      throw new Error(
        `OpenAI-compatible 调用失败，HTTP ${response.status}: ${JSON.stringify(
          result
        )}`
      );
    }

    return result;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(
        `OpenAI-compatible 调用超时（${OPENAI_COMPAT_TIMEOUT_MS} ms）`
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function callOpenAiCompatible(imessageEvent) {
  const conversationKey = migrateLegacyConversation(imessageEvent);
  const entry = conversationStore[conversationKey] || {};
  const history = Array.isArray(entry.history) ? entry.history : [];
  const promptRoute = selectSystemPrompt(imessageEvent);
  const toolsEnabled = OPENAI_COMPAT_TOOLS_ENABLED && WEB_SEARCH_ENABLED;
  const messages = buildChatMessages(
    imessageEvent,
    history,
    promptRoute.prompt,
    { toolsEnabled }
  );

  console.log(
    `正在调用 OpenAI-compatible API：model=${OPENAI_COMPAT_MODEL}，history=${history.length}，prompt_route=${promptRoute.name}`
  );

  let result;
  for (let round = 0; round <= OPENAI_COMPAT_MAX_TOOL_ROUNDS; round += 1) {
    result = await openAiCompatibleChatRequest(messages);
    const assistantMessage = result?.choices?.[0]?.message || {};
    const toolCalls = Array.isArray(assistantMessage.tool_calls)
      ? assistantMessage.tool_calls
      : [];

    if (!toolCalls.length) break;

    if (round >= OPENAI_COMPAT_MAX_TOOL_ROUNDS) {
      console.warn(
        `OpenAI-compatible 工具调用超过 ${OPENAI_COMPAT_MAX_TOOL_ROUNDS} 轮，停止执行`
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
    provider: "openai-compatible",
    model: OPENAI_COMPAT_MODEL,
    end_user_id: entry.end_user_id || getEndUserId(imessageEvent),
    created_at: entry.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  saveConversationStore(conversationStore);

  return result;
}

async function callConfiguredModel(imessageEvent) {
  if (AI_PROVIDER === "ollama") {
    return callOllama(imessageEvent);
  }

  if (OPENAI_COMPAT_PROVIDER_ALIASES.has(AI_PROVIDER)) {
    return callOpenAiCompatible(imessageEvent);
  }

  return callQianfan(imessageEvent);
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

async function sendIMessage(message, text) {
  console.log("========== imsg RPC 发送请求 ==========");
  console.log(
    JSON.stringify(
      {
        chat_id: message.chat_id || null,
        chat_guid: message.chat_guid,
        text
      },
      null,
      2
    )
  );
  return imsgClient.sendMessage(message, text);
}

async function handleNewMessage(message) {
  console.log("\n========== 收到新消息 ==========");
  console.log(JSON.stringify(message, null, 2));

  if (!message.text.trim()) {
    console.log("跳过：不是文本消息");
    return;
  }

  if (message.is_from_me) {
    console.log("跳过：自己发送的消息，避免 AI 回复自身形成循环");
    return;
  }

  if (!message.chat_guid) {
    console.log("跳过：未识别到 chat_guid");
    return;
  }

  if (message.is_group_chat) {
    if (TARGET_CHAT_GUID && message.chat_guid !== TARGET_CHAT_GUID) {
      console.log(`跳过：不是目标群，当前群：${message.chat_guid}`);
      return;
    }
  } else if (!isAllowedDirectUser(message.sender)) {
    console.log(`跳过：单聊用户不在白名单或单聊功能未开启：${message.sender}`);
    return;
  }

  if (message.message_id && processedMessageIds.has(message.message_id)) {
    console.log("跳过：重复消息");
    return;
  }

  if (message.message_id) {
    processedMessageIds.add(message.message_id);
  }

  try {
    if (message.text.trim().toLowerCase() === RESET_COMMAND) {
      resetConversation(message);

      if (AUTO_REPLY) {
        await sendIMessage(
          message,
          `${REPLY_PREFIX}\n会话上下文已重置，下一条消息会开始新对话。`
        );
      } else {
        console.log("AUTO_REPLY=false：会话已重置，但不发送确认消息");
      }

      return;
    }

    console.log(`正在调用模型后端：${AI_PROVIDER}...`);
    const modelResult = await callConfiguredModel(message);

    console.log(`========== ${AI_PROVIDER} 原始返回 ==========`);
    console.log(JSON.stringify(modelResult, null, 2));

    const rawAnswer = getModelAnswer(modelResult);
    const answer = IMESSAGE_PLAIN_TEXT
      ? formatForIMessage(rawAnswer)
      : rawAnswer;

    if (!answer) {
      console.log(`${AI_PROVIDER} 未找到可发送的文本字段，请查看原始返回。`);
      return;
    }

    console.log("========== 解析出的回答 ==========");
    console.log(answer);

    recordConversationTurn(message, answer);

    if (!AUTO_REPLY) {
      console.log("AUTO_REPLY=false：仅打印模型回答，不发送 iMessage");
      return;
    }

    const reply = `${REPLY_PREFIX}\n${answer}`;

    console.log("正在通过 imsg RPC 发送 iMessage 回复...");
    const sendResult = await sendIMessage(message, reply);

    console.log("========== iMessage 已发送 ==========");
    console.log(JSON.stringify(sendResult, null, 2));
  } catch (error) {
    console.error("处理消息失败：", error.message);
  }
}

/*
  同一联系人或群聊的消息必须串行处理，避免快速连发导致请求乱序，
  也避免首次消息并发创建多个 conversation_id。
*/
function enqueueMessage(payload) {
  const message = normalizeMessage(payload);
  const queueKey = getConversationKey(message);
  const previous = conversationQueues.get(queueKey) || Promise.resolve();
  const current = previous
    .catch((error) => {
      console.error(`上一条消息处理失败，继续队列：${error.message}`);
    })
    .then(() => handleNewMessage(message));

  conversationQueues.set(queueKey, current);

  const cleanup = () => {
    if (conversationQueues.get(queueKey) === current) {
      conversationQueues.delete(queueKey);
    }
  };

  current.then(cleanup, cleanup);
  return current;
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
      `imsg RPC 启动失败：${error.message}。请确认已安装 imsg，并授予当前终端完全磁盘访问权限。`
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
