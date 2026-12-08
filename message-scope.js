function createGroupScope(config = {}) {
  const guids = Array.isArray(config.target_chat_guids)
    ? config.target_chat_guids
    : config.target_chat_guid ? [config.target_chat_guid] : [];
  const targets = [...new Set(guids.map(value => String(value).trim()).filter(Boolean))];
  const mode = config.group_scope || (targets.length ? "selected" : "all");
  if (!["selected", "all"].includes(mode)) throw new Error("messages.group_scope 必须是 selected 或 all");
  const keys = new Set(targets.map(value => value.toLowerCase()));
  return { mode, targets, includes: guid => mode === "all" || keys.has(String(guid || "").trim().toLowerCase()) };
}

module.exports = { createGroupScope };
