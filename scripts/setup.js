#!/usr/bin/env node
const { runSetup, createTerminalUi, SetupCancelled } = require('../setup-wizard');
const { createSetupDemo } = require('../setup-demo');

function parseSetupArgs(args) {
  const result = { section: 'all', advanced: false, demo: false };
  const used = new Set();
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (used.has(arg)) throw new Error(`重复参数：${arg}`);
    used.add(arg);
    if (arg === '--advanced') result.advanced = true;
    else if (arg === '--demo') result.demo = true;
    else if (arg === '--section' && ['all', 'ai', 'forwarding'].includes(args[index + 1])) result.section = args[++index];
    else throw new Error('参数无效，请运行 npm run setup -- --help');
  }
  if (result.demo && result.section === 'forwarding') throw new Error('演示是全新配置，请选择完整流程或 --section ai；仅转发需要已有 AI 配置。');
  return result;
}

async function main(args = process.argv.slice(2)) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('用法：npm run setup -- [--section all|ai|forwarding] [--advanced] [--demo]\n也可运行 imessage-hermes-bridge setup，或双击“首次配置.command”。\n默认简洁模式：模型 ID 只填一次，方案名称和显示名称自动生成；沿用完整连接无需重填。\n--advanced：自定义连接方案名、显示名及转发细节。\n--demo：使用临时目录和模拟群聊体验流程，不读取实际配置、不访问 Messages 或模型；退出后清理。\n密钥不回显，保存前确认并备份。不会启动服务或发送消息。');
    return;
  }
  const options = parseSetupArgs(args);
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('配置向导需要交互式终端。请直接运行 npm run setup；不要通过管道输入密钥。');
  const ui = createTerminalUi();
  let demo;
  try {
    if (options.demo) {
      demo = createSetupDemo();
      ui.say('【隔离演示】只用临时目录和模拟群聊，不访问 Messages、模型或真实配置。请不要输入真实密钥，演示可填写 demo-key。退出后临时文件自动清理。');
    }
    const demoUi = demo ? { ...ui, say(message) { if (message.startsWith('下一步：') || message.startsWith('确认需要收发后')) return; ui.say(message); } } : ui;
    await runSetup({ ui: demoUi, ...options, ...(demo ? { root: demo.root, queryChats: demo.queryChats, groupSourceLabel: '模拟群聊（不访问 Messages，也不触发系统授权）' } : {}) });
    if (demo) ui.say('演示已结束；要配置真实项目请运行 npm run setup，或双击“首次配置.command”。');
  } finally { ui.close(); if (demo) { demo.cleanup(); console.log('演示临时目录已清理；真实配置和后台服务未改动。'); } }
}

if (require.main === module) main().catch(error => {
  if (error instanceof SetupCancelled) { console.log('\n已取消，尚未确认的配置未写入。'); process.exitCode = 130; }
  else { console.error(`配置失败：${error.message}`); process.exitCode = 1; }
});
module.exports = { main, parseSetupArgs };
