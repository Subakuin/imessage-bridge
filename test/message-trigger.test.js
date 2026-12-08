const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createTriggerRouter,
  findTriggerKeyword,
  stripTriggerKeywords
} = require("../message-trigger");

test("matches configured trigger keywords case-insensitively", () => {
  assert.equal(findTriggerKeyword("请问 @ai 今天几号", ["@AI"]), "@AI");
  assert.equal(findTriggerKeyword("普通消息", ["@AI"]), "");
});

test("strips trigger keyword before sending user content to the model", () => {
  assert.equal(stripTriggerKeywords("@AI  帮我总结", ["@AI"]), "帮我总结");
});

test("uses a group-specific trigger rule before the default", () => {
  const router = createTriggerRouter({
    default: {
      enabled: true,
      keywords: ["@AI"],
      case_sensitive: false,
      strip_keyword: true
    },
    routes: [
      {
        name: "engineering",
        chat_guids: ["iMessage;+;group-123"],
        is_group_chat: true,
        keywords: ["@工程助手"]
      }
    ]
  });

  const group = router.resolve({
    chat_guid: "imessage;+;GROUP-123",
    is_group_chat: true
  });
  const other = router.resolve({
    chat_guid: "imessage;+;other",
    is_group_chat: true
  });
  assert.equal(group.name, "engineering");
  assert.deepEqual(group.keywords, ["@工程助手"]);
  assert.deepEqual(other.keywords, ["@AI"]);
});
