const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const filename = path.join(__dirname, '../bridge.js');
const realRequire = createRequire(filename);
const message = { chat_guid: 'iMessage;+;TestGroup', sender: 'fixture', is_group_chat: true, text: '你好' };
const conversationKey = 'imessage:chat:imessage;+;testgroup';

function harness({ enabled = false, stored = {}, failing = [], promptConfig, promptFiles = {}, appPrompt = '' } = {}) {
  const requests = [];
  const app = { model: { routing: { enabled }, system_prompt: appPrompt }, messages: { group_scope: 'selected', target_chat_guids: [message.chat_guid] } };
  const provider = name => ({ type: 'openai-compatible', base_url: `http://${name}.invalid/v1`, model: name, api_key: 'fixture', hermes_session_continuity: true });
  const memoryFs = {
    existsSync: file => String(file).endsWith('conversations.json') || (promptConfig !== undefined && String(file).endsWith('prompt-routes.json')),
    readFileSync: file => String(file).endsWith('conversations.json') ? JSON.stringify(stored) : String(file).endsWith('prompt-routes.json') ? JSON.stringify(promptConfig) : promptFiles[path.basename(file)],
    writeFileSync() {}, renameSync() {}
  };
  const context = vm.createContext({
    __dirname: path.join(__dirname, '..'), console: { log() {}, warn() {}, error() {} },
    process: { env: { AI_PROVIDER: 'hermes' }, argv: ['node', filename, '--check-config'], on() {}, exit: code => { throw new Error(`Unexpected exit ${code}`); } },
    setTimeout, clearTimeout, AbortController, TextDecoder, URL, Buffer,
    require(name) {
      if (name === 'fs') return memoryFs;
      if (name === 'dotenv') return { config: () => ({}) };
      if (name === './config-loader') return {
        loadRuntimeConfig: () => ({ app, provider: provider('hermes'), configRoot: '/fixture/config', appPath: '/fixture/app.json', providerPath: '/fixture/hermes.json' }),
        loadProviderConfig: name => ({ profileName: name, provider: provider(name) })
      };
      if (name === './imsg-rpc') return { ImsgRpcClient: class extends EventEmitter {} };
      if (name === './debug-store') return { DebugStore: class { close() {} } };
      return realRequire(name);
    },
    async fetch(url, options) {
      const body = JSON.parse(options.body);
      requests.push({ url, headers: options.headers, body });
      if (failing.some(name => url.includes(`//${name}.`))) return new Response('{"error":"fixture unavailable"}', { status: 503 });
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'fixture answer' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, {
        headers: { 'Content-Type': 'text/event-stream', 'X-Hermes-Session-Id': `session-${requests.length}` }
      });
    }
  });
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  return {
    requests, context,
    invoke(text, options = {}) { context.fixtureMessage = { ...message, text }; context.fixtureOptions = options; return vm.runInContext('callConfiguredModel(fixtureMessage, fixtureOptions)', context); },
    evaluate(source) { return vm.runInContext(source, context); }
  };
}

test('Bridge prompt routing uses the same first-match, disabled-rule and file precedence as web preview', async () => {
  const h = harness({ appPrompt: 'app default', promptFiles: { 'default.txt': 'file default', 'specific.txt': 'file specific' }, promptConfig: {
    default_prompt_file: 'prompts/default.txt', default_system_prompt: 'shadowed default', routes: [
      { enabled: false, is_group_chat: true, system_prompt: 'disabled' },
      { name: 'specific', senders: ['FIXTURE'], chat_guids: [message.chat_guid.toLowerCase()], prompt_file: 'prompts/specific.txt' },
      { name: 'general', is_group_chat: true, system_prompt: 'general' }
    ]
  } });
  assert.equal(h.evaluate(`selectSystemPrompt(${JSON.stringify(message)}).prompt`), 'file specific');
  assert.equal(h.evaluate('selectSystemPrompt({sender:"fixture", chat_guid:"other", is_group_chat:true}).prompt'), 'general');
  assert.equal(h.evaluate('selectSystemPrompt({sender:"other", is_group_chat:false}).prompt'), 'file default');
  await h.invoke('你好');
  assert.match(h.requests[0].body.messages[0].content, /file specific/);
  assert.doesNotMatch(h.requests[0].body.messages[0].content, /shadowed default|app default|disabled/);
});

test('merged bridge keeps selected-group filtering and legacy Hermes sessions with routing disabled', async () => {
  const entry = { hermes_session_key: 'legacy-key', hermes_session_id: 'legacy-session' };
  const h = harness({ stored: { [conversationKey]: entry } });
  await h.invoke('你好');
  assert.equal(h.requests[0].headers['X-Hermes-Session-Key'], 'legacy-key');
  assert.equal(h.requests[0].headers['X-Hermes-Session-Id'], 'legacy-session');
  assert.equal(h.evaluate('isMessageInScope({is_group_chat:true,chat_guid:"other"})'), false);
  assert.equal(h.evaluate(`isMessageInScope(${JSON.stringify(message)})`), true);
});

test('routing-disabled new conversations retain the original stable session-key algorithm', async () => {
  const h = harness();
  await h.invoke('你好');
  const expected = `imsg_${crypto.createHash('sha256').update(conversationKey).digest('hex').slice(0, 48)}`;
  assert.equal(h.requests[0].headers['X-Hermes-Session-Key'], expected);
});

test('routing switches workers, strips prefixes and follows fallback order without external requests', async () => {
  const h = harness({ enabled: true, failing: ['hermes-ollama', 'hermes-nvidia'] });
  const result = await h.invoke('/local 你好');
  assert.deepEqual(h.requests.map(request => new URL(request.url).hostname), ['hermes-ollama.invalid', 'hermes-nvidia.invalid', 'hermes.invalid']);
  assert.equal(result.route, 'openai');
  assert.equal(result.fallbackUsed, true);
  assert.equal(h.requests.some(request => JSON.stringify(request.body.messages).includes('/local')), false);
});

test('returning to a worker starts a fresh session seeded with shared conversation history', async () => {
  const h = harness({ enabled: true });
  await h.invoke('/local first');
  const firstKey = h.requests[0].headers['X-Hermes-Session-Key'];
  h.evaluate('recordConversationTurn(fixtureMessage, "first answer")');
  await h.invoke('/nvidia second');
  h.evaluate('recordConversationTurn(fixtureMessage, "second answer")');
  await h.invoke('/local third');
  assert.notEqual(h.requests[2].headers['X-Hermes-Session-Key'], firstKey);
  assert.equal(h.requests[2].headers['X-Hermes-Session-Id'], undefined);
  assert.match(JSON.stringify(h.requests[2].body.messages), /second answer/);
  await h.invoke('/local fourth');
  assert.equal(h.requests[3].headers['X-Hermes-Session-Id'], 'session-3');
});

test('already interrupted requests never fall through to another model', async () => {
  const h = harness({ enabled: true });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(h.invoke('你好', { abortSignal: controller.signal }), error => error.interrupted === true);
  assert.equal(h.requests.length, 0);
});

test('accepted interrupted sessions are preserved for the next request to the same worker', async () => {
  const h = harness({ enabled: true });
  const normalFetch = h.context.fetch;
  const controller = new AbortController();
  h.context.fetch = async () => new Response(new ReadableStream({
    pull(stream) { controller.abort(); stream.error(new DOMException('Aborted', 'AbortError')); }
  }), { headers: { 'X-Hermes-Session-Id': 'accepted-session' } });
  await assert.rejects(h.invoke('/local first', { abortSignal: controller.signal }), error => error.interrupted === true);
  h.context.fetch = normalFetch;
  await h.invoke('/local merged');
  assert.equal(h.requests[0].headers['X-Hermes-Session-Id'], 'accepted-session');
});
