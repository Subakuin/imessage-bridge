const test = require("node:test");
const assert = require("node:assert/strict");
const { parseChatCompletionsSse } = require("../openai-sse");

test("assembles OpenAI chat-completion SSE content", async () => {
  const response = new Response(
    [
      'data: {"choices":[{"delta":{"role":"assistant"},"finish_reason":null}]}',
      "",
      'event: hermes.tool.progress\ndata: {"status":"running"}',
      "",
      'data: {"choices":[{"delta":{"content":"hello "},"finish_reason":null}]}',
      "",
      'data: {"choices":[{"delta":{"content":"world"},"finish_reason":null}]}',
      "",
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"total_tokens":3}}',
      "",
      "data: [DONE]",
      ""
    ].join("\n")
  );

  const result = await parseChatCompletionsSse(response);
  assert.equal(result.choices[0].message.content, "hello world");
  assert.equal(result.usage.total_tokens, 3);
});
