const BUILTIN_SYSTEM_PROMPT = "你是通过 iMessage 与用户交流的本地 AI 助手。请结合给出的历史对话，直接、自然地回答当前消息。不要复述消息元数据，不要展示思考过程，只输出适合直接发送给用户的最终回复。";

function promptSource(config, fallback = false) {
  const text = value => typeof value === 'string' ? value.trim() : '';
  if (fallback) {
    if (text(config.default_prompt_file)) return { type: 'file', value: text(config.default_prompt_file) };
    if (text(config.default_system_prompt)) return { type: 'text', value: text(config.default_system_prompt) };
    return { type: 'base', value: '' };
  }
  if (text(config.system_prompt)) return { type: 'text', value: text(config.system_prompt) };
  if (text(config.prompt_file)) return { type: 'file', value: text(config.prompt_file) };
  return { type: 'text', value: '' };
}

function validatePromptRoutes(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config) || !Array.isArray(config.routes)) throw new Error('Prompt config must be an object with a routes array');
  for (const field of ['default_prompt_file', 'default_system_prompt']) {
    if (config[field] !== undefined && typeof config[field] !== 'string') throw new Error(`${field} must be text`);
  }
  for (const [index, route] of config.routes.entries()) {
    const name = `Prompt rule ${index + 1}`;
    if (!route || typeof route !== 'object' || Array.isArray(route)) throw new Error(`${name} must be an object`);
    for (const field of ['senders', 'chat_guids']) {
      if (route[field] !== undefined && (!Array.isArray(route[field]) || route[field].some(value => typeof value !== 'string' || !value.trim()))) throw new Error(`${name}: ${field} must be an array of non-empty text`);
    }
    for (const field of ['system_prompt', 'prompt_file']) {
      if (route[field] !== undefined && typeof route[field] !== 'string') throw new Error(`${name}: ${field} must be text`);
    }
    for (const field of ['enabled', 'is_group_chat']) {
      if (route[field] !== undefined && typeof route[field] !== 'boolean') throw new Error(`${name}: ${field} must be true or false`);
    }
    if (route.enabled === false) continue;
    if (!route.senders?.length && !route.chat_guids?.length && typeof route.is_group_chat !== 'boolean') throw new Error(`${name} has no scope. Choose a message type, group chat or sender`);
    if (!promptSource(route).value) throw new Error(`${name} has no prompt. Write text or choose a file`);
  }
}

// Shared by the Bridge and read-only web preview. Keep legacy precedence and AND matching.
function createPromptRouter(config = {}, { defaultPrompt = BUILTIN_SYSTEM_PROMPT, readFile = () => { throw new Error('Couldn’t read the prompt file'); }, warn = () => {} } = {}) {
  const fallback = String(defaultPrompt || '').trim() || BUILTIN_SYSTEM_PROMPT;
  const base = { name: 'default', prompt: fallback, source: { type: 'base', value: '' }, index: null };
  let selectedDefault = base;
  let routes = [];
  try {
    const source = promptSource(config, true);
    selectedDefault = { ...base, source, prompt: source.type === 'file' ? readFile(source.value).trim() : source.type === 'text' ? source.value : fallback };
    for (const [index, route] of (config.routes || []).entries()) {
      if (route?.enabled === false) continue;
      const list = values => Array.isArray(values) ? values.map(value => String(value).trim().toLowerCase()) : [];
      const senders = list(route?.senders), chatGuids = list(route?.chat_guids);
      const hasGroupCondition = typeof route?.is_group_chat === 'boolean';
      const name = String(route?.name || `route-${index + 1}`).trim();
      if (!senders.length && !chatGuids.length && !hasGroupCondition) { warn(`Skipping prompt rule ${name}: no match conditions`); continue; }
      const source = promptSource(route);
      const prompt = source.type === 'file' ? readFile(source.value).trim() : source.value;
      if (!prompt) { warn(`Skipping prompt rule ${name}: no usable prompt`); continue; }
      routes.push({ name, senders, chatGuids, hasGroupCondition, isGroupChat: route.is_group_chat, prompt, source, index });
    }
  } catch (error) {
    // Preserve legacy behavior: a failed file invalidates the complete routing load.
    warn(`Couldn’t read prompt routing config: ${error.message}`);
    selectedDefault = base;
    routes = [];
  }
  return {
    defaultPrompt: selectedDefault.prompt,
    routes,
    select(message = {}) {
      const sender = String(message.sender || '').trim().toLowerCase();
      const chatGuid = String(message.chat_guid || '').trim().toLowerCase();
      const route = routes.find(route => (!route.senders.length || route.senders.includes(sender)) && (!route.chatGuids.length || route.chatGuids.includes(chatGuid)) && (!route.hasGroupCondition || route.isGroupChat === Boolean(message.is_group_chat)));
      return route ? { name: route.name, prompt: route.prompt, source: route.source, index: route.index } : { ...selectedDefault };
    }
  };
}

module.exports = { BUILTIN_SYSTEM_PROMPT, promptSource, validatePromptRoutes, createPromptRouter };
