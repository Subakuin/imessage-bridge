const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isBridgeGeneratedMessage,
  mergeConversationMessages
} = require("../message-batching");

test("recognizes bridge replies without dropping ordinary own messages", () => {
  assert.equal(
    isBridgeGeneratedMessage(
      { is_from_me: true, text: "[AI Reply:]\nhello", message_id: "1" },
      "[AI Reply:]",
      new Set()
    ),
    true
  );
  assert.equal(
    isBridgeGeneratedMessage(
      { is_from_me: true, text: "我先问一下对方", message_id: "2" },
      "[AI Reply:]",
      new Set()
    ),
    false
  );
});

test("merges own and incoming messages with explicit roles", () => {
  const merged = mergeConversationMessages([
    {
      text: "这个方案今天能完成吗？",
      sender: "me",
      is_from_me: true,
      chat_guid: "iMessage;-;user@example.com"
    },
    {
      text: "需要到明天上午。",
      sender: "user@example.com",
      is_from_me: false,
      message_id: "TRIGGER-MESSAGE-GUID",
      trigger_keyword: "@AI",
      chat_guid: "iMessage;-;user@example.com"
    }
  ]);

  assert.match(merged.text, /我方用户已发送/);
  assert.match(merged.text, /对方来信：user@example\.com/);
  assert.match(merged.text, /只生成一条合并回复/);
  assert.equal(merged.batched_message_count, 2);
  assert.equal(merged.trigger_keyword, "@AI");
  assert.equal(merged.reply_to_message_id, "TRIGGER-MESSAGE-GUID");
});

test("turns an own-message interruption into replyable merged context", () => {
  const merged = mergeConversationMessages([
    {
      text: "补充：语气要简短一些。",
      sender: "me",
      is_from_me: true,
      chat_guid: "iMessage;-;user@example.com"
    }
  ]);

  assert.equal(merged.is_from_me, false);
  assert.match(merged.text, /我方用户已发送/);
});
