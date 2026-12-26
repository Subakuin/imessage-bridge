const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { describeFetchError, fullDiskAccessHint } = require('../connection-diagnostics');

const label = 'com.local.imessage-hermes-bridge';

test('Full Disk Access hint names Node for launchd and the terminal otherwise', () => {
  const background = fullDiskAccessHint({ env: { XPC_SERVICE_NAME: label }, execPath: '/fixture/node' });
  assert.match(background, /\/fixture\/node/);
  assert.match(background, /只授权终端无效/);
  for (const env of [{}, { XPC_SERVICE_NAME: '0' }]) {
    const foreground = fullDiskAccessHint({ env, execPath: '/fixture/node' });
    assert.match(foreground, /当前终端应用/);
    assert.doesNotMatch(foreground, /\/fixture\/node/);
  }
});

test('a refused local model connection says which service is not running', async () => {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  const url = `http://127.0.0.1:${port}/v1/chat/completions`;
  const original = await fetch(url).then(() => assert.fail('expected a refused connection'), error => error);
  const described = describeFetchError(original, { label: 'Hermes', url });
  assert.match(described.message, new RegExp(`无法连接 Hermes（http://127\\.0\\.0\\.1:${port}）：ECONNREFUSED；该服务没有运行`));
  assert.equal(described.cause, original);
});

test('remote failures hide URL credentials and unrelated errors stay unchanged', () => {
  const failure = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  const described = describeFetchError(failure, { label: 'API', url: 'https://user:secret@api.invalid/v1?key=secret' });
  assert.match(described.message, /https:\/\/api\.invalid）：ENOTFOUND；请检查服务地址和网络/);
  assert.doesNotMatch(described.message, /secret/);
  const http401 = new Error('HTTP 401');
  assert.equal(describeFetchError(http401, { url: 'https://api.invalid' }), http401);
});
