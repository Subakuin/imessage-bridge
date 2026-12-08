#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(__dirname, '..');
const manifest = path.join(root, 'OFFLINE-MANIFEST.json');
// 必须在加载 playwright 之前指定，Playwright 加载时就确定浏览器目录。
const bundledBrowsers = path.join(root, 'browsers', `darwin-${process.arch}`);
if (fs.existsSync(bundledBrowsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers;
console.log(`系统：${process.platform} / ${process.arch}`);
console.log(`Node：${process.version}（${process.execPath}）`);
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE offline_check (id INTEGER)');
db.close();
for (const moduleName of ['dotenv', 'playwright']) {
  require(moduleName);
  console.log(`依赖 ${moduleName}：正常`);
}
for (const file of ['config-ui/index.html', 'config-ui/app.js', 'config-ui/styles.css', 'scripts/list-message-chats.applescript', 'scripts/setup.js', 'setup-wizard.js', 'chat-directory.js']) {
  if (!fs.existsSync(path.join(root, file))) throw new Error(`离线包缺少 ${file}`);
}
console.log('SQLite、可视化页面、AppleScript：正常');
if (fs.existsSync(manifest)) {
  const info = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  console.log(`包版本：${info.packageVersion}；架构：${info.architectures.join(' / ')}`);
}
const imsg = spawnSync(path.join(root, 'vendor/imsg/imsg'), ['--version'], { encoding: 'utf8' });
if (imsg.error || imsg.status !== 0) throw new Error(imsg.error?.message || imsg.stderr || 'imsg 不可运行');
console.log(`imsg：${imsg.stdout.trim()}`);
console.log('环境检查通过（未调用模型、未发送消息）。');
console.log('Messages 访问需另授完全磁盘访问 / 自动化权限；请在配置页面查询群聊验证。');

async function checkBrowser() {
  if (!fs.existsSync(bundledBrowsers)) { console.log('内置 Chromium：未包含（网页搜索不可用）'); return; }
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true });
  const version = browser.version();
  await browser.close();
  console.log(`内置 Chromium（网页搜索用）：${version}，可启动`);
}

checkBrowser().catch(error => { console.error(`内置 Chromium 无法启动：${error.message}`); process.exitCode = 1; });
