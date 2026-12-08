#!/usr/bin/env node
const { runSetup, createTerminalUi, SetupCancelled } = require('../setup-wizard');

async function main(args = process.argv.slice(2)) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('用法：npm run setup -- [--section all|ai|forwarding]\n也可运行 imessage-hermes-bridge setup，或双击“首次配置.command”。\n交互设置 AI 和群聊转发；密钥不回显，保存前确认并备份。不会启动服务或发送消息。');
    return;
  }
  let section = 'all';
  if (args.length) {
    if (args.length !== 2 || args[0] !== '--section' || !['all', 'ai', 'forwarding'].includes(args[1])) throw new Error('参数无效，请运行 npm run setup -- --help');
    section = args[1];
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('配置向导需要交互式终端。请直接运行 npm run setup；不要通过管道输入密钥。');
  const ui = createTerminalUi();
  try { await runSetup({ ui, section }); } finally { ui.close(); }
}

if (require.main === module) main().catch(error => {
  if (error instanceof SetupCancelled) { console.log('\n已取消，尚未确认的配置未写入。'); process.exitCode = 130; }
  else { console.error(`配置失败：${error.message}`); process.exitCode = 1; }
});
module.exports = { main };
