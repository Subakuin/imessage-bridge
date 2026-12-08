const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  loadProviderConfig,
  loadRuntimeConfig,
  normalizeProfileName
} = require("../config-loader");

function createConfigRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "imessage-config-"));
  fs.mkdirSync(path.join(root, "providers"));
  fs.writeFileSync(path.join(root, "app.json"), JSON.stringify({ messages: {} }));
  fs.writeFileSync(
    path.join(root, "providers", "hermes.json"),
    JSON.stringify({ type: "openai-compatible", model: "hermes-agent" })
  );
  return root;
}

test("loads the selected provider profile", () => {
  const root = createConfigRoot();
  const result = loadRuntimeConfig("hermes", { configRoot: root });
  assert.equal(result.profileName, "hermes");
  assert.equal(result.provider.type, "openai-compatible");
  assert.equal(result.provider.model, "hermes-agent");
});

test("loads an additional provider without reloading app config", () => {
  const root = createConfigRoot();
  const result = loadProviderConfig("hermes", { configRoot: root });
  assert.equal(result.profileName, "hermes");
  assert.equal(result.provider.model, "hermes-agent");
  assert.equal(result.app, undefined);
});

test("rejects traversal in provider profile names", () => {
  assert.throws(() => normalizeProfileName("../secret"), /配置名无效/);
});

test("rejects unsupported provider types", () => {
  const root = createConfigRoot();
  fs.writeFileSync(
    path.join(root, "providers", "hermes.json"),
    JSON.stringify({ type: "unknown" })
  );
  assert.throws(
    () => loadRuntimeConfig("hermes", { configRoot: root }),
    /type 无效/
  );
});
