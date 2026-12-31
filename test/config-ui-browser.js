// Opt-in browser tests: npm run test:ui. API requests use fixtures only; no user settings are written.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { createPromptRouter, validatePromptRoutes } = require('../prompt-routing');
const promptLibrary = require('../config-ui/prompt-library-core');
const { runSetup } = require('../setup-wizard');
const { createSetupDemo } = require('../setup-demo');
let browser, server, origin;
const chats = [
  { guid: 'iMessage;+;Manufacturing', name: '制造工作群', is_group: true, participant_count: 8 },
  { guid: 'iMessage;+;Summary', name: '消息汇总群', is_group: true, participant_count: 4 },
  { guid: 'iMessage;+;ResearchA', name: '研发群', is_group: true, participant_count: 3 },
  { guid: 'iMessage;+;ResearchB', name: '研发群', is_group: true, participant_count: 6 }
];
function fixture() {
  return { app: { messages: { allowed_direct_users: [], trigger: { routes: [] } },
    forwarding: { enabled: true, template: '[转发自 {source_group}]\n消息：{message}', routes: [
      { name: '工作消息同步', source_chat_guid: chats[0].guid, target_chat_guid: chats[1].guid,
        enabled: true, include_own_messages: true, template: '{source_group}：{message}', custom_setting: 'preserved' }
    ] }, imsg: { reconnect_delay_ms: 17000 } },
    provider: { type: 'openai-compatible', label: '内网 AI', model: 'fixture-model', base_url: 'http://example.invalid/v1', max_tokens: 8192 },
    profile: 'fixture', profiles: ['fixture'], profile_labels: { fixture: '内网 AI' }, prompt_routes: { routes: [] } };
}
before(async () => {
  server = http.createServer((request, response) => {
    const file = { '/': 'index.html', '/app.js': 'app.js', '/i18n.js': 'i18n.js', '/theme.js': 'theme.js', '/styles.css': 'styles.css', '/prompt-library-core.js': 'prompt-library-core.js' }[new URL(request.url, 'http://localhost').pathname];
    if (!file) { response.writeHead(404).end(); return; }
    response.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html');
    response.end(fs.readFileSync(path.join(__dirname, '../config-ui', file)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.BRIDGE_TEST_BROWSER ? { executablePath: process.env.BRIDGE_TEST_BROWSER } : {}) });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });

async function open(t, { config = fixture(), appleFail = false, allFail = false, viewport, stopError = false, unconfirmedStop = false, providers = {}, initialService, statusError = false, promptTexts = { 'default.txt': 'fixture default file', 'engineering.txt': 'fixture engineering file' } } = {}) {
  const context = await browser.newContext({ viewport: viewport || { width: 1280, height: 1000 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const saved = [], errors = [], serviceActions = [], savedFiles = [], previews = [];
  const library = { prompts: [] };
  let service = initialService || { installed: true, loaded: true, running: true, pid: 12345, matchesProject: true, detail: '测试服务正常' };
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let result;
    if (pathname === '/api/config') {
      if (route.request().method() === 'POST') { const body = route.request().postDataJSON(); saved.push(body); Object.assign(config, body); result = { message: '已保存测试配置' }; }
      else result = config;
    } else if (pathname === '/api/provider') {
      const profile = new URL(route.request().url()).searchParams.get('profile');
      result = { profile, provider: providers[profile] };
    } else if (pathname.includes('/chats')) {
      if (allFail || (appleFail && pathname.endsWith('/applescript'))) return route.fulfill({ status: 400, json: { error: '测试读取失败' } });
      result = { chats };
    } else if (pathname === '/api/status') {
      if (statusError) return route.fulfill({ status: 400, json: { error: 'fixture status unavailable' } });
      result = service;
    }
    else if (pathname === '/api/service/stop') {
      serviceActions.push('stop');
      if (stopError) return route.fulfill({ status: 400, json: { error: 'fixture stop failed' } });
      if (!unconfirmedStop) service = { installed: true, loaded: false, running: false, pid: null, matchesProject: null, detail: 'Bridge 已关闭；配置网页仍可使用。' };
      result = { stopped: true, status: service, message: 'Bridge 已关闭' };
    }
    else if (pathname === '/api/service/restart') {
      serviceActions.push('restart');
      const previousPid = service.pid;
      service = { installed: true, loaded: true, running: true, pid: (previousPid || 12345) + 1, matchesProject: true, detail: 'fixture restarted' };
      result = { pid: service.pid, previousPid, status: service, message: 'Bridge restarted' };
    }
    else if (pathname === '/api/prompt-library') {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        const next = promptLibrary.upsertPrompt(library, { name: body.name, text: body.text }, { id: body.id || null, newId: () => `p_fixture_${library.prompts.length + 1}` });
        library.prompts = next.prompts;
        result = { message: 'Prompt saved.', prompt: next.prompt, prompts: next.prompts };
      } else result = library;
    }
    else if (pathname === '/api/prompts') result = { files: Object.keys(promptTexts) };
    else if (pathname === '/api/prompt') {
      if (route.request().method() === 'POST') { const body = route.request().postDataJSON(); savedFiles.push(body); promptTexts[body.name] = body.text; result = { message: 'fixture file saved' }; }
      else result = { text: promptTexts[new URL(route.request().url()).searchParams.get('name')] };
    }
    else if (pathname === '/api/prompt-preview') {
      const body = route.request().postDataJSON(); previews.push(body);
      try {
        validatePromptRoutes(body.prompt_routes);
        const warnings = [];
        const router = createPromptRouter(body.prompt_routes, { defaultPrompt: body.system_prompt, readFile: file => { const value = promptTexts[file.replace(/^prompts\//, '')]; if (value === undefined) throw new Error('fixture missing file'); return value; }, warn: message => warnings.push(message) });
        result = { ...router.select(body.message), warnings };
      } catch (error) { return route.fulfill({ status: 400, json: { error: error.message } }); }
    }
    else return route.fulfill({ status: 400, json: { error: 'Unsupported test request' } });
    await route.fulfill({ json: result });
  });
  await page.goto(`${origin}/?token=fixture-token`);
  await page.locator('#workspace').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('#refresh-forward-chats').disabled);
  await page.locator('.tab[data-panel="forwarding"]').click();
  return { page, saved, savedFiles, previews, serviceActions, setService: value => { service = value; } };
}

test('first-run wizard model is loaded into the web page without entering it or a display name again', async t => {
  const demo = createSetupDemo();
  t.after(() => demo.cleanup());
  let modelInputs = 0;
  await runSetup({ root: demo.root, queryChats: demo.queryChats, ui: {
    say() {},
    async choose(label, choices, fallback) { return fallback; },
    async confirm(label, fallback) { return label === '确认保存以上设置？' ? true : fallback; },
    async text(label, options = {}) {
      if (label === 'API 密钥') return 'demo-key';
      if (label === '模型 ID（只填写一次）') { modelInputs++; return 'hermes-demo'; }
      return options.defaultValue || '';
    }
  } });
  const config = fixture();
  config.app = JSON.parse(fs.readFileSync(path.join(demo.root, 'config/app.json')));
  config.provider = JSON.parse(fs.readFileSync(path.join(demo.root, 'config/providers/hermes.json')));
  config.profile = 'hermes'; config.profiles = ['hermes']; config.profile_labels = { hermes: config.provider.label };
  const { page, saved, serviceActions } = await open(t, { config, initialService: { installed: false, loaded: false, running: false, matchesProject: null, detail: 'fixture stopped' } });
  await page.locator('.tab[data-panel="model"]').click();
  assert.equal(modelInputs, 1);
  assert.equal(await page.locator('#provider-model').inputValue(), 'hermes-demo');
  assert.equal(await page.locator('#provider-label').isVisible(), false);
  assert.equal(await page.locator('#profile-select option:checked').innerText(), 'Hermes Agent Gateway');
  assert.equal(await page.locator('#save-state').innerText(), 'Saved');
  assert.equal(saved.length, 0);
  assert.deepEqual(serviceActions, []);
  await page.locator('[data-lang="zh"]').click();
  assert.match(await page.locator('.panel[data-panel="model"]').innerText(), /每个连接只需填写一次/);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: '/private/tmp/imessage-bridge-setup-model.png', fullPage: true });
});

test('basic forwarding uses group names, multi-selection, and retains exact identifiers and hidden options', async t => {
  const { page, saved } = await open(t);
  assert.equal(await page.locator('#developer-mode').isChecked(), false);
  assert.equal(await page.locator('.tab[data-panel="advanced"]').isVisible(), false);
  assert.equal((await page.locator('#forwarding-body').innerText()).includes('GUID'), false);
  assert.match(await page.locator('#forwarding-body').innerText(), /制造工作群/);
  const source = page.locator('[data-picker-key="forward-0-source"]');
  await source.locator('summary').click();
  assert.equal(await source.locator(`input[value="${chats[1].guid}"]`).isDisabled(), true);
  await source.locator('input[type="search"]').fill('研发');
  assert.equal(await source.locator('.picker-option:visible').count(), 2);
  assert.equal(await page.locator('#save-state').innerText(), 'Saved');
  await source.locator(`input[value="${chats[2].guid}"]`).check();
  assert.equal(await source.locator('input[type="search"]').inputValue(), '研发');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].app.forwarding.routes[0].source_chat_guids, [chats[0].guid, chats[2].guid]);
  assert.equal(saved[0].app.forwarding.routes[0].target_chat_guid, chats[1].guid);
  assert.equal(saved[0].app.forwarding.routes[0].include_own_messages, true);
  assert.equal(saved[0].app.forwarding.routes[0].custom_setting, 'preserved');
  assert.equal(saved[0].provider.max_tokens, 8192);
  assert.equal(saved[0].app.imsg.reconnect_delay_ms, 17000);
});

test('new rules explain missing group selection before posting settings', async t => {
  const { page, saved } = await open(t);
  await page.locator('#add-forwarding').click();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('has no source group yet'));
  assert.equal(saved.length, 0);
  const source = page.locator('[data-picker-key="forward-1-source"]');
  await source.locator('summary').click();
  await source.locator(`input[value="${chats[0].guid}"]`).check();
  const target = page.locator('[data-picker-key="forward-1-target"]');
  await target.locator('summary').click();
  await target.locator(`input[value="${chats[1].guid}"]`).check();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].app.forwarding.routes.length, 2);
});

test('failed group lookup never discards saved legacy selections', async t => {
  const config = fixture();
  config.app.forwarding.routes[0].source_chat_guid = 'iMessage;+;NotCurrentlyVisible';
  const { page, saved } = await open(t, { config, allFail: true });
  assert.match(await page.locator('#forwarding-body').innerText(), /name not loaded yet/);
  assert.match(await page.locator('#forward-chat-status').innerText(), /Couldn’t load group chats/);
  assert.equal(await page.locator('#save-button').isVisible(), false);
  await page.locator('[data-forward-field="name"]').fill('renamed while lookup failed');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('已保存测试配置'));
  assert.equal(saved[0].app.forwarding.routes[0].source_chat_guid, 'iMessage;+;NotCurrentlyVisible');
});

test('developer mode is remembered, preserves edits, and reveals raw configuration only on request', async t => {
  const { page, saved } = await open(t);
  await page.locator('#developer-mode').check();
  assert.equal(await page.locator('#forwarding-template').isVisible(), true);
  await page.locator('[data-forward-field="source_group_name"]').fill('自定义来源名');
  await page.locator('#developer-mode').uncheck();
  assert.equal(await page.locator('#forwarding-template').isVisible(), false);
  assert.match(await page.locator('#forwarding-preview').innerText(), /自定义来源名/);
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].app.forwarding.routes[0].source_group_name, '自定义来源名');
  await page.locator('#developer-mode').check();
  await page.locator('.tab[data-panel="advanced"]').click();
  assert.match(await page.locator('[data-runtime-key="command"]').getAttribute('placeholder'), /vendor\/imsg\/imsg/);
  const app = JSON.parse(await page.locator('#app-json').inputValue());
  app.imsg.reconnect_delay_ms = 25000;
  await page.locator('#app-json').fill(JSON.stringify(app));
  await page.locator('#developer-mode').uncheck();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[1].app.imsg.reconnect_delay_ms, 25000);
  await page.locator('#developer-mode').check();
  await page.reload();
  await page.locator('#workspace').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#developer-mode').isChecked(), true);
  assert.equal(await page.locator('.tab[data-panel="advanced"]').isVisible(), true);
  await page.locator('.tab[data-panel="advanced"]').click();
  await page.locator('#app-json').fill('{invalid-json');
  await page.locator('#developer-mode').click();
  assert.equal(await page.locator('#developer-mode').isChecked(), true);
  assert.match(await page.locator('#toast').innerText(), /Fix the JSON first/);
});

test('AppleScript failures fall back to database lookup and narrow layout stays within viewport', async t => {
  const { page } = await open(t, { appleFail: true, viewport: { width: 390, height: 844 } });
  assert.match(await page.locator('#forward-chat-status').innerText(), /backup method/);
  await page.locator('[data-picker-key="forward-0-source"] summary').click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: '/private/tmp/imessage-bridge-forwarding-mobile.png', fullPage: true });
});

test('desktop layout and trigger rules share the named group picker', async t => {
  const { page } = await open(t);
  await page.locator('[data-picker-key="forward-0-source"] summary').click();
  await page.screenshot({ path: '/private/tmp/imessage-bridge-forwarding-desktop.png', fullPage: true });
  await page.locator('.tab[data-panel="groups"]').click();
  await page.locator('#add-trigger').click();
  const picker = page.locator('[data-picker-key="trigger-0-chat"]');
  await picker.locator('summary').click();
  await picker.locator(`input[value="${chats[0].guid}"]`).check();
  await picker.locator(`input[value="${chats[1].guid}"]`).check();
  assert.match(await picker.locator('summary').innerText(), /2 selected/);
  assert.equal(await page.locator('[data-trigger-field="chat_guid"]').isVisible(), false);
});

test('merged model routing controls stay optional and retain user selections', async t => {
  const { page, saved } = await open(t);
  await page.locator('.tab[data-panel="model"]').click();
  assert.equal(await page.locator('#model-routing-enabled').isVisible(), false);
  await page.locator('#developer-mode').check();
  assert.equal(await page.locator('#model-routing-enabled').isChecked(), false);
  for (const name of ['local', 'nvidia', 'openai']) await page.locator(`#route-${name}-provider`).selectOption('fixture');
  await page.locator('#model-routing-enabled').check();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].app.model.routing.enabled, true);
  assert.equal(saved[0].app.model.routing.routes.local.provider, 'fixture');
  assert.deepEqual(saved[0].app.model.routing.routes.local.fallbacks, ['nvidia', 'openai']);
});

test('web stop confirms the action and keeps unsaved edits and the configuration page open', async t => {
  const { page, saved, serviceActions } = await open(t);
  await page.locator('[data-forward-field="name"]').fill('未保存的规则名');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#bridge-switch').click();
  await page.waitForFunction(() => document.querySelector('#bridge-switch-label').textContent === 'Bridge off');
  assert.deepEqual(serviceActions, ['stop']);
  assert.equal(saved.length, 0);
  assert.equal(await page.locator('#workspace').isVisible(), true);
  assert.equal(await page.locator('#bridge-switch').isChecked(), false);
  assert.equal(await page.locator('[data-forward-field="name"]').inputValue(), '未保存的规则名');
  assert.equal(await page.locator('#save-state').innerText(), 'Unsaved changes');
});

test('dismissing the web stop confirmation sends no shutdown request', async t => {
  const { page, serviceActions } = await open(t);
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#bridge-switch').click();
  assert.deepEqual(serviceActions, []);
  assert.equal(await page.locator('#bridge-switch').isChecked(), true);
  assert.equal(await page.locator('#bridge-switch').isEnabled(), true);
});

for (const mode of ['error', 'unconfirmed']) test(`web stop reports ${mode} without pretending success`, async t => {
  const { page } = await open(t, { stopError: mode === 'error', unconfirmedStop: mode === 'unconfirmed' });
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#bridge-switch').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Stop failed'));
  await page.waitForFunction(() => !document.querySelector('#bridge-switch').disabled);
  assert.equal(await page.locator('#bridge-switch').isChecked(), true);
  assert.equal(await page.locator('#bridge-switch-label').innerText(), 'Bridge on');
});

test('save button only appears with unsaved changes and saving restarts a running Bridge', async t => {
  const { page, saved, serviceActions } = await open(t);
  assert.equal(await page.locator('#save-button').isVisible(), false);
  await page.locator('[data-forward-field="name"]').fill('changed name');
  assert.equal(await page.locator('#save-button').isVisible(), true);
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Bridge restarted to apply it'));
  assert.equal(saved.length, 1);
  assert.deepEqual(serviceActions, ['restart']);
  assert.equal(await page.locator('#save-button').isVisible(), false);
  assert.equal(await page.locator('#bridge-switch').isChecked(), true);
});

test('the Bridge switch starts a stopped service and refuses while changes are unsaved', async t => {
  const { page, saved, serviceActions } = await open(t, { initialService: { installed: true, loaded: false, running: false, pid: null, matchesProject: null, detail: 'stopped' } });
  await page.waitForFunction(() => document.querySelector('#bridge-switch-label').textContent === 'Bridge off');
  await page.locator('[data-forward-field="name"]').fill('changed name');
  await page.locator('#bridge-switch').click();
  assert.deepEqual(serviceActions, []);
  assert.equal(await page.locator('#bridge-switch').isChecked(), false);
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('applies when Bridge is turned on'));
  assert.equal(saved.length, 1);
  assert.deepEqual(serviceActions, []);
  await page.locator('#bridge-switch').click();
  await page.waitForFunction(() => document.querySelector('#bridge-switch-label').textContent === 'Bridge on');
  assert.deepEqual(serviceActions, ['restart']);
});

test('language toggle switches the page to Chinese and back without losing edits, and is remembered', async t => {
  const { page, saved } = await open(t);
  assert.equal(await page.locator('.lang-toggle [data-lang="en"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-forward-field="name"]').fill('kept across languages');
  await page.locator('.lang-toggle [data-lang="zh"]').click();
  assert.equal(await page.locator('.tab[data-panel="overview"]').innerText(), '概览');
  assert.equal(await page.locator('#save-state').innerText(), '有未保存的修改');
  assert.equal(await page.locator('#save-button').innerText(), '保存');
  assert.equal(await page.locator('#bridge-switch-label').innerText(), 'Bridge 已开启');
  assert.equal(await page.locator('[data-forward-field="name"]').getAttribute('placeholder'), '例如：同步工作群消息');
  assert.equal(await page.locator('[data-forward-field="name"]').inputValue(), 'kept across languages');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'zh-CN');
  // Text the app renders after the switch is translated too, and data such as group names is left alone.
  await page.locator('#add-forwarding').click();
  assert.match(await page.locator('#forwarding-body').innerText(), /从这些群接收/);
  assert.match(await page.locator('#forwarding-body').innerText(), /制造工作群/);
  await page.locator('.tab[data-panel="overview"]').click();
  assert.equal(await page.locator('#overview-service-title').innerText(), 'Bridge 正在运行');
  assert.equal(await page.evaluate(() => localStorage.getItem('bridge.lang')), 'zh');
  await page.locator('.lang-toggle [data-lang="en"]').click();
  assert.equal(await page.locator('.tab[data-panel="overview"]').innerText(), 'Overview');
  assert.equal(await page.locator('#save-state').innerText(), 'Unsaved changes');
  assert.equal(await page.locator('#overview-service-title').innerText(), 'Bridge is running');
  assert.equal(saved.length, 0);
});

test('model form uses friendly service names and shows a locked API address without decorative slogans', async t => {
  const { page, saved } = await open(t);
  assert.equal(await page.locator('.eyebrow, .subtitle').count(), 0);
  assert.equal((await page.locator('body').innerText()).includes('消息、模型与工作流，一处掌控'), false);
  await page.locator('.tab[data-panel="model"]').click();
  assert.equal(await page.locator('#profile-select option:checked').innerText(), '内网 AI');
  assert.equal(await page.locator('#provider-label').isVisible(), false);
  assert.equal(await page.locator('#provider-model').isVisible(), true);
  assert.equal(await page.locator('#provider-base-url').getAttribute('readonly'), '');
  await page.locator('#developer-mode').check();
  assert.equal(await page.locator('#provider-label').isVisible(), true);
  assert.equal(await page.locator('#provider-base-url').getAttribute('readonly'), '');
  await page.locator('#provider-label').fill('我的内网助手');
  await page.locator('#provider-model').fill('changed-model');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].provider.base_url, 'http://example.invalid/v1');
  assert.equal(saved[0].provider.label, '我的内网助手');
  assert.equal(await page.locator('#profile-select option:checked').innerText(), '我的内网助手');
  await page.locator('#developer-mode').uncheck();
  await page.screenshot({ path: '/private/tmp/imessage-bridge-model-simple-desktop.png', fullPage: true });
});

test('developer JSON cannot apply or save a changed API address', async t => {
  const { page, saved } = await open(t);
  await page.locator('#developer-mode').check();
  await page.locator('.tab[data-panel="advanced"]').click();
  const provider = JSON.parse(await page.locator('#provider-json').inputValue());
  provider.base_url = 'http://not-allowed.invalid/v1';
  await page.locator('#provider-json').fill(JSON.stringify(provider));
  await page.locator('#apply-json').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('API address is locked'));
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('API address is locked'));
  assert.equal(saved.length, 0);
});

test('selecting a different preconfigured service uses its own fixed endpoint', async t => {
  const config = fixture();
  config.profiles.push('second'); config.profile_labels.second = '备用内网服务';
  const second = { type: 'openai-compatible', label: '备用内网服务', model: 'second-model', base_url: 'http://second.invalid/v1' };
  const { page, saved } = await open(t, { config, providers: { second } });
  await page.locator('.tab[data-panel="model"]').click();
  await page.locator('#profile-select').selectOption('second');
  await page.waitForFunction(() => document.querySelector('#provider-model').value === 'second-model');
  assert.equal(await page.locator('#provider-base-url').inputValue(), 'http://second.invalid/v1');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].profile, 'second');
  assert.equal(saved[0].provider.base_url, 'http://second.invalid/v1');
});

test('overview separates stopped runtime from enabled configuration and summarizes named groups', async t => {
  const config = fixture();
  config.provider.api_key = '__BRIDGE_KEEP_SECRET__';
  Object.assign(config.app.messages, { auto_reply: true, group_scope: 'selected', target_chat_guids: [chats[0].guid, chats[1].guid], enable_direct_messages: true, allowed_direct_users: ['fixture-user'], trigger: { default: { enabled: true, keywords: ['@AI'] }, routes: [] } });
  const stopped = { installed: true, loaded: false, running: false, pid: null, detail: 'Bridge 已关闭' };
  const { page, serviceActions, saved, setService } = await open(t, { config, initialService: stopped });
  await page.locator('.tab[data-panel="overview"]').click();
  assert.equal(await page.locator('#overview-service-title').innerText(), 'Bridge is stopped');
  assert.equal(await page.locator('#metric-auto-reply').innerText(), 'On');
  assert.match(await page.locator('#overview-ai-effect').innerText(), /nothing will be answered/);
  assert.match(await page.locator('#overview-forward-effect').innerText(), /Service stopped/);
  assert.equal(await page.locator('#overview-group-scope').innerText(), '2 group chats selected');
  assert.match(await page.locator('#overview-trigger').innerText(), /@AI/);
  assert.match(await page.locator('#overview-direct').innerText(), /1 user/);
  assert.match(await page.locator('#overview-forward-list').innerText(), /制造工作群 → 消息汇总群/);
  await page.screenshot({ path: '/private/tmp/imessage-bridge-overview-desktop.png', fullPage: true });
  setService({ installed: true, loaded: true, running: true, pid: 999, matchesProject: true, detail: '后台进程运行中' });
  await page.locator('#refresh-status').click();
  await page.waitForFunction(() => document.querySelector('#overview-service-title').textContent === 'Bridge is running');
  assert.deepEqual(serviceActions, []); assert.equal(saved.length, 0);
});

test('overview live configuration edits are marked unsaved, navigation does not apply them, and saving does', async t => {
  const { page, saved } = await open(t);
  await page.locator('.tab[data-panel="messages"]').click();
  await page.locator('#auto-reply').check();
  await page.locator('.tab[data-panel="overview"]').click();
  assert.equal(await page.locator('#overview-config-state').innerText(), 'Unsaved changes');
  assert.equal(await page.locator('#metric-auto-reply').innerText(), 'On');
  await page.locator('[data-panel="overview"] [data-go="messages"]').click();
  assert.equal(await page.locator('.panel.active').getAttribute('data-panel'), 'messages');
  assert.equal(await page.locator('#auto-reply').isChecked(), true);
  assert.equal(saved.length, 0);
  assert.equal(await page.locator('#split-code').isChecked(), false);
  await page.locator('#split-code').check();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].app.messages.split_code_blocks, true);
});

test('overview reports status errors without claiming the service is stopped or connected', async t => {
  const { page } = await open(t, { statusError: true });
  await page.locator('.tab[data-panel="overview"]').click();
  await page.waitForFunction(() => document.querySelector('#overview-service-title').textContent === 'Can’t read status right now');
  assert.match(await page.locator('#service-status').innerText(), /fixture status unavailable/);
  assert.equal(await page.locator('#overview-status-card').getAttribute('data-state'), 'error');
});

test('overview warnings stay actionable after re-render and mobile layout fits the viewport', async t => {
  const config = fixture();
  config.app.forwarding.routes = [];
  const { page, saved } = await open(t, { config, viewport: { width: 390, height: 844 } });
  await page.locator('.tab[data-panel="overview"]').click();
  assert.equal(await page.locator('#overview-attention').isVisible(), true);
  await page.locator('#overview-attention-items [data-go="forwarding"]').click();
  await page.locator('#add-forwarding').click();
  await page.locator('.tab[data-panel="overview"]').click();
  assert.equal(await page.locator('#overview-config-state').innerText(), 'Unsaved changes');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: '/private/tmp/imessage-bridge-overview-mobile.png', fullPage: true });
  assert.equal(saved.length, 0);
});

test('prompts show the effective legacy default and dedicated file rules without developer mode', async t => {
  const config = fixture();
  config.app.model = { system_prompt: 'lower-priority app text' };
  config.prompt_routes = { default_prompt_file: 'prompts/default.txt', default_system_prompt: 'lower-priority routing text', routes: [{ name: '研发助手', chat_guids: [chats[0].guid], is_group_chat: true, prompt_file: 'prompts/engineering.txt', custom_setting: 'keep' }] };
  const { page, saved, savedFiles } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  assert.equal(await page.locator('#prompt-default-source').inputValue(), 'file');
  assert.match(await page.locator('#prompt-default-summary').innerText(), /default.txt/);
  assert.equal(await page.locator('#system-prompt').isVisible(), false);
  assert.equal(await page.locator('#prompt-rules').innerText().then(text => text.includes('GUID')), false);
  assert.match(await page.locator('.prompt-scope-summary').innerText(), /制造工作群/);
  await page.locator('#prompt-default-open-file').click();
  await page.waitForFunction(() => document.querySelector('#prompt-file-text').value === 'fixture default file');
  assert.equal(await page.locator('#save-state').innerText(), 'Saved');
  assert.equal(saved.length + savedFiles.length, 0);
});

const openCheck = page => page.locator('#prompt-check > summary').click();
const editRule = (page, index = 0) => page.locator(`[data-prompt-edit="${index}"]`).click();

test('changing default source removes hidden overrides, previews the new text and saves explicitly', async t => {
  const config = fixture();
  config.prompt_routes = { default_prompt_file: 'prompts/default.txt', extra: 'keep', routes: [] };
  const { page, saved, previews, serviceActions } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  await page.locator('#prompt-default-source').selectOption('text');
  assert.equal(await page.locator('#default-prompt-text').isVisible(), true);
  await page.locator('#default-prompt-text').fill('只用简洁中文回答，保留代码缩进。');
  assert.equal(await page.locator('#preview-prompt').isVisible(), false);
  await openCheck(page);
  await page.locator('#preview-prompt').click();
  await page.locator('#prompt-preview-result').waitFor();
  assert.equal(await page.locator('#prompt-preview-title').innerText(), 'Uses the default prompt');
  assert.equal(await page.locator('#prompt-preview-content').innerText(), '只用简洁中文回答，保留代码缩进。');
  assert.equal(saved.length, 0);
  assert.equal(previews.length, 1);
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].prompt_routes.default_prompt_file, undefined);
  assert.equal(saved[0].prompt_routes.default_system_prompt, '只用简洁中文回答，保留代码缩进。');
  assert.equal(saved[0].prompt_routes.extra, 'keep');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Bridge restarted'));
  assert.deepEqual(serviceActions, ['restart']);
});

test('visual prompt rules combine group and sender, support priorities and pause without losing fields', async t => {
  const config = fixture();
  config.prompt_routes = { default_system_prompt: 'default', routes: [
    { name: '指定发送者', is_group_chat: true, chat_guids: [chats[0].guid], senders: ['specific@example.test'], system_prompt: 'specific answer', custom: 'keep' },
    { name: '群聊通用', is_group_chat: true, prompt_file: 'prompts/engineering.txt' }
  ] };
  const { page, saved } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  await openCheck(page);
  await editRule(page);
  const picker = page.locator('[data-picker-key="prompt-0-scope"]');
  await picker.locator('summary').click();
  await picker.locator(`input[value="${chats[1].guid}"]`).check();
  await page.locator('#prompt-preview-chat').selectOption(chats[1].guid);
  await page.locator('#prompt-preview-sender').fill('SPECIFIC@example.test');
  await page.locator('#preview-prompt').click();
  await page.waitForFunction(() => document.querySelector('#prompt-preview-title').textContent.includes('指定发送者'));
  assert.equal(await page.locator('#prompt-preview-content').innerText(), 'specific answer');
  await page.locator('#prompt-preview-sender').fill('other@example.test');
  await page.locator('#preview-prompt').click();
  await page.waitForFunction(() => document.querySelector('#prompt-preview-title').textContent.includes('群聊通用'));
  await page.locator('#prompt-preview-sender').fill('specific@example.test');
  await page.locator('[data-prompt-menu="1"]').click();
  await page.locator('[data-prompt-move="1"][data-direction="-1"]').click();
  await page.locator('#preview-prompt').click();
  await page.waitForFunction(() => document.querySelector('#prompt-preview-title').textContent === 'Matches rule 1: 群聊通用');
  await page.locator('[data-prompt-field="enabled"][data-prompt-index="0"]').uncheck();
  await page.locator('#preview-prompt').click();
  await page.waitForFunction(() => document.querySelector('#prompt-preview-title').textContent === 'Matches rule 2: 指定发送者');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].prompt_routes.routes[0].enabled, false);
  assert.equal(saved[0].prompt_routes.routes[1].custom, 'keep');
  assert.deepEqual(saved[0].prompt_routes.routes[1].chat_guids, [chats[0].guid, chats[1].guid]);
  await page.screenshot({ path: '/private/tmp/imessage-bridge-prompts-desktop.png', fullPage: true });
});

test('prompt files save separately, guard unsaved edits, and never mark read-only preview as a config edit', async t => {
  const config = fixture();
  config.prompt_routes = { default_prompt_file: 'prompts/default.txt', routes: [] };
  const { page, saved, savedFiles } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  await page.locator('#prompt-default-open-file').click();
  await page.waitForFunction(() => document.querySelector('#prompt-file-text').value === 'fixture default file');
  await page.locator('#prompt-file-text').fill('new file body');
  await page.locator('#prompt-file-select').selectOption('engineering.txt');
  assert.equal(await page.locator('#prompt-file-select').inputValue(), 'default.txt');
  assert.equal(await page.locator('#prompt-file-text').inputValue(), 'new file body');
  await openCheck(page);
  await page.locator('#preview-prompt').click();
  await page.locator('#prompt-preview-result').waitFor();
  assert.equal(await page.locator('#prompt-preview-content').innerText(), 'fixture default file');
  assert.match(await page.locator('#prompt-preview-warning').innerText(), /unsaved changes/);
  await page.locator('#save-prompt-file').click();
  await page.waitForFunction(() => document.querySelector('#prompt-file-state').textContent.includes('Saved default.txt'));
  await page.locator('#preview-prompt').click();
  await page.waitForFunction(() => document.querySelector('#prompt-preview-content').textContent === 'new file body');
  assert.equal(savedFiles.length, 1);
  assert.equal(saved.length, 0);
  assert.equal(await page.locator('#save-state').innerText(), 'Saved');
});

test('empty active prompt rules block save; disabled drafts and source changes remain editable on mobile', async t => {
  const { page, saved } = await open(t, { viewport: { width: 390, height: 844 } });
  await page.locator('.tab[data-panel="prompts"]').click();
  await page.locator('#add-prompt-rule').click();
  await page.locator('[data-prompt-field="source"]').selectOption('file');
  assert.equal(await page.locator('[data-prompt-field="prompt_file"]').isVisible(), true);
  await page.locator('#save-button').click();
  await page.waitForFunction(() => !document.querySelector('#save-button').disabled);
  assert.equal(saved.length, 0);
  await page.locator('[data-prompt-field="enabled"]').uncheck();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].prompt_routes.routes[0].enabled, false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: '/private/tmp/imessage-bridge-prompts-mobile.png', fullPage: true });
});

test('prompt raw JSON edits cannot be silently overwritten and apply back to the visual controls', async t => {
  const { page, saved } = await open(t);
  await page.locator('#developer-mode').check();
  await page.locator('.tab[data-panel="prompts"]').click();
  await page.locator('#prompt-json').fill('{invalid');
  assert.equal(await page.locator('#add-prompt-rule').isDisabled(), true);
  await page.locator('#save-button').click();
  await page.waitForFunction(() => !document.querySelector('#save-button').disabled);
  assert.equal(saved.length, 0);
  await page.locator('#prompt-json').fill(JSON.stringify({ default_system_prompt: 'from raw', routes: [{ name: '原始规则', is_group_chat: false, system_prompt: 'raw direct', custom: 42 }] }));
  await page.locator('#apply-prompt-json').click();
  assert.equal(await page.locator('#default-prompt-text').inputValue(), 'from raw');
  await editRule(page);
  assert.equal(await page.locator('[data-prompt-field="scope"]').inputValue(), 'direct');
  await page.locator('#developer-mode').uncheck();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.equal(saved[0].prompt_routes.routes[0].custom, 42);
});

test('prompt rule fields have equal widths and 44px heights across source and message types', async t => {
  const config = fixture();
  config.prompt_routes = { routes: [
    { name: '群聊正文', is_group_chat: true, chat_guids: chats.map(chat => chat.guid), senders: ['first@example.test', 'second@example.test'], system_prompt: '完整回答要求' },
    { name: '群聊文件', is_group_chat: true, prompt_file: 'prompts/engineering.txt' },
    { name: '单聊正文', is_group_chat: false, system_prompt: '单聊回答要求' },
    { name: '单聊文件', is_group_chat: false, prompt_file: 'prompts/default.txt' }
  ] };
  const { page, saved, savedFiles, serviceActions } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  for (const [index, card] of (await page.locator('.prompt-rule').all()).entries()) {
    await editRule(page, index);
    assert.equal(await page.locator('.prompt-rule-editor').count(), 1, 'opening a rule closes the one before');
    assert.equal(await card.locator('.group-picker').count(), index < 2 ? 1 : 0, 'direct messages have no group chat field');
    const fields = await card.locator('[data-prompt-field]:not([type="checkbox"]):not([data-prompt-field="system_prompt"]), .prompt-group-field > .group-picker').evaluateAll(elements => elements.map(element => ({ width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height, top: element.getBoundingClientRect().top })));
    for (const field of fields) {
      assert.ok(Math.abs(field.height - 44) < 1, `field height: ${field.height}`);
      assert.ok(Math.abs(field.width - fields[0].width) < 1, `field width: ${field.width} vs ${fields[0].width}`);
    }
    assert.ok(Math.abs(fields[0].top - fields[1].top) < 1, 'name and scope align');
    assert.ok(Math.abs(fields[2].top - fields[3].top) < 1, 'the second pair of fields aligns');
    if (fields.length === 6) assert.ok(Math.abs(fields[4].top - fields[5].top) < 1, 'source and file fields align');
  }
  await page.locator('.prompt-rule').first().screenshot({ path: '/private/tmp/imessage-bridge-prompt-rule-desktop.png', style: '.tabs, .topbar, #toast { visibility: hidden !important; }' });
  assert.equal(saved.length + savedFiles.length + serviceActions.length, 0);
});

test('compact prompt rules stack consistently on mobile without losing sender entries', async t => {
  const config = fixture();
  config.prompt_routes = { routes: [{ name: '制造群助手', is_group_chat: true, chat_guids: [chats[0].guid], senders: ['first@example.test', 'second@example.test'], system_prompt: '用简洁中文回答。' }] };
  const { page, saved } = await open(t, { config, viewport: { width: 390, height: 844 } });
  await page.locator('.tab[data-panel="prompts"]').click();
  const card = page.locator('.prompt-rule');
  await editRule(page);
  const fields = await card.locator('[data-prompt-field]:not([type="checkbox"]):not([data-prompt-field="system_prompt"]), .prompt-group-field > .group-picker').evaluateAll(elements => elements.map(element => ({ width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })));
  for (const field of fields) { assert.ok(Math.abs(field.height - 44) < 1); assert.ok(Math.abs(field.width - fields[0].width) < 1); }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const sender = card.locator('[data-prompt-field="senders"]');
  assert.equal(await sender.inputValue(), 'first@example.test, second@example.test');
  await sender.fill('');
  await sender.evaluate(element => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'first@example.test\nsecond@example.test\r\nthird@example.test');
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  });
  assert.equal(await sender.inputValue(), 'first@example.test, second@example.test, third@example.test');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.deepEqual(saved[0].prompt_routes.routes[0].senders, ['first@example.test', 'second@example.test', 'third@example.test']);
  await card.screenshot({ path: '/private/tmp/imessage-bridge-prompt-rule-mobile.png', style: '.tabs, .topbar, #toast { visibility: hidden !important; }' });
});

test('prompt rules stay one line each until edited, and unsaved or incomplete rules stay open', async t => {
  const config = fixture();
  const direct = (name, sender) => ({ name, is_group_chat: false, senders: [sender], prompt_file: 'prompts/default.txt' });
  config.prompt_routes = { routes: [direct('One', 'one@example.test'), direct('Two', 'two@example.test'), direct('Three', 'three@example.test')] };
  const { page, saved } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  const editors = page.locator('.prompt-rule-editor'), rule = index => page.locator(`[data-prompt-rule="${index}"]`);
  assert.equal(await editors.count(), 0);
  assert.equal(await rule(0).locator('.prompt-scope-summary').innerText(), 'Direct messages · one@example.test · default.txt');

  await rule(0).locator('.prompt-rule-main').click();
  await editRule(page, 1);
  assert.equal(await editors.count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.promptEdit), '1');
  await rule(1).locator('[data-prompt-field="name"]').fill('Renamed');
  assert.equal(await rule(1).locator('.prompt-rule-title').innerText(), 'Renamed');
  assert.equal(await rule(1).locator('.state-badge').innerText(), 'Unsaved');
  await editRule(page, 2);
  assert.deepEqual(await page.locator('.prompt-rule:has(.prompt-rule-editor)').evaluateAll(cards => cards.map(card => card.dataset.promptRule)), ['1', '2']);

  // A rule that can't be saved opens again when Save refuses it.
  await rule(2).locator('[data-prompt-field="source"]').selectOption('text');
  await editRule(page, 2);
  assert.match(await rule(2).locator('.prompt-rule-badges').innerText(), /Incomplete/);
  assert.equal(await rule(2).locator('.prompt-rule-editor').count(), 0);
  await page.locator('#save-button').click();
  await rule(2).locator('.prompt-rule-editor').waitFor();
  assert.equal(saved.length, 0);

  const menu = rule(2).locator('.row-menu');
  await menu.locator('summary').click();
  await page.keyboard.press('Escape');
  assert.equal(await menu.evaluate(element => element.open), false);
  await menu.locator('summary').click();
  await menu.locator('[data-prompt-remove]').click();
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.deepEqual(saved[0].prompt_routes.routes.map(route => route.name), ['One', 'Renamed']);
  assert.equal(await editors.count(), 0);
  assert.equal(await page.locator('.prompt-rule .state-badge').count(), 0);
});

test('the allowlist shows accounts as tags, adds several at once, and saves one that was typed but not added', async t => {
  const config = fixture();
  config.app.messages.allowed_direct_users = ['first@example.test', '+10000000001'];
  const { page, saved } = await open(t, { config });
  await page.locator('.tab[data-panel="messages"]').click();
  const tags = page.locator('#user-list .chip'), box = page.locator('#new-user');
  assert.deepEqual(await tags.allInnerTexts(), ['first@example.test', '+10000000001']);
  await box.fill('second@example.test, FIRST@example.test，third@example.test');
  await box.press('Enter');
  assert.equal(await tags.count(), 4);
  assert.equal(await box.inputValue(), '');
  await page.getByRole('button', { name: 'Remove +10000000001' }).click();
  await box.fill('fourth@example.test');
  await page.locator('#save-button').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  assert.deepEqual(saved[0].app.messages.allowed_direct_users, ['first@example.test', 'second@example.test', 'third@example.test', 'fourth@example.test']);
});

test('prompt library saves a prompt, applies it to a group chat and a sender, and saves once', async t => {
  const config = fixture();
  const { page, saved } = await open(t, { config });
  await page.locator('.tab[data-panel="prompts"]').click();
  await page.locator('#new-library-prompt').click();
  await page.locator('#library-name').fill('Concise');
  await page.locator('#library-text').fill('Answer briefly.');
  await page.locator('#library-save').click();
  await page.waitForFunction(() => document.querySelector('#library-list').textContent.includes('Concise'));
  assert.equal(await page.locator('#library-form').isVisible(), false);
  await page.locator('[data-library-apply]').first().click();
  await page.locator('#library-apply').waitFor({ state: 'visible' });
  await page.locator(`#library-apply-groups input[value="${chats[0].guid}"]`).check();
  await page.locator('#library-apply-senders').fill('+8613800000000');
  await page.locator('#library-apply-run').click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Saved');
  const routes = saved[0].prompt_routes.routes;
  assert.equal(routes.length, 2);
  assert.deepEqual(routes[0].chat_guids, [chats[0].guid]);
  assert.equal(routes[0].is_group_chat, true);
  assert.equal(routes[0].system_prompt, 'Answer briefly.');
  assert.equal(routes[0].prompt_library_id, 'p_fixture_1');
  assert.deepEqual(routes[1].senders, ['+8613800000000']);
  assert.equal(routes[1].is_group_chat, false);
  assert.equal(await page.locator('#library-apply').isVisible(), false);
});

test('View / edit file opens the editor in view, even though it sits at the bottom of the Prompts page', async t => {
  const config = fixture();
  config.prompt_routes = { default_prompt_file: 'prompts/default.txt', routes: [] };
  const { page } = await open(t, { config, promptTexts: { 'default.txt': 'Default file text' } });
  await page.locator('.tab[data-panel="prompts"]').click();
  await page.locator('#prompt-default-open-file').click();
  await page.waitForFunction(() => document.querySelector('#prompt-file-state').textContent.startsWith('Loaded default.txt'));
  const top = await page.locator('#prompt-file-editor').evaluate(el => el.getBoundingClientRect().top);
  assert.ok(top >= 0 && top < 768, `editor should be scrolled into view, top=${top}`);
  assert.equal(await page.locator('#prompt-file-text').inputValue(), 'Default file text');
  assert.equal(await page.locator('#prompt-file-text').evaluate(el => el.readOnly), false);
});

test('group trigger rules stack into labelled cards on phones without page-level sideways scrolling', async t => {
  const config = fixture();
  config.app.messages.trigger = { default: { enabled: false, keywords: ['@AI'] }, routes: [
    { name: '当前目标群', chat_guids: [chats[0].guid], enabled: true, keywords: ['@AI'] }
  ] };
  const { page } = await open(t, { config, viewport: { width: 375, height: 812 } });
  await page.locator('.tab[data-panel="groups"]').click();
  const table = page.locator('table.rules-table');
  await table.waitFor({ state: 'attached' });
  const labels = await table.locator('tbody td[data-label]').evaluateAll(cells => cells.map(cell => getComputedStyle(cell, '::before').content));
  assert.deepEqual(labels, ['"Name"', '"Group chats"', '"Keywords"', '"On"']);
  const headerHidden = await table.locator('thead').evaluate(el => getComputedStyle(el).display === 'none');
  assert.equal(headerHidden, true);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `page should not scroll sideways, overflow=${overflow}`);
});

test('appearance follows the system until a choice is made, then the choice is remembered without touching edits', async t => {
  const { page, saved } = await open(t);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const pressed = () => page.locator('[data-theme-choice][aria-pressed="true"]').evaluateAll(buttons => buttons.map(button => button.dataset.themeChoice));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  assert.deepEqual(await pressed(), ['system']);
  const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.notEqual(await background(), light);
  await page.locator('[data-forward-field="name"]').fill('unsaved name');
  await page.locator('[data-theme-choice="light"]').click();
  assert.equal(await theme(), 'light');
  assert.equal(await background(), light);
  assert.deepEqual(await pressed(), ['light']);
  const midSwitch = await page.evaluate(() => {
    const colors = () => [...document.querySelectorAll('button, input, select')].map(element => getComputedStyle(element).backgroundColor);
    document.querySelector('[data-theme-choice="dark"]').click();
    const first = colors(), running = document.getAnimations().filter(animation => animation.transitionProperty).length;
    document.querySelector('[data-theme-choice="light"]').click();
    return { controls: first.length, running };
  });
  assert.ok(midSwitch.controls > 0);
  assert.equal(midSwitch.running, 0);
  assert.equal(await page.locator('[data-forward-field="name"]').inputValue(), 'unsaved name');
  assert.equal(await page.locator('#save-state').innerText(), 'Unsaved changes');
  assert.equal(saved.length, 0);
  await page.reload();
  await page.locator('#workspace').waitFor({ state: 'visible' });
  assert.equal(await theme(), 'light');
  assert.deepEqual(await pressed(), ['light']);
  await page.locator('[data-theme-choice="system"]').click();
  assert.equal(await theme(), 'dark');
  assert.equal(await page.locator('[data-theme-choice="dark"]').getAttribute('aria-label'), 'Dark mode');
  await page.locator('[data-lang="zh"]').click();
  assert.equal(await page.locator('[data-theme-choice="dark"]').getAttribute('aria-label'), '夜间模式');
});

for (const theme of ['light', 'dark']) test(`every page fits desktop and phone widths in ${theme} mode`, async t => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
    const { page } = await open(t, { viewport });
    await page.locator('[data-lang="zh"]').click();
    await page.locator(`[data-theme-choice="${theme}"]`).click();
    for (const tab of await page.locator('.tab:visible').all()) {
      await tab.click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 0, `${await tab.getAttribute('data-panel')} at ${viewport.width}px overflows by ${overflow}`);
    }
  }
});
