function normalizeTriggerKeywords(values) {
  return (Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function normalizeTriggerSettings(source = {}, fallback = {}) {
  const keywords = source.keywords === undefined
    ? normalizeTriggerKeywords(fallback.keywords || ["@AI"])
    : normalizeTriggerKeywords(source.keywords);
  return {
    enabled:
      typeof source.enabled === "boolean"
        ? source.enabled
        : Boolean(fallback.enabled),
    keywords,
    caseSensitive:
      typeof source.case_sensitive === "boolean"
        ? source.case_sensitive
        : Boolean(fallback.caseSensitive),
    stripKeyword:
      typeof source.strip_keyword === "boolean"
        ? source.strip_keyword
        : fallback.stripKeyword !== false
  };
}

function createTriggerRouter(config = {}) {
  const defaultSource =
    config.default && typeof config.default === "object"
      ? config.default
      : config;
  const defaultSettings = {
    name: "default",
    ...normalizeTriggerSettings(defaultSource, {
      enabled: false,
      keywords: ["@AI"],
      caseSensitive: false,
      stripKeyword: true
    })
  };
  const routes = (Array.isArray(config.routes) ? config.routes : []).map(
    (route, index) => {
      const chatGuids = (Array.isArray(route?.chat_guids)
        ? route.chat_guids
        : [])
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean);
      const senders = (Array.isArray(route?.senders) ? route.senders : [])
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean);
      const hasGroupCondition = typeof route?.is_group_chat === "boolean";
      if (!chatGuids.length && !senders.length && !hasGroupCondition) {
        throw new Error(`触发词规则 ${route?.name || index + 1} 没有匹配条件`);
      }
      return {
        name: String(route?.name || `route-${index + 1}`).trim(),
        chatGuids,
        senders,
        hasGroupCondition,
        isGroupChat: route?.is_group_chat,
        ...normalizeTriggerSettings(route, defaultSettings)
      };
    }
  );

  for (const settings of [defaultSettings, ...routes]) {
    if (settings.enabled && !settings.keywords.length) {
      throw new Error(`触发词规则 ${settings.name} 已启用但没有关键词`);
    }
  }

  return {
    defaultSettings,
    routes,
    resolve(message = {}) {
      const sender = String(message.sender || "").trim().toLowerCase();
      const chatGuid = String(message.chat_guid || "").trim().toLowerCase();
      const isGroupChat = Boolean(message.is_group_chat);

      for (const route of routes) {
        if (route.chatGuids.length && !route.chatGuids.includes(chatGuid)) continue;
        if (route.senders.length && !route.senders.includes(sender)) continue;
        if (route.hasGroupCondition && route.isGroupChat !== isGroupChat) continue;
        return route;
      }
      return defaultSettings;
    }
  };
}

function findTriggerKeyword(text, keywords, { caseSensitive = false } = {}) {
  const source = String(text || "");
  const normalizedSource = caseSensitive ? source : source.toLowerCase();

  for (const keyword of normalizeTriggerKeywords(keywords)) {
    const needle = caseSensitive ? keyword : keyword.toLowerCase();
    if (normalizedSource.includes(needle)) return keyword;
  }

  return "";
}

function stripTriggerKeywords(text, keywords, { caseSensitive = false } = {}) {
  let result = String(text || "");

  for (const keyword of normalizeTriggerKeywords(keywords)) {
    let index = 0;
    while (index < result.length) {
      const haystack = caseSensitive ? result : result.toLowerCase();
      const needle = caseSensitive ? keyword : keyword.toLowerCase();
      const found = haystack.indexOf(needle, index);
      if (found < 0) break;
      result = `${result.slice(0, found)}${result.slice(found + keyword.length)}`;
      index = found;
    }
  }

  return result.replace(/[ \t]{2,}/g, " ").trim();
}

module.exports = {
  createTriggerRouter,
  findTriggerKeyword,
  normalizeTriggerKeywords,
  normalizeTriggerSettings,
  stripTriggerKeywords
};
