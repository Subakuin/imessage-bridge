const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const LABEL = 'com.local.imessage-hermes-bridge';

function parseServiceStatus(output) {
  const value = (key) => output.match(new RegExp(`^\\s*${key} = (.+)$`, 'm'))?.[1]?.trim();
  const argumentsBlock = output.match(/\n\s*arguments = \{\n([\s\S]*?)\n\s*\}/)?.[1] || '';
  const script = argumentsBlock.split('\n').map(line => line.trim()).find(line => line.endsWith('/bridge.js')) || null;
  return {
    state: value('state') || 'unknown',
    pid: Number(value('pid')) || null,
    workingDirectory: value('working directory') || null,
    program: value('program') || null,
    script,
    lastExitCode: value('last exit code') || null
  };
}

async function runLaunchctl(args) {
  try {
    const result = await execute('/bin/launchctl', args, { encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024 });
    return { status: 0, ...result };
  } catch (error) {
    if (typeof error.code !== 'number') throw new Error(`Couldn’t run launchctl: ${error.message}`);
    return { status: error.code, stdout: error.stdout || '', stderr: error.stderr || '' };
  }
}

function processIsAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw new Error(`Couldn’t verify whether process ${pid} exited: ${error.message}`); }
}

function createServiceController({ root = __dirname, run = runLaunchctl, exists = fs.existsSync, isAlive = processIsAlive, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = Date.now, timeoutMs = 20000, stableMs = 1500 } = {}) {
  const projectRoot = path.resolve(root);
  const domain = `gui/${process.getuid()}`;
  const target = `${domain}/${LABEL}`;
  const plistPath = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);
  let pending = null;
  let operation = '';

  async function status() {
    const result = await run(['print', target]);
    const installed = exists(plistPath);
    if (result.status !== 0) {
      const reason = (result.stderr || result.stdout || '').trim();
      if (!/could not find (?:service|domain)|not found/i.test(reason)) throw new Error(`Couldn’t read background service status: ${reason || result.status}`);
      return { installed, loaded: false, running: false, pid: null, matchesProject: null, detail: installed ? 'Bridge is stopped · not receiving or forwarding messages. Turn on the Bridge switch to resume.' : 'The background service isn’t installed. Run npm run service:install first.' };
    }
    const parsed = parseServiceStatus(result.stdout);
    const matchesProject = parsed.workingDirectory === projectRoot && parsed.script === path.join(projectRoot, 'bridge.js');
    const running = parsed.state === 'running' && Boolean(parsed.pid);
    return {
      installed, loaded: true, ...parsed, matchesProject, running,
      detail: !matchesProject ? `The background service belongs to another folder: ${parsed.workingDirectory || parsed.script || 'unknown'}; this config is for ${projectRoot}.`
        : running ? `Bridge background process running · PID ${parsed.pid}`
          : `Bridge background process not running · state ${parsed.state}${parsed.lastExitCode ? ` · exit code ${parsed.lastExitCode}` : ''}`
    };
  }

  async function restartOnce() {
    const before = await status();
    if (!before.installed) throw new Error('The background service isn’t installed. Run npm run service:install in this project folder.');
    if (before.loaded && !before.matchesProject) throw new Error(before.detail + ' Reinstall the background service from the project folder you want to run.');
    if (before.program && !exists(before.program)) throw new Error(`The Node.js used by the service no longer exists: ${before.program}. Reinstall the background service.`);
    // Restart the loaded job directly. Unload/reload can race with KeepAlive.
    const action = before.loaded ? ['kickstart', '-k', target] : ['bootstrap', domain, plistPath];
    const result = await run(action);
    if (result.status !== 0) throw new Error(`Restart command failed: ${(result.stderr || result.stdout || String(result.status)).trim()}`);
    const deadline = now() + timeoutMs;
    let candidate = null;
    let stableSince = 0;
    let latest = before;
    while (now() < deadline) {
      latest = await status();
      if (latest.loaded && !latest.matchesProject) throw new Error(latest.detail);
      if (latest.running && latest.pid !== before.pid) {
        if (candidate !== latest.pid) { candidate = latest.pid; stableSince = now(); }
        if (now() - stableSince >= stableMs) return { previousPid: before.pid, pid: latest.pid, status: latest, message: `Bridge restarted and the new process is running (PID ${before.pid || 'none'} → ${latest.pid}).` };
      } else { candidate = null; stableSince = 0; }
      await wait(300);
    }
    throw new Error(`Restart not confirmed: ${latest.pid === before.pid && before.pid ? `PID is still ${before.pid}` : latest.detail}. Check the error log; an accepted restart command doesn’t mean the process started.`);
  }

  async function stopOnce() {
    const before = await status();
    if (!before.loaded) return { stopped: true, alreadyStopped: true, previousPid: null, status: before, message: 'The Bridge background service is already stopped; this page still works.' };
    if (!before.matchesProject) throw new Error(before.detail + ' Did not stop a service from another folder.');
    // Unload the job, rather than killing its PID: KeepAlive must not respawn it.
    const result = await run(['bootout', target]);
    if (result.status !== 0) {
      const current = await status();
      if (current.loaded) throw new Error(`Stop command failed: ${(result.stderr || result.stdout || String(result.status)).trim()}`);
    }
    const deadline = now() + timeoutMs;
    let quietSince = null;
    let latest = before;
    while (now() < deadline) {
      latest = await status();
      if (latest.loaded && !latest.matchesProject) throw new Error(latest.detail + ' Stopped here.');
      if (!latest.loaded && !isAlive(before.pid)) {
        if (quietSince === null) quietSince = now();
        if (now() - quietSince >= stableMs) return { stopped: true, alreadyStopped: false, previousPid: before.pid, status: latest, message: `Bridge stopped${before.pid ? ` (PID ${before.pid} exited)` : ''}. Receiving, AI replies and forwarding are off; this page still works.` };
      } else quietSince = null;
      await wait(300);
    }
    throw new Error(`Stop not confirmed: ${latest.loaded ? latest.detail : `process ${before.pid} hasn’t confirmed it exited`}. Check the logs and try again.`);
  }

  function perform(action, callback) {
    if (pending) return operation === action ? pending : Promise.reject(new Error('Another service operation is in progress. Wait for it to finish and try again.'));
    operation = action;
    pending = Promise.resolve().then(callback).finally(() => { pending = null; operation = ''; });
    return pending;
  }

  return {
    status,
    restart: () => perform('restart', restartOnce),
    stop: () => perform('stop', stopOnce)
  };
}

module.exports = { parseServiceStatus, createServiceController };
