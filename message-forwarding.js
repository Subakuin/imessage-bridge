const DEFAULT_TEMPLATE = "[转发自 {source_group}]\n发送者：{sender}\n消息：{message}";

function normalizeSourceChatGuids(values) {
  return (Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);
}

function preserveTargetChatGuids(values) {
  return (Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function renderForwardedMessage(message, route) {
  const sourceGroup = String(
    route.sourceGroupName || message.group_name || message.chat_guid || "未命名群组"
  ).trim();
  const replacements = {
    source_group: sourceGroup,
    source_chat_guid: String(message.chat_guid || "").trim(),
    sender: String(message.sender || "unknown").trim(),
    message: String(message.text || "").trim()
  };
  const template = String(route.template || DEFAULT_TEMPLATE);

  return template.replace(/\{(source_group|source_chat_guid|sender|message)\}/g, (
    _match,
    key
  ) => replacements[key]);
}

function createForwardingRouter(config = {}) {
  const enabled = config.enabled === true;
  const routes = (Array.isArray(config.routes) ? config.routes : []).map(
    (route, index) => {
      const sourceChatGuids = normalizeSourceChatGuids(
        route?.source_chat_guids || [route?.source_chat_guid]
      );
      const targetChatGuids = preserveTargetChatGuids(
        route?.target_chat_guids || [route?.target_chat_guid]
      ).filter((target) => !sourceChatGuids.includes(target.toLowerCase()));

      if (!sourceChatGuids.length) {
        throw new Error(`转发规则 ${route?.name || index + 1} 缺少 source_chat_guids`);
      }
      if (!targetChatGuids.length) {
        throw new Error(`转发规则 ${route?.name || index + 1} 缺少有效 target_chat_guids`);
      }

      return {
        name: String(route?.name || `route-${index + 1}`).trim(),
        enabled: route?.enabled !== false,
        sourceChatGuids,
        targetChatGuids,
        includeOwnMessages: route?.include_own_messages === true,
        sourceGroupName: String(route?.source_group_name || "").trim(),
        template: String(route?.template || config.template || DEFAULT_TEMPLATE)
      };
    }
  );

  return {
    enabled,
    routes,
    match(message = {}) {
      if (!enabled || !message.is_group_chat) return [];
      const chatGuid = String(message.chat_guid || "").trim().toLowerCase();
      return routes.filter(
        (route) =>
          route.enabled &&
          route.sourceChatGuids.includes(chatGuid) &&
          (route.includeOwnMessages || !message.is_from_me)
      );
    }
  };
}

module.exports = {
  DEFAULT_TEMPLATE,
  createForwardingRouter,
  renderForwardedMessage
};
