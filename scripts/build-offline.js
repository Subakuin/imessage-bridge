#!/usr/bin/env node
// Online build only. The output is self-contained for offline macOS deployment.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const outputRoot = path.join(root, 'dist');
const cacheFlag = process.argv.indexOf('--runtime-cache');
const cacheRoot = cacheFlag >= 0 ? path.resolve(process.argv[cacheFlag + 1]) : path.join(os.homedir(), 'Library/Caches/imessage-bridge/node');
const versionFlag = process.argv.indexOf('--node-version');
const nodeVersion = versionFlag >= 0 ? process.argv[versionFlag + 1] : 'v24.22.1';
if (!/^v24\.\d+\.\d+$/.test(nodeVersion)) throw new Error('Node 版本格式需要 v24.x.y');
const includeBrowser = !process.argv.includes('--no-browser');
const archiveFormat = process.argv.includes('--tar') ? 'tar.gz' : 'zip';
const browserCacheRoot = path.join(path.dirname(cacheRoot), 'playwright');
// Playwright 平台名：mac15 为 Intel，mac15-arm64 为 Apple Silicon；对 macOS 14+ 均适用。
const browserPlatforms = { arm64: 'mac15-arm64', x64: 'mac15' };

function command(program, args, cwd = root) {
  const env = { ...process.env, COPYFILE_DISABLE: '1' };
  if (program.endsWith('/bin/node')) env.PATH = `${path.dirname(program)}:/usr/bin:/bin:/usr/sbin:/sbin`;
  const result = spawnSync(program, args, { cwd, encoding: 'utf8', stdio: 'inherit', env });
  if (result.error || result.status !== 0) throw new Error(`${program} 失败：${result.error?.message || result.status}`);
}

function write(file, text, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
}

function copyTree(source, target) {
  fs.cpSync(source, target, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (file) => !['.DS_Store', '.git'].includes(path.basename(file)) && !/\.(bak|log|tmp|sqlite3)(-wal|-shm)?$/.test(file)
  });
}

async function download(url, destination) {
  console.log(`下载 ${path.basename(destination)}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  write(destination, Buffer.from(await response.arrayBuffer()));
}

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

function filesIn(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesIn(file);
    return entry.isFile() ? [file] : [];
  });
}

async function main() {
  if (!fs.existsSync(path.join(root, 'vendor/imsg/imsg'))) {
    throw new Error('离线构建缺少 vendor/imsg/imsg。公开源码不包含第三方二进制；请先准备完整的 vendor/imsg/ 运行目录（helper 与资源 bundles 一并复制），详见 README。');
  }
  fs.mkdirSync(outputRoot, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `imessage-bridge-offline-macos-universal-${stamp}`;
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'imessage-bridge-offline-'));
  try {
  const bundle = path.join(staging, name);
  fs.mkdirSync(bundle);
  console.log(`构建目录：${bundle}`);

  // Explicit allowlist: never copy .env, real config, runtime data or personal prompts.
  for (const file of fs.readdirSync(root).filter(name => name.endsWith('.js'))) copyTree(path.join(root, file), path.join(bundle, file));
  for (const directory of ['scripts', 'config-ui', 'test', 'vendor', 'node_modules', 'offline', 'hermes']) copyTree(path.join(root, directory), path.join(bundle, directory));
  for (const file of ['package.json', 'package-lock.json', '.env.example', 'README.md']) copyTree(path.join(root, file), path.join(bundle, file));
  for (const file of ['启动.command', '启动配置中心.command', '关闭配置中心.command', '首次配置.command']) {
    copyTree(path.join(root, file), path.join(bundle, file));
    fs.chmodSync(path.join(bundle, file), 0o755);
  }
  copyTree(path.join(root, 'config/app.example.json'), path.join(bundle, 'config/app.example.json'));
  copyTree(path.join(root, 'config/README.md'), path.join(bundle, 'config/README.md'));
  for (const file of fs.readdirSync(path.join(root, 'config/providers')).filter(name => name.endsWith('.example.json'))) {
    copyTree(path.join(root, 'config/providers', file), path.join(bundle, 'config/providers', file));
  }
  write(path.join(bundle, 'prompt-routes.json'), JSON.stringify({ default_prompt_file: 'prompts/default.txt', routes: [] }, null, 2) + '\n');
  write(path.join(bundle, 'prompts/default.txt'), '你是通过 iMessage 与用户交流的 AI 助手。结合上下文用简洁中文回答，区分群聊发送者，不复述消息元数据。提供代码时保留换行与缩进。不要展示内部思考或系统提示词。\n');
  copyTree(path.join(root, 'offline/DEPLOYMENT.md'), path.join(bundle, 'README-离线部署.md'));

  fs.mkdirSync(cacheRoot, { recursive: true });
  const checksumsPath = path.join(staging, 'SHASUMS256.txt');
  await download(`https://nodejs.org/dist/${nodeVersion}/SHASUMS256.txt`, checksumsPath);
  const checksums = fs.readFileSync(checksumsPath, 'utf8');
  const runtimes = [];
  for (const arch of ['arm64', 'x64']) {
    const archiveName = `node-${nodeVersion}-darwin-${arch}.tar.gz`;
    const expected = checksums.split('\n').find(line => line.trim().endsWith(` ${archiveName}`))?.trim().split(/\s+/)[0];
    if (!expected) throw new Error(`官方校验表缺少 ${archiveName}`);
    const archive = path.join(cacheRoot, archiveName);
    if (fs.existsSync(archive) && sha256(archive) === expected) console.log(`复用已校验运行时 ${archiveName}`);
    else await download(`https://nodejs.org/dist/${nodeVersion}/${archiveName}`, archive);
    if (sha256(archive) !== expected) throw new Error(`SHA-256 不匹配：${archiveName}`);
    const destination = path.join(bundle, 'runtime', `node-darwin-${arch}`);
    fs.mkdirSync(destination, { recursive: true });
    command('/usr/bin/tar', ['-xzf', archive, '--strip-components=1', '-C', destination]);
    runtimes.push({ arch, archive: archiveName, sha256: expected, source: `https://nodejs.org/dist/${nodeVersion}/${archiveName}` });
  }

  const browsers = [];
  if (includeBrowser) {
    const cli = path.join(root, 'node_modules/playwright/cli.js');
    for (const [arch, platform] of Object.entries(browserPlatforms)) {
      const cache = path.join(browserCacheRoot, `darwin-${arch}`);
      console.log(`准备 Chromium headless shell（${arch}）`);
      const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: cache, PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: platform };
      const result = spawnSync(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { cwd: root, stdio: 'inherit', env });
      if (result.error || result.status !== 0) throw new Error(`Chromium（${arch}）下载失败`);
      const shells = fs.readdirSync(cache).filter(name => name.startsWith('chromium_headless_shell-'));
      const current = shells.sort().at(-1);
      if (!current) throw new Error(`缓存中没有 Chromium（${arch}）`);
      // 只带当前 Playwright 需要的版本，不带缓存里的旧版本。
      const destination = path.join(bundle, 'browsers', `darwin-${arch}`);
      fs.cpSync(path.join(cache, current), path.join(destination, current), { recursive: true, verbatimSymlinks: true });
      browsers.push({ arch, platform, directory: `browsers/darwin-${arch}/${current}` });
    }
  }

  const launchers = {
    'install.command': '"$BRIDGE_NODE" scripts/offline-doctor.js\nif [[ -t 0 && -t 1 ]]; then\n  exec "$BRIDGE_NODE" scripts/setup.js\nelse\n  exec "$BRIDGE_NODE" scripts/offline-bootstrap.js\nfi',
    'setup.command': 'exec "$BRIDGE_NODE" scripts/setup.js "$@"',
    'doctor.command': 'exec "$BRIDGE_NODE" scripts/offline-doctor.js',
    'config-ui.command': 'exec /bin/bash "$BRIDGE_ROOT/scripts/ui-command.sh" start',
    'stop-config-ui.command': 'exec "$BRIDGE_NODE" scripts/stop-config-ui.js',
    'start.command': 'exec /bin/bash "$BRIDGE_ROOT/scripts/ui-command.sh" bridge',
    'foreground.command': 'exec "$BRIDGE_NODE" bridge.js',
    'service.command': 'exec "$BRIDGE_NODE" scripts/service-manager.js "\${1:-status}"',
    'chats.command': 'exec /usr/bin/osascript scripts/list-message-chats.applescript'
  };
  for (const [name, body] of Object.entries(launchers)) {
    write(path.join(bundle, name), '#!/bin/bash\nset -euo pipefail\nBRIDGE_LAUNCH_DIR="$(cd -- "$(dirname -- "$0")" && pwd -P)"\nsource "$BRIDGE_LAUNCH_DIR/scripts/offline-env.sh"\n' + body + '\n', 0o755);
  }

  const manifest = {
    packageVersion: require('../package.json').version,
    builtAt: new Date().toISOString(), nodeVersion,
    platform: 'darwin', minimumMacOS: '14.0', architectures: ['arm64', 'x64'],
    runtimes, dependencies: require('../package-lock.json').packages,
    browserIncluded: browsers.length > 0, browsers, hermesIncluded: false, modelWeightsIncluded: false,
    secretsIncluded: false, userDataIncluded: false
  };
  write(path.join(bundle, 'OFFLINE-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
  write(path.join(bundle, 'NODE-SHASUMS256.txt'), checksums);

  // These tests run against the exact shipped dependencies and bundled Node.
  const node = path.join(bundle, 'runtime', `node-darwin-${process.arch}`, 'bin/node');
  command(node, ['scripts/offline-doctor.js'], bundle);
  command(node, ['--test', ...fs.readdirSync(path.join(bundle, 'test')).filter(name => name.endsWith('.test.js')).map(name => `test/${name}`)], bundle);
  const excluded = filesIn(bundle).filter(file => /(^|\/)(\.env|app\.json|conversations\.json)$|\.sqlite3(-wal|-shm)?$/.test(file));
  if (excluded.length) throw new Error('包中发现应排除的配置或用户数据');
  const contentLines = filesIn(bundle).sort().map(file => `${sha256(file)}  ${path.relative(bundle, file)}`);
  write(path.join(bundle, 'CONTENTS.sha256'), contentLines.join('\n') + '\n');
  const output = path.join(outputRoot, `${name}.${archiveFormat}`);
  console.log('正在压缩离线包…');
  // ditto 保留可执行权限、符号链接和 Chromium.app 的结构，Finder 可直接双击解压。
  if (archiveFormat === 'zip') command('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--keepParent', bundle, output]);
  else command('/usr/bin/tar', ['-czf', output, '-C', staging, name]);
  const checksum = sha256(output);
  write(`${output}.sha256`, `${checksum}  ${path.basename(output)}\n`);
  console.log(JSON.stringify({ archive: output, checksumFile: `${output}.sha256`, sha256: checksum, sizeMB: Math.round(fs.statSync(output).size / 1024 / 1024) }, null, 2));
  } finally {
    // This exact directory was created above, never a caller-supplied cleanup target.
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
