const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runSetup, loadDraft, saveDraft, SetupCancelled, parseGroupNumbers, validateUrl, providerProblems, envWithProfile } = require('../setup-wizard');
const { initialize } = require('../scripts/offline-bootstrap');
const { parseSetupArgs } = require('../scripts/setup');
const { createSetupDemo, DEMO_GROUPS } = require('../setup-demo');
const { queryGroupChats } = require('../chat-directory');

const groups = [
  { guid: 'iMessage;+;SourceA', name: '制造群', participant_count: 8, is_group: true },
  { guid: 'iMessage;+;TargetB', name: '消息汇总群', participant_count: 4, is_group: true },
  { guid: 'iMessage;+;TargetC', name: '研发群', participant_count: 3, is_group: true }
];
function fixture(t, existing = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-setup-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'config/providers'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../config/app.example.json'), path.join(root, 'config/app.example.json'));
  for (const name of ['hermes', 'ollama', 'openai-compatible', 'qianfan']) fs.copyFileSync(path.join(__dirname, `../config/providers/${name}.example.json`), path.join(root, `config/providers/${name}.example.json`));
  fs.writeFileSync(path.join(root, 'prompt-routes.json'), '{"routes":[],"custom":"preserve"}');
  fs.writeFileSync(path.join(root, 'conversations.json'), '{"fixture":"history must not change"}');
  if (existing) {
    const app = JSON.parse(fs.readFileSync(path.join(root, 'config/app.example.json')));
    app.messages.group_scope = 'selected'; app.messages.target_chat_guids = [groups[0].guid]; delete app.messages.target_chat_guid;
    app.messages.auto_reply = true; app.history.max_turns = 4; app.custom_feature = { keep: true };
    app.forwarding = { enabled: true, template: '{source_group}: {message}', routes: [{ name: '已有转发', source_chat_guid: groups[0].guid, target_chat_guid: groups[1].guid, include_own_messages: true, template: 'custom {message}', other_setting: 'preserve' }] };
    fs.writeFileSync(path.join(root, 'config/app.json'), JSON.stringify(app, null, 2) + '\n', { mode: 0o600 });
    fs.writeFileSync(path.join(root, 'config/providers/hermes.json'), '{"type":"openai-compatible","model":"existing-model","base_url":"http://fixture.invalid/v1","api_key":"existing-secret","temperature":0.43}', { mode: 0o600 });
    fs.writeFileSync(path.join(root, '.env'), '# original comment\nAI_PROVIDER=hermes\nOTHER=keep\n', { mode: 0o600 });
  }
  return root;
}
function scripted({ choices = {}, texts = {}, confirms = {} } = {}) {
  const messages = [], questions = [];
  const resolve = (map, key, fallback) => {
    if (!Object.hasOwn(map, key)) return fallback;
    const value = map[key];
    return typeof value === 'function' ? value(fallback) : Array.isArray(value) ? value.shift() : value;
  };
  return {
    messages, questions, say: message => messages.push(message),
    async choose(label, options, fallback) { questions.push({ type: 'choose', label, fallback, options }); const value = resolve(choices, label, fallback); assert.ok(options.some(option => option.value === value), `Unknown choice: ${label}=${value}`); return value; },
    async text(label, options = {}) { questions.push({ type: 'text', label, defaultValue: options.secret ? '[redacted]' : options.defaultValue, secret: options.secret === true }); const value = resolve(texts, label, options.defaultValue || ''); const error = options.validate?.(value); assert.ok(!error, `${label}: ${error}`); return value; },
    async confirm(label, fallback) { questions.push({ type: 'confirm', label, fallback }); return resolve(confirms, label, fallback); }
  };
}
const read = (root, relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const appAt = root => JSON.parse(read(root, 'config/app.json'));

test('first setup writes AI and named group forwarding, masks secrets and leaves history untouched', async t => {
  const root = fixture(t);
  let queries = 0;
  const ui = scripted({ choices: { '允许 AI 回复哪些群聊？': 'selected', '如何设置转发？': 'add' },
    texts: { 'API 密钥': 'fixture-new-secret', 'API 接口地址（通常包含 /v1）': 'http://intranet.invalid:8642/v1', '群聊编号（支持多选，例如 1,3 或 1-3）': ['1', '1', '2,3'] },
    confirms: { '将 AI 回答自动发回 iMessage？': true, '开启消息转发总开关？': true, '确认保存以上设置？': true }
  });
  const result = await runSetup({ root, ui, queryChats: async () => { queries++; return groups; } });
  assert.equal(result.saved, true); assert.equal(queries, 1);
  const app = appAt(root), provider = JSON.parse(read(root, 'config/providers/hermes.json'));
  assert.equal(provider.api_key, 'fixture-new-secret'); assert.equal(provider.hermes_session_continuity, true);
  assert.equal(app.messages.auto_reply, true); assert.deepEqual(app.messages.target_chat_guids, [groups[0].guid]);
  assert.equal(app.model.routing.enabled, false);
  assert.deepEqual(app.forwarding.routes[0].target_chat_guids, [groups[1].guid, groups[2].guid]);
  assert.equal(app.forwarding.enabled, true);
  assert.equal(ui.messages.join('\n').includes('fixture-new-secret'), false);
  assert.match(ui.messages.join('\n'), /制造群 → 消息汇总群、研发群/);
  assert.equal(read(root, 'conversations.json'), '{"fixture":"history must not change"}');
  assert.equal(read(root, 'prompt-routes.json'), '{"routes":[],"custom":"preserve"}');
  for (const file of result.files) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('declining final confirmation leaves first-run directory unchanged', async t => {
  const root = fixture(t);
  const ui = scripted({ choices: { '如何设置转发？': 'keep' }, texts: { 'API 密钥': 'not-saved' } });
  const before = fs.readdirSync(path.join(root, 'config/providers'));
  const result = await runSetup({ root, ui });
  assert.equal(result.saved, false);
  assert.equal(fs.existsSync(path.join(root, '.env')), false);
  assert.equal(fs.existsSync(path.join(root, 'config/app.json')), false);
  assert.deepEqual(fs.readdirSync(path.join(root, 'config/providers')), before);
});

test('cancelling the wizard before confirmation writes no configuration', async t => {
  const root = fixture(t);
  const ui = scripted(); ui.choose = async () => { throw new SetupCancelled(); };
  await assert.rejects(runSetup({ root, ui }), SetupCancelled);
  assert.equal(fs.existsSync(path.join(root, '.env')), false);
});

test('rerunning can keep all existing configuration and credentials without creating unnecessary backups', async t => {
  const root = fixture(t, true);
  const files = ['config/app.json', 'config/providers/hermes.json', '.env'];
  const before = files.map(file => read(root, file));
  const ui = scripted({ confirms: { '确认保存以上设置？': true } });
  const result = await runSetup({ root, ui, queryChats: async () => groups });
  assert.equal(result.files.length, 0);
  assert.deepEqual(files.map(file => read(root, file)), before);
  assert.equal(ui.messages.join('\n').includes('existing-secret'), false);
});

test('editing one forwarding rule preserves unrelated route fields, AI settings and private backup contents', async t => {
  const root = fixture(t, true), previous = read(root, 'config/app.json'), provider = read(root, 'config/providers/hermes.json');
  const ui = scripted({ choices: { '如何设置转发？': 'edit' }, texts: { '群聊编号（支持多选，例如 1,3 或 1-3）': ['1', '3'] }, confirms: { '确认保存以上设置？': true } });
  const result = await runSetup({ root, ui, section: 'forwarding', queryChats: async () => groups });
  const app = appAt(root);
  assert.equal(app.history.max_turns, 4); assert.deepEqual(app.custom_feature, { keep: true });
  assert.equal(app.forwarding.routes[0].template, 'custom {message}');
  assert.equal(app.forwarding.routes[0].include_own_messages, true); assert.equal(app.forwarding.routes[0].other_setting, 'preserve');
  assert.deepEqual(app.forwarding.routes[0].target_chat_guids, [groups[2].guid]);
  assert.equal(read(root, 'config/providers/hermes.json'), provider);
  assert.equal(result.backups.length, 1); assert.equal(fs.readFileSync(result.backups[0], 'utf8'), previous);
  assert.equal(fs.statSync(result.backups[0]).mode & 0o777, 0o600);
});

test('group lookup failure can skip editing without destroying previous forwarding selections', async t => {
  const root = fixture(t, true), previous = read(root, 'config/app.json');
  const ui = scripted({ choices: { '如何设置转发？': 'edit' }, confirms: { '确认保存以上设置？': true } });
  const result = await runSetup({ root, ui, section: 'forwarding', queryChats: async () => { throw new Error('fixture denied'); } });
  assert.equal(result.files.length, 0); assert.equal(read(root, 'config/app.json'), previous);
});

test('concurrent web edits are detected before backup and save', async t => {
  const root = fixture(t, true);
  const ui = scripted({ confirms: { '确认保存以上设置？': () => { fs.writeFileSync(path.join(root, 'config/app.json'), '{"external":"newer"}'); return true; } } });
  await assert.rejects(runSetup({ root, ui, section: 'forwarding' }), /配置已被网页或其他程序修改/);
  assert.equal(read(root, 'config/app.json'), '{"external":"newer"}');
  assert.equal(fs.readdirSync(path.join(root, 'config')).some(name => name.includes('setup-backup')), false);
});

test('a failed multi-file save rolls back previously replaced files', t => {
  const root = fixture(t, true), before = read(root, 'config/app.json'), provider = read(root, 'config/providers/hermes.json');
  const draft = loadDraft(root); draft.app.history.max_turns = 9; draft.provider.model = 'new-model';
  const rename = fs.renameSync;
  fs.renameSync = (source, target) => { if (target.endsWith('/providers/hermes.json')) throw new Error('fixture disk error'); return rename(source, target); };
  try { assert.throws(() => saveDraft(draft), /fixture disk error/); } finally { fs.renameSync = rename; }
  assert.equal(read(root, 'config/app.json'), before); assert.equal(read(root, 'config/providers/hermes.json'), provider);
  assert.equal(fs.readdirSync(path.join(root, 'config/providers')).some(name => name.endsWith('.tmp')), false);
});

for (const kind of ['ollama', 'compatible', 'qianfan']) test(`AI-only setup supports ${kind} without querying Messages`, async t => {
  const root = fixture(t);
  const ui = scripted({ choices: { '使用哪一种 AI？': kind }, texts: { 'API 密钥': 'fixture-key', '千帆应用 ID': 'fixture-app', 'API 接口地址（通常包含 /v1）': 'http://intranet.invalid/v1', '模型 ID（只填写一次）': 'fixture-model' }, confirms: { '确认保存以上设置？': true } });
  const result = await runSetup({ root, ui, section: 'ai', queryChats: async () => { throw new Error('must not query'); } });
  assert.equal(result.saved, true);
  const name = kind === 'compatible' ? 'openai-compatible' : kind;
  assert.equal(JSON.parse(read(root, `config/providers/${name}.json`)).type, kind === 'compatible' ? 'openai-compatible' : kind);
});

test('first forwarding-only setup explains the missing AI configuration immediately', async t => {
  const root = fixture(t);
  await assert.rejects(runSetup({ root, ui: scripted(), section: 'forwarding' }), /请先运行 npm run setup/);
  assert.equal(fs.existsSync(path.join(root, 'config/app.json')), false);
});

test('group-number parsing, URL validation and env updates handle unsafe inputs', () => {
  assert.deepEqual(parseGroupNumbers('1,2-3,1', groups), groups.map(group => group.guid));
  for (const value of ['0', '4', '1-900', 'x', '']) assert.throws(() => parseGroupNumbers(value, groups));
  assert.equal(validateUrl('http://127.0.0.1:8642/v1'), '');
  for (const value of ['file:///tmp', 'https://user:key@example.com/v1', 'https://example.com/?key=secret']) assert.notEqual(validateUrl(value), '');
  assert.equal(envWithProfile('# keep\nOTHER=1\nexport AI_PROVIDER=old\n', 'new'), '# keep\nOTHER=1\nAI_PROVIDER=new\n');
});

test('group discovery uses AppleScript first and falls back to imsg without a shell', async () => {
  const calls = [];
  const chats = await queryGroupChats({ root: '/fixture/project', app: { imsg: { command: './vendor/imsg/imsg' } }, run: async (command, args) => {
    calls.push({ command, args });
    if (command === '/usr/bin/osascript') throw new Error('denied');
    return { stdout: JSON.stringify([{ guid: groups[0].guid, display_name: '制造群', is_group: true }, { guid: 'direct', is_group: false }]) };
  } });
  assert.equal(calls[1].command, '/fixture/project/vendor/imsg/imsg');
  assert.deepEqual(calls[1].args, ['chats', '--limit', '1000', '--json']);
  assert.equal(chats.length, 1); assert.equal(chats[0].guid, groups[0].guid);
});

test('manual GUID fallback is remembered for both sides of a forwarding rule', async t => {
  const root = fixture(t, true); let queries = 0;
  const ui = scripted({ choices: { '如何设置转发？': 'edit', '群聊读取失败，接下来如何处理？': 'manual' },
    texts: { '转发到哪些群（GUID，逗号分隔）': groups[2].guid }, confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'forwarding', queryChats: async () => { queries++; throw new Error('fixture denied'); } });
  assert.equal(queries, 1);
  assert.deepEqual(appAt(root).forwarding.routes[0].target_chat_guids, [groups[2].guid]);
});

test('an empty group list can be retried rather than silently switching to manual input', async t => {
  const root = fixture(t, true); let queries = 0;
  const ui = scripted({ choices: { '如何设置转发？': 'edit', '群聊读取失败，接下来如何处理？': 'retry' }, confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'forwarding', queryChats: async () => ++queries === 1 ? [] : groups });
  assert.equal(queries, 2);
  assert.deepEqual(appAt(root).forwarding.routes[0].target_chat_guids, [groups[1].guid]);
});

test('legacy unrestricted group scope is preserved when accepting existing AI settings', async t => {
  const root = fixture(t, true), app = appAt(root);
  delete app.messages.group_scope; delete app.messages.target_chat_guids;
  app.messages.target_chat_guid = '';
  fs.writeFileSync(path.join(root, 'config/app.json'), JSON.stringify(app));
  const ui = scripted({ confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'ai', queryChats: async () => { throw new Error('must not query'); } });
  assert.equal(appAt(root).messages.group_scope, 'all');
});

test('simple first run only asks for the actual model once and skips optional receive and forwarding questions', async t => {
  const root = fixture(t);
  const ui = scripted({ choices: { '使用哪一种 AI？': 'compatible' }, texts: { 'API 接口地址（通常包含 /v1）': 'http://intranet.invalid/v1', '模型 ID（只填写一次）': 'my-model-v2', 'API 密钥': 'fixture-key' }, confirms: { '确认保存以上设置？': true } });
  let queried = false;
  await runSetup({ root, ui, queryChats: async () => { queried = true; throw new Error('must not query'); } });
  const modelQuestions = ui.questions.filter(question => question.type === 'text' && /模型|名称|显示/.test(question.label));
  assert.deepEqual(modelQuestions.map(question => question.label), ['模型 ID（只填写一次）']);
  assert.equal(JSON.parse(read(root, 'config/providers/openai-compatible.json')).model, 'my-model-v2');
  assert.equal(queried, false);
  assert.equal(ui.questions.some(question => /关键词|白名单|启用这条|我自己|自定义默认/.test(question.label)), false);
  assert.equal(appAt(root).messages.auto_reply, false);
  assert.equal(appAt(root).forwarding.enabled, false);
  assert.match(ui.messages.join('\n'), /模型 ID：my-model-v2/);
});

test('offline-generated empty credential templates require completion, not a false keep option', async t => {
  const root = fixture(t);
  initialize(root);
  const ui = scripted({ texts: { 'API 密钥': 'demo-secret' }, confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui });
  const choice = ui.questions.find(question => question.label === '使用哪一种 AI？');
  assert.equal(choice.fallback, 'edit');
  assert.equal(choice.options.some(option => option.value === 'keep'), false);
  assert.equal(ui.questions.filter(question => question.label === '模型 ID（只填写一次）').length, 1);
  assert.equal(JSON.parse(read(root, 'config/providers/hermes.json')).model, 'hermes-agent');
  assert.match(ui.messages.join('\n'), /不是 Hermes 内部的 Qwen/);
});

test('rerun uses a complete saved connection without asking model, endpoint, alias or credentials again', async t => {
  const root = fixture(t, true);
  const ui = scripted({ confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'ai', queryChats: async () => groups });
  assert.equal(ui.questions.some(question => question.type === 'text' && /模型|接口地址|密钥|显示名称|配置方案名称/.test(question.label)), false);
  assert.equal(JSON.parse(read(root, 'config/providers/hermes.json')).model, 'existing-model');
});

test('editing a custom profile preserves its identifier, label, secret and hidden provider fields', async t => {
  const root = fixture(t, true);
  fs.renameSync(path.join(root, 'config/providers/hermes.json'), path.join(root, 'config/providers/custom-gateway.json'));
  const provider = JSON.parse(read(root, 'config/providers/custom-gateway.json'));
  Object.assign(provider, { label: '现有内网连接', hermes_session_continuity: true, custom: { retain: true } });
  fs.writeFileSync(path.join(root, 'config/providers/custom-gateway.json'), JSON.stringify(provider));
  fs.writeFileSync(path.join(root, '.env'), 'AI_PROVIDER=custom-gateway\n');
  const ui = scripted({ choices: { '使用哪一种 AI？': 'edit' }, texts: { '模型 ID（只填写一次）': 'changed-model' }, confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'ai', queryChats: async () => groups });
  const saved = JSON.parse(read(root, 'config/providers/custom-gateway.json'));
  assert.equal(saved.model, 'changed-model');
  assert.equal(saved.api_key, 'existing-secret');
  assert.equal(saved.label, '现有内网连接');
  assert.deepEqual(saved.custom, { retain: true });
  assert.equal(read(root, '.env'), 'AI_PROVIDER=custom-gateway\n');
  assert.equal(ui.questions.filter(question => /模型 ID/.test(question.label)).length, 1);
});

test('advanced setup separates profile identifier and display alias from the single actual model ID', async t => {
  const root = fixture(t);
  const ui = scripted({ texts: { '配置方案名称（文件标识，不是模型 ID）': 'hermes-lab', '显示名称（仅用于界面）': '实验室连接', '模型 ID（只填写一次）': 'lab-model', 'API 密钥': 'fixture-key' }, confirms: { '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'ai', advanced: true });
  const saved = JSON.parse(read(root, 'config/providers/hermes-lab.json'));
  assert.equal(saved.model, 'lab-model'); assert.equal(saved.label, '实验室连接');
  assert.match(read(root, '.env'), /AI_PROVIDER=hermes-lab/);
});

test('turning off replies preserves existing scopes and trigger rules without asking to reconfigure them', async t => {
  const root = fixture(t, true), before = appAt(root).messages;
  const ui = scripted({ confirms: { '将 AI 回答自动发回 iMessage？': false, '确认保存以上设置？': true } });
  await runSetup({ root, ui, section: 'ai', queryChats: async () => { throw new Error('must not query'); } });
  assert.deepEqual(appAt(root).messages, { ...before, auto_reply: false });
  assert.equal(ui.questions.some(question => question.label === '允许 AI 回复哪些群聊？'), false);
});

test('a template is not complete when it has an example model, endpoint or API key placeholder', () => {
  assert.equal(providerProblems({ type: 'ollama', model: 'local-model', url: 'http://127.0.0.1:11434' }).length, 0);
  assert.equal(providerProblems({ type: 'openai-compatible', model: 'provider/model-name', base_url: 'https://your-provider.example.com/v1', api_key: 'replace-with-key' }).length, 3);
});

test('setup CLI accepts optional flags in either order and rejects invalid or repeated flags', () => {
  assert.deepEqual(parseSetupArgs(['--demo', '--section', 'ai', '--advanced']), { section: 'ai', demo: true, advanced: true });
  for (const args of [['--section'], ['--section', 'missing'], ['--advanced', '--advanced'], ['--demo', '--section', 'forwarding'], ['--unknown']]) assert.throws(() => parseSetupArgs(args));
});

test('demo uses only example templates, mocked chats and a temporary config which is cleaned after use', async () => {
  const demo = createSetupDemo();
  try {
    assert.deepEqual(await demo.queryChats(), DEMO_GROUPS);
    assert.equal(fs.existsSync(path.join(demo.root, '.env')), false);
    const ui = scripted({ texts: { 'API 密钥': 'demo-key' }, confirms: { '确认保存以上设置？': true } });
    await runSetup({ root: demo.root, ui, queryChats: demo.queryChats });
    assert.equal(JSON.parse(read(demo.root, 'config/providers/hermes.json')).api_key, 'demo-key');
  } finally { demo.cleanup(); demo.cleanup(); }
  assert.equal(fs.existsSync(demo.root), false);
});
