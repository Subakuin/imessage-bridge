const test = require('node:test');
const assert = require('node:assert/strict');
const { createGroupScope } = require('../message-scope');

test('legacy single group and unrestricted configs retain their scope', () => {
  assert.equal(createGroupScope({ target_chat_guid: 'iMessage;+;ONE' }).includes('imessage;+;one'), true);
  assert.equal(createGroupScope({ target_chat_guid: 'iMessage;+;ONE' }).includes('iMessage;+;TWO'), false);
  assert.equal(createGroupScope({}).includes('any;+;any'), true);
});
test('selected groups are isolated and an empty selection permits no groups', () => {
  const scope = createGroupScope({ group_scope: 'selected', target_chat_guids: ['any;+;a', 'any;+;b'] });
  assert.equal(scope.includes('any;+;a'), true);
  assert.equal(scope.includes('any;+;b'), true);
  assert.equal(scope.includes('any;+;c'), false);
  assert.equal(createGroupScope({ group_scope: 'selected', target_chat_guids: [] }).includes('any;+;c'), false);
  assert.equal(createGroupScope({ group_scope: 'all', target_chat_guids: ['any;+;a'] }).includes('any;+;c'), true);
});
