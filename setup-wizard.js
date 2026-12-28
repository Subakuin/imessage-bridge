const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const dotenv = require('dotenv');
const { normalizeProfileName } = require('./config-loader');
const { queryGroupChats } = require('./chat-directory');
const { createForwardingRouter, DEFAULT_TEMPLATE } = require('./message-forwarding');
const { createGroupScope } = require('./message-scope');
const { createTriggerRouter } = require('./message-trigger');
const { createModelRouter } = require('./model-routing');

class SetupCancelled extends Error {}
const plain = value => String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
const clone = value => JSON.parse(JSON.stringify(value));

function createTerminalUi(input = process.stdin, output = process.stdout) {
  let muted = false;
  const sink = new Writable({ write(chunk, encoding, done) { if (!muted) output.write(chunk, encoding); done(); } });
  sink.isTTY = output.isTTY;
  sink.columns = output.columns;
  const rl = readline.createInterface({ input, output: sink, terminal: Boolean(input.isTTY), historySize: 0 });
  const controller = new AbortController();
  rl.on('SIGINT', () => controller.abort());
  rl.on('close', () => controller.abort());
  const ui = {
    say(message = '') { output.write(`${message}\n`); },
    async text(label, { defaultValue = '', secret = false, validate } = {}) {
      while (true) {
        if (controller.signal.aborted) throw new SetupCancelled();
        const suffix = secret ? (defaultValue ? ' [已配置；回车保留，不回显]' : ' [输入不回显]') : defaultValue !== '' ? ` [${plain(defaultValue)}]` : '';
        let value;
        try {
          const answer = rl.question(`${label}${suffix}：`, { signal: controller.signal });
          if (secret) muted = true;
          value = (await answer).trim() || String(defaultValue);
        } catch { throw new SetupCancelled(); }
        finally { muted = false; if (secret) output.write('\n'); }
        const error = validate?.(value);
        if (!error) return value;
        ui.say(`  ${error}`);
      }
    },
    async confirm(label, defaultValue = false) {
      const value = await ui.text(`${label} (y/n)`, { defaultValue: defaultValue ? 'y' : 'n', validate: v => /^(y|yes|n|no|是|否)$/i.test(v) ? '' : '请输入 y 或 n。' });
      return /^(y|yes|是)$/i.test(value);
    },
    async choose(label, choices, defaultValue) {
      ui.say(`\n${label}`);
      choices.forEach((choice, index) => ui.say(`  ${index + 1}. ${plain(choice.label)}`));
      const selected = Math.max(0, choices.findIndex(choice => choice.value === defaultValue));
      const value = await ui.text('请选择编号', { defaultValue: String(selected + 1), validate: v => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= choices.length ? '' : '请输入列表内的编号。' });
      return choices[Number(value) - 1].value;
    },
    close() { rl.close(); }
  };
  return ui;
}

function validateUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) throw new Error();
    return '';
  } catch { return '请输入完整的 http:// 或 https:// 接口地址，不要在地址内放密钥或查询参数。'; }
}

function providerProblems(provider = {}) {
  const issues = [];
  if (!['ollama', 'openai-compatible', 'qianfan'].includes(provider.type)) return ['尚未选择 AI 服务'];
  if (provider.type !== 'qianfan' && (!String(provider.model || '').trim() || /^(provider\/model-name|replace[-_].*)$/i.test(provider.model))) issues.push('模型 ID 未填写');
  if (provider.type !== 'ollama' && (!String(provider.api_key || '').trim() || /^replace[-_]/i.test(provider.api_key))) issues.push('API 密钥未填写');
  if (provider.type === 'qianfan' && !String(provider.app_id || '').trim()) issues.push('应用 ID 未填写');
  if (provider.type !== 'qianfan') {
    const url = provider.type === 'ollama' ? provider.url : provider.base_url;
    if (validateUrl(url || '') || /(?:your-provider\.example\.com|replace[-_])/i.test(url)) issues.push('接口地址未填写或无效');
  }
  return issues;
}

function providerKind(profile, provider = {}) {
  if (provider.type === 'ollama' || provider.type === 'qianfan') return provider.type;
  return provider.type === 'openai-compatible' ? (provider.hermes_session_continuity === true || /^hermes(?:-|$)/.test(profile) ? 'hermes' : 'compatible') : null;
}

const providerNames = { hermes: 'Hermes Gateway', ollama: 'Ollama 本地模型', compatible: 'OpenAI 兼容接口', qianfan: '百度千帆 AppBuilder' };

function parseGroupNumbers(text, groups, { allowEmpty = false } = {}) {
  if (!text.trim()) { if (allowEmpty) return []; throw new Error('至少选择一个群聊。'); }
  const selected = [];
  for (const item of text.split(/[,，\s]+/).filter(Boolean)) {
    const match = item.match(/^(\d+)(?:-(\d+))?$/);
    if (!match) throw new Error('请输入群聊编号，例如 1,3 或 1-3。');
    const start = Number(match[1]), end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > groups.length) throw new Error('群聊编号超出列表范围。');
    for (let i = start; i <= end; i++) if (!selected.includes(groups[i - 1].guid)) selected.push(groups[i - 1].guid);
  }
  return selected;
}

function loadDraft(root) {
  const snapshots = new Map();
  function read(relative) {
    const file = path.join(root, relative);
    const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    snapshots.set(file, content);
    return content;
  }
  function json(relative, fallback) {
    const text = read(relative);
    const value = text === null ? clone(fallback) : JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${relative} 必须是 JSON 对象，未覆盖原文件。`);
    return value;
  }
  const template = JSON.parse(fs.readFileSync(path.join(root, 'config/app.example.json'), 'utf8'));
  const initial = clone(template);
  initial.messages = { ...initial.messages, auto_reply: false, enable_direct_messages: false, group_scope: 'selected', target_chat_guids: [], plain_text: false };
  delete initial.messages.target_chat_guid;
  initial.web_search = { ...initial.web_search, enabled: false };
  const app = json('config/app.json', initial);
  const env = read('.env') ?? '';
  const profile = normalizeProfileName(dotenv.parse(env).AI_PROVIDER || 'hermes');
  const provider = json(`config/providers/${profile}.json`, {});
  return { root, app, profile, provider, env, snapshots, json };
}

function validateDraft(draft) {
  createGroupScope(draft.app.messages || {});
  createTriggerRouter(draft.app.messages?.trigger || {});
  createForwardingRouter(draft.app.forwarding || {});
  const provider = draft.provider;
  if (!['ollama', 'openai-compatible', 'qianfan'].includes(provider.type)) throw new Error('请先配置 AI 方案；单独配置转发前也需要已有的有效模型配置。');
  const issues = providerProblems(provider);
  if (issues.length) throw new Error(`AI 方案需要补齐：${issues.join('、')}。请运行完整向导或 --section ai。`);
  const routing = createModelRouter(draft.app.model?.routing || {});
  if (routing.config.enabled) for (const route of Object.values(routing.config.routes)) {
    const config = route.provider === draft.profile ? provider : draft.json(`config/providers/${normalizeProfileName(route.provider)}.json`, {});
    if (config.type !== 'openai-compatible' || !String(config.model || '').trim() || !String(config.api_key || '').trim()) throw new Error(`多模型分流方案 ${route.provider} 尚未完整配置；请先补齐或在向导中关闭分流。`);
  }
}

function envWithProfile(env, profile) {
  let replaced = false;
  const next = env.replace(/^(?:export\s+)?AI_PROVIDER\s*=.*$/gm, () => { if (replaced) return ''; replaced = true; return `AI_PROVIDER=${profile}`; });
  return replaced ? next : `${env}${env && !env.endsWith('\n') ? '\n' : ''}AI_PROVIDER=${profile}\n`;
}

function saveDraft(draft) {
  const { root, snapshots } = draft;
  validateDraft(draft);
  const contents = new Map([
    [path.join(root, 'config/app.json'), JSON.stringify(draft.app, null, 2) + '\n'],
    [path.join(root, `config/providers/${normalizeProfileName(draft.profile)}.json`), JSON.stringify(draft.provider, null, 2) + '\n'],
    [path.join(root, '.env'), envWithProfile(draft.env, draft.profile)]
  ]);
  // Read all relevant files again before creating backups or writing anything.
  for (const [file, original] of snapshots) {
    if ((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null) !== original) throw new Error('配置已被网页或其他程序修改，请重新运行向导，避免覆盖新内容。');
  }
  const changes = [...contents].filter(([file, text]) => {
    const old = snapshots.get(file);
    if (file.endsWith('.json') && old) { try { return JSON.stringify(JSON.parse(old)) !== JSON.stringify(JSON.parse(text)); } catch {} }
    return text !== old;
  });
  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}`;
  const staged = [], written = [], backups = [];
  try {
    for (const [file, text] of changes) {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('配置文件是符号链接，未自动覆盖，请直接编辑实际文件。');
      if (!fs.realpathSync(path.dirname(file)).startsWith(fs.realpathSync(root) + path.sep) && fs.realpathSync(path.dirname(file)) !== fs.realpathSync(root)) throw new Error('配置目录位于项目之外，未写入。');
      const temp = `${file}.${stamp}.tmp`;
      fs.writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
      staged.push({ file, temp });
      if (fs.existsSync(file)) {
        const backup = `${file}.setup-backup-${stamp}`;
        fs.writeFileSync(backup, snapshots.get(file), { flag: 'wx', mode: 0o600 });
        backups.push(backup);
      }
    }
    for (const item of staged) { fs.renameSync(item.temp, item.file); written.push(item.file); }
  } catch (error) {
    for (const file of written.reverse()) {
      const original = snapshots.get(file);
      if (original === null || original === undefined) fs.unlinkSync(file);
      else fs.writeFileSync(file, original, { mode: 0o600 });
    }
    throw error;
  } finally {
    for (const { temp } of staged) if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return { files: changes.map(([file]) => file), backups };
}

async function runSetup({ root = __dirname, ui, section = 'all', advanced = false, queryChats = queryGroupChats, save = saveDraft, groupSourceLabel = 'Messages 群聊（首次可能需要授权）' } = {}) {
  if (!['all', 'ai', 'forwarding'].includes(section)) throw new Error('配置栏目无效。');
  const draft = loadDraft(path.resolve(root));
  const existing = draft.snapshots.get(path.join(draft.root, 'config/app.json')) !== null;
  if (section === 'forwarding' && !draft.provider.type) throw new Error('首次使用请先运行 npm run setup 或 --section ai 配置 AI，再单独修改转发。');
  let groups;
  ui.say('\niMessage Bridge 首次配置 / 修改向导');
  ui.say('回车保留默认值，Ctrl+C 取消。确认保存前不写文件；不会调用 AI、发送消息或启动服务。');
  ui.say(section === 'all' ? '流程：① 连接 AI → ② 回复范围（可跳过）→ ③ 群聊转发（可跳过）→ ④ 确认保存。' : section === 'ai' ? '流程：① 连接 AI → ② 回复范围（可跳过）→ ③ 确认保存。' : '流程：① 群聊转发 → ② 确认保存；AI 连接保持原样。');
  ui.say(advanced ? '高级模式：可自定义连接方案名、显示名称及转发细节。' : '简洁模式：只需填写一次模型 ID，连接方案名与显示名称自动沿用或生成；高级设置可加 --advanced。');
  async function getGroups() {
    while (!groups) {
      ui.say(`\n正在读取 ${groupSourceLabel}…`);
      try {
        const result = await queryChats({ root: draft.root, app: draft.app });
        groups = [...new Map(result.filter(chat => chat.guid && chat.is_group).map(chat => [chat.guid.toLowerCase(), chat])).values()];
        if (!groups.length) throw new Error('没有查询到群聊。');
      } catch (error) {
        groups = undefined;
        ui.say(plain(error.message));
        const action = await ui.choose('群聊读取失败，接下来如何处理？', [
          { value: 'retry', label: '授权后重新读取' }, { value: 'skip', label: '跳过这部分，保留原设置' }, { value: 'manual', label: '手动输入 GUID（高级）' }
        ], 'skip');
        if (action === 'skip') return null;
        if (action === 'manual') { groups = []; return groups; }
      }
    }
    return groups;
  }
  async function selectGroups(label, current = [], blocked = []) {
    const available = await getGroups();
    if (available === null) return null;
    if (!available.length) {
      const value = await ui.text(`${label}（GUID，逗号分隔）`, { defaultValue: current.join(', '), validate: text => {
        const values = text.split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
        if (!values.length) return '至少输入一个群聊 GUID。';
        return values.some(guid => blocked.some(other => other.toLowerCase() === guid.toLowerCase())) ? '来源群与接收群不能相同，请重新选择。' : '';
      } });
      const values = [...new Set(value.split(/[,，\n]/).map(s => s.trim()).filter(Boolean))];
      if (values.some(guid => blocked.some(other => other.toLowerCase() === guid.toLowerCase()))) throw new Error('来源群与接收群不能相同，未保存。');
      return values;
    }
    const options = [...available];
    for (const guid of current) if (guid && !options.some(chat => chat.guid.toLowerCase() === guid.toLowerCase())) options.push({ guid, name: '已保存群聊（当前未读取到名称）' });
    ui.say(`\n${label}：`);
    options.forEach((chat, index) => ui.say(`  ${index + 1}. ${plain(chat.name || '未命名群聊')} · ${chat.participant_count ?? chat.participants?.length ?? '?'} 位成员${blocked.some(guid => guid.toLowerCase() === chat.guid.toLowerCase()) ? '（已选为来源，不可选）' : ''}`));
    const selected = options.map((chat, index) => current.some(guid => guid.toLowerCase() === chat.guid.toLowerCase()) ? index + 1 : null).filter(Boolean).join(',');
    const value = await ui.text('群聊编号（支持多选，例如 1,3 或 1-3）', { defaultValue: selected, validate: text => {
      try { const values = parseGroupNumbers(text, options); return values.some(guid => blocked.some(other => other.toLowerCase() === guid.toLowerCase())) ? '来源群与接收群不能相同，请重新选择。' : ''; }
      catch (error) { return error.message; }
    } });
    return parseGroupNumbers(value, options);
  }
  if (section !== 'forwarding') {
    ui.say('\n—— 1. 连接 AI ——');
    const ready = providerProblems(draft.provider).length === 0;
    const currentKind = providerKind(draft.profile, draft.provider);
    if (currentKind) ui.say(`当前连接：${plain(draft.provider.label || providerNames[currentKind])}；${ready ? '配置完整，可直接沿用' : `尚需补齐：${providerProblems(draft.provider).join('、')}`}。`);
    const kind = await ui.choose('使用哪一种 AI？', [
      ...(ready ? [{ value: 'keep', label: `沿用当前连接（无需重填模型和密钥）：${draft.provider.label || draft.profile}` }] : []),
      ...(currentKind ? [{ value: 'edit', label: '修改 / 补齐当前连接' }] : []),
      { value: 'hermes', label: 'Hermes Gateway（本机或内网）' },
      { value: 'ollama', label: 'Ollama 本地模型' },
      { value: 'compatible', label: 'OpenAI 兼容接口（内网或其他提供方）' },
      { value: 'qianfan', label: '百度千帆 AppBuilder' }
    ], ready ? 'keep' : currentKind ? 'edit' : 'hermes');
    if (kind !== 'keep') {
      const selectedKind = kind === 'edit' ? currentKind : kind;
      const defaultName = selectedKind === 'compatible' ? 'openai-compatible' : selectedKind;
      const currentProfile = kind === 'edit' || currentKind === selectedKind ? draft.profile : defaultName;
      const profile = advanced ? await ui.text('配置方案名称（文件标识，不是模型 ID）', { defaultValue: currentProfile, validate: value => { try { normalizeProfileName(value); return ''; } catch { return '只允许小写字母、数字、连字符和下划线。'; } } }) : currentProfile;
      const templateFile = path.join(draft.root, `config/providers/${defaultName}.example.json`);
      const fallback = fs.existsSync(templateFile) ? JSON.parse(fs.readFileSync(templateFile, 'utf8')) : {};
      const provider = draft.json(`config/providers/${normalizeProfileName(profile)}.json`, fallback);
      if (provider.type && providerKind(profile, provider) !== selectedKind) throw new Error(`连接方案 ${profile} 已用于其他服务，未覆盖。请使用 --advanced 设置不同的配置方案名称。`);
      provider.type = selectedKind === 'hermes' || selectedKind === 'compatible' ? 'openai-compatible' : selectedKind;
      provider.label = advanced ? await ui.text('显示名称（仅用于界面）', { defaultValue: provider.label || providerNames[selectedKind] }) : provider.label || providerNames[selectedKind];
      ui.say(`连接方案：${plain(provider.label)}（${normalizeProfileName(profile)}）；名称已自动复用，无需重复输入。`);
      if (selectedKind !== 'qianfan') {
        const urlKey = selectedKind === 'ollama' ? 'url' : 'base_url';
        const existingUrl = /your-provider\.example\.com|replace[-_]/i.test(provider[urlKey] || '') ? '' : provider[urlKey] || '';
        provider[urlKey] = await ui.text(selectedKind === 'ollama' ? 'Ollama 服务地址' : 'API 接口地址（通常包含 /v1）', { defaultValue: existingUrl, validate: validateUrl });
        if (selectedKind === 'hermes') ui.say('这里填写 Hermes Gateway 暴露给 Bridge 的模型 ID，默认 hermes-agent；不是 Hermes 内部的 Qwen 等底层模型名称。');
        const existingModel = /^(provider\/model-name|replace[-_].*)$/i.test(provider.model || '') ? '' : provider.model || '';
        provider.model = await ui.text('模型 ID（只填写一次）', { defaultValue: existingModel, validate: value => value.trim() && !/^(provider\/model-name|replace[-_].*)$/i.test(value) ? '' : '请填写实际模型 ID，不能使用示例占位符。' });
      } else provider.app_id = await ui.text('千帆应用 ID', { defaultValue: provider.app_id || '', validate: value => value.trim() ? '' : '应用 ID 不能为空。' });
      if (selectedKind !== 'ollama') provider.api_key = await ui.text('API 密钥', { defaultValue: /^replace[-_]/i.test(provider.api_key || '') ? '' : provider.api_key || '', secret: true, validate: value => value.trim() && !/^replace[-_]/i.test(value) ? '' : '需要填写有效 API 密钥，不能使用占位符。' });
      if (selectedKind === 'hermes') { provider.hermes_session_continuity = true; provider.tools_enabled = false; }
      draft.profile = normalizeProfileName(profile); draft.provider = provider;
    }
    if (draft.app.model?.routing?.enabled) {
      ui.say('注意：目前已开启多模型分流，默认方案不一定用于每条消息。');
      draft.app.model.routing.enabled = await ui.confirm('保留现有多模型分流？', true);
    }
    ui.say('\n—— 2. 回复范围 ——');
    const messages = draft.app.messages ||= {};
    messages.auto_reply = await ui.confirm('将 AI 回答自动发回 iMessage？', messages.auto_reply === true);
    if (!messages.auto_reply) ui.say('AI 自动回复暂不开启：跳过接收范围与触发词问题，现有规则保留；之后可在网页开启。');
    if (messages.auto_reply) {
      const mode = await ui.choose('允许 AI 回复哪些群聊？', [
        { value: 'none', label: '暂不接收群聊 AI 请求' }, { value: 'selected', label: '按名称选择指定群聊' }, { value: 'all', label: '允许所有群聊（仍受触发词限制）' }
      ], !existing ? 'selected' : createGroupScope(messages).mode === 'all' ? 'all' : (messages.target_chat_guids?.length || messages.target_chat_guid) ? 'selected' : 'none');
      if (mode !== 'selected') { messages.group_scope = mode === 'all' ? 'all' : 'selected'; if (mode === 'none') messages.target_chat_guids = []; delete messages.target_chat_guid; }
      else {
        const selected = await selectGroups('需要 AI 回复的群聊', messages.target_chat_guids || [messages.target_chat_guid].filter(Boolean));
        if (selected) { messages.group_scope = 'selected'; messages.target_chat_guids = selected; delete messages.target_chat_guid; }
      }
      const trigger = messages.trigger ||= {};
      const defaults = trigger.default || { enabled: trigger.enabled ?? true, keywords: trigger.keywords || ['@AI'], case_sensitive: trigger.case_sensitive ?? false, strip_keyword: trigger.strip_keyword ?? true };
      ui.say('默认触发词对群聊和单聊都有效；已配置的专属规则优先。');
      defaults.enabled = await ui.confirm('消息需要包含关键词才调用 AI？', defaults.enabled !== false);
      if (defaults.enabled) defaults.keywords = (await ui.text('触发关键词（逗号分隔）', { defaultValue: (defaults.keywords || ['@AI']).join(', '), validate: value => value.split(/[,，]/).some(s => s.trim()) ? '' : '至少设置一个关键词。' })).split(/[,，]/).map(s => s.trim()).filter(Boolean);
      trigger.default = defaults;
      messages.enable_direct_messages = await ui.confirm('允许单聊调用 AI？', messages.enable_direct_messages === true);
      if (messages.enable_direct_messages) {
        ui.say('单聊白名单为空表示允许所有发送者，请谨慎设置。');
        messages.allowed_direct_users = (await ui.text('单聊白名单（账号/电话，逗号分隔；输入 * 表示所有人）', { defaultValue: (messages.allowed_direct_users || []).join(', ') || '*' })).split(/[,，]/).map(s => s.trim()).filter(s => s && s !== '*');
      }
      if (createGroupScope(messages).mode !== 'all' && !createGroupScope(messages).targets.length && !messages.enable_direct_messages) ui.say('提醒：没有开放任何接收范围，即使开启自动回复也不会回答。可以保存后到网页补选群聊。');
    }
  }
  if (section !== 'ai') {
    ui.say(`\n—— ${section === 'forwarding' ? '1' : '3'}. 群聊转发（可选）——`);
    ui.say('转发独立于 AI 回复，不需要 @AI；不需要转发时直接回车跳过。');
    const forwarding = draft.app.forwarding ||= { enabled: false, template: DEFAULT_TEMPLATE, routes: [] };
    forwarding.routes ||= [];
    const action = await ui.choose('如何设置转发？', [
      { value: 'keep', label: '保留原设置 / 暂不配置' }, { value: 'add', label: '添加转发规则' },
      ...(forwarding.routes.length ? [{ value: 'edit', label: '编辑已有转发规则' }] : []), { value: 'off', label: '关闭所有转发（保留规则）' }
    ], 'keep');
    if (action === 'off') forwarding.enabled = false;
    if (action === 'add' || action === 'edit') {
      let another = true;
      while (another) {
        const index = action === 'edit' ? await ui.choose('编辑哪一条规则？', forwarding.routes.map((route, i) => ({ value: i, label: route.name || `规则 ${i + 1}` })), 0) : forwarding.routes.length;
        const route = clone(forwarding.routes[index] || { enabled: true, include_own_messages: false });
        const sources = await selectGroups('从哪些群接收消息', route.source_chat_guids || [route.source_chat_guid].filter(Boolean));
        if (!sources) break;
        const targets = await selectGroups('转发到哪些群', route.target_chat_guids || [route.target_chat_guid].filter(Boolean), sources);
        if (!targets) break;
        route.name = await ui.text('规则名称', { defaultValue: route.name || `转发规则 ${index + 1}` });
        route.source_chat_guids = sources; route.target_chat_guids = targets;
        delete route.source_chat_guid; delete route.target_chat_guid;
        route.enabled = await ui.confirm('启用这条规则？', route.enabled !== false);
        if (advanced) route.include_own_messages = await ui.confirm('也转发你自己发送的消息？', route.include_own_messages === true);
        forwarding.routes[index] = route;
        forwarding.enabled = await ui.confirm('开启消息转发总开关？', forwarding.enabled === true);
        another = action === 'add' && await ui.confirm('继续添加另一条转发规则？', false);
      }
    }
    if (advanced && forwarding.routes.length && await ui.confirm('自定义默认转发格式？', false)) {
      ui.say('可用 {source_group}、{sender}、{message}；用 \\n 表示换行。单条规则的专属模板仍优先。');
      forwarding.template = (await ui.text('默认转发模板', { defaultValue: (forwarding.template || DEFAULT_TEMPLATE).replace(/\n/g, '\\n') })).replace(/\\n/g, '\n');
    }
  }
  validateDraft(draft);
  const nameOf = guid => plain(groups?.find(chat => chat.guid.toLowerCase() === guid.toLowerCase())?.name || '已保存群聊（名称暂不可用）');
  ui.say('\n—— 保存前确认 ——');
  ui.say(`AI 服务：${plain(draft.provider.label || draft.profile)}`);
  ui.say(`${draft.provider.type === 'qianfan' ? '应用 ID' : '模型 ID'}：${plain(draft.provider.model || draft.provider.app_id || '')}（已复用于全部后续步骤，无需再次填写）`);
  ui.say(`接口类型：${plain(draft.provider.type)}；密钥：${draft.provider.api_key ? '已配置（不显示）' : '此类型无需密钥'}`);
  if (draft.provider.base_url || draft.provider.url) {
    try { const endpoint = new URL(draft.provider.base_url || draft.provider.url); ui.say(`接口地址：${plain(endpoint.origin + endpoint.pathname)}`); } catch {}
  }
  ui.say(`AI 自动回复：${draft.app.messages?.auto_reply ? '开启' : '关闭'}；单聊：${draft.app.messages?.enable_direct_messages ? ((draft.app.messages.allowed_direct_users || []).length ? '仅白名单' : '允许所有发送者') : '关闭'}`);
  const scope = createGroupScope(draft.app.messages || {});
  ui.say(`AI 群聊范围：${scope.mode === 'all' ? '所有群聊' : scope.targets.length ? scope.targets.map(nameOf).join('、') : '暂不接收群聊 AI 请求'}`);
  const defaults = draft.app.messages?.trigger?.default || draft.app.messages?.trigger || {};
  ui.say(`默认触发词：${defaults.enabled ? (defaults.keywords || []).map(plain).join('、') : '不要求关键词'}；各群已有的专属触发规则保持不变。`);
  ui.say(`转发总开关：${draft.app.forwarding?.enabled ? '开启' : '关闭'}；规则数：${draft.app.forwarding?.routes?.length || 0}`);
  for (const route of draft.app.forwarding?.routes || []) {
    const sources = route.source_chat_guids || [route.source_chat_guid].filter(Boolean), targets = route.target_chat_guids || [route.target_chat_guid].filter(Boolean);
    ui.say(`  ${plain(route.name || '转发规则')}：${sources.map(nameOf).join('、')} → ${targets.map(nameOf).join('、')}（${route.enabled === false ? '暂停' : '启用'}，${route.include_own_messages ? '包括我方消息' : '仅其他成员消息'}）`);
  }
  if (!await ui.confirm('确认保存以上设置？', false)) { ui.say('已取消，配置未写入。'); return { saved: false }; }
  const result = save(draft);
  ui.say(`已保存 ${result.files.length} 个配置文件；原文件备份 ${result.backups.length} 份，权限为 0600。`);
  ui.say('现有提示词、聊天历史和数据库保持原样。未启动服务、未调用 AI、未发送消息。');
  ui.say('下一步：双击“启动配置中心.command”查看 / 调整已保存的同一份配置，模型 ID 无需重填。');
  ui.say('确认需要收发后，双击“启动.command”启动后台服务；配置向导不会自动启动它。高级命名 / 转发细节：npm run setup -- --advanced。');
  return { saved: true, ...result };
}

module.exports = { runSetup, createTerminalUi, SetupCancelled, parseGroupNumbers, validateUrl, providerProblems, providerKind, loadDraft, validateDraft, saveDraft, envWithProfile };
