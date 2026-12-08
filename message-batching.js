function isBridgeGeneratedMessage(message, replyPrefix, sentMessageIds) {
  const messageId = String(message?.message_id || "").trim();
  const text = String(message?.text || "").trim();
  const prefixes = (Array.isArray(replyPrefix) ? replyPrefix : [replyPrefix])
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  return Boolean(
    message?.is_from_me &&
      ((messageId && sentMessageIds?.has(messageId)) ||
        prefixes.some((prefix) => text.startsWith(prefix)))
  );
}

function mergeConversationMessages(messages) {
  const usable = (Array.isArray(messages) ? messages : []).filter((message) =>
    String(message?.text || "").trim()
  );
  if (!usable.length) return null;
  if (usable.length === 1 && !usable[0].is_from_me) return usable[0];

  const lastIncoming = [...usable].reverse().find((message) => !message.is_from_me);
  const replyTarget = [...usable]
    .reverse()
    .find((message) => !message.is_from_me && message.trigger_keyword) || lastIncoming;
  const triggerKeyword = usable
    .map((message) => String(message?.trigger_keyword || "").trim())
    .find(Boolean);
  const triggerRoute = usable
    .map((message) => String(message?.trigger_route || "").trim())
    .find(Boolean);
  const base = lastIncoming || usable[usable.length - 1];
  const text = usable
    .map((message, index) => {
      const sender = String(message.sender || "unknown").trim();
      const actor = message.is_from_me ? "我方用户已发送" : `对方来信：${sender}`;
      const sentAt = String(message.sent_at || "").trim();
      return [
        `[连续消息 ${index + 1}/${usable.length}｜${actor}${sentAt ? `｜${sentAt}` : ""}]`,
        String(message.text).trim()
      ].join("\n");
    })
    .join("\n\n");

  return {
    ...base,
    event_id: `batch-${Date.now()}-${usable.length}`,
    message_id: "",
    reply_to_message_id: String(replyTarget?.message_id || "").trim(),
    sender: lastIncoming?.sender || base.sender,
    text: `${text}\n\n[请结合上述连续消息和已有会话，只生成一条合并回复。]`,
    is_from_me: false,
    trigger_keyword: triggerKeyword || "",
    trigger_route: triggerRoute || "",
    batched_message_count: usable.length
  };
}

module.exports = {
  isBridgeGeneratedMessage,
  mergeConversationMessages
};
