#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { normalizeSender } = require("../debug-store");

const root = path.resolve(__dirname, "..");
const appConfig = JSON.parse(
  fs.readFileSync(path.join(root, "config", "app.json"), "utf8")
);
const databasePath = path.resolve(
  root,
  String(appConfig.debug_database?.path || "data/debug.sqlite3")
);
const command = String(process.argv[2] || "senders").toLowerCase();

if (!fs.existsSync(databasePath)) {
  console.error(`调试数据库尚未生成：${databasePath}`);
  console.error("启动 Bridge 并接收消息后再运行此命令。");
  process.exit(1);
}

const db = new DatabaseSync(databasePath, { readOnly: true });

try {
  if (command === "senders" || command === "tables") {
    const rows = db.prepare(`
      SELECT sender, table_name, created_at, updated_at
      FROM senders
      ORDER BY updated_at DESC
    `).all();
    console.log(JSON.stringify(rows, null, 2));
    process.exit(0);
  }

  if (command === "show") {
    const sender = normalizeSender(process.argv[3]);
    if (!process.argv[3]) {
      console.error("用法：npm run debug:show -- <发送者> [条数]");
      process.exit(1);
    }
    const limit = Math.min(1000, Math.max(1, Number(process.argv[4]) || 50));
    const mapping = db
      .prepare("SELECT table_name FROM senders WHERE sender_key = ?")
      .get(sender);
    if (!mapping) {
      console.error(`数据库中没有发送者：${process.argv[3]}`);
      process.exit(1);
    }
    const rows = db.prepare(`
      SELECT * FROM "${mapping.table_name}"
      ORDER BY id DESC
      LIMIT ${limit}
    `).all();
    console.log(JSON.stringify(rows.reverse(), null, 2));
    process.exit(0);
  }

  console.error("支持的命令：senders、show <发送者> [条数]");
  process.exit(1);
} finally {
  db.close();
}
