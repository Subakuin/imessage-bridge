const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_TAIL_BYTES = 512 * 1024;
const SOURCES = { stdout: 'bridge.log', stderr: 'bridge.error.log' };

function getLogPaths() {
  const logDirectory = path.join(os.homedir(), 'Library/Logs/imessage-hermes-bridge');
  return {
    logDirectory,
    stdoutPath: path.join(logDirectory, SOURCES.stdout),
    stderrPath: path.join(logDirectory, SOURCES.stderr)
  };
}

function redactLog(text, secrets = []) {
  let result = text;
  for (const secret of [...new Set(secrets)].filter(value => typeof value === 'string' && value.length >= 6).sort((a, b) => b.length - a.length)) {
    result = result.split(secret).join('[REDACTED]');
  }
  return result
    .replace(/\bBearer\s+[^\s"',}]+/gi, 'Bearer [REDACTED]')
    .replace(/((?:"|')?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|api_server_key|password|secret)(?:"|')?\s*[:=]\s*)(["'])(.*?)\2/gi, '$1$2[REDACTED]$2')
    .replace(/([?&](?:api_key|access_token|token|key|secret)=)[^&\s"'<>]+/gi, '$1[REDACTED]');
}

function readServiceLog({ source = 'stdout', lines = 300, directory = getLogPaths().logDirectory, secrets = [] } = {}) {
  if (!Object.hasOwn(SOURCES, source)) throw new Error('Invalid log source');
  const requested = Number(lines);
  if (!Number.isInteger(requested) || requested < 1 || requested > 1000) throw new Error('Log line count must be from 1 to 1000');
  const filePath = path.join(directory, SOURCES[source]);
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Log source isn’t a regular file');
    const start = Math.max(0, stat.size - MAX_TAIL_BYTES);
    const buffer = Buffer.alloc(Math.min(stat.size, MAX_TAIL_BYTES));
    const length = fs.readSync(fd, buffer, 0, buffer.length, start);
    let text = buffer.subarray(0, length).toString('utf8');
    // Discard the partial first line so UTF-8 text and JSON indentation stay intact.
    if (start > 0) text = text.includes('\n') ? text.slice(text.indexOf('\n') + 1) : '';
    const allLines = text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : [];
    const tail = allLines.slice(-requested);
    return {
      source, file: SOURCES[source], path: filePath, exists: true,
      text: redactLog(tail.join('\n'), secrets),
      lineCount: tail.length, sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      truncated: start > 0 || allLines.length > requested
    };
  } catch (error) {
    if (error.code === 'ENOENT') return { source, file: SOURCES[source], path: filePath, exists: false, text: '', lineCount: 0, sizeBytes: 0, modifiedAt: null, truncated: false };
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { getLogPaths, readServiceLog, redactLog, MAX_TAIL_BYTES };
