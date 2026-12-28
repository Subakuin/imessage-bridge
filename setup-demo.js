const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const DEMO_GROUPS = [
  { guid: 'iMessage;+;demo-manufacturing', name: '制造工作群（演示）', participant_count: 8, is_group: true },
  { guid: 'iMessage;+;demo-summary', name: '消息汇总群（演示）', participant_count: 4, is_group: true },
  { guid: 'iMessage;+;demo-research', name: '研发群（演示）', participant_count: 6, is_group: true }
];

function createSetupDemo({ sourceRoot = __dirname } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'imessage-bridge-setup-demo-'));
  try {
    fs.mkdirSync(path.join(root, 'config/providers'), { recursive: true });
    fs.copyFileSync(path.join(sourceRoot, 'config/app.example.json'), path.join(root, 'config/app.example.json'));
    for (const name of fs.readdirSync(path.join(sourceRoot, 'config/providers')).filter(name => name.endsWith('.example.json'))) {
      fs.copyFileSync(path.join(sourceRoot, 'config/providers', name), path.join(root, 'config/providers', name));
    }
  } catch (error) { fs.rmSync(root, { recursive: true, force: true }); throw error; }
  let cleaned = false;
  return {
    root,
    queryChats: async () => DEMO_GROUPS.map(chat => ({ ...chat })),
    cleanup() {
      if (!cleaned) { fs.rmSync(root, { recursive: true, force: true }); cleaned = true; }
    }
  };
}

module.exports = { createSetupDemo, DEMO_GROUPS };
