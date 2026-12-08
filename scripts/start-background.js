#!/usr/bin/env node
const { startUiBackground, startBridgeBackground } = require('../background-start');

const mode = process.argv[2] || 'ui';
Promise.resolve().then(async () => {
  if (mode === 'ui') {
    const result = await startUiBackground();
    console.log(`配置中心已在后台运行（PID ${result.pid}），关闭终端不影响页面使用。`);
    console.log(result.url);
    console.log(`日志：${result.logPath}`);
    if (result.browserWarning) console.log(result.browserWarning);
    console.log('如需停止，请双击“关闭配置中心.command”。');
  } else if (mode === 'bridge') {
    const result = await startBridgeBackground();
    console.log(result.message);
    console.log('进程启动不等于 Messages 或模型接口已连接，请在网页日志中确认。');
  } else throw new Error('启动类型必须为 ui 或 bridge');
}).catch(error => { console.error(error.message); process.exitCode = 1; });
