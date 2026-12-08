const test = require('node:test');
const assert = require('node:assert/strict');
const { validatePort, isProjectUi, replaceOldInstances } = require('../config-ui-lifecycle');
const root = '/project/My Bridge';
const ui = { cwd: root, executable: '/runtime/bin/node', command: '/runtime/bin/node scripts/config-ui.js' };

test('configuration UI validates port range', () => {
  assert.equal(validatePort('4578'), 4578);
  for (const value of [0, 65536, '4578oops', 1.5, undefined]) assert.throws(() => validatePort(value), /port/i);
});

test('identifies only the exact UI script in this project, including Node symlink invocation', () => {
  assert.equal(isProjectUi(ui, root), true);
  assert.equal(isProjectUi({ ...ui, command: '/usr/local/bin/node scripts/config-ui.js' }, root), true);
  assert.equal(isProjectUi({ ...ui, command: `node "${root}/scripts/config-ui.js"` }, root), true);
  assert.equal(isProjectUi({ ...ui, command: '"/my runtime/node" scripts/config-ui.js' }, root), true);
  assert.equal(isProjectUi({ ...ui, cwd: '/another/project' }, root), false);
  assert.equal(isProjectUi({ ...ui, command: 'node bridge.js scripts/config-ui.js' }, root), false);
  assert.equal(isProjectUi({ ...ui, command: 'node scripts/config-ui.js.extra' }, root), false);
  assert.equal(isProjectUi({ ...ui, executable: '/bin/bash' }, root), false);
  assert.equal(isProjectUi(null, root), false);
});

test('replaces duplicate port listeners and recorded instance on an old port', async () => {
  const stopped = [];
  const result = await replaceOldInstances({ root, port: 4578, previousPid: 102,
    list: async () => [101, 101], inspect: async () => ui, stop: async pid => stopped.push(pid) });
  assert.deepEqual(stopped, [101, 102]);
  assert.deepEqual(result, stopped);
});

test('never kills any process if the port also has an unrelated owner', async () => {
  const stopped = [];
  await assert.rejects(replaceOldInstances({ root, port: 4578, previousPid: 103,
    list: async () => [101, 102], inspect: async pid => pid === 102 ? { ...ui, command: 'node other.js' } : ui,
    stop: async pid => stopped.push(pid) }), /used by another program/);
  assert.deepEqual(stopped, []);
});

test('ignores stale registry PIDs and disappeared processes', async () => {
  const stopped = [];
  const result = await replaceOldInstances({ root, port: 4578, previousPid: 102,
    list: async () => [101], inspect: async pid => pid === 101 ? null : { ...ui, cwd: '/unrelated' },
    stop: async pid => stopped.push(pid) });
  assert.deepEqual(result, []);
  assert.deepEqual(stopped, []);
});

test('does not stop processes when identity verification fails', async () => {
  const stopped = [];
  await assert.rejects(replaceOldInstances({ root, port: 4578, list: async () => [101],
    inspect: async () => { throw new Error('Permission denied'); }, stop: async pid => stopped.push(pid) }), /Permission denied/);
  assert.deepEqual(stopped, []);
});
