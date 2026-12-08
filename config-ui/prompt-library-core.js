// Prompt library: reusable instruction texts that can be applied to contacts or group chats.
// Shared by the config center server (Node) and its browser page, so both validate the same way.
(function (globalScope, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalScope.promptLibrary = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const NAME_MAX = 60;
  const TEXT_MAX = 8000;

  function cleanText(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function validatePrompt(input) {
    const name = cleanText(input && input.name);
    const text = cleanText(input && input.text);
    if (!name) throw new Error('Give this prompt a name');
    if (name.length > NAME_MAX) throw new Error(`Prompt names can be up to ${NAME_MAX} characters`);
    if (!text) throw new Error('Write the prompt text first');
    if (text.length > TEXT_MAX) throw new Error(`Prompt text can be up to ${TEXT_MAX} characters`);
    return { name, text };
  }

  // Creates a new prompt (no id) or updates an existing one, keeping its id and creation time.
  function upsertPrompt(library, input, { id = null, now = new Date().toISOString(), newId = () => `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}` } = {}) {
    const clean = validatePrompt(input);
    const prompts = Array.isArray(library && library.prompts) ? library.prompts.slice() : [];
    if (id) {
      const index = prompts.findIndex(prompt => prompt.id === id);
      if (index < 0) throw new Error('That prompt no longer exists. Refresh the page and try again.');
      prompts[index] = { ...prompts[index], ...clean, updated_at: now };
      return { prompts, prompt: prompts[index] };
    }
    if (prompts.some(prompt => prompt.name.toLowerCase() === clean.name.toLowerCase())) throw new Error('A prompt with this name already exists');
    const prompt = { id: newId(), ...clean, created_at: now, updated_at: now };
    prompts.push(prompt);
    return { prompts, prompt };
  }

  function removePrompt(library, id) {
    const prompts = Array.isArray(library && library.prompts) ? library.prompts : [];
    if (!prompts.some(prompt => prompt.id === id)) throw new Error('That prompt no longer exists. Refresh the page and try again.');
    return { prompts: prompts.filter(prompt => prompt.id !== id) };
  }

  function validateLibrary(library) {
    if (!library || typeof library !== 'object' || Array.isArray(library) || !Array.isArray(library.prompts)) throw new Error('Prompt library must be an object with a prompts list');
    for (const prompt of library.prompts) {
      if (!prompt || typeof prompt.id !== 'string' || !prompt.id) throw new Error('Each saved prompt needs an id');
      validatePrompt(prompt);
    }
    return library;
  }

  // The rule scope a target maps to. Group targets match group chats; sender targets match direct messages.
  function scopeFor(target) {
    if (target && target.type === 'group' && cleanText(target.guid)) {
      return { senders: [], chat_guids: [target.guid.trim()], is_group_chat: true };
    }
    if (target && target.type === 'sender' && cleanText(target.value)) {
      return { senders: [target.value.trim()], chat_guids: [], is_group_chat: false };
    }
    throw new Error('Choose at least one group chat or sender');
  }

  function normalizedList(values) {
    return (Array.isArray(values) ? values : []).map(value => String(value).trim().toLowerCase()).filter(Boolean).sort().join('\n');
  }

  function sameScope(route, scope) {
    return normalizedList(route.senders) === normalizedList(scope.senders)
      && normalizedList(route.chat_guids) === normalizedList(scope.chat_guids)
      && route.is_group_chat === scope.is_group_chat;
  }

  // Applies a library prompt to targets. A rule with exactly the same scope is updated in place;
  // otherwise a new rule is appended at the bottom (rules are checked top to bottom).
  function applyPrompt(config, prompt, targets) {
    if (!prompt || !cleanText(prompt.text)) throw new Error('Choose a saved prompt first');
    if (!Array.isArray(targets) || !targets.length) throw new Error('Choose at least one group chat or sender');
    const next = JSON.parse(JSON.stringify(config || { routes: [] }));
    if (!Array.isArray(next.routes)) next.routes = [];
    let added = 0, updated = 0;
    for (const target of targets) {
      const scope = scopeFor(target);
      const label = cleanText(target.label) || (target.type === 'group' ? target.guid : target.value);
      const index = next.routes.findIndex(route => route && sameScope(route, scope));
      if (index >= 0) {
        const route = next.routes[index];
        route.system_prompt = prompt.text;
        delete route.prompt_file;
        route.enabled = true;
        route.prompt_library_id = prompt.id;
        if (!cleanText(route.name)) route.name = `${prompt.name} · ${label}`;
        updated++;
      } else {
        next.routes.push({ name: `${prompt.name} · ${label}`, enabled: true, ...scope, system_prompt: prompt.text, prompt_library_id: prompt.id });
        added++;
      }
    }
    return { config: next, added, updated };
  }

  return { NAME_MAX, TEXT_MAX, validatePrompt, upsertPrompt, removePrompt, validateLibrary, applyPrompt, scopeFor, sameScope };
});
