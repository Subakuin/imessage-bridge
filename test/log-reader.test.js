const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readServiceLog, redactLog, MAX_TAIL_BYTES } = require('../log-reader');

function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-logs-test-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('reads only requested tail, preserves indentation and follows truncation', context => {
  const directory = fixture(context);
  const file = path.join(directory, 'bridge.log');
  fs.writeFileSync(file, '开头\n  第二行\n    第三行\n');
  const result = readServiceLog({ directory, lines: 2 });
  assert.equal(result.text, '  第二行\n    第三行');
  assert.equal(result.truncated, true);
  fs.writeFileSync(file, '新的日志\n');
  assert.equal(readServiceLog({ directory }).text, '新的日志');
});

test('bounds large files and reports missing sources without creating them', context => {
  const directory = fixture(context);
  assert.equal(readServiceLog({ directory, source: 'stderr' }).exists, false);
  fs.writeFileSync(path.join(directory, 'bridge.log'), 'x'.repeat(MAX_TAIL_BYTES + 100) + '\n末尾中文\n');
  const result = readServiceLog({ directory });
  assert.equal(result.text, '末尾中文');
  assert.equal(result.truncated, true);
  assert.throws(() => readServiceLog({ directory, source: '../config/app.json' }), /Invalid log source/);
  assert.throws(() => readServiceLog({ directory, lines: 1001 }), /line count/);
});

test('redacts configured credentials, bearer and named keys but keeps token limits', () => {
  const result = redactLog('known-secret Bearer abc.def "api_key": "new-secret" ?token=url-secret&x=1 "max_tokens": 4096', ['known-secret']);
  for (const secret of ['known-secret', 'abc.def', 'new-secret', 'url-secret']) assert.equal(result.includes(secret), false);
  assert.ok(result.includes('"max_tokens": 4096'));
});
