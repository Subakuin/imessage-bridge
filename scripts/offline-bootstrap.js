#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function initialize(directory = root) {
  for (const name of ['app.json']) {
    const destination = path.join(directory, 'config', name);
    if (!fs.existsSync(destination)) {
      fs.copyFileSync(path.join(directory, 'config', name.replace('.json', '.example.json')), destination);
      const app = JSON.parse(fs.readFileSync(destination, 'utf8'));
      app.messages = { ...app.messages, auto_reply: false, enable_direct_messages: false, group_scope: 'selected', target_chat_guids: [], target_chat_guid: '' };
      app.messages.plain_text = false;
      app.web_search.enabled = false;
      fs.writeFileSync(destination, JSON.stringify(app, null, 2) + '\n', { mode: 0o600 });
      fs.chmodSync(destination, 0o600);
    }
  }
  const providers = path.join(directory, 'config/providers');
  for (const template of fs.readdirSync(providers).filter(name => name.endsWith('.example.json'))) {
    const destination = path.join(providers, template.replace('.example.json', '.json'));
    if (!fs.existsSync(destination)) {
      fs.copyFileSync(path.join(providers, template), destination);
      fs.chmodSync(destination, 0o600);
    }
  }
  const envPath = path.join(directory, '.env');
  if (!fs.existsSync(envPath)) fs.writeFileSync(envPath, 'AI_PROVIDER=hermes\n', { mode: 0o600 });
  fs.mkdirSync(path.join(directory, 'data'), { recursive: true, mode: 0o700 });
  console.log('离线配置已初始化；已有配置和数据保持原样。');
  console.log('下一步运行 setup.command / npm run setup 进行命令行配置，或运行 config-ui.command 打开网页。');
}

if (require.main === module) initialize();
module.exports = { initialize };
