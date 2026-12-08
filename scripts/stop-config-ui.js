#!/usr/bin/env node
const path = require('node:path');
const { stopConfigUi, validatePort } = require('../config-ui-lifecycle');

stopConfigUi({ root: path.resolve(__dirname, '..'), port: validatePort(process.env.BRIDGE_CONFIG_UI_PORT || 4578) })
  .then(pids => console.log(pids.length ? `配置中心已关闭（PID ${pids.join('、')}）。Bridge 后台服务继续运行。` : '配置中心当前未运行。'))
  .catch(error => { console.error(error.message); process.exitCode = 1; });
