const test = require("node:test");
const assert = require("node:assert/strict");
const { createModelRouter } = require("../model-routing");

const router = createModelRouter({
  enabled: true,
  sticky_minutes: 90,
  local_max_chars: 80
});

test("routes short casual chat to local", () => {
  const decision = router.decide({ text: "晚上吃什么好？" });
  assert.equal(decision.route, "local");
  assert.deepEqual(decision.candidates, ["local", "nvidia", "openai"]);
});

test("routes code and technical education to OpenAI", () => {
  for (const text of [
    "帮我分析这段 Python 代码为什么报错",
    "用通俗的话科普一下 CPU 和 GPU 的区别",
    "HTTP 502 是什么意思？",
    "npm test 失败了"
  ]) {
    assert.equal(router.decide({ text }).route, "openai", text);
  }
});

test("routes complex nontechnical requests to NVIDIA", () => {
  assert.equal(
    router.decide({ text: "请从多个角度比较这两个旅行方案的利弊" }).route,
    "nvidia"
  );
});

test("explicit prefixes override classification and are stripped", () => {
  const decision = router.decide({ text: "/local: 帮我写 Python 代码" });
  assert.equal(decision.route, "local");
  assert.equal(decision.text, "帮我写 Python 代码");
  assert.equal(decision.reason, "explicit");
});

test("short follow-up inherits the recent route", () => {
  const decision = router.decide({
    text: "为什么？",
    previousRoute: "openai",
    previousRouteAt: new Date(Date.now() - 5 * 60 * 1000).toISOString()
  });
  assert.equal(decision.route, "openai");
  assert.equal(decision.reason, "follow-up");
});

test("technical signal overrides sticky nontechnical route", () => {
  const decision = router.decide({
    text: "那 Python 的 async 原理呢？",
    previousRoute: "local",
    previousRouteAt: new Date().toISOString()
  });
  assert.equal(decision.route, "openai");
});

test('invalid profile paths and inherited route names cannot become candidates', () => {
  assert.throws(() => createModelRouter({ routes: { local: { provider: '../private' } } }), /名称无效/);
  const safe = createModelRouter({ default_route: '__proto__', routes: { local: { fallbacks: ['__proto__', 'openai'] } } });
  assert.equal(safe.config.defaultRoute, 'local');
  assert.deepEqual(safe.decide({ text: '你好' }).candidates, ['local', 'openai']);
});
