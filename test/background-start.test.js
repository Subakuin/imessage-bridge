const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { startUiBackground, validUiRecord, startBridgeBackground } = require('../background-start');
const { scheduleTerminalClose } = require('../scripts/schedule-terminal-close');
const root = '/project/My Bridge';
const record = { root, pid: 12345, port: 4578, url: 'http://127.0.0.1:4578/?token=fixture' };
function uiHarness() {
  const child = new EventEmitter();
  const events = [];
  child.pid = record.pid;
  child.unref = () => events.push('unref');
  child.kill = signal => events.push(signal);
  let time = 0;
  return { child, events, options: { root, env: {}, launch: () => child, readRecord: () => record, probe: async () => true, openBrowser: async () => events.push('browser'), now: () => time, pause: async () => { time += 200; }, timeoutMs: 1000 } };
}

test('background UI only accepts the new child identity on the expected local port', () => {
  assert.equal(validUiRecord(record, { root, pid: 12345, port: 4578 }), true);
  for (const override of [{ pid: 999 }, { root: '/other' }, { port: 999 }, { url: 'http://remote.invalid:4578/?token=fixture' }, { url: 'http://127.0.0.1:4578/' }]) assert.equal(validUiRecord({ ...record, ...override }, { root, pid: 12345, port: 4578 }), false);
});
test('background UI waits for readiness and only then opens the browser', async () => {
  const h = uiHarness();
  let probes = 0;
  h.options.probe = async () => ++probes === 3;
  const result = await startUiBackground(h.options);
  assert.equal(result.pid, 12345);
  assert.equal(probes, 3);
  assert.deepEqual(h.events, ['unref', 'browser']);
});
test('stale UI record cannot be mistaken for a successful launch; timeout stops only the new child', async () => {
  const h = uiHarness();
  h.options.readRecord = () => ({ ...record, pid: 42 });
  h.options.probe = async () => { throw new Error('must not probe stale record'); };
  await assert.rejects(startUiBackground(h.options), /就绪超时/);
  assert.deepEqual(h.events, ['unref', 'SIGTERM']);
});
test('UI startup exit is reported and never auto-opens the browser', async () => {
  const h = uiHarness();
  h.options.readRecord = () => { h.child.emit('exit', 1); return null; };
  await assert.rejects(startUiBackground(h.options), /启动进程退出/);
  assert.deepEqual(h.events, ['unref']);
});
test('browser opening failure does not turn a ready background UI into a failed service', async () => {
  const h = uiHarness();
  h.options.openBrowser = async () => { throw new Error('browser unavailable'); };
  const result = await startUiBackground(h.options);
  assert.match(result.browserWarning, /手动访问/);
  assert.deepEqual(h.events, ['unref']);
});
test('background UI can start without opening a browser', async () => {
  const h = uiHarness();
  h.options.env.BRIDGE_CONFIG_UI_OPEN = '0';
  await startUiBackground(h.options);
  assert.deepEqual(h.events, ['unref']);
});

test('already running Bridge is reused without restart or installation', async () => {
  const result = await startBridgeBackground({ root, controller: { status: async () => ({ loaded: true, installed: true, matchesProject: true, running: true, pid: 77 }) }, run() { throw new Error('must not run'); } });
  assert.equal(result.alreadyRunning, true);
});
test('background Bridge never replaces a loaded service belonging to another project', async () => {
  await assert.rejects(startBridgeBackground({ root, controller: { status: async () => ({ loaded: true, matchesProject: false, detail: 'other checkout' }) }, run() { throw new Error('must not run'); } }), /未启动或替换/);
});
test('background Bridge checks ownership of an unloaded installed plist before bootstrap', async () => {
  await assert.rejects(startBridgeBackground({ root, controller: { status: async () => ({ installed: true, loaded: false }) }, readInstalled: async () => ({ WorkingDirectory: '/other', ProgramArguments: ['node', '/other/bridge.js'] }) }), /属于其他目录/);
});
test('an installed stopped Bridge starts through the existing verified controller', async () => {
  let restarts = 0;
  const result = await startBridgeBackground({ root, controller: { status: async () => ({ installed: true, loaded: false }), restart: async () => { restarts++; return { pid: 88 }; } }, readInstalled: async () => ({ WorkingDirectory: root, ProgramArguments: ['node', `${root}/bridge.js`] }) });
  assert.equal(result.pid, 88);
  assert.equal(restarts, 1);
});
function bridgeHarness(crashLoop = false) {
  let time = 0, reads = 0, installations = 0;
  return { count: () => installations, options: { root,
    controller: { status: async () => ++reads === 1 ? { installed: false, loaded: false } : { installed: true, loaded: true, matchesProject: true, running: true, pid: crashLoop ? 100 + reads : 100 } },
    run: async (file, args) => { assert.equal(args[1], 'install'); installations++; },
    now: () => time, pause: async () => { time += 100; }, stableMs: 200, timeoutMs: 1000
  } };
}
test('first Bridge launch installs and confirms a stable PID before reporting success', async () => {
  const h = bridgeHarness();
  const result = await startBridgeBackground(h.options);
  assert.equal(h.count(), 1);
  assert.equal(result.pid, 100);
  assert.equal(result.installed, true);
});
test('a crash-looping Bridge never reports successful background startup', async () => {
  const h = bridgeHarness(true);
  await assert.rejects(startBridgeBackground(h.options), /未确认成功/);
});
test('terminal close scheduling is opt-out and restricted to validated Apple Terminal TTYs', () => {
  const events = [];
  const launch = (file, args, options) => {
    assert.equal(file, '/usr/bin/osascript'); assert.equal(args[1], '/dev/ttys003'); assert.equal(args[2], '12345');
    assert.deepEqual(options, { detached: true, stdio: 'ignore' });
    const child = new EventEmitter(); child.unref = () => events.push('unref'); return child;
  };
  const options = { tty: '/dev/ttys003', pid: 12345, env: { TERM_PROGRAM: 'Apple_Terminal' }, launch };
  assert.equal(scheduleTerminalClose(options), true);
  for (const change of [{ tty: '/dev/other' }, { pid: '123; evil' }, { pid: 1 }, { env: { TERM_PROGRAM: 'iTerm.app' } }, { env: { TERM_PROGRAM: 'Apple_Terminal', BRIDGE_KEEP_TERMINAL: '1' } }]) assert.equal(scheduleTerminalClose({ ...options, ...change }), false);
  assert.deepEqual(events, ['unref']);
});

test('real detached UI survives its launcher exit and uses private log permissions', { timeout: 15000 }, async context => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), net = require('node:net');
  const execute = require('node:util').promisify(require('node:child_process').execFile);
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-background-test-')));
  let pid;
  context.after(() => {
    if (pid) { try { process.kill(pid, 'SIGTERM'); } catch {} }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(directory, 'scripts'));
  fs.copyFileSync(path.join(__dirname, 'fixtures/background-config-ui.js'), path.join(directory, 'scripts/config-ui.js'));
  const reserve = net.createServer();
  await new Promise(resolve => reserve.listen(0, '127.0.0.1', resolve));
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const modulePath = path.join(__dirname, '../background-start.js');
  const logPath = path.join(directory, 'ui.log');
  const source = `require(${JSON.stringify(modulePath)}).startUiBackground({root:${JSON.stringify(directory)},logPath:${JSON.stringify(logPath)},timeoutMs:5000}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1})`;
  let result;
  try {
    result = await execute(process.execPath, ['-e', source], { env: { ...process.env, BRIDGE_CONFIG_UI_PORT: String(port), BRIDGE_CONFIG_UI_OPEN: '0' }, timeout: 10000 });
  } finally {
    try { pid = JSON.parse(fs.readFileSync(path.join(directory, 'data/config-ui-instance.json'))).pid; } catch {}
  }
  const started = JSON.parse(result.stdout);
  assert.equal(started.pid, pid);
  // The launcher has exited. The new HTTP process must still answer afterwards.
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { 'X-Bridge-Token': 'fixture' }, signal: AbortSignal.timeout(1000) });
  assert.equal((await response.json()).pid, pid);
  assert.equal(fs.statSync(logPath).mode & 0o777, 0o600);
});

for (const mode of ['start', 'bridge']) {
  test(`double-click ${mode} launcher returns after successful background startup without waiting for terminal input`, async context => {
    const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
    const execute = require('node:util').promisify(require('node:child_process').execFile);
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-command-test-'));
    context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    fs.mkdirSync(path.join(directory, `runtime/node-darwin-${arch}/bin`), { recursive: true });
    fs.mkdirSync(path.join(directory, 'scripts'));
    fs.mkdirSync(path.join(directory, 'config'));
    fs.writeFileSync(path.join(directory, 'config/app.json'), '{}');
    fs.writeFileSync(path.join(directory, '.env'), '');
    fs.copyFileSync(path.join(__dirname, '../scripts/ui-command.sh'), path.join(directory, 'scripts/ui-command.sh'));
    const runtime = path.join(directory, `runtime/node-darwin-${arch}/bin/node`);
    fs.copyFileSync(path.join(__dirname, 'fixtures/launcher-node.sh'), runtime);
    fs.chmodSync(runtime, 0o755);
    const result = await execute('/bin/bash', [path.join(directory, 'scripts/ui-command.sh'), mode], { timeout: 3000, env: { ...process.env, FIXTURE_LAUNCH_FAIL: '0' } });
    assert.match(result.stdout, new RegExp(`scripts/start-background.js ${mode === 'start' ? 'ui' : 'bridge'}`));
    assert.doesNotMatch(result.stdout, /按回车|schedule-terminal-close/);
    await assert.rejects(execute('/bin/bash', [path.join(directory, 'scripts/ui-command.sh'), mode], { timeout: 3000, env: { ...process.env, FIXTURE_LAUNCH_FAIL: '1' } }), error => error.code === 7 && error.stderr.includes('fixture startup failure'));
  });
}
