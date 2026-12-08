const test = require('node:test');
const assert = require('node:assert/strict');
const { BUILTIN_SYSTEM_PROMPT, promptSource, validatePromptRoutes, createPromptRouter } = require('../prompt-routing');

const group = { sender: 'User@Example.test', chat_guid: 'iMessage;+;GroupA', is_group_chat: true };
test('default precedence remains file, routing text, Bridge default, built-in', () => {
  const options = { defaultPrompt: 'app default', readFile: file => `file:${file}` };
  assert.equal(createPromptRouter({ default_prompt_file: 'default.txt', default_system_prompt: 'inline' }, options).select(group).prompt, 'file:default.txt');
  assert.equal(createPromptRouter({ default_system_prompt: 'inline' }, options).select(group).prompt, 'inline');
  assert.equal(createPromptRouter({}, options).select(group).prompt, 'app default');
  assert.equal(createPromptRouter().select(group).prompt, BUILTIN_SYSTEM_PROMPT);
});
test('sender, group and message type use AND matching; comparisons ignore case', () => {
  const config = { routes: [{ name: 'specific', senders: ['user@example.test'], chat_guids: ['imessage;+;groupa'], is_group_chat: true, system_prompt: 'specific prompt' }] };
  const router = createPromptRouter(config);
  assert.equal(router.select(group).name, 'specific');
  assert.equal(router.select({ ...group, sender: 'someone else' }).name, 'default');
  assert.equal(router.select({ ...group, chat_guid: 'other' }).name, 'default');
  assert.equal(router.select({ ...group, is_group_chat: false }).name, 'default');
});
test('first enabled matching rule replaces the default without concatenation', () => {
  const routes = [
    { name: 'disabled', enabled: false, is_group_chat: true, system_prompt: 'disabled' },
    { name: 'first', is_group_chat: true, system_prompt: 'first' },
    { name: 'second', is_group_chat: true, system_prompt: 'second' }
  ];
  const selected = createPromptRouter({ default_system_prompt: 'default', routes }).select(group);
  assert.deepEqual(selected, { name: 'first', index: 1, prompt: 'first', source: { type: 'text', value: 'first' } });
});
test('legacy rule body wins over file; empty body uses file', () => {
  assert.deepEqual(promptSource({ system_prompt: ' inline ', prompt_file: 'file.txt' }), { type: 'text', value: 'inline' });
  const router = createPromptRouter({ routes: [{ is_group_chat: true, system_prompt: ' ', prompt_file: 'file.txt' }] }, { readFile: () => ' file body ' });
  assert.equal(router.select(group).prompt, 'file body');
});
test('broken file preserves legacy complete-load fallback and reports warning', () => {
  const warnings = [];
  const router = createPromptRouter({ default_system_prompt: 'custom', routes: [{ is_group_chat: true, prompt_file: 'missing.txt' }] }, { defaultPrompt: 'base', readFile() { throw new Error('missing file'); }, warn: value => warnings.push(value) });
  assert.equal(router.select(group).prompt, 'base');
  assert.equal(router.routes.length, 0);
  assert.match(warnings.join(''), /missing file/);
});
test('validation rejects malformed, unconditional and empty active rules, but allows disabled drafts', () => {
  for (const value of [null, [], {}, { routes: [null] }, { routes: [{ senders: 'user', system_prompt: 'x' }] }, { routes: [{ is_group_chat: 'false', system_prompt: 'x' }] }, { routes: [{ system_prompt: 'x' }] }, { routes: [{ is_group_chat: true }] }]) assert.throws(() => validatePromptRoutes(value));
  assert.doesNotThrow(() => validatePromptRoutes({ routes: [{ enabled: false }] }));
  assert.doesNotThrow(() => validatePromptRoutes({ routes: [{ senders: ['user'], prompt_file: 'file.txt', unknown_setting: 'retained' }] }));
});
