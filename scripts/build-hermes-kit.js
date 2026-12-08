#!/usr/bin/env node
// Builds dist/imessage-bridge-hermes-kit-<time>.zip: MCP server (with node_modules), skill and installer for Hermes.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const kitSource = path.join(root, 'hermes');
const outputRoot = path.join(root, 'dist');

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { stdio: 'inherit', ...options, env: { ...process.env, COPYFILE_DISABLE: '1', ...options.env } });
  if (result.error || result.status !== 0) throw new Error(`${path.basename(program)} failed: ${result.error?.message || result.status}`);
}

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

function main() {
  const lock = path.join(kitSource, 'mcp/package-lock.json');
  if (!fs.existsSync(lock)) throw new Error('hermes/mcp/package-lock.json is missing. Run npm install in hermes/mcp first.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `imessage-bridge-hermes-kit-${stamp}`;
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'imessage-bridge-hermes-'));
  try {
    const kit = path.join(staging, name);
    // Never ship a local .env (it holds this machine's paths) or editor/OS litter.
    fs.cpSync(kitSource, kit, { recursive: true, verbatimSymlinks: true, filter: file => !['.DS_Store', '.env'].includes(path.basename(file)) && !/\.(bak|log|tmp)$/.test(file) });
    // Reinstall exactly the locked production packages so the zip matches package-lock.json.
    fs.rmSync(path.join(kit, 'mcp/node_modules'), { recursive: true, force: true });
    run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: path.join(kit, 'mcp') });
    for (const file of ['install.sh', 'uninstall.sh', 'mcp/start_mcp_stdio.sh']) fs.chmodSync(path.join(kit, file), 0o755);
    console.log('Self-test against this Bridge folder:');
    run(path.join(kit, 'mcp/start_mcp_stdio.sh'), ['--check'], { env: { IMESSAGE_BRIDGE_ROOT: root } });
    fs.mkdirSync(outputRoot, { recursive: true });
    const output = path.join(outputRoot, `${name}.zip`);
    run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--keepParent', kit, output]);
    const checksum = sha256(output);
    fs.writeFileSync(`${output}.sha256`, `${checksum}  ${path.basename(output)}\n`);
    console.log(JSON.stringify({ archive: output, sha256: checksum, sizeMB: +(fs.statSync(output).size / 1024 / 1024).toFixed(1) }, null, 2));
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
