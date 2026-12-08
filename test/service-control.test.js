const test = require('node:test');
const assert = require('node:assert/strict');
const { createServiceController, parseServiceStatus } = require('../service-control');

function output(pid, root = '/project/Bridge', state = 'running') {
  return `service = {\n state = ${state}\n program = /node\n arguments = {\n /node\n ${root}/bridge.js\n }\n working directory = ${root}\n ${pid ? `pid = ${pid}` : ''}\n last exit code = 1\n}`;
}

function controller(statuses, options = {}) {
  const calls = [];
  let clock = 0;
  let index = 0;
  const instance = createServiceController({
    root: '/project/Bridge', exists: () => true,
    now: () => clock, wait: async ms => { clock += ms; },
    timeoutMs: 1500, stableMs: 600,
    run: async args => {
      calls.push(args);
      if (args[0] !== 'print') return { status: 0, stdout: '', stderr: '' };
      const value = statuses[Math.min(index++, statuses.length - 1)];
      return typeof value === 'string' ? { status: 0, stdout: value, stderr: '' } : value;
    },
    ...options
  });
  return { instance, calls };
}

test('parses real launchctl fields including paths with spaces', () => {
  const status = parseServiceStatus(output(12, '/project/My Bridge'));
  assert.equal(status.pid, 12);
  assert.equal(status.script, '/project/My Bridge/bridge.js');
  assert.equal(status.workingDirectory, '/project/My Bridge');
});

test('restart waits for a different stable PID and coalesces duplicate requests', async () => {
  const { instance, calls } = controller([output(10), output(10), output(20), output(20), output(20)]);
  const first = instance.restart();
  assert.equal(instance.restart(), first);
  const result = await first;
  assert.equal(result.previousPid, 10);
  assert.equal(result.pid, 20);
  assert.equal(calls.filter(args => args[0] === 'kickstart').length, 1);
  assert.equal(calls.some(args => args[0] === 'bootout'), false);
});

test('unchanged PID is a restart failure even when launchctl returns success', async () => {
  const { instance } = controller([output(10)]);
  await assert.rejects(instance.restart(), /PID is still 10/);
});

test('crash loop with changing PIDs never reports success', async () => {
  const { instance } = controller([output(10), output(20), output(21), output(22), output(23), output(null, undefined, 'waiting')]);
  await assert.rejects(instance.restart(), /Restart not confirmed/);
});

test('refuses to restart a different checkout', async () => {
  const { instance, calls } = controller([output(10, '/another/Bridge')]);
  await assert.rejects(instance.restart(), /another folder/);
  assert.equal(calls.every(args => args[0] === 'print'), true);
});

test('unloaded installed job uses bootstrap and verifies its new PID', async () => {
  const missing = { status: 113, stdout: '', stderr: 'Could not find service' };
  const { instance, calls } = controller([missing, output(30), output(30), output(30)]);
  assert.equal((await instance.restart()).pid, 30);
  assert.equal(calls.filter(args => args[0] === 'bootstrap').length, 1);
});

const missingService = { status: 113, stdout: '', stderr: 'Could not find service' };

test('stop unloads KeepAlive, waits for process exit and coalesces duplicate clicks', async () => {
  let probes = 0;
  const { instance, calls } = controller([output(10), output(10), missingService], { isAlive: () => probes++ === 0 });
  const first = instance.stop();
  assert.equal(instance.stop(), first);
  const result = await first;
  assert.equal(result.stopped, true);
  assert.equal(result.previousPid, 10);
  assert.equal(result.status.loaded, false);
  assert.equal(calls.filter(args => args[0] === 'bootout').length, 1);
  assert.equal(calls.some(args => args[0] === 'kickstart'), false);
});

test('stop is idempotent when the service is already unloaded', async () => {
  const { instance, calls } = controller([missingService]);
  const result = await instance.stop();
  assert.equal(result.stopped, true);
  assert.equal(result.alreadyStopped, true);
  assert.equal(calls.every(args => args[0] === 'print'), true);
});

test('stop never unloads a service owned by another checkout', async () => {
  const { instance, calls } = controller([output(10, '/another/Bridge')]);
  await assert.rejects(instance.stop(), /Did not stop a service from another folder/);
  assert.equal(calls.every(args => args[0] === 'print'), true);
});

test('stop refuses success if launchd keeps the job loaded', async () => {
  const { instance } = controller([output(10), output(null, '/project/Bridge', 'waiting')], { isAlive: () => false });
  await assert.rejects(instance.stop(), /Stop not confirmed/);
});

test('stop refuses success while the previous PID is still alive', async () => {
  const { instance } = controller([output(10), missingService], { isAlive: () => true });
  await assert.rejects(instance.stop(), /process 10 hasn’t confirmed/);
});

test('stop and restart cannot race one another', async () => {
  const { instance } = controller([output(10), missingService], { isAlive: () => false });
  const stop = instance.stop();
  await assert.rejects(instance.restart(), /Another service operation/);
  await stop;
});
