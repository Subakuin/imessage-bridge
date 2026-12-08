#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { getLogPaths } = require("../log-reader");
const { createServiceController } = require("../service-control");

const command = String(process.argv[2] || "status").toLowerCase();
const root = path.resolve(__dirname, "..");
const label = "com.local.imessage-hermes-bridge";
const uid = process.getuid();
const domain = `gui/${uid}`;
const service = `${domain}/${label}`;
const launchAgentsDirectory = path.join(
  process.env.HOME,
  "Library",
  "LaunchAgents"
);
const plistPath = path.join(launchAgentsDirectory, `${label}.plist`);
const { logDirectory, stdoutPath, stderrPath } = getLogPaths();

function xml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function launchctl(args, { allowFailure = false, inherit = true } = {}) {
  const result = spawnSync("launchctl", args, {
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe"
  });
  if (!allowFailure && result.status !== 0) {
    const details = String(result.stderr || result.stdout || "").trim();
    throw new Error(`launchctl ${args[0]} 失败${details ? `：${details}` : ""}`);
  }
  return result;
}

function plist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(process.execPath)}</string>
    <string>${xml(path.join(root, "bridge.js"))}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(root)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${xml(stdoutPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(stderrPath)}</string>
</dict>
</plist>
`;
}

function ensureInstalled() {
  if (!fs.existsSync(plistPath)) {
    throw new Error("服务尚未安装，请先运行 npm run service:install");
  }
}

function install() {
  fs.mkdirSync(launchAgentsDirectory, { recursive: true });
  fs.mkdirSync(logDirectory, { recursive: true });
  fs.writeFileSync(plistPath, plist(), { mode: 0o644 });
  launchctl(["bootout", domain, plistPath], { allowFailure: true, inherit: false });
  launchctl(["bootstrap", domain, plistPath]);
  launchctl(["kickstart", "-k", service]);
  console.log(`服务已安装并启动：${label}`);
  console.log(`配置目录：${path.join(root, "config")}`);
  console.log(`日志目录：${logDirectory}`);
  console.log("若无法读取 Messages，请给以下程序完全磁盘访问权限：");
  console.log(process.execPath);
  console.log(path.join(root, "vendor", "imsg", "imsg"));
}

function uninstall() {
  launchctl(["bootout", domain, plistPath], { allowFailure: true, inherit: false });
  if (fs.existsSync(plistPath)) fs.unlinkSync(plistPath);
  console.log("后台服务已卸载；项目配置、数据库和日志均已保留。");
}

function start() {
  ensureInstalled();
  const status = launchctl(["print", service], { allowFailure: true, inherit: false });
  if (status.status !== 0) launchctl(["bootstrap", domain, plistPath]);
  launchctl(["kickstart", "-k", service]);
  console.log("服务已启动。");
}

async function stop() {
  const result = await createServiceController({ root }).stop();
  console.log(result.message);
}

async function restart() {
  ensureInstalled();
  const result = await createServiceController({ root }).restart();
  console.log(result.message);
}

function status() {
  ensureInstalled();
  const result = launchctl(["print", service], { allowFailure: true });
  if (result.status !== 0) {
    console.log("服务已安装，但当前未运行。");
  }
}

const commands = { install, uninstall, start, stop, restart, status, setup: () => require('./setup').main(process.argv.slice(3)) };
if (!commands[command]) {
  console.error("用法：imessage-hermes-bridge <setup|install|uninstall|start|stop|restart|status>");
  process.exit(1);
}

Promise.resolve().then(() => commands[command]()).catch((error) => {
  if (error instanceof require('../setup-wizard').SetupCancelled) {
    console.log('\n已取消，尚未确认的配置未写入。'); process.exitCode = 130; return;
  }
  console.error(error.message);
  process.exitCode = 1;
});
