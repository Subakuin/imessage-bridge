const test = require("node:test");
const assert = require("node:assert/strict");
const { formatForIMessage } = require("../imessage-format");

test("removes headings, emphasis, fences and horizontal rules", () => {
  const input = [
    "### 学习计划",
    "",
    "**先练听力**",
    "---",
    "```text",
    "hello",
    "```"
  ].join("\n");

  assert.equal(formatForIMessage(input), "学习计划\n\n先练听力\nhello");
});

test("converts markdown tables to readable list items", () => {
  const input = [
    "| 周 | 目标 & 内容 | 推荐资源 |",
    "|----|-------------|----------|",
    "| **1-2** | **发音**<br>• 学习 IPA | Rachel’s English |",
    "| 3-4 | 日常句型 | Duolingo |"
  ].join("\n");

  assert.equal(
    formatForIMessage(input),
    [
      "- 周：1-2；目标 & 内容：发音；• 学习 IPA；推荐资源：Rachel’s English",
      "- 周：3-4；目标 & 内容：日常句型；推荐资源：Duolingo"
    ].join("\n")
  );
});

test("keeps links readable without markdown syntax", () => {
  assert.equal(
    formatForIMessage("[东方财富](https://quote.eastmoney.com/)"),
    "东方财富（https://quote.eastmoney.com/）"
  );
});
