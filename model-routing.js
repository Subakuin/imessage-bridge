const DEFAULT_ROUTE_CONFIG = {
  enabled: false,
  default_route: "local",
  sticky_minutes: 90,
  routes: {
    local: {
      provider: "hermes-ollama",
      fallbacks: ["nvidia", "openai"]
    },
    nvidia: {
      provider: "hermes-nvidia",
      fallbacks: ["openai"]
    },
    openai: {
      provider: "hermes",
      fallbacks: []
    }
  },
  prefixes: {
    local: ["/local", "/本地"],
    nvidia: ["/nvidia", "/nv"],
    openai: ["/openai", "/技术"]
  }
};

const TECHNICAL_PATTERN = new RegExp(
  [
    "```|`[^`]+`",
    "\\b(?:api|sdk|cli|cpu|gpu|npu|llm|mcp|http|https|json|yaml|xml|sql|regex|docker|kubernetes|git|github|linux|macos|windows|ios|android|tcp|udp|dns|oauth|jwt|ssh|ssl|tls|database|server|frontend|backend|algorithm|framework|library|dependency|exception|stack trace|debug|bug|compile|runtime|function|class|variable|typescript|javascript|python|java|rust|golang|swift|kotlin|react|vue|node\\.?js)\\b",
    "(?:代码|编程|程序|脚本|函数|变量|类|接口|算法|数据结构|数据库|服务器|前端|后端|网络协议|操作系统|编译|运行时|依赖|报错|异常|日志|调试|修复|重构|架构|源码|正则|命令行|终端|技术原理|技术科普|模型原理|大模型|机器学习|深度学习|神经网络|芯片|处理器|显卡|内存|进程|线程|并发|容器|部署|配置文件)",
    "(?:怎么实现|如何实现|为什么报错|帮我改|帮我写|分析.*代码|解释.*原理)",
    "(?:^|[\\s/])(?:npm|pnpm|yarn|pip|uv|python3?|node|git|docker|kubectl|curl|ssh|rg|grep|sed|awk)\\s+",
    "(?:\\.[a-zA-Z0-9]{1,8})(?:\\s|$)",
    "(?:Error|Exception|Traceback|SyntaxError|TypeError|ReferenceError|HTTP\\s*[45]\\d\\d)"
  ].join("|"),
  "i"
);

const GENERAL_COMPLEX_PATTERN = new RegExp(
  [
    "(?:深入|详细|全面|系统地|多角度|权衡|利弊|比较|对比|分析|推理|规划|方案|策略|建议|总结|改写|润色|翻译|创作|写一篇|长文|报告)",
    "\\b(?:analyze|compare|evaluate|strategy|plan|recommend|summarize|rewrite|translate|essay|report)\\b"
  ].join("|"),
  "i"
);

const FOLLOW_UP_PATTERN = /^(?:为什么|怎么说|然后呢|继续|展开|详细点|举例|还有呢|那这个呢|可以吗|真的吗|对吗|是吗|what about|why|how so|continue|more|example)[？?。.！!\s]*$/i;

function asStringList(value, fallback = []) {
  if (!Array.isArray(value)) return [...fallback];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function normalizeConfig(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('model.routing 必须是配置对象');
  const routes = {};
  const configuredRoutes = input.routes || {};

  for (const [name, defaults] of Object.entries(DEFAULT_ROUTE_CONFIG.routes)) {
    const configured = configuredRoutes[name] || {};
    routes[name] = {
      provider: String(configured.provider || defaults.provider).trim(),
      fallbacks: asStringList(configured.fallbacks, defaults.fallbacks)
    };
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(routes[name].provider)) throw new Error(`模型分流 ${name} 的配置方案名称无效`);
  }

  const prefixes = {};
  for (const [name, defaults] of Object.entries(DEFAULT_ROUTE_CONFIG.prefixes)) {
    prefixes[name] = asStringList(input.prefixes?.[name], defaults);
  }

  return {
    enabled: typeof input.enabled === "boolean"
      ? input.enabled
      : DEFAULT_ROUTE_CONFIG.enabled,
    defaultRoute: Object.hasOwn(routes, input.default_route)
      ? input.default_route
      : DEFAULT_ROUTE_CONFIG.default_route,
    stickyMs: (Number.isFinite(Number(input.sticky_minutes)) ? Math.max(0, Number(input.sticky_minutes)) : 90) * 60 * 1000,
    localMaxChars: Number.isFinite(Number(input.local_max_chars)) ? Math.max(1, Number(input.local_max_chars)) : 120,
    routes,
    prefixes
  };
}

function stripExplicitPrefix(text, prefixes) {
  const source = String(text || "");
  const trimmed = source.trimStart();

  for (const [route, candidates] of Object.entries(prefixes)) {
    for (const prefix of candidates) {
      if (!trimmed.toLowerCase().startsWith(prefix.toLowerCase())) continue;
      const boundary = trimmed.slice(prefix.length, prefix.length + 1);
      if (boundary && !/[\s:：]/.test(boundary)) continue;
      return {
        route,
        text: trimmed.slice(prefix.length).replace(/^[\s:：]+/, ""),
        explicit: true
      };
    }
  }

  return { route: "", text: source, explicit: false };
}

function createModelRouter(input = {}) {
  const config = normalizeConfig(input);

  function decide({ text, previousRoute = "", previousRouteAt = "", now = Date.now() }) {
    const explicit = stripExplicitPrefix(text, config.prefixes);
    const normalizedText = explicit.text.trim();

    if (explicit.explicit) {
      return buildDecision(explicit.route, normalizedText, "explicit");
    }

    if (TECHNICAL_PATTERN.test(normalizedText)) {
      return buildDecision("openai", normalizedText, "technical");
    }

    const previousAtMs = Date.parse(previousRouteAt);
    const stickyActive =
      Object.hasOwn(config.routes, previousRoute) &&
      Number.isFinite(previousAtMs) &&
      now - previousAtMs >= 0 &&
      now - previousAtMs <= config.stickyMs;

    if (stickyActive && FOLLOW_UP_PATTERN.test(normalizedText)) {
      return buildDecision(previousRoute, normalizedText, "follow-up");
    }

    if (
      GENERAL_COMPLEX_PATTERN.test(normalizedText) ||
      normalizedText.length > config.localMaxChars
    ) {
      return buildDecision("nvidia", normalizedText, "general-complex");
    }

    return buildDecision(config.defaultRoute, normalizedText, "simple-chat");
  }

  function buildDecision(route, text, reason) {
    const routeConfig = config.routes[route] || config.routes[config.defaultRoute];
    const candidates = [route, ...routeConfig.fallbacks]
      .filter((name, index, values) => Object.hasOwn(config.routes, name) && values.indexOf(name) === index);
    return {
      route,
      provider: routeConfig.provider,
      candidates,
      text,
      reason
    };
  }

  return { config, decide };
}

module.exports = {
  createModelRouter,
  normalizeConfig,
  stripExplicitPrefix
};
