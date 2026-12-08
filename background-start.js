const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { validatePort } = require('./config-ui-lifecycle');
const { createServiceController } = require('./service-control');
const execute = promisify(execFile);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function validUiRecord(record, { root, pid, port }) {
  if (!record || record.root !== path.resolve(root) || record.pid !== pid || record.port !== port) return false;
  try {
    const url = new URL(record.url);
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) === port && Boolean(url.searchParams.get('token'));
  } catch { return false; }
}

async function startUiBackground({ root = __dirname, env = process.env, launch, readRecord, probe, pause = wait, now = Date.now, timeoutMs = 30000, openBrowser, logPath = path.join(os.homedir(), 'Library/Logs/imessage-hermes-bridge/config-ui.log') } = {}) {
  root = path.resolve(root);
  const port = validatePort(env.BRIDGE_CONFIG_UI_PORT || 4578);
  const start = launch || (() => {
    fs.mkdirSync(path.dirname(logPath), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(logPath, 'a', 0o600);
    fs.fchmodSync(fd, 0o600); // The log includes the local access URL.
    try {
      const child = spawn(process.execPath, ['scripts/config-ui.js'], { cwd: root, detached: true, stdio: ['ignore', fd, fd], env: { ...env, BRIDGE_CONFIG_UI_OPEN: '0' } });
      return child;
    } finally { fs.closeSync(fd); }
  });
  const read = readRecord || (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'data/config-ui-instance.json'), 'utf8')); } catch { return null; } });
  const check = probe || (async record => {
    const url = new URL(record.url);
    const response = await fetch(`${url.origin}/api/health`, { headers: { 'X-Bridge-Token': url.searchParams.get('token') }, signal: AbortSignal.timeout(1000) });
    if (!response.ok) return false;
    const body = await response.json();
    return body.ok === true && body.pid === record.pid && body.root === root;
  });
  const child = start();
  let failure;
  child.on('error', error => { failure = error; });
  child.on('exit', (code, signal) => { failure = new Error(`启动进程退出（${signal || code}）`); });
  // No controlling TTY, inherited stdio or parent event-loop reference remains.
  child.unref();
  const deadline = now() + timeoutMs;
  try {
    while (now() < deadline) {
      if (failure) throw failure;
      const record = read();
      if (validUiRecord(record, { root, pid: child.pid, port })) {
        let ready = false;
        try { ready = await check(record); } catch { /* Still starting, retry within deadline. */ }
        if (ready && !failure) {
          let browserWarning = '';
          if (env.BRIDGE_CONFIG_UI_OPEN !== '0') {
            try { await (openBrowser || (url => execute('/usr/bin/open', [url], { timeout: 5000 })))(record.url); }
            catch { browserWarning = '浏览器未自动打开，请使用上方地址手动访问。'; }
          }
          return { ...record, logPath, browserWarning };
        }
      }
      await pause(200);
    }
    throw new Error('等待配置中心就绪超时');
  } catch (error) {
    if (!failure && child.pid) child.kill('SIGTERM'); // Only the child created by this attempt.
    throw new Error(`配置中心启动失败：${error.message}。日志：${logPath}`);
  }
}

async function startBridgeBackground({ root = __dirname, controller = createServiceController({ root }), run = execute, readInstalled, pause = wait, now = Date.now, timeoutMs = 20000, stableMs = 1500 } = {}) {
  root = path.resolve(root);
  const before = await controller.status();
  if (before.loaded && !before.matchesProject) throw new Error(before.detail + ' 未启动或替换其他目录的 Bridge。');
  if (before.running && before.matchesProject) return { pid: before.pid, alreadyRunning: true, message: `Bridge 已在后台运行（PID ${before.pid}），未重复启动。` };
  if (before.installed) {
    // An unloaded LaunchAgent must also be checked before bootstrap.
    const read = readInstalled || (async () => {
      const file = path.join(os.homedir(), 'Library/LaunchAgents/com.local.imessage-hermes-bridge.plist');
      const result = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { timeout: 5000 });
      return JSON.parse(result.stdout);
    });
    const plist = await read();
    if (plist.WorkingDirectory !== root || plist.ProgramArguments?.[1] !== path.join(root, 'bridge.js')) throw new Error('已安装的 Bridge 属于其他目录，未替换。请先确认原服务的使用情况。');
    const result = await controller.restart();
    return { pid: result.pid, message: `Bridge 已在后台启动（PID ${result.pid}），关闭终端不影响运行。` };
  }
  await run(process.execPath, [path.join(root, 'scripts/service-manager.js'), 'install'], { cwd: root, timeout: 20000 });
  const deadline = now() + timeoutMs;
  let candidate, since;
  while (now() < deadline) {
    const current = await controller.status();
    if (current.loaded && !current.matchesProject) throw new Error('后台服务目录不匹配，未确认启动成功。');
    if (current.running && current.pid) {
      if (candidate !== current.pid) { candidate = current.pid; since = now(); }
      if (now() - since >= stableMs) return { pid: current.pid, installed: true, message: `Bridge 后台服务已安装并启动（PID ${current.pid}），登录后自动运行。` };
    } else { candidate = null; }
    await pause(300);
  }
  throw new Error('Bridge 后台启动未确认成功，请查看 ~/Library/Logs/imessage-hermes-bridge/bridge.error.log。进程启动不代表 Messages 或模型连接正常。');
}

module.exports = { validUiRecord, startUiBackground, startBridgeBackground };
