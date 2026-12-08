const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function validatePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Config center port must be a whole number from 1 to 65535');
  return port;
}

function isProjectUi(processInfo, root) {
  if (!processInfo || processInfo.cwd !== path.resolve(root)) return false;
  const { command, executable } = processInfo;
  if (path.basename(executable || '') !== 'node') return false;
  let args;
  if (command.startsWith(executable + ' ')) args = command.slice(executable.length).trim();
  else if (/^(?:\S*\/)?node\s/.test(command)) args = command.replace(/^(?:\S*\/)?node\s+/, '').trim();
  else if (/^"[^"\n]*\/node"\s/.test(command)) args = command.replace(/^"[^"\n]*\/node"\s+/, '').trim();
  else return false;
  args = args.replace(/^(["'])(.*)\1$/, '$2');
  return args === 'scripts/config-ui.js' || args === path.join(path.resolve(root), 'scripts/config-ui.js');
}

async function inspectProcess(pid) {
  try {
    const [cwd, command, executable] = await Promise.all([
      exec('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']),
      exec('/bin/ps', ['-p', String(pid), '-o', 'args=']),
      exec('/bin/ps', ['-p', String(pid), '-o', 'comm='])
    ]);
    return { cwd: cwd.stdout.split('\n').find(line => line.startsWith('n'))?.slice(1), command: command.stdout.trim(), executable: executable.stdout.trim() };
  } catch (error) {
    try { process.kill(pid, 0); } catch (probe) { if (probe.code === 'ESRCH') return null; }
    throw new Error(`Couldn’t verify process ${pid}, so it wasn’t stopped: ${error.stderr?.trim() || error.message}`);
  }
}

async function listeners(port) {
  try {
    const result = await exec('/usr/sbin/lsof', ['-nP', `-iTCP:${validatePort(port)}`, '-sTCP:LISTEN', '-t']);
    return [...new Set(result.stdout.trim().split(/\s+/).map(Number).filter(pid => Number.isInteger(pid) && pid > 1))];
  } catch (error) {
    if (error.code === 1 && !error.stdout && !error.stderr) return [];
    throw new Error(`Couldn’t check port ${port}: ${error.stderr?.trim() || error.message}`);
  }
}

async function stopProcess(pid, root) {
  if (pid === process.pid || pid <= 1) throw new Error('Refusing to stop the current process');
  if (!isProjectUi(await inspectProcess(pid), root)) throw new Error(`PID ${pid} isn’t this project’s config center, so it wasn’t stopped`);
  try { process.kill(pid, 'SIGTERM'); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
  for (let i = 0; i < 30; i++) {
    try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
    await sleep(100);
  }
  // Only force-stop an already identified UI that is still the same project.
  const current = await inspectProcess(pid);
  if (!current) return;
  if (!isProjectUi(current, root)) throw new Error(`Old process ${pid} changed identity, so it wasn’t force-stopped`);
  try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
  for (let i = 0; i < 20; i++) {
    try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
    await sleep(100);
  }
  throw new Error(`Previous config center ${pid} didn’t exit. Check it and try again`);
}

async function replaceOldInstances({ root, port, previousPid, list = listeners, inspect = inspectProcess, stop = stopProcess }) {
  const occupied = await list(validatePort(port));
  const candidates = new Set(occupied);
  if (Number.isInteger(previousPid) && previousPid > 1 && previousPid !== process.pid) candidates.add(previousPid);
  const owned = [];
  for (const pid of candidates) {
    const info = await inspect(pid);
    if (!info) continue;
    if (!isProjectUi(info, root)) {
      if (occupied.includes(pid)) throw new Error(`Port ${port} is used by another program (PID ${pid}); it wasn’t stopped. Close that program or set BRIDGE_CONFIG_UI_PORT.`);
      continue; // A stale PID record must never stop an unrelated process.
    }
    owned.push(pid);
  }
  for (const pid of owned) await stop(pid, root);
  return owned;
}

function paths(root) {
  return { record: path.join(root, 'data/config-ui-instance.json'), lock: path.join(root, 'data/config-ui-start.lock') };
}

async function acquireLock(root) {
  const { lock } = paths(root);
  fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
  for (let i = 0; i < 120; i++) {
    try {
      const fd = fs.openSync(lock, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid }));
      fs.closeSync(fd);
      return () => { try { if (JSON.parse(fs.readFileSync(lock)).pid === process.pid) fs.unlinkSync(lock); } catch {} };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const { pid } = JSON.parse(fs.readFileSync(lock));
        if (Number.isInteger(pid) && pid > 1) {
          try { process.kill(pid, 0); } catch (probe) { if (probe.code === 'ESRCH') { fs.unlinkSync(lock); continue; } }
        }
      } catch {
        // A crashed writer can leave an empty lock; a fresh writer must be allowed to finish.
        try { if (Date.now() - fs.statSync(lock).mtimeMs > 30000) { fs.unlinkSync(lock); continue; } } catch {}
      }
      await sleep(100);
    }
  }
  throw new Error('Another start/stop is in progress. Try again shortly');
}

function readRecord(root) {
  try { return JSON.parse(fs.readFileSync(paths(root).record, 'utf8')); } catch { return null; }
}

async function prepareConfigUi({ root, port }) {
  const release = await acquireLock(root);
  try {
    const stopped = await replaceOldInstances({ root, port, previousPid: readRecord(root)?.pid });
    return {
      stopped, release,
      record(url) {
        const file = paths(root).record;
        const temp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(temp, JSON.stringify({ pid: process.pid, port, url, root, startedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
        fs.renameSync(temp, file);
      }
    };
  } catch (error) { release(); throw error; }
}

async function stopConfigUi({ root, port }) {
  const release = await acquireLock(root);
  try {
    const stopped = await replaceOldInstances({ root, port, previousPid: readRecord(root)?.pid });
    const record = readRecord(root);
    if (record && stopped.includes(record.pid)) fs.unlinkSync(paths(root).record);
    return stopped;
  } finally { release(); }
}

module.exports = { validatePort, isProjectUi, replaceOldInstances, prepareConfigUi, stopConfigUi };
