const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const {
  buildRichReplyArgs,
  ImsgRpcClient,
  normalizeImsgMessage
} = require("../imsg-rpc");

test("builds an imsg send-rich reply command", () => {
  assert.deepEqual(
    buildRichReplyArgs(
      { chat_guid: "iMessage;+;chat123" },
      "reply",
      "SOURCE-GUID"
    ),
    [
      "send-rich",
      "--chat",
      "iMessage;+;chat123",
      "--text",
      "reply",
      "--reply-to",
      "SOURCE-GUID",
      "--json"
    ]
  );
});

test("normalizes an imsg direct message", () => {
  assert.deepEqual(
    normalizeImsgMessage({
      id: 42,
      chat_id: 7,
      chat_guid: "iMessage;-;user@example.com",
      chat_identifier: "user@example.com",
      participants: ["user@example.com"],
      guid: "MESSAGE-GUID",
      sender: "user@example.com",
      is_from_me: false,
      text: "hello",
      created_at: "2026-08-14T00:00:00Z",
      is_group: false
    }),
    {
      event_id: "MESSAGE-GUID",
      message_id: "MESSAGE-GUID",
      chat_id: 7,
      chat_guid: "iMessage;-;user@example.com",
      group_name: "",
      sender: "user@example.com",
      text: "hello",
      sent_at: "2026-08-14T00:00:00Z",
      is_from_me: false,
      is_group_chat: false
    }
  );
});

test("normalizes an imsg group message", () => {
  const message = normalizeImsgMessage({
    id: 43,
    chat_id: 8,
    chat_guid: "iMessage;+;chat123",
    chat_name: "Engineering",
    participants: ["one@example.com", "two@example.com"],
    sender: "one@example.com",
    text: "status?",
    is_group: true
  });

  assert.equal(message.chat_id, 8);
  assert.equal(message.chat_guid, "iMessage;+;chat123");
  assert.equal(message.group_name, "Engineering");
  assert.equal(message.sender, "one@example.com");
  assert.equal(message.is_group_chat, true);
});

test("falls back to a direct participant when sender is empty", () => {
  const message = normalizeImsgMessage({
    id: 44,
    chat_id: 9,
    chat_guid: "SMS;-;+15551234567",
    participants: ["+15551234567"],
    text: "hello"
  });

  assert.equal(message.sender, "+15551234567");
});

test("starts RPC, receives a notification and sends a reply", async () => {
  const client = new ImsgRpcClient({
    command: path.join(__dirname, "fixtures", "fake-imsg"),
    requestTimeoutMs: 5000
  });
  const notification = new Promise((resolve) => {
    client.once("message", resolve);
  });

  const status = await client.start();
  assert.equal(status.database.ready, true);

  const message = await notification;
  assert.equal(message.message_id, "FAKE-MESSAGE");
  assert.equal(message.chat_id, 5);

  const sent = await client.sendMessage(message, "reply");
  assert.deepEqual(sent, { ok: true, id: 101, guid: "FAKE-SEND" });

  const threaded = await client.sendThreadedReply(
    { ...message, chat_guid: "iMessage;+;chat123" },
    "threaded reply",
    "SOURCE-GUID"
  );
  assert.deepEqual(threaded, {
    ok: true,
    id: 102,
    guid: "FAKE-RICH-SEND",
    reply_to: "SOURCE-GUID"
  });
  await client.stop();
});
