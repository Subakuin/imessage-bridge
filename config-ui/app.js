const state = { app: null, provider: null, profile: "", chats: [], dirty: false };
const authToken = new URLSearchParams(location.search).get("token") || "";
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const splitList = (text) => text.split(/[,，\n]/).map((value) => value.trim()).filter(Boolean);
// i18n.js defines t(); fall back to English if it failed to load.
const t = window.t || (text => text);
const defaultForwardTemplate = '[转发自 {source_group}]\n发送者：{sender}\n消息：{message}';
let developerMode = false;
try { developerMode = localStorage.getItem('bridge.developerMode') === 'true'; } catch {}
let chatLoadMessage = 'Loading group chats…';
let promptFileDirty = false;
let promptJsonDirty = false;
let promptFiles = [];
let promptPreviewRequest = 0;
let promptFileRequest = 0;
let defaultPromptMode = null;
let promptRuleModes = new WeakMap();
let targetQueryRunning = false;
let logSnapshot = null;
let logsLoading = false;
let serviceState = null;
let serviceActionInFlight = false;
let serviceStatusError = '';
let serviceStatusTime = '';
let serviceStatusRequest = 0;
let lockedProviderEndpoint = {};

function rememberProviderEndpoint(provider) {
  lockedProviderEndpoint = Object.fromEntries(['base_url', 'url'].filter(key => Object.hasOwn(provider, key)).map(key => [key, provider[key]]));
}

function assertProviderEndpointLocked(provider) {
  for (const key of ['base_url', 'url']) {
    if (Object.hasOwn(provider, key) !== Object.hasOwn(lockedProviderEndpoint, key) || provider[key] !== lockedProviderEndpoint[key]) {
      throw new Error('The API address is locked and cannot be changed from the web page or JSON. Use the command-line setup wizard.');
    }
  }
}

function profileLabel(profile) {
  return (profile === state.profile ? state.provider.label : state.profile_labels?.[profile]) || profile;
}

function renderOverview() {
  if (!state.app || !state.provider) return;
  const messages = state.app.messages || {}, forwarding = state.app.forwarding || {};
  const routes = Array.isArray(forwarding.routes) ? forwarding.routes : [];
  const activeRoutes = routes.filter(route => route.enabled !== false);
  const selected = selectedTargets().filter(guid => typeof guid === 'string' && guid.trim());
  const allGroups = messages.group_scope ? messages.group_scope === 'all' : !selected.length;
  const defaults = messages.trigger?.default || messages.trigger || {};
  const direct = messages.enable_direct_messages === true;
  const whitelist = Array.isArray(messages.allowed_direct_users) ? messages.allowed_direct_users.length : 0;
  const running = serviceState?.running && serviceState.matchesProject !== false;
  const querying = !serviceState && !serviceStatusError;
  let mode = 'stopped', title = 'Bridge is stopped', badge = 'Stopped';
  if (querying || serviceActionInFlight) { mode = 'loading'; title = serviceActionInFlight ? 'Working on the service…' : 'Checking Bridge…'; badge = 'Working'; }
  else if (serviceStatusError || serviceState?.matchesProject === false) { mode = 'error'; title = serviceStatusError ? 'Can’t read status right now' : 'Background service belongs to another folder'; badge = 'Needs attention'; }
  else if (!serviceState.installed && !serviceState.loaded) { title = 'Background service not installed'; badge = 'Not installed'; }
  else if (running) { mode = 'running'; title = 'Bridge is running'; badge = 'Background'; }
  else if (serviceState.loaded) { mode = 'error'; title = 'Background service isn’t running properly'; badge = 'Needs attention'; }
  $('#overview-status-card').dataset.state = mode;
  $('#overview-service-title').textContent = title;
  $('#overview-service-badge').textContent = badge;
  $('#overview-process').textContent = serviceState?.pid ? `Process PID ${serviceState.pid}` : '';
  $('#overview-status-time').textContent = serviceStatusTime ? `Updated ${serviceStatusTime}` : '';
  const unsaved = state.dirty || promptFileDirty;
  $('#overview-config-state').textContent = unsaved ? 'Unsaved changes' : 'Saved';
  $('#overview-config-state').dataset.warning = String(Boolean(unsaved));
  $('#overview-model-label').textContent = state.app.model?.routing?.enabled ? 'Default AI service (routing on)' : 'AI service';
  $('#metric-profile').textContent = profileLabel(state.profile);
  $('#metric-model').textContent = state.provider.model || (state.provider.type === 'qianfan' ? 'Qianfan app' : 'Not set');
  $('#overview-model-routing').textContent = state.app.model?.routing?.enabled ? 'Switches between configured models by message content' : '';
  $('#overview-model-routing').hidden = !state.app.model?.routing?.enabled;
  $('#metric-auto-reply').textContent = messages.auto_reply ? 'On' : 'Off';
  $('#overview-ai-effect').textContent = !messages.auto_reply ? 'Answers are not sent back to iMessage' : running ? 'Replies based on chat scope and trigger rules' : serviceState && !serviceState.running ? 'Background service is stopped, so nothing will be answered' : 'Background status not confirmed yet';
  $('#metric-forwarding').textContent = forwarding.enabled ? 'On' : 'Off';
  $('#metric-forwarding-count').textContent = `${activeRoutes.length} of ${routes.length} rules active`;
  $('#overview-forward-effect').textContent = !forwarding.enabled ? 'Turned off' : !activeRoutes.length ? 'No active rules' : running ? 'Running' : serviceState && !serviceState.running ? 'Service stopped · paused' : 'Status pending';
  $('#overview-group-scope').textContent = allGroups ? 'All group chats' : selected.length ? `${selected.length} group chat${selected.length === 1 ? '' : 's'} selected` : 'No group chats selected';
  $('#overview-trigger').textContent = (defaults.enabled ? (defaults.keywords || []).join(', ') || 'No keywords set' : 'No keyword needed') + ((messages.trigger?.routes?.length || 0) ? ` · ${messages.trigger.routes.length} custom rule${messages.trigger.routes.length === 1 ? '' : 's'}` : '');
  $('#overview-direct').textContent = !direct ? 'Direct messages off' : whitelist ? `Allowlist only · ${whitelist} user${whitelist === 1 ? '' : 's'}` : 'Anyone can message';
  $('#overview-group-names').textContent = allGroups ? '' : selected.slice(0, 3).map(guid => groupName(guid)).join(', ') + (selected.length > 3 ? ` and ${selected.length - 3} more` : '');
  $('#metric-history').textContent = String(state.app.history?.max_turns ?? 6);
  $('#overview-forward-list').innerHTML = routes.length ? routes.slice(0, 3).map((route, index) => {
    const source = routeGroups(route, 'source'), target = routeGroups(route, 'target');
    const names = values => values.length ? values.slice(0, 2).map(guid => groupName(guid)).join(', ') + (values.length > 2 ? ` and ${values.length - 2} more` : '') : 'No group chats selected';
    return `<div class="overview-forward-item"><strong>${escapeHtml(route.name || `Rule ${index + 1}`)}${route.enabled === false ? ' · paused' : ''}</strong><p>${escapeHtml(names(source))} → ${escapeHtml(names(target))}</p></div>`;
  }).join('') + (routes.length > 3 ? `<p class="overview-meta">${routes.length - 3} more rule${routes.length - 3 === 1 ? '' : 's'} in Forwarding settings.</p>` : '') : '<p class="overview-meta">No forwarding rules yet.</p>';
  const warnings = [];
  if (state.provider.type === 'qianfan' ? !state.provider.app_id || !state.provider.api_key : !state.provider.model || (state.provider.type !== 'ollama' && !state.provider.api_key)) warnings.push(['The AI service isn’t fully set up. Check the model and API key.', 'model']);
  if (messages.auto_reply && !allGroups && !selected.length && !direct) warnings.push(['Auto-reply is on, but no group chats or direct messages are allowed yet.', 'groups']);
  if (forwarding.enabled && !activeRoutes.length) warnings.push(['Forwarding is on, but no forwarding rules are active.', 'forwarding']);
  $('#overview-attention').hidden = !warnings.length;
  $('#overview-attention-items').innerHTML = warnings.map(([message, panel]) => `<button class="overview-link" data-go="${panel}">${escapeHtml(message)}<span aria-hidden="true">→</span></button>`).join('');
}

function renderProfileOptions() {
  const labels = state.profiles.map(profileLabel);
  $('#profile-select').innerHTML = state.profiles.map((profile, index) => {
    const label = labels[index];
    return `<option value="${escapeHtml(profile)}">${escapeHtml(labels.filter(value => value === label).length > 1 ? `${label} · ${profile}` : label)}</option>`;
  }).join('');
  $('#profile-select').value = state.profile;
}

function promptSourceOf(route, fallback = false) {
  if (fallback) return route.default_prompt_file?.trim() ? 'file' : route.default_system_prompt?.trim() ? 'text' : 'base';
  return route.system_prompt?.trim() ? 'text' : route.prompt_file?.trim() ? 'file' : 'text';
}

function promptFileOptions(selected = '') {
  const paths = promptFiles.map(name => `prompts/${name}`);
  if (selected && !paths.includes(selected)) paths.push(selected);
  return '<option value="">Choose a prompt file…</option>' + paths.map(file => `<option value="${escapeHtml(file)}" ${file === selected ? 'selected' : ''}>${escapeHtml(file.startsWith('prompts/') ? file.slice(8) : file)}</option>`).join('');
}

function invalidatePromptPreview() {
  promptPreviewRequest++;
  if (!$('#prompt-preview-result').hidden) $('#prompt-preview-warning').textContent = 'Inputs or settings changed. Run the check again.';
}

function syncPromptJson() {
  $('#prompt-json').value = JSON.stringify(state.prompt_routes, null, 2);
  promptJsonDirty = false;
  $('#prompt-rules').inert = false;
  $('#prompt-default-source').closest('article').inert = false;
  $('#add-prompt-rule').disabled = false;
  invalidatePromptPreview();
}

function applyPromptJson() {
  const config = JSON.parse($('#prompt-json').value);
  if (!config || typeof config !== 'object' || Array.isArray(config) || !Array.isArray(config.routes) || config.routes.some(route => !route || typeof route !== 'object' || Array.isArray(route))) throw new Error('Prompt settings must be an object with a routes array of rule objects');
  for (const route of config.routes) {
    if (['senders', 'chat_guids'].some(key => route[key] !== undefined && (!Array.isArray(route[key]) || route[key].some(value => typeof value !== 'string')))) throw new Error('senders and chat_guids must be arrays of text');
    if (['prompt_file', 'system_prompt'].some(key => route[key] !== undefined && typeof route[key] !== 'string')) throw new Error('Prompt paths and text must be text');
  }
  if (['default_prompt_file', 'default_system_prompt'].some(key => config[key] !== undefined && typeof config[key] !== 'string')) throw new Error('Default prompt path and text must be text');
  state.prompt_routes = config;
  defaultPromptMode = null;
  resetPromptRuleState();
  syncPromptJson();
  renderPrompts();
}

// Rules show as one line each. Rules in this set also show their fields.
let expandedPromptRules = new Set();
let editedPromptRules = new WeakSet();

function promptRuleProblem(route) {
  if (route.enabled === false) return '';
  if (!route.senders?.length && !route.chat_guids?.length && typeof route.is_group_chat !== 'boolean') return 'scope';
  return route.system_prompt?.trim() || route.prompt_file?.trim() ? '' : 'prompt';
}

function resetPromptRuleState() {
  promptRuleModes = new WeakMap();
  editedPromptRules = new WeakSet();
  expandedPromptRules = new Set((state.prompt_routes?.routes || []).filter(promptRuleProblem));
}

// Opening a rule closes the others, except those with unsaved edits or something missing.
function expandPromptRule(route) {
  for (const other of expandedPromptRules) if (!editedPromptRules.has(other) && !promptRuleProblem(other)) expandedPromptRules.delete(other);
  expandedPromptRules.add(route);
}

function promptScopeSummary(route) {
  const parts = [typeof route.is_group_chat === 'boolean' ? route.is_group_chat ? 'Group chats' : 'Direct messages' : 'Groups and direct messages'];
  const groups = route.chat_guids || [], senders = route.senders || [];
  if (groups.length) parts.push(groups.length === 1 ? groupName(groups[0]) : `${groups.length} group chats`);
  else if (route.is_group_chat === true) parts.push('Any group chat');
  parts.push(!senders.length ? 'Any sender' : senders.length === 1 ? senders[0] : `${senders.length} senders`);
  if (route.system_prompt?.trim()) parts.push('Written here');
  else if (route.prompt_file?.trim()) parts.push(route.prompt_file.replace(/^prompts\//, ''));
  return parts.join(' · ');
}

function promptRuleOverview(route) {
  const name = route.name?.trim();
  return `<strong class="prompt-rule-title"${name ? ' data-no-i18n' : ''}>${escapeHtml(name || 'Unnamed rule')}</strong><span class="prompt-scope-summary">${escapeHtml(promptScopeSummary(route))}</span>`;
}

function promptRuleBadges(route) {
  return `${promptRuleProblem(route) ? '<span class="state-badge" data-warning="true">Incomplete</span>' : ''}${editedPromptRules.has(route) ? '<span class="state-badge">Unsaved</span>' : ''}`;
}

function promptRuleNote(route) {
  if (route.enabled === false) return 'Paused; skipped when matching.';
  if (promptRuleProblem(route) === 'scope') return 'Choose a message type, group chat or sender. A rule with no scope can’t be saved.';
  return route.system_prompt?.trim() && route.prompt_file?.trim() ? 'This older rule has both text and a file; the text is used.' : '';
}

// Typing updates the rule's line in place, so the field being edited keeps its focus.
function updatePromptRuleLine(card, route) {
  card.querySelector('.prompt-rule-main').innerHTML = promptRuleOverview(route);
  card.querySelector('.prompt-rule-badges').innerHTML = promptRuleBadges(route);
  const note = card.querySelector('.prompt-rule-note');
  if (note) note.textContent = promptRuleNote(route);
}

function renderPromptRuleEditor(route, index) {
  const source = promptRuleModes.get(route) || promptSourceOf(route);
  const scope = typeof route.is_group_chat === 'boolean' ? route.is_group_chat ? 'group' : 'direct' : 'any';
  const field = name => `data-prompt-field="${name}" data-prompt-index="${index}"`;
  const option = (value, current, label) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
  // Groups don't apply to direct messages. A leftover selection still shows, because it stops the rule from matching.
  const groups = scope !== 'direct' || route.chat_guids?.length
    ? `<div class="prompt-group-field"><p class="picker-label">Only these group chats (blank = any)</p>${renderGroupPicker('prompt', index, 'scope', route.chat_guids || [])}</div>` : '';
  return `<div class="prompt-rule-editor" id="prompt-rule-editor-${index}">
      <div class="form-grid prompt-rule-fields"><label>Rule name<input ${field('name')} value="${escapeHtml(route.name || '')}" placeholder="e.g. Engineering group tech helper"></label>
      <label>Message type<select ${field('scope')}>${option('any', scope, 'Groups and direct messages')}${option('group', scope, 'Group chats only')}${option('direct', scope, 'Direct messages only')}</select></label>
      <label>Only these senders (blank = anyone)<input type="text" ${field('senders')} value="${escapeHtml((route.senders || []).join(', '))}" placeholder="Phone numbers or emails, separated by commas"></label>
      ${groups}
      <label>Prompt source<select ${field('source')}>${option('text', source, 'Write it here')}${option('file', source, 'Use a prompt file')}</select></label>
      ${source === 'file' ? `<label>Prompt file<select ${field('prompt_file')}>${promptFileOptions(route.prompt_file || '')}</select></label>` : `<label class="span-two">Full instructions<textarea rows="4" class="prompt-body" ${field('system_prompt')} placeholder="When this rule matches, only this text is used. It isn’t combined with the default prompt.">${escapeHtml(route.system_prompt || '')}</textarea></label>`}</div>
      <div class="prompt-rule-footer"><p class="hint prompt-rule-note">${promptRuleNote(route)}</p>${source === 'file' ? `<button class="overview-link" data-edit-prompt-file="${escapeHtml(route.prompt_file || '')}">View / edit file <span aria-hidden="true">→</span></button>` : ''}</div>
    </div>`;
}

function renderPromptRules() {
  const routes = state.prompt_routes.routes;
  const focused = document.activeElement?.closest('#prompt-rules') ? document.activeElement.dataset : {};
  $('#prompt-rules').innerHTML = routes.length ? routes.map((route, index) => {
    const open = expandedPromptRules.has(route), number = index + 1;
    return `<article class="prompt-rule" data-prompt-rule="${index}" data-paused="${route.enabled === false}">
      <div class="prompt-rule-line"><span class="rule-number" aria-hidden="true">${number}</span><label class="inline-toggle"><input type="checkbox" data-prompt-field="enabled" data-prompt-index="${index}" ${route.enabled !== false ? 'checked' : ''} aria-label="Turn on rule ${number}"></label>
        <div class="prompt-rule-main">${promptRuleOverview(route)}</div><div class="prompt-rule-badges">${promptRuleBadges(route)}</div>
        <button class="secondary" data-prompt-edit="${index}" aria-expanded="${open}" ${open ? `aria-controls="prompt-rule-editor-${index}"` : ''} aria-label="${open ? 'Close' : 'Edit'} rule ${number}">${open ? 'Close' : 'Edit'}</button>
        <details class="row-menu"><summary data-prompt-menu="${index}" aria-label="More actions for rule ${number}"><svg class="icon" aria-hidden="true"><use href="#icon-more"></use></svg></summary><div class="row-menu-items"><button data-prompt-move="${index}" data-direction="-1" ${index === 0 ? 'disabled' : ''} aria-label="Move rule ${number} up">Move up</button><button data-prompt-move="${index}" data-direction="1" ${index === routes.length - 1 ? 'disabled' : ''} aria-label="Move rule ${number} down">Move down</button><button class="row-menu-danger" data-prompt-remove="${index}" aria-label="Delete rule ${number}">Delete</button></div></details></div>
      ${open ? renderPromptRuleEditor(route, index) : ''}
    </article>`;
  }).join('') : '<div class="forward-empty"><h3>All conversations use the default prompt</h3><p>Add a custom rule when some group chats or senders need different instructions.</p></div>';
  // Redrawing removes the focused control, so hand focus to its replacement.
  if (focused.promptField) $(`#prompt-rules [data-prompt-field="${focused.promptField}"][data-prompt-index="${focused.promptIndex}"]`)?.focus();
  else if (focused.promptEdit !== undefined) $(`[data-prompt-edit="${focused.promptEdit}"]`)?.focus();
}

function renderPromptPreviewChats() {
  const selected = $('#prompt-preview-chat').value;
  const groups = state.chats.filter(chat => chat.is_group);
  if (selected && !groups.some(chat => chat.guid === selected)) groups.push({ guid: selected });
  $('#prompt-preview-chat').innerHTML = '<option value="">No specific group chat (check general conditions only)</option>' + groups.map(chat => `<option value="${escapeHtml(chat.guid)}" ${selected === chat.guid ? 'selected' : ''}>${escapeHtml(groupName(chat.guid))}</option>`).join('');
}

let libraryPrompts = [];
let libraryApplyId = null;

function libraryUseCount(id) {
  return (state.prompt_routes?.routes || []).filter(route => route.prompt_library_id === id).length;
}

function renderPromptLibrary() {
  const list = $('#library-list');
  if (!list) return;
  if (!libraryPrompts.length) {
    list.innerHTML = `<div class="forward-empty"><h3>${escapeHtml(t('No saved prompts yet'))}</h3><p>${escapeHtml(t('Click “New prompt” to write one, then apply it to people or group chats.'))}</p></div>`;
    return;
  }
  list.innerHTML = libraryPrompts.map(prompt => {
    const uses = libraryUseCount(prompt.id);
    const firstLine = prompt.text.split('\n')[0];
    const preview = firstLine.length > 140 ? `${firstLine.slice(0, 140)}…` : firstLine;
    return `<article class="library-item">
      <div class="library-item-text"><strong>${escapeHtml(prompt.name)}</strong><p class="hint">${escapeHtml(preview)}</p><small class="overview-meta">${escapeHtml(t('Used by'))} ${uses} ${escapeHtml(uses === 1 ? t('rule') : t('rules'))}</small></div>
      <div class="button-group"><button class="secondary" data-library-apply="${escapeHtml(prompt.id)}">${escapeHtml(t('Apply to…'))}</button><button class="secondary" data-library-edit="${escapeHtml(prompt.id)}">${escapeHtml(t('Edit'))}</button><button class="danger" data-library-delete="${escapeHtml(prompt.id)}">${escapeHtml(t('Delete'))}</button></div>
    </article>`;
  }).join('');
}

async function loadPromptLibrary() {
  libraryPrompts = (await api('/api/prompt-library')).prompts;
  renderPromptLibrary();
}

function openLibraryForm(prompt = null) {
  libraryApplyId = null;
  $('#library-apply').hidden = true;
  $('#library-form').hidden = false;
  $('#library-id').value = prompt?.id || '';
  $('#library-name').value = prompt?.name || '';
  $('#library-text').value = prompt?.text || '';
  $('#library-name').focus();
}

function closeLibraryForm() {
  $('#library-form').hidden = true;
  $('#library-id').value = '';
}

async function saveLibraryPrompt(event) {
  event.preventDefault();
  const button = $('#library-save');
  button.disabled = true;
  try {
    const result = await api('/api/prompt-library', { method: 'POST', body: JSON.stringify({ id: $('#library-id').value || null, name: $('#library-name').value, text: $('#library-text').value }) });
    libraryPrompts = result.prompts;
    renderPromptLibrary();
    closeLibraryForm();
    notify(t('Prompt saved. Rules that already use it keep their current text; apply it again to update them.'));
  } catch (error) { notify(error.message, true); }
  finally { button.disabled = false; }
}

async function deleteLibraryPrompt(id) {
  const prompt = libraryPrompts.find(item => item.id === id);
  if (!prompt || !confirm(t('Delete this saved prompt? Rules that already use it keep their current text.'))) return;
  try {
    const result = await api('/api/prompt-library/delete', { method: 'POST', body: JSON.stringify({ id }) });
    libraryPrompts = result.prompts;
    if (libraryApplyId === id) { libraryApplyId = null; $('#library-apply').hidden = true; }
    renderPromptLibrary();
    notify(result.message);
  } catch (error) { notify(error.message, true); }
}

function updateLibraryApplyCount() {
  const count = $$('[data-library-group]:checked').length + splitList($('#library-apply-senders').value).length;
  $('#library-apply-state').textContent = count ? `${count} ${count === 1 ? t('target selected') : t('targets selected')}` : '';
}

function renderLibraryApplyGroups(term = '') {
  const checked = new Set($$('[data-library-group]:checked').map(box => box.value));
  const groups = state.chats.filter(chat => chat.is_group);
  const needle = term.trim().toLowerCase();
  const visible = groups.filter(chat => !needle || `${groupName(chat.guid)} ${chat.guid}`.toLowerCase().includes(needle));
  $('#library-apply-groups').innerHTML = visible.length
    ? visible.map(chat => `<label class="picker-option"><input type="checkbox" data-library-group value="${escapeHtml(chat.guid)}" ${checked.has(chat.guid) ? 'checked' : ''}><span><strong>${escapeHtml(groupName(chat.guid))}</strong><small>${chat.participant_count ?? chat.participants?.length ? `${chat.participant_count ?? chat.participants.length} ${escapeHtml(t('members'))}` : escapeHtml(t('Messages group chat'))}</small></span></label>`).join('')
    : `<p class="empty">${escapeHtml(groups.length ? t('No group chats match that search') : t('No group chats found. Allow Messages access when macOS asks, then reload this page.'))}</p>`;
  updateLibraryApplyCount();
}

function openLibraryApply(id) {
  const prompt = libraryPrompts.find(item => item.id === id);
  if (!prompt) return;
  closeLibraryForm();
  libraryApplyId = id;
  $('#library-apply-title').textContent = `${t('Apply prompt')}: ${prompt.name}`;
  $('#library-apply').hidden = false;
  $('#library-apply-search').value = '';
  $('#library-apply-senders').value = '';
  renderLibraryApplyGroups('');
  $('#library-apply').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function runLibraryApply() {
  const prompt = libraryPrompts.find(item => item.id === libraryApplyId);
  if (!prompt) { notify(t('Choose a saved prompt first'), true); return; }
  const groupTargets = $$('[data-library-group]:checked').map(box => ({ type: 'group', guid: box.value, label: groupName(box.value) }));
  const senderTargets = splitList($('#library-apply-senders').value).map(value => ({ type: 'sender', value, label: value }));
  try {
    const result = promptLibrary.applyPrompt(state.prompt_routes, prompt, [...groupTargets, ...senderTargets]);
    state.prompt_routes = result.config;
    resetPromptRuleState();
    libraryApplyId = null;
    $('#library-apply').hidden = true;
    syncPromptJson();
    renderPrompts();
    setDirty();
    // Same path as the top Save button, so the rules are validated and the Bridge restarts if it is running.
    $('#save-button').click();
  } catch (error) { notify(error.message, true); }
}

function renderPrompts() {
  state.prompt_routes ||= { routes: [] };
  const config = state.prompt_routes;
  const source = defaultPromptMode || promptSourceOf(config, true);
  $('#prompt-default-source').value = source;
  $('#prompt-default-text-wrap').hidden = source !== 'text';
  $('#prompt-default-file-wrap').hidden = source !== 'file';
  $('#prompt-base-wrap').hidden = source !== 'base';
  $('#default-prompt-text').value = config.default_system_prompt || '';
  $('#prompt-default-file').innerHTML = promptFileOptions(config.default_prompt_file || '');
  $('#prompt-default-summary').textContent = source === 'file' ? `Using: ${config.default_prompt_file}` : source === 'text' ? 'Written here' : state.app.model?.system_prompt?.trim() ? 'Custom Bridge default' : 'Built-in Bridge default';
  renderPromptRules();
  renderPromptPreviewChats();
  renderPromptLibrary();
}

function validatePromptSelections() {
  const config = state.prompt_routes;
  if ($('#prompt-default-source').value === 'text' && !config.default_system_prompt?.trim()) throw new Error('Enter a default prompt, or switch to “Use Bridge default”');
  if ($('#prompt-default-source').value === 'file' && !config.default_prompt_file?.trim()) throw new Error('Choose a default prompt file');
  for (const [index, route] of config.routes.entries()) {
    const problem = promptRuleProblem(route);
    if (!problem) continue;
    expandPromptRule(route);
    renderPromptRules();
    $(`[data-prompt-rule="${index}"]`).scrollIntoView({ block: 'nearest' });
    throw new Error(problem === 'scope' ? `Prompt rule ${index + 1} has no scope` : `Prompt rule ${index + 1} has no text or file`);
  }
}

async function loadPromptEditor(relativePath) {
  if (promptFileDirty) { $('#prompt-file-select').value = state.editingPrompt || ''; notify('Save the file you’re editing first', true); return; }
  const name = relativePath.startsWith('prompts/') ? relativePath.slice(8) : '';
  if (!name || !promptFiles.includes(name)) { notify('This file can’t be opened in the editor. Choose an existing file in the prompts folder. Older paths can be changed in Developer mode.', true); return; }
  const request = ++promptFileRequest;
  // The editor sits at the bottom of the Prompts page: open and bring it into view at once so the click visibly responds.
  $('#prompt-file-editor').open = true;
  window.scrollTo({ top: $('#prompt-file-editor').getBoundingClientRect().top + scrollY - 16 });
  $('#prompt-file-state').textContent = 'Reading file…';
  $('#prompt-file-text').readOnly = true;
  $('#save-prompt-file').disabled = true;
  try {
    const data = await api(`/api/prompt?name=${encodeURIComponent(name)}`);
    if (request !== promptFileRequest) return;
    $('#prompt-file-text').value = data.text;
    state.editingPrompt = name;
    $('#prompt-file-select').value = name;
    $('#prompt-file-editor').open = true;
    $('#prompt-file-state').textContent = `Loaded ${name}. Save changes separately; they affect every rule that uses this file.`;
  } catch (error) {
    if (request !== promptFileRequest) return;
    $('#prompt-file-select').value = state.editingPrompt || '';
    $('#prompt-file-state').textContent = `Couldn’t read: ${error.message}`;
    notify(error.message, true);
  } finally {
    if (request === promptFileRequest) { $('#prompt-file-text').readOnly = false; $('#save-prompt-file').disabled = false; }
  }
}

function renderLogs() {
  if (!logSnapshot) return;
  const term = $('#log-filter').value.trim().toLowerCase();
  const lines = logSnapshot.text ? logSnapshot.text.split('\n') : [];
  const visible = term ? lines.filter(line => line.toLowerCase().includes(term)) : lines;
  const output = visible.join('\n') || (!logSnapshot.exists
    ? 'No log file yet. Logs appear here once the Bridge background service is installed and running.'
    : term ? 'No log lines match.' : 'The log file is empty.');
  // Log text must never be interpreted as HTML.
  if ($('#log-output').textContent !== output) $('#log-output').textContent = output;
  $('#logs-count').textContent = term ? `${visible.length} / ${logSnapshot.lineCount} lines` : `${logSnapshot.lineCount} lines`;
  if ($('#log-follow').checked) $('#log-console').scrollTop = $('#log-console').scrollHeight;
}

async function refreshLogs() {
  if (logsLoading) return;
  logsLoading = true;
  const source = $('#log-source').value;
  const lines = $('#log-lines').value;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  $('#refresh-logs').disabled = true;
  try {
    const result = await api(`/api/logs?source=${encodeURIComponent(source)}&lines=${lines}`, { signal: controller.signal });
    if (source !== $('#log-source').value || lines !== $('#log-lines').value) return;
    logSnapshot = result;
    $('#logs-path').textContent = result.path;
    $('#logs-status').classList.remove('error');
    $('#logs-status').textContent = `Last read ${new Date().toLocaleTimeString()} · ${Math.round(result.sizeBytes / 1024)} KiB${result.truncated ? ' · showing the end only' : ''}${$('#log-auto-refresh').checked ? '' : ' · auto-refresh paused'}`;
    renderLogs();
  } catch (error) {
    $('#logs-status').classList.add('error');
    $('#logs-status').textContent = `Couldn’t read logs: ${error.name === 'AbortError' ? 'request timed out' : error.message}. Showing the last result; click Refresh now to try again.`;
  } finally {
    clearTimeout(timeout);
    logsLoading = false;
    $('#refresh-logs').disabled = false;
    if (source !== $('#log-source').value || lines !== $('#log-lines').value) refreshLogs();
  }
}

function selectedTargets() {
  const messages = state.app.messages;
  return Array.isArray(messages.target_chat_guids) ? messages.target_chat_guids : messages.target_chat_guid ? [messages.target_chat_guid] : [];
}

function renderTargetGroups() {
  const selected = selectedTargets();
  const selectedKeys = new Set(selected.map(guid => guid.toLowerCase()));
  const groups = state.chats.filter(chat => chat.is_group);
  for (const guid of selected) {
    if (!groups.some(chat => chat.guid.toLowerCase() === guid.toLowerCase())) groups.push({ guid, name: 'Saved group chat (not in current list)' });
  }
  const term = $('#target-search').value.trim().toLowerCase();
  const all = $('#target-all').checked;
  $('#target-groups').innerHTML = groups.filter(chat => `${chat.name} ${chat.guid}`.toLowerCase().includes(term)).map(chat => `<label class="target-group"><input type="checkbox" data-target-group="${escapeHtml(chat.guid)}" ${selectedKeys.has(chat.guid.toLowerCase()) ? 'checked' : ''} ${all ? 'disabled' : ''}><span><strong>${escapeHtml(groupName(chat.guid, groups))}</strong><small data-developer>${escapeHtml(chat.guid)}</small></span></label>`).join('') || '<p class="empty">No matching group chats. Refresh the list, or try the other loading method below.</p>';
  $('#target-selection-summary').textContent = all ? 'All group chats are allowed; trigger rules still apply.' : `${selected.length} selected. With none selected, AI requests in group chats are ignored.`;
}

async function loadTargetGroups() {
  if (targetQueryRunning) return;
  targetQueryRunning = true;
  $('#refresh-targets').disabled = true;
  $('#refresh-forward-chats').disabled = true;
  $('#forward-chat-status').textContent = 'Loading group chats from Messages…';
  $('#target-load-status').textContent = 'Looking up group chats with AppleScript. The first time, macOS may ask to allow controlling Messages…';
  try {
    state.chats = (await api('/api/chats/applescript', { method: 'POST', body: '{}' })).chats;
    if (!state.chats.some(chat => chat.is_group)) {
      state.chats = (await api('/api/chats')).chats;
    }
    chatLoadMessage = `Loaded ${state.chats.filter(chat => chat.is_group).length} group chats. Search by name and tick the ones you want.`;
    $('#target-load-status').textContent = chatLoadMessage;
    renderChats();
  } catch (error) {
    try {
      state.chats = (await api('/api/chats')).chats;
      chatLoadMessage = `Loaded ${state.chats.filter(chat => chat.is_group).length} group chats using the backup method.`;
      $('#target-load-status').textContent = chatLoadMessage;
      renderChats();
    } catch (fallbackError) {
      chatLoadMessage = `Couldn’t load group chats: ${fallbackError.message}. Check Full Disk Access and Messages automation permissions, then refresh. Your saved selections are kept.`;
      $('#target-load-status').textContent = chatLoadMessage;
      renderChats();
    }
  } finally {
    targetQueryRunning = false;
    $('#refresh-targets').disabled = false;
    $('#refresh-forward-chats').disabled = false;
    $('#forward-chat-status').textContent = chatLoadMessage;
  }
}

function applyDeveloperMode() {
  document.body.classList.toggle('developer-mode', developerMode);
  $('#developer-mode').checked = developerMode;
  if (!developerMode && $('.tab.active')?.dataset.panel === 'advanced') activatePanel('overview');
}

function routeGroups(route, side) {
  const values = route[`${side}_chat_guids`] ?? [route[`${side}_chat_guid`]];
  return [...new Map((Array.isArray(values) ? values : []).filter(value => typeof value === 'string' && value.trim())
    .map(value => [value.trim().toLowerCase(), value.trim()])).values()];
}

function groupName(guid, groups = state.chats.filter(chat => chat.is_group)) {
  const group = groups.find(chat => chat.guid.toLowerCase() === guid.toLowerCase());
  if (!group) return 'Saved group chat (name not loaded yet)';
  const name = group.name && group.name !== group.guid ? group.name : 'Unnamed group chat';
  const duplicates = groups.filter(chat => (chat.name || 'Unnamed group chat') === (group.name || 'Unnamed group chat'));
  return duplicates.length > 1 ? `${name} · ${duplicates.findIndex(chat => chat.guid === group.guid) + 1}` : name;
}

function renderGroupPicker(kind, index, side, selected, blocked = []) {
  selected = selected.filter(guid => typeof guid === 'string' && guid.trim());
  const groups = state.chats.filter(chat => chat.is_group);
  const selectedKeys = new Set(selected.map(guid => guid.toLowerCase()));
  const blockedKeys = new Set(blocked.map(guid => guid.toLowerCase()));
  const missing = selected.filter(guid => !groups.some(chat => chat.guid.toLowerCase() === guid.toLowerCase()));
  const choices = [...groups, ...missing.map(guid => ({ guid, name: '', missing: true }))];
  const key = `${kind}-${index}-${side}`;
  const names = selected.map(guid => groupName(guid));
  const summary = names.length ? names.join('、') : 'Click to choose group chats';
  return `<details class="group-picker" data-picker-key="${key}"><summary><span>${escapeHtml(summary)}</span><small>${selected.length ? `${selected.length} selected` : 'Choose'}</small></summary>
    <div class="picker-content"><input type="search" data-picker-search="${key}" aria-label="Search ${kind === 'trigger' ? 'applicable' : side === 'source' ? 'source' : 'destination'} group chats" placeholder="Search by group name…">
    <div class="picker-options">${choices.map(chat => {
      const checked = selectedKeys.has(chat.guid.toLowerCase());
      const disabled = blockedKeys.has(chat.guid.toLowerCase()) && !checked;
      const members = chat.participant_count ?? chat.participants?.length;
      return `<label class="picker-option" data-picker-name="${escapeHtml(`${groupName(chat.guid)} ${chat.guid}`.toLowerCase())}"><input type="checkbox" data-group-kind="${kind}" data-index="${index}" data-group-side="${side}" value="${escapeHtml(chat.guid)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span><strong>${escapeHtml(groupName(chat.guid))}</strong><small>${chat.missing ? 'Saved selection kept; refresh to show its name' : disabled ? 'Chosen on the other side; can’t forward back to the same group' : members ? `${members} members` : 'Messages group chat'}</small><small data-developer>${escapeHtml(chat.guid)}</small></span></label>`;
    }).join('') || '<p class="empty">No group chats yet. Click “Refresh group chats” and allow access when macOS asks.</p>'}</div>
    <p class="hint">Ticked chats are added to this rule. Click the box above again to close the list.</p></div></details>`;
}

function renderForwardPreview() {
  const route = state.app.forwarding?.routes?.[0];
  const guid = route ? routeGroups(route, 'source')[0] : '';
  const values = { source_group: route?.source_group_name || (guid && t(groupName(guid))) || t('Sample work group'), sender: t('Sample sender'), message: t('Got it, meeting at 3pm.'), source_chat_guid: t('(group chat ID)') };
  const template = route?.template || $('#forwarding-template').value || defaultForwardTemplate;
  $('#forwarding-preview').textContent = template.replace(/\{(source_group|sender|message|source_chat_guid)\}/g, (_, key) => values[key]);
  $('#forwarding-state').textContent = $('#forwarding-enabled').checked
    ? 'On: after you save and restart, messages are forwarded by the active rules below.'
    : 'Off: rules are kept, but nothing is forwarded.';
}

function validateForwardingSelections() {
  for (const [index, route] of (state.app.forwarding?.routes || []).entries()) {
    const sources = routeGroups(route, 'source');
    const targets = routeGroups(route, 'target');
    const name = route.name || `Rule ${index + 1}`;
    if (!sources.length) throw new Error(`“${name}” has no source group yet. Choose where messages come from.`);
    if (!targets.length) throw new Error(`“${name}” has no destination group yet. Choose where messages go.`);
    if (targets.every(guid => sources.some(source => source.toLowerCase() === guid.toLowerCase()))) throw new Error(`“${name}” can’t have all destination groups the same as its source groups.`);
  }
}
const runtimeFields = [
  ['imsg', 'command', 'imsg executable'],
  ['imsg', 'rpc_timeout_ms', 'RPC timeout (ms)'],
  ['imsg', 'watch_debounce_ms', 'Watch debounce (ms)'],
  ['imsg', 'watch_buffer_limit', 'Watch buffer size'],
  ['imsg', 'reconnect_delay_ms', 'Reconnect delay (ms)'],
  ['debug_database', 'enabled', 'Enable per-sender debug database'],
  ['debug_database', 'path', 'Debug database path'],
  ['web_search', 'engine', 'Search engine'],
  ['web_search', 'timeout_ms', 'Search timeout (ms)'],
  ['web_search', 'top_n', 'Number of results'],
  ['web_search', 'fetch_pages', 'Read page content']
];

function renderRuntimeFields() {
  const groups = [
    ['imsg', 'iMessage connection', 'Message watching, request timeouts and reconnecting.'],
    ['web_search', 'Web search', 'Number of results, search timeout and reading page content.'],
    ['debug_database', 'Debug database', 'Debug records saved per sender.']
  ];
  const switchDescriptions = {
    enabled: 'Records each sender’s messages and results to help with troubleshooting.',
    fetch_pages: 'After searching, also read the pages to give answers more context.'
  };
  const renderField = ([group, key, label]) => {
    const value = state.app[group]?.[key];
    const attributes = `data-runtime-group="${group}" data-runtime-key="${key}"`;
    if (key in switchDescriptions) {
      return `<label class="switch-row"><span><strong>${label}</strong><small>${switchDescriptions[key]}</small></span><input ${attributes} type="checkbox" ${value ? 'checked' : ''}></label>`;
    }
    const type = ['command', 'path', 'engine'].includes(key) ? 'text' : 'number';
    const placeholder = key === 'command' ? ' placeholder="Blank uses the bundled vendor/imsg/imsg"' : '';
    return `<label${['command', 'path'].includes(key) ? ' class="span-two"' : ''}>${label}<input ${attributes} type="${type}" value="${escapeHtml(value ?? '')}"${placeholder}></label>`;
  };
  $('#runtime-fields').innerHTML = groups.map(([group, title, description]) => {
    const fields = runtimeFields.filter(([fieldGroup]) => fieldGroup === group);
    const inputs = fields.filter(([, key]) => !(key in switchDescriptions));
    const switches = fields.filter(([, key]) => key in switchDescriptions);
    return `<section class="runtime-section"><div class="runtime-heading"><h3>${title}</h3><p>${description}</p></div><div class="form-grid">${inputs.map(renderField).join('')}</div>${switches.length ? `<div class="switch-grid">${switches.map(renderField).join('')}</div>` : ''}</section>`;
  }).join('');
}

function notify(message, error = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.className = error ? "visible error" : "visible";
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { toast.className = ""; }, 3600);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-Bridge-Token": authToken,
      ...(options.headers || {})
    }
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
  return body;
}

function setDirty(value = true) {
  state.dirty = value;
  $("#save-state").textContent = value ? "Unsaved changes" : "Saved";
  $("#save-button").hidden = !value;
  document.body.dataset.dirty = String(Boolean(value));
  renderOverview();
}

function ensurePath(object, key, fallback) {
  if (!object[key] || typeof object[key] !== "object") object[key] = fallback;
  return object[key];
}

function escapeHtml(value) {
  const replacements = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, (char) => replacements[char]);
}

function renderTimezones(selected) {
  const zones = [
    ['Asia/Shanghai', 'China · Beijing / Shanghai'],
    ['Asia/Hong_Kong', 'China · Hong Kong'],
    ['Asia/Taipei', 'China · Taipei'],
    ['Asia/Singapore', 'Singapore'],
    ['Asia/Tokyo', 'Japan · Tokyo'],
    ['Asia/Seoul', 'South Korea · Seoul'],
    ['Asia/Bangkok', 'Thailand · Bangkok'],
    ['Asia/Kolkata', 'India · New Delhi'],
    ['Asia/Dubai', 'UAE · Dubai'],
    ['Europe/London', 'UK · London'],
    ['Europe/Paris', 'France · Paris'],
    ['Europe/Berlin', 'Germany · Berlin'],
    ['America/New_York', 'US · New York (Eastern)'],
    ['America/Chicago', 'US · Chicago (Central)'],
    ['America/Denver', 'US · Denver (Mountain)'],
    ['America/Los_Angeles', 'US · Los Angeles (Pacific)'],
    ['America/Toronto', 'Canada · Toronto'],
    ['America/Vancouver', 'Canada · Vancouver'],
    ['America/Sao_Paulo', 'Brazil · São Paulo'],
    ['Australia/Sydney', 'Australia · Sydney'],
    ['Australia/Melbourne', 'Australia · Melbourne'],
    ['Pacific/Auckland', 'New Zealand · Auckland'],
    ['UTC', 'Coordinated Universal Time']
  ];
  if (!zones.some(([zone]) => zone === selected)) zones.unshift([selected, `Current setting · ${selected}`]);
  const now = new Date();
  $('#model-timezone').innerHTML = zones.map(([zone, label]) => {
    let offset = '';
    try {
      offset = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
        .formatToParts(now).find(part => part.type === 'timeZoneName')?.value.replace('GMT', 'UTC') || '';
    } catch { offset = 'Invalid time zone, choose again'; }
    return `<option value="${escapeHtml(zone)}">${escapeHtml(label)} (${escapeHtml(offset)})</option>`;
  }).join('');
  $('#model-timezone').value = selected;
}

function renderUsers() {
  const users = state.app.messages.allowed_direct_users || [];
  $('#user-list').innerHTML = users.length
    ? users.map((user, index) => {
      const name = String(user ?? '').trim();
      return `<li class="chip"><span${name ? ' data-no-i18n' : ''}>${escapeHtml(name || 'Blank entry')}</span><button data-remove-user="${index}" aria-label="${escapeHtml(name ? `Remove ${name}` : 'Remove blank entry')}"><svg class="icon" aria-hidden="true"><use href="#icon-remove"></use></svg></button></li>`;
    }).join('')
    : '<li class="chip-empty">No specific users added</li>';
}

// Adds what is typed in the allowlist box. Save calls this too, so an entry isn't lost if “Add” wasn't clicked.
function addTypedUsers() {
  const input = $('#new-user'), typed = splitList(input.value);
  input.value = '';
  if (!typed.length) return;
  const users = state.app.messages.allowed_direct_users;
  for (const user of typed) if (!users.some(saved => String(saved).trim().toLowerCase() === user.toLowerCase())) users.push(user);
  renderUsers(); setDirty();
}

const routeDefaults = {
  local: { provider: 'hermes-ollama', fallbacks: ['nvidia', 'openai'] },
  nvidia: { provider: 'hermes-nvidia', fallbacks: ['openai'] },
  openai: { provider: 'hermes', fallbacks: [] }
};

function renderModelRouting() {
  const routing = state.app.model?.routing || {};
  $('#model-routing-enabled').checked = routing.enabled === true;
  $('#route-default').value = routing.default_route || 'local';
  for (const [name, defaults] of Object.entries(routeDefaults)) {
    const current = routing.routes?.[name]?.provider || defaults.provider;
    const profiles = [...new Set([...state.profiles, current])];
    $(`#route-${name}-provider`).innerHTML = profiles.map(profile => `<option value="${escapeHtml(profile)}">${escapeHtml(profileLabel(profile))}${state.profiles.includes(profile) ? '' : ' (not set up)'}</option>`).join('');
    $(`#route-${name}-provider`).value = current;
  }
}

function renderTriggers() {
  const trigger = ensurePath(state.app.messages, "trigger", { default: {}, routes: [] });
  if (!Array.isArray(trigger.routes)) trigger.routes = [];
  $("#triggers-body").innerHTML = trigger.routes.length
    ? trigger.routes.map((route, index) => `
      <tr>
        <td data-label="Name"><input data-trigger-field="name" data-index="${index}" value="${escapeHtml(route.name || "")}"></td>
        <td data-label="Group chats">${renderGroupPicker('trigger', index, 'chat', route.chat_guids || [])}<label data-developer>Enter GUIDs manually<input list="chat-options" data-trigger-field="chat_guid" data-index="${index}" value="${escapeHtml((route.chat_guids || []).join(', '))}"></label></td>
        <td data-label="Keywords"><input data-trigger-field="keywords" data-index="${index}" value="${escapeHtml((route.keywords || []).join(", "))}"></td>
        <td data-label="On" class="toggle-cell"><input data-trigger-field="enabled" data-index="${index}" type="checkbox" aria-label="On" ${route.enabled !== false ? "checked" : ""}></td>
        <td class="action-cell"><button class="danger" data-remove-trigger="${index}">Delete</button></td>
      </tr>`).join("")
    : '<tr class="empty-row"><td colspan="5" class="empty">No group-specific triggers yet</td></tr>';
}

function renderForwarding() {
  const forwarding = ensurePath(state.app, "forwarding", {
    enabled: false,
    template: "[转发自 {source_group}]\n发送者：{sender}\n消息：{message}",
    routes: []
  });
  if (!Array.isArray(forwarding.routes)) forwarding.routes = [];
  const open = new Map($$('#forwarding-body details[open]').map(element => [element.dataset.pickerKey, element.querySelector('input[type="search"]')?.value || '']));
  $('#forwarding-body').innerHTML = forwarding.routes.length ? forwarding.routes.map((route, index) => {
    const source = routeGroups(route, 'source'), target = routeGroups(route, 'target');
    return `<section class="forward-route" aria-label="Forwarding rule ${index + 1}">
      <div class="forward-route-heading"><span class="rule-number">${String(index + 1).padStart(2, '0')}</span><label class="route-name">Rule name<input aria-label="Rule ${index + 1} name" data-forward-field="name" data-index="${index}" value="${escapeHtml(route.name || '')}" placeholder="e.g. Sync work group messages"></label><label class="inline-toggle"><input data-forward-field="enabled" data-index="${index}" type="checkbox" ${route.enabled !== false ? 'checked' : ''}>Rule on</label><button class="danger" data-remove-forward="${index}" aria-label="Delete rule ${index + 1}">Delete</button></div>
      <div class="forward-direction"><div><p class="picker-label">From these groups</p>${renderGroupPicker('forward', index, 'source', source, target)}</div><span class="direction-arrow" aria-hidden="true">→</span><div><p class="picker-label">Forward to these groups</p>${renderGroupPicker('forward', index, 'target', target, source)}</div></div>
      <p class="hint">${source.length && target.length ? `${source.length} source → ${target.length} destination group${target.length === 1 ? '' : 's'}` : 'Choose source groups first, then destinations. You can pick several on each side.'} · ${route.include_own_messages === true ? 'Includes my own messages' : 'Only other members’ messages'}${route.enabled === false ? ' · this rule is paused' : ''}</p>
      <div class="forward-details" data-developer><h3>Rule details</h3><div class="form-grid">
        <label>Source group GUIDs (comma-separated)<input data-forward-field="source" data-index="${index}" value="${escapeHtml(source.join(', '))}"></label>
        <label>Destination group GUIDs (comma-separated)<input data-forward-field="target" data-index="${index}" value="${escapeHtml(target.join(', '))}"></label>
        <label>Override source group name<input data-forward-field="source_group_name" data-index="${index}" value="${escapeHtml(route.source_group_name || '')}" placeholder="Blank uses the real group name"></label>
        <label class="inline-toggle"><input type="checkbox" data-forward-field="include_own_messages" data-index="${index}" ${route.include_own_messages === true ? 'checked' : ''}>Also forward my own messages</label>
        <label class="span-two">Template for this rule<textarea data-forward-field="template" data-index="${index}" rows="3" placeholder="Blank uses the default template">${escapeHtml(route.template || '')}</textarea></label>
      </div></div></section>`;
  }).join('') : '<div class="forward-empty"><h3>No forwarding rules yet</h3><p>For example: copy messages from “Work discussion” to “Message digest”.</p><p>Click “Add forwarding rule” below to start.</p></div>';
  for (const [key, term] of open) {
    const picker = $$('#forwarding-body details').find(element => element.dataset.pickerKey === key);
    if (picker) { picker.open = true; picker.querySelector('input[type="search"]').value = term; filterGroupPicker(picker, term); }
  }
  renderForwardPreview();
}

function filterGroupPicker(picker, term) {
  picker.querySelectorAll('[data-picker-name]').forEach(option => { option.hidden = !option.dataset.pickerName.includes(term.trim().toLowerCase()); });
}

function renderChats() {
  renderTargetGroups();
  renderForwarding();
  renderTriggers();
  renderPromptRules();
  renderPromptPreviewChats();
  renderOverview();
  $('#forward-chat-status').textContent = chatLoadMessage;
  $('#chat-options').innerHTML = state.chats.filter(chat => chat.is_group).map(chat => `<option value="${escapeHtml(chat.guid)}">${escapeHtml(chat.name)}</option>`).join('');
  const term = $("#chat-search").value.trim().toLowerCase();
  const chats = state.chats
    .filter((chat) => chat.is_group)
    .filter((chat) => !term || [chat.name, chat.guid, ...(chat.participants || [])].join(" ").toLowerCase().includes(term));
  $("#chat-count").textContent = `${chats.length} group chats`;
  $("#chat-list").innerHTML = chats.length
    ? chats.map((chat) => `
      <article class="chat-item">
        <div><div class="chat-name">${escapeHtml(groupName(chat.guid))}</div><div class="chat-meta">${chat.participant_count ?? chat.participants?.length ?? 0} members</div></div>
        <div class="chat-guid" data-developer>${escapeHtml(chat.guid)}</div>
        <div class="chat-actions"><button class="secondary" data-use-target="${escapeHtml(chat.guid)}">Use for AI replies</button><button class="secondary" data-use-trigger="${escapeHtml(chat.guid)}" data-chat-name="${escapeHtml(chat.name)}">Add trigger</button><button class="secondary" data-developer data-copy-guid="${escapeHtml(chat.guid)}">Copy GUID</button></div>
      </article>`).join("")
    : '<p class="empty">No matching group chats.</p>';
}

function populateForms() {
  const messages = ensurePath(state.app, "messages", {});
  if (!Array.isArray(messages.allowed_direct_users)) messages.allowed_direct_users = [];
  const trigger = ensurePath(messages, 'trigger', {});
  if (!trigger.default) { trigger.default = { enabled: trigger.enabled ?? false, keywords: trigger.keywords || ['@AI'], case_sensitive: trigger.case_sensitive ?? false, strip_keyword: trigger.strip_keyword ?? true }; }
  const defaults = trigger.default;
  $('#target-all').checked = messages.group_scope ? messages.group_scope === 'all' : selectedTargets().length === 0;
  renderTargetGroups();
  $('#default-keywords').value = (defaults.keywords || ['@AI']).join(', ');
  $('#default-enabled').checked = defaults.enabled === true;
  $('#default-case').checked = defaults.case_sensitive === true;
  $('#default-strip').checked = defaults.strip_keyword !== false;
  renderProfileOptions();
  $('#system-prompt').value = state.app.model?.system_prompt || '';
  defaultPromptMode = null;
  resetPromptRuleState();
  promptJsonDirty = false;
  $('#prompt-json').value = JSON.stringify(state.prompt_routes || { routes: [] }, null, 2);
  renderPrompts();
  const history = ensurePath(state.app, "history", {});
  const model = ensurePath(state.app, "model", {});
  const forwarding = ensurePath(state.app, "forwarding", {});
  const nativeReply = ensurePath(messages, "native_group_reply", {});
  $("#reply-prefix").value = messages.reply_prefix || "";
  $("#merge-window").value = messages.merge_window_ms ?? 1500;
  $("#history-turns").value = history.max_turns ?? 6;
  renderTimezones(model.timezone || "Asia/Shanghai");
  $("#auto-reply").checked = messages.auto_reply === true;
  $("#enable-direct").checked = messages.enable_direct_messages === true;
  $("#include-own").checked = messages.include_own_messages !== false;
  $("#interrupt").checked = messages.interrupt_on_new_message === true;
  $("#plain-text").checked = messages.plain_text === true;
  $("#split-code").checked = messages.split_code_blocks === true;
  $("#native-reply").checked = nativeReply.enabled === true;
  $("#forwarding-enabled").checked = forwarding.enabled === true;
  $("#forwarding-template").value = forwarding.template || defaultForwardTemplate;
  $("#provider-profile").textContent = state.profile;
  $("#provider-label").value = state.provider.label || "";
  $("#provider-type").value = state.provider.type || "";
  $("#provider-base-url").value = state.provider.base_url || state.provider.url || "";
  $("#provider-model").value = state.provider.model || "";
  $("#provider-max-tokens").value = state.provider.max_tokens ?? "";
  $("#provider-timeout").value = state.provider.timeout_ms ?? "";
  $("#provider-temperature").value = state.provider.temperature ?? "";
  $("#hermes-continuity").checked = state.provider.hermes_session_continuity === true;
  $("#provider-tools").checked = state.provider.tools_enabled === true;
  $("#web-search").checked = state.app.web_search?.enabled === true;
  $("#metric-model").textContent = state.provider.model || "Not set";
  $("#metric-profile").textContent = profileLabel(state.profile);
  $("#metric-auto-reply").textContent = messages.auto_reply ? "On" : "Off";
  $("#metric-history").textContent = String(history.max_turns ?? 6);
  $("#app-json").value = JSON.stringify(state.app, null, 2);
  $("#provider-json").value = JSON.stringify(state.provider, null, 2);
  renderUsers();
  renderTriggers();
  renderForwarding();
  renderRuntimeFields();
  renderModelRouting();
  renderOverview();
}

function collectForms() {
  const messages = ensurePath(state.app, "messages", {});
  const history = ensurePath(state.app, "history", {});
  const model = ensurePath(state.app, "model", {});
  const forwarding = ensurePath(state.app, "forwarding", {});
  const nativeReply = ensurePath(messages, "native_group_reply", {});
  const webSearch = ensurePath(state.app, "web_search", {});
  messages.group_scope = $('#target-all').checked ? 'all' : 'selected';
  messages.target_chat_guids = selectedTargets();
  delete messages.target_chat_guid;
  ensurePath(messages, 'trigger', {}).default = {
    ...messages.trigger?.default,
    enabled: $('#default-enabled').checked,
    keywords: splitList($('#default-keywords').value),
    case_sensitive: $('#default-case').checked,
    strip_keyword: $('#default-strip').checked
  };
  model.system_prompt = $('#system-prompt').value;
  if ($('#new-api-key').value) state.provider.api_key = $('#new-api-key').value;
  messages.reply_prefix = $("#reply-prefix").value;
  messages.merge_window_ms = Number($("#merge-window").value);
  history.max_turns = Number($("#history-turns").value);
  model.timezone = $("#model-timezone").value;
  messages.auto_reply = $("#auto-reply").checked;
  messages.enable_direct_messages = $("#enable-direct").checked;
  messages.include_own_messages = $("#include-own").checked;
  messages.interrupt_on_new_message = $("#interrupt").checked;
  messages.plain_text = $("#plain-text").checked;
  messages.split_code_blocks = $("#split-code").checked;
  nativeReply.enabled = $("#native-reply").checked;
  forwarding.enabled = $("#forwarding-enabled").checked;
  forwarding.template = $("#forwarding-template").value;
  state.provider.label = $("#provider-label").value;
  state.provider.model = $("#provider-model").value;
  if ($("#provider-max-tokens").value) state.provider.max_tokens = Number($("#provider-max-tokens").value);
  if ($("#provider-timeout").value) state.provider.timeout_ms = Number($("#provider-timeout").value);
  if ($("#provider-temperature").value) state.provider.temperature = Number($("#provider-temperature").value);
  state.provider.hermes_session_continuity = $("#hermes-continuity").checked;
  state.provider.tools_enabled = $("#provider-tools").checked;
  webSearch.enabled = $("#web-search").checked;
  if (model.routing || $('#model-routing-enabled').checked) {
    const routing = ensurePath(model, 'routing', {});
    routing.enabled = $('#model-routing-enabled').checked;
    routing.default_route = $('#route-default').value;
    const routes = ensurePath(routing, 'routes', {});
    for (const [name, defaults] of Object.entries(routeDefaults)) {
      routes[name] = { ...defaults, ...routes[name], provider: $(`#route-${name}-provider`).value };
    }
  }
}

function activatePanel(name) {
  if (name === 'advanced' && !developerMode) return;
  if (name === 'advanced') {
    addTypedUsers();
    collectForms();
    $('#app-json').value = JSON.stringify(state.app, null, 2);
    $('#provider-json').value = JSON.stringify(state.provider, null, 2);
  }
  $$(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.panel === name));
  $$(".panel").forEach((panel) => panel.classList.toggle("active", panel.dataset.panel === name));
  if (name === 'logs') refreshLogs();
  if (name === 'overview') { renderOverview(); refreshStatus(); }
}

function bindEvents() {
  applyDeveloperMode();
  $('#developer-mode').addEventListener('change', event => {
    developerMode = event.target.checked;
    if (!developerMode && promptJsonDirty) {
      try { applyPromptJson(); } catch (error) { developerMode = true; event.target.checked = true; notify(`Fix the prompt JSON first: ${error.message}`, true); return; }
    }
    if (!developerMode && $('.tab.active')?.dataset.panel === 'advanced') {
      // Never discard pending raw edits when hiding the developer-only panel.
      try {
        const app = JSON.parse($('#app-json').value);
        const provider = JSON.parse($('#provider-json').value);
        if (!app || Array.isArray(app) || typeof app !== 'object' || !provider || Array.isArray(provider) || typeof provider !== 'object') throw new Error('The top level must be an object');
        assertProviderEndpointLocked(provider);
        state.app = app;
        state.provider = provider;
        populateForms();
      } catch (error) { developerMode = true; event.target.checked = true; notify(`Fix the JSON first: ${error.message}`, true); return; }
    }
    applyDeveloperMode();
    try { localStorage.setItem('bridge.developerMode', String(developerMode)); } catch {}
    notify(developerMode ? 'Developer settings shown. Changes still need to be saved.' : 'Switched to simple mode. Your settings are unchanged.');
  });
  $$(".tab").forEach((tab) => tab.addEventListener("click", () => activatePanel(tab.dataset.panel)));
  $('#workspace').addEventListener('click', event => { const button = event.target.closest('[data-go]'); if (button) activatePanel(button.dataset.go); });
  $('#workspace').addEventListener('paste', event => {
    if (event.target.dataset.promptField !== 'senders' && event.target.id !== 'new-user') return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text || !/[\r\n]/.test(text)) return;
    event.preventDefault();
    const input = event.target;
    input.setRangeText(text.replace(/[\r\n]+/g, ', '), input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $("#workspace").addEventListener("input", (event) => {
    if (event.target.closest('[data-panel="logs"]')) return;
    if (event.target.matches('#prompt-preview-type, #prompt-preview-sender, #prompt-preview-chat')) { invalidatePromptPreview(); return; }
    if (event.target.matches('#prompt-file-text')) { promptFileDirty = true; $('#prompt-file-state').textContent = 'Unsaved changes. Click “Save file”; the match check still uses the saved version.'; invalidatePromptPreview(); renderOverview(); return; }
    if (event.target.id === 'prompt-json') { promptJsonDirty = true; $('#prompt-rules').inert = true; $('#prompt-default-source').closest('article').inert = true; $('#add-prompt-rule').disabled = true; invalidatePromptPreview(); setDirty(); return; }
    if (event.target.id === 'prompt-default-source' || ['scope', 'source'].includes(event.target.dataset.promptField)) return;
    if (event.target.id === 'default-prompt-text') { state.prompt_routes.default_system_prompt = event.target.value; defaultPromptMode = 'text'; delete state.prompt_routes.default_prompt_file; syncPromptJson(); setDirty(); return; }
    if (event.target.id === 'prompt-default-file') { state.prompt_routes.default_prompt_file = event.target.value; syncPromptJson(); renderPrompts(); setDirty(); return; }
    if (event.target.dataset.promptField) {
      const input = event.target, field = input.dataset.promptField;
      const route = state.prompt_routes.routes[Number(input.dataset.promptIndex)];
      route[field] = field === 'senders' ? splitList(input.value) : input.type === 'checkbox' ? input.checked : input.value;
      if (field === 'system_prompt') { promptRuleModes.set(route, 'text'); delete route.prompt_file; }
      if (field === 'prompt_file') input.closest('.prompt-rule').querySelector('[data-edit-prompt-file]').dataset.editPromptFile = input.value;
      editedPromptRules.add(route);
      updatePromptRuleLine(input.closest('.prompt-rule'), route);
      syncPromptJson(); setDirty(); return;
    }
    if (event.target.matches("#app-json, #provider-json, #prompt-json")) { setDirty(); return; }
    if (event.target.dataset.pickerSearch) { filterGroupPicker(event.target.closest('.group-picker'), event.target.value); return; }
    if (event.target.dataset.groupKind) return;
    if (event.target.dataset.forwardField) {
      const input = event.target;
      const route = state.app.forwarding.routes[Number(input.dataset.index)];
      const field = input.dataset.forwardField;
      if (field === 'source' || field === 'target') {
        route[`${field}_chat_guids`] = splitList(input.value);
        delete route[`${field}_chat_guid`];
      } else route[field] = input.type === 'checkbox' ? input.checked : input.value;
      setDirty(); renderForwardPreview(); return;
    }
    if (event.target.matches("#chat-search, #target-search, #profile-select, #prompt-file-select") || event.target.dataset.targetGroup) return;
    if (event.target.dataset.runtimeGroup) {
      const input = event.target;
      ensurePath(state.app, input.dataset.runtimeGroup, {})[input.dataset.runtimeKey] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
      $('#app-json').value = JSON.stringify(state.app, null, 2);
    }
    collectForms();
    if (event.target.id === 'system-prompt') { invalidatePromptPreview(); $('#prompt-default-summary').textContent = event.target.value.trim() ? 'Custom Bridge default' : 'Built-in Bridge default'; }
    if (event.target.id === 'provider-label') renderProfileOptions();
    if (event.target.id === 'forwarding-template' || event.target.id === 'forwarding-enabled') renderForwardPreview();
    setDirty();
  });
  $("#workspace").addEventListener("change", (event) => {
    const target = event.target;
    const index = Number(target.dataset.index);
    if (target.id === 'prompt-default-source') {
      const config = state.prompt_routes;
      defaultPromptMode = target.value;
      if (target.value !== 'file') delete config.default_prompt_file;
      if (target.value !== 'text') delete config.default_system_prompt;
      if (target.value === 'text') config.default_system_prompt = $('#default-prompt-text').value;
      if (target.value === 'file') config.default_prompt_file = $('#prompt-default-file').value;
      syncPromptJson(); renderPrompts(); setDirty(); return;
    }
    if (target.id === 'prompt-preview-type') { $('#prompt-preview-chat-wrap').hidden = target.value === 'direct'; invalidatePromptPreview(); return; }
    if (['scope', 'source'].includes(target.dataset.promptField)) {
      const route = state.prompt_routes.routes[Number(target.dataset.promptIndex)];
      if (target.dataset.promptField === 'scope') {
        if (target.value === 'any') delete route.is_group_chat;
        else route.is_group_chat = target.value === 'group';
      } else {
        promptRuleModes.set(route, target.value);
        if (target.value === 'file') { delete route.system_prompt; route.prompt_file ||= ''; }
        else { delete route.prompt_file; route.system_prompt ||= ''; }
      }
      editedPromptRules.add(route);
      syncPromptJson(); renderPromptRules(); setDirty(); return;
    }
    if (target.dataset.promptField === 'enabled') {
      const route = state.prompt_routes.routes[Number(target.dataset.promptIndex)];
      if (promptRuleProblem(route)) expandPromptRule(route);
      renderPromptRules();
    }
    if (target.dataset.groupKind) {
      const side = target.dataset.groupSide;
      const forward = target.dataset.groupKind === 'forward';
      const prompt = target.dataset.groupKind === 'prompt';
      const route = forward ? state.app.forwarding.routes[index] : prompt ? state.prompt_routes.routes[index] : state.app.messages.trigger.routes[index];
      const field = forward ? `${side}_chat_guids` : 'chat_guids';
      const selected = forward ? routeGroups(route, side) : (route.chat_guids || []).filter(guid => typeof guid === 'string' && guid.trim());
      const values = selected.filter(guid => guid.toLowerCase() !== target.value.toLowerCase());
      if (target.checked) values.push(target.value);
      route[field] = values;
      if (forward) { delete route[`${side}_chat_guid`]; renderForwarding(); }
      else { const pickerKey = target.closest('details').dataset.pickerKey; if (prompt) { editedPromptRules.add(route); syncPromptJson(); renderPromptRules(); } else renderTriggers(); const picker = $$('[data-picker-key]').find(el => el.dataset.pickerKey === pickerKey); if (picker) picker.open = true; }
      $$('[data-group-kind]').find(input => input.dataset.groupKind === target.dataset.groupKind && input.dataset.index === target.dataset.index && input.dataset.groupSide === side && input.value === target.value)?.focus();
      setDirty(); return;
    }
    if (target.dataset.targetGroup) {
      const guids = selectedTargets().filter(guid => guid.toLowerCase() !== target.dataset.targetGroup.toLowerCase());
      if (target.checked) guids.push(target.dataset.targetGroup);
      state.app.messages.target_chat_guids = guids;
      state.app.messages.group_scope = 'selected';
      delete state.app.messages.target_chat_guid;
      renderTargetGroups(); setDirty();
    }
    if (target.id === 'target-all') { collectForms(); renderTargetGroups(); setDirty(); }
    if (target.dataset.triggerField) {
      const route = state.app.messages.trigger.routes[index];
      if (target.dataset.triggerField === "chat_guid") route.chat_guids = splitList(target.value);
      else if (target.dataset.triggerField === "keywords") route.keywords = splitList(target.value);
      else if (target.dataset.triggerField === "enabled") route.enabled = target.checked;
      else route[target.dataset.triggerField] = target.value;
    }
    if (target.dataset.forwardField) {
      const route = state.app.forwarding.routes[index];
      if (target.dataset.forwardField === "source") { route.source_chat_guids = splitList(target.value); delete route.source_chat_guid; }
      else if (target.dataset.forwardField === "target") { route.target_chat_guids = splitList(target.value); delete route.target_chat_guid; }
      else if (target.type === 'checkbox') route[target.dataset.forwardField] = target.checked;
      else route[target.dataset.forwardField] = target.value;
      if (['source', 'target', 'enabled', 'include_own_messages'].includes(target.dataset.forwardField)) renderForwarding();
      else renderForwardPreview();
    }
    if (target.dataset.triggerField || target.dataset.forwardField) setDirty();
  });
  $("#workspace").addEventListener("click", (event) => {
    const line = event.target.closest('.prompt-rule-main');
    const button = line ? line.closest('.prompt-rule').querySelector('[data-prompt-edit]') : event.target.closest("button");
    if (!button) return;
    if (button.dataset.promptEdit !== undefined) {
      const route = state.prompt_routes.routes[Number(button.dataset.promptEdit)];
      if (expandedPromptRules.has(route)) expandedPromptRules.delete(route); else expandPromptRule(route);
      renderPromptRules();
    }
    if (button.dataset.editPromptFile !== undefined) loadPromptEditor(button.dataset.editPromptFile);
    if (button.dataset.promptRemove !== undefined) {
      const index = Number(button.dataset.promptRemove), routes = state.prompt_routes.routes;
      expandedPromptRules.delete(routes.splice(index, 1)[0]);
      syncPromptJson(); renderPromptRules(); setDirty();
      ($(`[data-prompt-edit="${Math.min(index, routes.length - 1)}"]`) || $('#add-prompt-rule')).focus();
    }
    if (button.dataset.promptMove !== undefined) {
      const index = Number(button.dataset.promptMove), to = index + Number(button.dataset.direction), routes = state.prompt_routes.routes;
      if (to >= 0 && to < routes.length) { [routes[index], routes[to]] = [routes[to], routes[index]]; syncPromptJson(); renderPromptRules(); setDirty(); $(`[data-prompt-menu="${to}"]`).focus(); }
    }
    if (button.dataset.copyGuid) navigator.clipboard.writeText(button.dataset.copyGuid).then(() => notify('GUID copied')).catch(() => notify('Select and copy the GUID manually', true));
    if (button.dataset.removeUser !== undefined) {
      const index = Number(button.dataset.removeUser), users = state.app.messages.allowed_direct_users;
      users.splice(index, 1);
      renderUsers(); setDirty();
      ($(`[data-remove-user="${Math.min(index, users.length - 1)}"]`) || $('#new-user')).focus();
    }
    if (button.dataset.removeTrigger !== undefined) {
      state.app.messages.trigger.routes.splice(Number(button.dataset.removeTrigger), 1);
      renderTriggers(); setDirty();
    }
    if (button.dataset.removeForward !== undefined) {
      state.app.forwarding.routes.splice(Number(button.dataset.removeForward), 1);
      renderForwarding(); setDirty();
    }
    if (button.dataset.useTarget) {
      const guids = selectedTargets();
      if (!guids.some(guid => guid.toLowerCase() === button.dataset.useTarget.toLowerCase())) guids.push(button.dataset.useTarget);
      state.app.messages.target_chat_guids = guids;
      state.app.messages.group_scope = 'selected';
      delete state.app.messages.target_chat_guid;
      $('#target-all').checked = false;
      renderTargetGroups(); setDirty(); notify("Added to AI reply groups");
    }
    if (button.dataset.useTrigger) {
      const trigger = ensurePath(state.app.messages, "trigger", { default: {}, routes: [] });
      if (trigger.routes.some(route => (route.chat_guids || []).some(guid => guid.toLowerCase() === button.dataset.useTrigger.toLowerCase()))) {
        notify('This group already has a trigger rule; edit that row instead'); return;
      }
      trigger.routes.push({
        name: button.dataset.chatName || t("Group rule"),
        chat_guids: [button.dataset.useTrigger],
        is_group_chat: true,
        enabled: true,
        keywords: ["@AI"],
        case_sensitive: false,
        strip_keyword: true
      });
      renderTriggers(); setDirty(); notify("Group trigger rule added");
    }
  });
  $('#add-user').addEventListener('click', () => { addTypedUsers(); $('#new-user').focus(); });
  $('#new-user').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); addTypedUsers(); }
  });
  document.addEventListener('click', event => {
    for (const menu of $$('.row-menu[open]')) if (!menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    const menu = event.key === 'Escape' && $('.row-menu[open]');
    if (menu) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  $('#add-prompt-rule').addEventListener('click', () => {
    state.prompt_routes.routes.push({ name: t(`Custom rule ${state.prompt_routes.routes.length + 1}`), enabled: true, is_group_chat: true, chat_guids: [], senders: [], system_prompt: '' });
    const index = state.prompt_routes.routes.length - 1, route = state.prompt_routes.routes[index];
    editedPromptRules.add(route); expandPromptRule(route);
    syncPromptJson(); renderPromptRules(); setDirty();
    $(`[data-prompt-field="name"][data-prompt-index="${index}"]`).focus();
  });
  $('#new-library-prompt').addEventListener('click', () => openLibraryForm());
  $('#library-form').addEventListener('submit', saveLibraryPrompt);
  $('#library-cancel').addEventListener('click', closeLibraryForm);
  $('#library-list').addEventListener('click', event => {
    const apply = event.target.closest('[data-library-apply]');
    const edit = event.target.closest('[data-library-edit]');
    const remove = event.target.closest('[data-library-delete]');
    if (apply) openLibraryApply(apply.dataset.libraryApply);
    else if (edit) openLibraryForm(libraryPrompts.find(prompt => prompt.id === edit.dataset.libraryEdit));
    else if (remove) deleteLibraryPrompt(remove.dataset.libraryDelete);
  });
  $('#library-apply-search').addEventListener('input', event => renderLibraryApplyGroups(event.target.value));
  $('#library-apply-groups').addEventListener('change', updateLibraryApplyCount);
  $('#library-apply-senders').addEventListener('input', updateLibraryApplyCount);
  $('#library-apply-run').addEventListener('click', runLibraryApply);
  $('#library-apply-cancel').addEventListener('click', () => { libraryApplyId = null; $('#library-apply').hidden = true; });
  $('#apply-prompt-json').addEventListener('click', () => {
    try { applyPromptJson(); setDirty(); notify('Prompt JSON applied to the form. Save to make it take effect.'); }
    catch (error) { notify(`Invalid prompt JSON: ${error.message}`, true); }
  });
  $('#prompt-default-open-file').addEventListener('click', () => loadPromptEditor($('#prompt-default-file').value));
  $('#preview-prompt').addEventListener('click', async () => {
    const button = $('#preview-prompt');
    let request;
    try {
      if (promptJsonDirty) applyPromptJson();
      collectForms(); validatePromptSelections();
      request = ++promptPreviewRequest;
      button.disabled = true;
      const result = await api('/api/prompt-preview', { method: 'POST', body: JSON.stringify({ prompt_routes: state.prompt_routes, system_prompt: state.app.model?.system_prompt || '', message: { sender: $('#prompt-preview-sender').value, chat_guid: $('#prompt-preview-type').value === 'group' ? $('#prompt-preview-chat').value : '', is_group_chat: $('#prompt-preview-type').value === 'group' } }) });
      if (request !== promptPreviewRequest) return;
      $('#prompt-preview-result').hidden = false;
      $('#prompt-preview-title').textContent = result.index === null ? 'Uses the default prompt' : `Matches rule ${result.index + 1}: ${result.name}`;
      $('#prompt-preview-source').textContent = result.source.type === 'file' ? `Source file: ${result.source.value}` : result.source.type === 'base' ? 'Source: Bridge default (custom or built-in)' : 'Source: text written here';
      $('#prompt-preview-warning').textContent = [...(result.warnings || []), ...(promptFileDirty ? ['The file has unsaved changes; showing the saved version.'] : [])].join('\n');
      $('#prompt-preview-content').textContent = result.prompt;
    } catch (error) { if (request === undefined || request === promptPreviewRequest) notify(`Couldn’t check the match: ${error.message}`, true); }
    finally { button.disabled = false; }
  });
  $("#add-trigger").addEventListener("click", () => {
    ensurePath(state.app.messages, "trigger", { default: {}, routes: [] }).routes.push({ name: t("New rule"), chat_guids: [], is_group_chat: true, enabled: true, keywords: ["@AI"], case_sensitive: false, strip_keyword: true });
    renderTriggers(); setDirty();
  });
  $("#add-forwarding").addEventListener("click", () => {
    ensurePath(state.app, "forwarding", { routes: [] }).routes.push({ name: t(`Forwarding rule ${state.app.forwarding.routes.length + 1}`), enabled: true, source_chat_guids: [], target_chat_guids: [], include_own_messages: false });
    renderForwarding(); setDirty();
  });
  $("#chat-search").addEventListener("input", renderChats);
  $('#target-search').addEventListener('input', renderTargetGroups);
  $('#refresh-targets').addEventListener('click', loadTargetGroups);
  $('#refresh-forward-chats').addEventListener('click', loadTargetGroups);
  $("#refresh-chats").addEventListener("click", async () => {
    const button = $("#refresh-chats");
    button.disabled = true; button.textContent = "Loading…";
    try {
      state.chats = (await api("/api/chats")).chats;
      chatLoadMessage = `Loaded ${state.chats.filter(chat => chat.is_group).length} group chats.`;
      renderChats(); notify("Group chat list refreshed");
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; button.textContent = "Try another method"; }
  });
  $("#apply-json").addEventListener("click", () => {
    try {
      const app = JSON.parse($("#app-json").value);
      const provider = JSON.parse($("#provider-json").value);
      if (!app || Array.isArray(app) || typeof app !== 'object' || !provider || Array.isArray(provider) || typeof provider !== 'object') throw new Error('The top level must be an object');
      assertProviderEndpointLocked(provider);
      applyPromptJson();
      state.app = app;
      state.provider = provider;
      populateForms(); setDirty(); notify("JSON applied to the form");
    } catch (error) { notify(`JSON error: ${error.message}`, true); }
  });
  $("#save-button").addEventListener("click", async () => {
    const button = $("#save-button");
    button.disabled = true; button.textContent = "Saving…";
    try {
      addTypedUsers();
      collectForms();
      if (promptJsonDirty) applyPromptJson();
      if ($('.tab.active').dataset.panel === 'advanced') {
        state.app = JSON.parse($('#app-json').value);
        state.provider = JSON.parse($('#provider-json').value);
      }
      assertProviderEndpointLocked(state.provider);
      validateForwardingSelections();
      validatePromptSelections();
      const result = await api("/api/config", {
        method: "POST",
        body: JSON.stringify({ app: state.app, provider: state.provider, profile: state.profile, prompt_routes: state.prompt_routes })
      });
      Object.assign(state, await api('/api/config'));
      rememberProviderEndpoint(state.provider);
      $('#new-api-key').value = '';
      setDirty(false); populateForms();
      await applySavedChanges(result.message);
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; button.textContent = "Save"; }
  });
  addEventListener("beforeunload", (event) => {
    if (state.dirty || promptFileDirty) event.preventDefault();
  });
  $('#query-applescript').addEventListener('click', async () => {
    const button = $('#query-applescript'); button.disabled = true; button.textContent = 'Looking up…';
    try {
      state.chats = (await api('/api/chats/applescript', { method: 'POST', body: '{}' })).chats;
      chatLoadMessage = `Loaded ${state.chats.filter(chat => chat.is_group).length} group chats.`;
      renderChats();
      $('#chat-source').textContent = `AppleScript returned ${state.chats.length} group chats. IDs are kept exactly as Messages returns them; if the list is incomplete, use the database lookup.`;
      notify('AppleScript lookup finished');
    } catch (error) { notify(`AppleScript lookup failed: ${error.message}`, true); $('#chat-source').textContent = 'In System Settings → Privacy & Security → Automation, allow the Terminal/Node running the config center to control Messages, or use the database lookup.'; }
    finally { button.disabled = false; button.textContent = 'Load from Messages'; }
  });
  $('#profile-select').addEventListener('change', async (event) => {
    if (state.dirty) { event.target.value = state.profile; notify('Save your current changes before switching AI service', true); return; }
    try {
      collectForms();
      const prompts = $('#prompt-json').value;
      const data = await api(`/api/provider?profile=${encodeURIComponent(event.target.value)}`);
      state.profile = data.profile; state.provider = data.provider;
      rememberProviderEndpoint(state.provider);
      populateForms(); $('#prompt-json').value = prompts; $('#new-api-key').value = ''; setDirty();
      notify('AI service loaded; it switches when you save.');
    } catch (error) { $('#profile-select').value = state.profile; notify(error.message, true); }
  });
  // The forwarding preview is plain text built here, so rebuild it when the language changes.
  document.addEventListener('bridge:language', renderForwardPreview);
  $('#refresh-status').addEventListener('click', refreshStatus);
  $('#refresh-logs').addEventListener('click', refreshLogs);
  $('#log-source').addEventListener('change', refreshLogs);
  $('#log-lines').addEventListener('change', refreshLogs);
  $('#log-filter').addEventListener('input', renderLogs);
  $('#log-follow').addEventListener('change', renderLogs);
  $('#log-auto-refresh').addEventListener('change', () => {
    if ($('#log-auto-refresh').checked) refreshLogs();
    else $('#logs-status').textContent = 'Auto-refresh paused. You can filter and scroll, or click Refresh now.';
  });
  const logTimer = setInterval(() => {
    if (!document.hidden && $('.panel.active')?.dataset.panel === 'logs' && $('#log-auto-refresh').checked) refreshLogs();
  }, 2000);
  const overviewTimer = setInterval(() => {
    if (!document.hidden && $('.panel.active')?.dataset.panel === 'overview' && !serviceActionInFlight) refreshStatus();
  }, 10000);
  addEventListener('pagehide', () => { clearInterval(logTimer); clearInterval(overviewTimer); }, { once: true });
  $('#prompt-file-select').addEventListener('change', async (event) => {
    if (promptFileDirty) { event.target.value = state.editingPrompt || ''; notify('Save the prompt file you’re editing first', true); return; }
    if (!event.target.value) { promptFileRequest++; $('#prompt-file-text').readOnly = false; $('#save-prompt-file').disabled = false; $('#prompt-file-text').value = ''; state.editingPrompt = ''; $('#prompt-file-state').textContent = 'No file selected.'; return; }
    loadPromptEditor(`prompts/${event.target.value}`);
  });
  $('#save-prompt-file').addEventListener('click', async () => {
    if (!state.editingPrompt) { notify('Choose a file first', true); return; }
    const button = $('#save-prompt-file'), text = $('#prompt-file-text').value, name = state.editingPrompt;
    button.disabled = true;
    try { const result = await api('/api/prompt', { method: 'POST', body: JSON.stringify({ name, text }) }); promptFileDirty = state.editingPrompt !== name || $('#prompt-file-text').value !== text; $('#prompt-file-state').textContent = promptFileDirty ? 'File updated, but there are still unsaved changes.' : `Saved ${name}.`; invalidatePromptPreview(); renderOverview(); await applySavedChanges(result.message); }
    catch (error) { notify(error.message, true); }
    finally { button.disabled = false; }
  });
  $('#bridge-switch').addEventListener('change', async (event) => {
    const turnOn = event.target.checked;
    if (serviceActionInFlight) { event.target.checked = !turnOn; return; }
    if (turnOn) {
      if (state.dirty || promptFileDirty) { event.target.checked = false; notify('Save your settings and prompt files before starting Bridge', true); return; }
      await restartBridge();
      return;
    }
    const warning = t('Stopping Bridge stops receiving messages, AI replies and group forwarding. This page stays open so you can start it again.') + (state.dirty || promptFileDirty ? `\n${t('Unsaved changes stay on this page and are not saved automatically.')}` : '');
    if (!confirm(`${warning}\n${t('Stop Bridge?')}`)) { event.target.checked = true; return; }
    serviceActionInFlight = true; updateServiceButtons();
    $('#bridge-switch-label').textContent = 'Stopping…';
    $('#service-status').textContent = 'Stopping the background service and waiting for it to exit…';
    try {
      const result = await api('/api/service/stop', { method: 'POST', body: '{}' });
      if (result.stopped !== true || result.status?.loaded !== false || result.status?.running !== false) throw new Error('The service didn’t confirm it stopped. Refresh the status and try again.');
      notify(result.message); await refreshStatus();
    } catch (error) { notify(`Stop failed: ${error.message}`, true); await refreshStatus(); }
    finally { serviceActionInFlight = false; updateServiceButtons(); }
  });
}

function bridgeRunning() {
  return Boolean(serviceState?.running && serviceState.matchesProject !== false);
}

// Starts Bridge, or restarts it when it is already running. Returns true once the new process is confirmed.
async function restartBridge() {
  const wasRunning = bridgeRunning();
  serviceActionInFlight = true; updateServiceButtons();
  $('#bridge-switch-label').textContent = wasRunning ? 'Restarting…' : 'Starting…';
  $('#service-status').textContent = 'Waiting for the new Bridge process and checking its PID…';
  try {
    const result = await api('/api/service/restart', { method: 'POST', body: '{}' });
    if (!result.pid || result.pid === result.previousPid) throw new Error('This config center is using an old restart method. Close it and run npm run config:ui again.');
    notify(result.message); await refreshStatus();
    return true;
  }
  catch (error) { notify(`${wasRunning ? 'Restart' : 'Start'} failed: ${error.message}`, true); await refreshStatus(); return false; }
  finally { serviceActionInFlight = false; updateServiceButtons(); }
}

// After a save, a running Bridge is restarted so the change takes effect; a stopped one picks it up when turned on.
async function applySavedChanges(message) {
  if (!bridgeRunning()) { notify(`${message} It applies when Bridge is turned on.`); return; }
  if (state.dirty || promptFileDirty) { notify(`${message} Save the remaining changes to restart Bridge.`); return; }
  if (serviceActionInFlight) { notify(message); return; }
  if (await restartBridge()) notify(`${message} Bridge restarted to apply it.`);
}

function updateServiceButtons() {
  const toggle = $('#bridge-switch');
  toggle.disabled = serviceActionInFlight || !serviceState || serviceState.matchesProject === false;
  if (!serviceActionInFlight) {
    toggle.checked = bridgeRunning();
    $('#bridge-switch-label').textContent = toggle.checked ? 'Bridge on' : 'Bridge off';
  }
  renderOverview();
}

async function refreshStatus() {
  const request = ++serviceStatusRequest;
  $('#refresh-status').disabled = true;
  try {
    const result = await api('/api/status');
    if (request !== serviceStatusRequest) return;
    serviceState = result; serviceStatusError = ''; serviceStatusTime = new Date().toLocaleTimeString();
    $('#service-status').textContent = serviceState.detail;
  } catch (error) {
    if (request !== serviceStatusRequest) return;
    serviceState = null; serviceStatusError = error.message; $('#service-status').textContent = `Status check failed: ${error.message}`;
  } finally {
    if (request === serviceStatusRequest) { $('#refresh-status').disabled = false; updateServiceButtons(); }
  }
}

async function initialize() {
  if (!authToken) throw new Error("Missing access token. Use the full URL shown in the terminal.");
  Object.assign(state, await api("/api/config"));
  rememberProviderEndpoint(state.provider);
  populateForms();
  $("#loading").hidden = true;
  $("#workspace").hidden = false;
  bindEvents();
  setDirty(false);
  refreshStatus();
  const requestedPanel = location.hash.slice(1);
  if ($$('.tab').some(tab => tab.dataset.panel === requestedPanel)) activatePanel(requestedPanel);
  loadTargetGroups();
  loadPromptLibrary().catch(error => notify(error.message, true));
  api('/api/prompts').then(data => {
    promptFiles = data.files;
    $('#prompt-file-select').innerHTML = '<option value="">Choose a file in the prompts folder…</option>' + data.files.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    renderPrompts();
  }).catch(error => notify(error.message, true));
}

initialize().catch((error) => {
  $("#loading").textContent = `Couldn’t load settings: ${error.message}`;
  notify(error.message, true);
});
