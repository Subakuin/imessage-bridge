const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../config-ui/prompt-library-core");

let counter = 0;
const newId = () => `p_test_${++counter}`;

test("creates a prompt with trimmed name and text, and rejects blanks", () => {
  const { prompts, prompt } = lib.upsertPrompt({ prompts: [] }, { name: '  Concise  ', text: '  Answer briefly.\nSay so when unsure.  ' }, { newId, now: '2026-11-10T00:00:00.000Z' });
  assert.equal(prompts.length, 1);
  assert.equal(prompt.name, 'Concise');
  assert.equal(prompt.text, 'Answer briefly.\nSay so when unsure.');
  assert.equal(prompt.id, 'p_test_1');
  assert.throws(() => lib.upsertPrompt({ prompts: [] }, { name: '', text: 'x' }, { newId }), /Give this prompt a name/);
  assert.throws(() => lib.upsertPrompt({ prompts: [] }, { name: 'x', text: '   ' }, { newId }), /Write the prompt text first/);
  assert.throws(() => lib.upsertPrompt({ prompts: [] }, { name: 'a'.repeat(lib.NAME_MAX + 1), text: 'x' }, { newId }), /up to 60 characters/);
});

test("names are unique regardless of case, but editing keeps the id", () => {
  const first = lib.upsertPrompt({ prompts: [] }, { name: 'Tone', text: 'Warm.' }, { newId });
  assert.throws(() => lib.upsertPrompt(first, { name: 'tone', text: 'Other.' }, { newId }), /already exists/);
  const edited = lib.upsertPrompt(first, { name: 'Tone', text: 'Formal.' }, { id: first.prompt.id, newId });
  assert.equal(edited.prompts.length, 1);
  assert.equal(edited.prompt.id, first.prompt.id);
  assert.equal(edited.prompt.text, 'Formal.');
  assert.throws(() => lib.upsertPrompt(first, { name: 'X', text: 'Y' }, { id: 'missing', newId }), /no longer exists/);
});

test("removing a prompt only changes the library", () => {
  const library = { prompts: [{ id: 'a', name: 'A', text: 'a' }, { id: 'b', name: 'B', text: 'b' }] };
  assert.deepEqual(lib.removePrompt(library, 'a').prompts.map(p => p.id), ['b']);
  assert.throws(() => lib.removePrompt(library, 'zzz'), /no longer exists/);
});

test("validateLibrary rejects malformed files", () => {
  assert.throws(() => lib.validateLibrary([]), /prompts list/);
  assert.throws(() => lib.validateLibrary({ prompts: [{ name: 'A', text: 'a' }] }), /needs an id/);
  assert.throws(() => lib.validateLibrary({ prompts: [{ id: 'a', name: '', text: 'a' }] }), /name/);
  assert.equal(lib.validateLibrary({ prompts: [{ id: 'a', name: 'A', text: 'a' }] }).prompts.length, 1);
});

test("applying to a group adds a group rule and to a sender adds a direct-message rule", () => {
  const prompt = { id: 'p1', name: 'Concise', text: 'Answer briefly.' };
  const result = lib.applyPrompt({ routes: [] }, prompt, [
    { type: 'group', guid: 'any;+;G1', label: 'Project X' },
    { type: 'sender', value: '+8613800000000', label: '+8613800000000' }
  ]);
  assert.equal(result.added, 2);
  assert.equal(result.updated, 0);
  assert.deepEqual(result.config.routes[0], {
    name: 'Concise · Project X', enabled: true, senders: [], chat_guids: ['any;+;G1'], is_group_chat: true,
    system_prompt: 'Answer briefly.', prompt_library_id: 'p1'
  });
  assert.deepEqual(result.config.routes[1].senders, ['+8613800000000']);
  assert.equal(result.config.routes[1].is_group_chat, false);
});

test("applying again updates the matching rule in place and clears its old prompt file", () => {
  const config = { routes: [
    { name: 'Old', enabled: false, senders: [], chat_guids: ['any;+;G1'], is_group_chat: true, prompt_file: 'prompts/coding.txt' },
    { name: 'Other', senders: ['a@x.com'], is_group_chat: false, system_prompt: 'keep' }
  ] };
  const result = lib.applyPrompt(config, { id: 'p2', name: 'Formal', text: 'Be formal.' }, [{ type: 'group', guid: 'any;+;g1' }]);
  assert.equal(result.updated, 1);
  assert.equal(result.added, 0);
  assert.equal(result.config.routes.length, 2);
  const route = result.config.routes[0];
  assert.equal(route.name, 'Old');
  assert.equal(route.enabled, true);
  assert.equal(route.system_prompt, 'Be formal.');
  assert.equal(route.prompt_file, undefined);
  assert.equal(route.prompt_library_id, 'p2');
  assert.equal(result.config.routes[1].system_prompt, 'keep');
});

test("applying does not mutate the original config", () => {
  const config = { routes: [] };
  lib.applyPrompt(config, { id: 'p3', name: 'N', text: 't' }, [{ type: 'sender', value: 'x@y.z' }]);
  assert.deepEqual(config, { routes: [] });
});

test("applying rejects missing prompts and empty targets", () => {
  assert.throws(() => lib.applyPrompt({ routes: [] }, null, [{ type: 'sender', value: 'x' }]), /Choose a saved prompt/);
  assert.throws(() => lib.applyPrompt({ routes: [] }, { id: 'p', name: 'n', text: 't' }, []), /at least one/);
  assert.throws(() => lib.applyPrompt({ routes: [] }, { id: 'p', name: 'n', text: 't' }, [{ type: 'group', guid: '  ' }]), /at least one/);
});
