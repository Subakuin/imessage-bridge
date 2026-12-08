const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);

function parseChatsOutput(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return [];
  let rows;
  try { const parsed = JSON.parse(text); rows = Array.isArray(parsed) ? parsed : [parsed]; }
  catch { rows = text.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
  return rows.map(chat => ({
    id: chat.id ?? null, guid: String(chat.guid || chat.chat_guid || '').trim(),
    name: String(chat.display_name || chat.name || chat.identifier || chat.guid || 'Unnamed conversation').trim(),
    is_group: Boolean(chat.is_group), participants: Array.isArray(chat.participants) ? chat.participants : [],
    last_message_at: chat.last_message_at || '', unread_count: Number(chat.unread_count || 0)
  })).filter(chat => chat.guid);
}

function parseAppleScriptChats(output) {
  return String(output || '').trim().split(/\r?\n/).filter(Boolean).map(line => {
    const [guid, name, count] = line.split('\t');
    return { guid, name, participant_count: Number(count || 0), participants: [], is_group: true, source: 'AppleScript' };
  }).filter(chat => chat.guid);
}

async function queryGroupChats({ root, app = {}, run = execute }) {
  const options = { cwd: root, timeout: 30000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' };
  let appleError;
  try {
    const result = await run('/usr/bin/osascript', [path.join(root, 'scripts/list-message-chats.applescript')], options);
    const chats = parseAppleScriptChats(result.stdout);
    if (chats.length) return chats;
  } catch (error) { appleError = error; }
  try {
    const configured = String(app.imsg?.command || './vendor/imsg/imsg');
    const command = configured.includes('/') ? path.resolve(root, configured) : configured;
    const result = await run(command, ['chats', '--limit', '1000', '--json'], options);
    return parseChatsOutput(result.stdout).filter(chat => chat.is_group);
  } catch {
    throw new Error(`Couldn’t load Messages group chats. Check Full Disk Access, Messages automation permission and the imsg path.${appleError?.killed ? ' The AppleScript lookup timed out.' : ''}`);
  }
}

module.exports = { parseChatsOutput, parseAppleScriptChats, queryGroupChats };
