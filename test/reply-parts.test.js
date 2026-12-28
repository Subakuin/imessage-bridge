const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const { CODE_ONLY_NOTICE, splitCodeBlocks, buildReplyMessages, createSentTextTracker } = require('../reply-parts');

const code = 'def f(rows):\n    for r in rows:\n\tif r:\n\n            print("`x`")';

test('code keeps spaces, tabs, blank lines and leading indentation without its fences', () => {
  assert.deepEqual(splitCodeBlocks(`说明\n\n\`\`\`python\n${code}\n\`\`\`\n`), [{ type: 'text', text: '说明' }, { type: 'code', text: code }]);
  assert.deepEqual(splitCodeBlocks('```\n    indented\n        more\n```'), [{ type: 'code', text: '    indented\n        more' }]);
  assert.deepEqual(splitCodeBlocks('- 步骤\n  ```sh\n  if a; then\n    b\n  fi\n  ```')[1].text, 'if a; then\n  b\nfi');
});

test('unclosed, longer, tilde and empty fences are handled', () => {
  assert.deepEqual(splitCodeBlocks('a\n```js\nx();'), [{ type: 'text', text: 'a' }, { type: 'code', text: 'x();' }]);
  assert.deepEqual(splitCodeBlocks('````md\n```\nx\n```\n````'), [{ type: 'code', text: '```\nx\n```' }]);
  assert.deepEqual(splitCodeBlocks('~~~\nx\n~~~\r\ny'), [{ type: 'code', text: 'x' }, { type: 'text', text: 'y' }]);
  assert.deepEqual(splitCodeBlocks('```\n\n```'), []);
});

test('only text carries the prefix and a prefixed message always comes first', () => {
  const options = { prefix: '[AI]', splitCode: true };
  assert.deepEqual(buildReplyMessages('改这里\n```\nx\n```\n再运行', options).map(m => m.text), ['[AI]\n改这里', 'x', '[AI]\n再运行']);
  assert.deepEqual(buildReplyMessages('```\nx\n```', options).map(m => m.text), [`[AI]\n${CODE_ONLY_NOTICE}`, 'x']);
  assert.deepEqual(buildReplyMessages('用 `x` 即可', options).map(m => m.text), ['[AI]\n用 `x` 即可']);
  assert.deepEqual(buildReplyMessages('a\n```\nx\n```', { prefix: '[AI]' }).map(m => m.text), ['[AI]\na\n```\nx\n```']);
});

test('sent text matches across service prefixes and expires', () => {
  let time = 0;
  const tracker = createSentTextTracker({ windowMs: 100, now: () => time });
  tracker.remember('iMessage;-;a@example.com', 'x\n    y');
  assert.equal(tracker.has('any;-;A@example.com', 'x\n    y '), true);
  assert.equal(tracker.has('any;-;b@example.com', 'x\n    y'), false);
  assert.equal(tracker.has('any;-;a@example.com', 'x z'), false);
  time = 100;
  assert.equal(tracker.has('any;-;a@example.com', 'x\n    y'), false);
});

function bridge({ split = true, plain = false, answer }) {
  const filename = path.join(__dirname, '../bridge.js');
  const realRequire = createRequire(filename);
  const sent = [];
  const modelCalls = [];
  const client = new (class extends EventEmitter {
    // The echo arrives before the send resolves, with no usable ID.
    async sendMessage(target, text) {
      sent.push(text);
      await context.enqueue({ guid: `echo-${sent.length}`, text, chat_guid: target.chat_guid, sender: 'me', is_from_me: true });
      return {};
    }
  })();
  const context = vm.createContext({
    __dirname: path.dirname(filename), console: { log() {}, warn() {}, error() {} },
    process: { env: { AI_PROVIDER: 'hermes' }, argv: ['node', filename, '--check-config'], on() {}, exit() {} },
    setTimeout, clearTimeout, AbortController, TextDecoder, URL, Buffer,
    require(name) {
      if (name === 'fs') return { existsSync: () => false, readFileSync: fs.readFileSync, writeFileSync() {}, renameSync() {} };
      if (name === 'dotenv') return { config: () => ({}) };
      if (name === './config-loader') return { loadRuntimeConfig: () => ({
        app: { messages: { auto_reply: true, enable_direct_messages: true, allowed_direct_users: ['a@example.com'], reply_prefix: '[AI]', plain_text: plain, split_code_blocks: split } },
        provider: { type: 'openai-compatible', base_url: 'http://model.invalid/v1', model: 'm', api_key: 'fixture', hermes_session_continuity: false },
        configRoot: '/fixture', appPath: '/fixture/app.json', providerPath: '/fixture/hermes.json'
      }) };
      if (name === './imsg-rpc') return { ImsgRpcClient: function () { return client; } };
      if (name === './debug-store') return { DebugStore: class { record() {} close() {} } };
      return realRequire(name);
    },
    async fetch(_url, options) {
      modelCalls.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
    }
  });
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  context.enqueue = payload => { context.payload = payload; return vm.runInContext('enqueueMessage(payload)', context); };
  return {
    sent, modelCalls,
    async handle() {
      context.incoming = { chat_guid: 'any;-;a@example.com', sender: 'a@example.com', text: 'q', is_group_chat: false };
      await vm.runInContext('handleNewMessage(incoming)', context);
      return vm.runInContext('[...conversationStates.values()].reduce((n, s) => n + s.pending.length, 0)', context);
    }
  };
}

test('Bridge sends explanation then bare code, and its own echoes are ignored', async () => {
  const b = bridge({ answer: `原因\n\`\`\`python\n${code}\n\`\`\`` });
  assert.equal(await b.handle(), 0);
  assert.deepEqual(b.sent, ['[AI]\n原因', code]);
  assert.equal(b.modelCalls.length, 1);
});

test('plain-text cleanup leaves separated code alone, and the switch off keeps one message', async () => {
  const cleaned = bridge({ plain: true, answer: `**原因**\n\`\`\`\n${code}\n\`\`\`` });
  await cleaned.handle();
  assert.deepEqual(cleaned.sent, ['[AI]\n原因', code]);
  const single = bridge({ split: false, answer: '原因\n```\nx\n```' });
  await single.handle();
  assert.deepEqual(single.sent, ['[AI]\n原因\n```\nx\n```']);
});
