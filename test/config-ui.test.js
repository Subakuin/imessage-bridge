const test = require("node:test");
const assert = require("node:assert/strict");
const {
  maskSecrets,
  parseChatsOutput,
  preserveSecrets,
  secretSentinel,
  validateConfig, validateRoutingProviders, assertProviderEndpointLocked
  ,parseAppleScriptChats, readUiPromptFile
} = require("../scripts/config-ui");

test("masks and preserves nested secrets", () => {
  const original = { api_key: "secret", nested: { access_token: "token", model: "x" } };
  const masked = maskSecrets(original);
  assert.equal(masked.api_key, secretSentinel);
  assert.equal(masked.nested.access_token, secretSentinel);
  assert.deepEqual(preserveSecrets(masked, original), original);
});

test("token limits remain visible while credentials are masked", () => {
  assert.deepEqual(maskSecrets({ max_tokens: 4096, api_key: "private", access_token: "private" }), {
    max_tokens: 4096, api_key: secretSentinel, access_token: secretSentinel
  });
});

test("AppleScript tab records preserve exact IDs and group names", () => {
  const chats = parseAppleScriptChats('iMessage;+;ChatID\t制造 群\t5\n');
  assert.equal(chats[0].guid, 'iMessage;+;ChatID');
  assert.equal(chats[0].name, '制造 群');
  assert.equal(chats[0].participant_count, 5);
  assert.deepEqual(parseAppleScriptChats(''), []);
});

test("parses imsg NDJSON and preserves GUID casing", () => {
  const chats = parseChatsOutput([
    JSON.stringify({ id: 1, guid: "iMessage;+;ChatOne", display_name: "研发群", is_group: true, participants: ["a", "b"] }),
    JSON.stringify({ id: 2, guid: "any;-;user@example.com", identifier: "user@example.com", is_group: false })
  ].join("\n"));
  assert.equal(chats[0].guid, "iMessage;+;ChatOne");
  assert.equal(chats[0].name, "研发群");
  assert.equal(chats[1].is_group, false);
});

test("validates required provider fields", () => {
  assert.throws(() => validateConfig({ messages: {} }, { type: "openai-compatible" }), /model/);
  assert.doesNotThrow(() => validateConfig({ messages: {}, history: { max_turns: 6 } }, { type: "openai-compatible", model: "hermes-agent" }));
});

test('model routing rejects missing and incompatible profiles before writing configuration', () => {
  const app = { model: { routing: { enabled: true } } };
  assert.throws(() => validateRoutingProviders(app, { load() { throw new Error('missing'); } }), /doesn’t exist or can’t be read/);
  assert.throws(() => validateRoutingProviders(app, { load: () => ({ type: 'ollama' }) }), /openai-compatible/);
  assert.doesNotThrow(() => validateRoutingProviders(app, { load: () => ({ type: 'openai-compatible', model: 'fixture', api_key: 'fixture' }) }));
  assert.doesNotThrow(() => validateRoutingProviders({ model: {} }, { load() { throw new Error('must not load'); } }));
});

test('web provider saves cannot change, remove or add either endpoint field', () => {
  const original = { type: 'openai-compatible', base_url: 'http://intranet.invalid/v1', model: 'old' };
  assert.doesNotThrow(() => assertProviderEndpointLocked({ ...original, model: 'new', label: '新名称' }, original));
  assert.throws(() => assertProviderEndpointLocked({ ...original, base_url: 'http://other.invalid/v1' }, original), /API address is locked/);
  assert.throws(() => assertProviderEndpointLocked({ type: original.type, model: 'old' }, original), /API address is locked/);
  assert.throws(() => assertProviderEndpointLocked({ ...original, url: 'http://other.invalid' }, original), /API address is locked/);
  const ollama = { type: 'ollama', url: 'http://127.0.0.1:11434', model: 'fixture' };
  assert.throws(() => assertProviderEndpointLocked({ ...ollama, url: 'http://other.invalid' }, ollama), /API address is locked/);
  assert.doesNotThrow(() => assertProviderEndpointLocked({ type: 'qianfan', app_id: 'new' }, { type: 'qianfan' }));
});

test('web prompt preview only reads project text files, rejecting secrets, traversal and symlinks outside', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-prompt-path-'));
  try {
    fs.mkdirSync(path.join(directory, 'project'));
    fs.writeFileSync(path.join(directory, 'project/inside.txt'), 'inside');
    fs.writeFileSync(path.join(directory, 'outside.txt'), 'outside');
    fs.writeFileSync(path.join(directory, 'project/.env'), 'private');
    fs.symlinkSync(path.join(directory, 'outside.txt'), path.join(directory, 'project/link.txt'));
    assert.equal(readUiPromptFile('inside.txt', path.join(directory, 'project')), 'inside');
    for (const value of ['../outside.txt', 'link.txt', '.env']) assert.throws(() => readUiPromptFile(value, path.join(directory, 'project')), /inside the project folder/);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
