const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

function normalizeSender(sender) {
  return String(sender || "unknown").trim().toLowerCase() || "unknown";
}

function tableNameForSender(sender) {
  const digest = crypto
    .createHash("sha256")
    .update(normalizeSender(sender))
    .digest("hex")
    .slice(0, 20);
  return `sender_${digest}`;
}

class DebugStore {
  constructor(filePath, { enabled = true } = {}) {
    this.enabled = Boolean(enabled);
    this.filePath = path.resolve(filePath);
    this.db = null;
    this.senderTables = new Map();
    this.insertStatements = new Map();
    this.walSecured = false;

    if (!this.enabled) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    fs.chmodSync(path.dirname(this.filePath), 0o700);
    this.db = new DatabaseSync(this.filePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS senders (
        sender_key TEXT PRIMARY KEY,
        sender TEXT NOT NULL,
        table_name TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.upsertSender = this.db.prepare(`
      INSERT INTO senders (sender_key, sender, table_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(sender_key) DO UPDATE SET
        sender = excluded.sender,
        updated_at = excluded.updated_at
    `);
    this.secureFiles();
  }

  secureFiles() {
    for (const filePath of [
      this.filePath,
      `${this.filePath}-wal`,
      `${this.filePath}-shm`
    ]) {
      if (fs.existsSync(filePath)) fs.chmodSync(filePath, 0o600);
    }
  }

  ensureSender(sender) {
    if (!this.db) return "";
    const normalized = normalizeSender(sender);
    const tableName = tableNameForSender(normalized);
    const now = new Date().toISOString();

    this.upsertSender.run(normalized, String(sender || "unknown"), tableName, now, now);

    // 每个发送者的表只需创建一次，之后复用缓存的插入语句。
    if (this.senderTables.has(normalized)) return tableName;

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS "${tableName}" (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        event_type TEXT NOT NULL,
        direction TEXT NOT NULL,
        message_id TEXT,
        chat_guid TEXT,
        text TEXT,
        trigger_keyword TEXT,
        prompt_route TEXT,
        hermes_session_id TEXT,
        status TEXT,
        metadata_json TEXT
      )
    `);
    this.senderTables.set(normalized, tableName);
    return tableName;
  }

  record(sender, event = {}) {
    if (!this.db) return;
    const tableName = this.ensureSender(sender);
    const metadata = event.metadata === undefined
      ? null
      : JSON.stringify(event.metadata);

    let insert = this.insertStatements.get(tableName);
    if (!insert) {
      insert = this.db.prepare(`
        INSERT INTO "${tableName}" (
          created_at, event_type, direction, message_id, chat_guid, text,
          trigger_keyword, prompt_route, hermes_session_id, status, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      this.insertStatements.set(tableName, insert);
    }

    insert.run(
      event.createdAt || new Date().toISOString(),
      String(event.eventType || "message"),
      String(event.direction || "internal"),
      event.messageId ? String(event.messageId) : null,
      event.chatGuid ? String(event.chatGuid) : null,
      event.text === undefined ? null : String(event.text),
      event.triggerKeyword ? String(event.triggerKeyword) : null,
      event.promptRoute ? String(event.promptRoute) : null,
      event.hermesSessionId ? String(event.hermesSessionId) : null,
      event.status ? String(event.status) : null,
      metadata
    );

    // -wal 文件在首次写入时才创建，此后无需每次 chmod。
    if (!this.walSecured) {
      this.secureFiles();
      this.walSecured = true;
    }
  }

  close() {
    this.db?.close();
    this.db = null;
    this.senderTables.clear();
    this.insertStatements.clear();
  }
}

module.exports = { DebugStore, normalizeSender, tableNameForSender };
