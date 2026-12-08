const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { DebugStore, tableNameForSender } = require("../debug-store");

test("stores different senders in separate SQLite tables", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "imsg-debug-"));
  const filePath = path.join(directory, "debug.sqlite3");
  const store = new DebugStore(filePath);
  store.record("a@example.com", { text: "one", direction: "incoming" });
  store.record("b@example.com", { text: "two", direction: "incoming" });
  store.close();

  const db = new DatabaseSync(filePath, { readOnly: true });
  const a = db.prepare(`SELECT text FROM "${tableNameForSender("a@example.com")}"`).get();
  const b = db.prepare(`SELECT text FROM "${tableNameForSender("b@example.com")}"`).get();
  assert.equal(a.text, "one");
  assert.equal(b.text, "two");
  assert.equal(db.prepare("SELECT count(*) AS count FROM senders").get().count, 2);
  db.close();
  fs.rmSync(directory, { recursive: true, force: true });
});
