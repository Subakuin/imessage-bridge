const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createForwardingRouter,
  renderForwardedMessage
} = require("../message-forwarding");

test("matches source groups and ignores own messages by default", () => {
  const router = createForwardingRouter({
    enabled: true,
    routes: [
      {
        name: "Example",
        source_chat_guids: ["iMessage;+;source"],
        target_chat_guids: ["iMessage;+;target"]
      }
    ]
  });
  const incoming = {
    chat_guid: "imessage;+;SOURCE",
    is_group_chat: true,
    is_from_me: false
  };

  assert.equal(router.match(incoming).length, 1);
  assert.equal(router.match({ ...incoming, is_from_me: true }).length, 0);
  assert.deepEqual(router.routes[0].targetChatGuids, ["iMessage;+;target"]);
});

test("renders the standard forwarding message", () => {
  const text = renderForwardedMessage(
    {
      group_name: "示例制造群",
      sender: "sender@example.com",
      text: "OK"
    },
    {}
  );

  assert.equal(
    text,
    "[转发自 示例制造群]\n发送者：sender@example.com\n消息：OK"
  );
});
