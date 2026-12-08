#!/usr/bin/env node
const path = require('node:path');
const { spawn } = require('node:child_process');

function scheduleTerminalClose({ tty, pid, env = process.env, launch = spawn } = {}) {
  if (env.TERM_PROGRAM !== 'Apple_Terminal' || env.BRIDGE_KEEP_TERMINAL === '1' || !/^\/dev\/ttys\d+$/.test(tty || '') || !/^\d+$/.test(String(pid)) || Number(pid) <= 1) return false;
  const child = launch('/usr/bin/osascript', [path.join(__dirname, 'close-launcher-terminal.applescript'), tty, String(pid)], { detached: true, stdio: 'ignore' });
  child.on('error', () => {}); // Denied automation leaves the terminal open, not the service stopped.
  child.unref();
  return true;
}

if (require.main === module) scheduleTerminalClose({ tty: process.argv[2], pid: process.argv[3] });
module.exports = { scheduleTerminalClose };
