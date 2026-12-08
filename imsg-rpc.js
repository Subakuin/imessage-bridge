const { EventEmitter } = require("events");
const { spawn } = require("child_process");
const readline = require("readline");

class ImsgRpcError extends Error {
  constructor(message, code, data) {
    super(message);
    this.name = "ImsgRpcError";
    this.code = code;
    this.data = data;
  }
}

function normalizeImsgMessage(rawMessage) {
  const message = rawMessage && typeof rawMessage === "object"
    ? rawMessage
    : {};
  const chatId = Number.isInteger(message.chat_id) && message.chat_id > 0
    ? message.chat_id
    : null;
  const chatGuid = String(
    message.chat_guid || message.chat_identifier || ""
  ).trim();
  const participants = Array.isArray(message.participants)
    ? message.participants.map((value) => String(value).trim()).filter(Boolean)
    : [];
  const isGroupChat = Boolean(
    message.is_group || chatGuid.includes(";+;")
  );
  const sender = String(
    message.sender || (!isGroupChat ? participants[0] : "") || "unknown"
  ).trim();
  const rowId = Number.isInteger(message.id) ? message.id : null;
  const messageGuid = String(message.guid || "").trim();

  return {
    event_id:
      messageGuid ||
      (rowId !== null ? `imsg-row-${rowId}` : `imsg-event-${Date.now()}`),
    message_id: messageGuid || (rowId !== null ? String(rowId) : ""),
    chat_id: chatId,
    chat_guid: chatGuid || (chatId !== null ? `imsg-chat-id:${chatId}` : ""),
    group_name: String(message.chat_name || "").trim(),
    sender,
    text: String(message.text || ""),
    sent_at: message.created_at || new Date().toISOString(),
    is_from_me: Boolean(message.is_from_me),
    is_group_chat: isGroupChat
  };
}

function buildRichReplyArgs(target, text, replyToGuid) {
  const chatGuid = String(target?.chat_guid || "").trim();
  const replyTo = String(replyToGuid || "").trim();

  if (!chatGuid) throw new Error("原生引用回复需要 chat_guid");
  if (!replyTo) throw new Error("原生引用回复需要原消息 GUID");

  return [
    "send-rich",
    "--chat",
    chatGuid,
    "--text",
    String(text || ""),
    "--reply-to",
    replyTo,
    "--json"
  ];
}

class ImsgRpcClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.command = options.command || "imsg";
    this.requestTimeoutMs = Math.max(1000, options.requestTimeoutMs || 30000);
    this.debounceMs = Math.max(0, options.debounceMs || 500);
    this.bufferLimit = Math.min(
      4096,
      Math.max(1, options.bufferLimit || 256)
    );
    this.child = null;
    this.stdoutReader = null;
    this.pending = new Map();
    this.nextRequestId = 1;
    this.subscription = null;
    this.stopping = false;
  }

  async start() {
    if (this.child) {
      throw new Error("imsg RPC 已经启动");
    }

    this.stopping = false;
    const child = spawn(this.command, ["rpc"], {
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    this.stdoutReader = readline.createInterface({ input: child.stdout });
    this.stdoutReader.on("line", (line) => this.handleLine(line));
    child.stderr.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) this.emit("diagnostic", text);
    });
    child.once("error", (error) => this.handleProcessError(error));
    child.once("exit", (code, signal) => this.handleExit(code, signal));

    await new Promise((resolve, reject) => {
      const onSpawn = () => {
        cleanup();
        resolve();
      };
      const onError = (error) => {
        cleanup();
        reject(error);
      };
      const cleanup = () => {
        child.off("spawn", onSpawn);
        child.off("error", onError);
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });

    const status = await this.request("initialize", { protocol_version: 1 });
    if (!status?.database?.ready) {
      throw new Error(
        `imsg 无法读取 Messages 数据库：${status?.database?.error || "未知错误"}`
      );
    }

    await this.subscribe();
    this.emit("ready", status);
    return status;
  }

  async subscribe(sinceRowId = null) {
    const params = {
      attachments: false,
      include_reactions: false,
      debounce_ms: this.debounceMs,
      buffer_limit: this.bufferLimit
    };
    if (Number.isInteger(sinceRowId) && sinceRowId >= 0) {
      params.since_rowid = sinceRowId;
    }
    const watch = await this.request("watch.subscribe", params);
    this.subscription = watch.subscription;
    return watch;
  }

  request(method, params = {}) {
    if (!this.child || !this.child.stdin.writable) {
      return Promise.reject(new Error("imsg RPC 当前不可用"));
    }

    const id = this.nextRequestId++;
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params
    });

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`imsg RPC 请求超时：${method}`));
      }, this.requestTimeoutMs);

      this.pending.set(id, { method, resolve, reject, timeout });
      this.child.stdin.write(`${payload}\n`, (error) => {
        if (!error) return;
        clearTimeout(timeout);
        this.pending.delete(id);
        reject(error);
      });
    });
  }

  async sendMessage(target, text) {
    const params = { text };
    if (Number.isInteger(target?.chat_id) && target.chat_id > 0) {
      params.chat_id = target.chat_id;
    } else if (target?.chat_guid) {
      params.chat_guid = target.chat_guid;
    } else {
      throw new Error("缺少 chat_id/chat_guid，无法通过 imsg 发送消息");
    }

    return this.request("send", params);
  }

  async sendThreadedReply(target, text, replyToGuid) {
    const args = buildRichReplyArgs(target, text, replyToGuid);

    return new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      const child = spawn(this.command, args, {
        stdio: ["ignore", "pipe", "pipe"]
      });
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve(result);
      };
      const timeout = setTimeout(() => {
        finish(new Error("imsg 原生引用回复超时"));
        child.kill();
      }, this.requestTimeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.once("error", (error) => finish(error));
      child.once("close", (code, signal) => {
        if (code !== 0) {
          const details = stderr.trim() || stdout.trim() || `code=${code}`;
          finish(
            new Error(
              `imsg 原生引用回复失败${signal ? `（${signal}）` : ""}：${details}`
            )
          );
          return;
        }

        const output = stdout.trim();
        if (!output) return finish(null, { ok: true });
        try {
          return finish(null, JSON.parse(output));
        } catch {
          return finish(null, { ok: true, raw: output });
        }
      });
    });
  }

  handleLine(line) {
    let payload;
    try {
      payload = JSON.parse(line);
    } catch (error) {
      this.emit("protocol-error", new Error(`imsg 输出不是有效 JSON：${error.message}`));
      return;
    }

    if (payload.id !== undefined && payload.id !== null) {
      const pending = this.pending.get(payload.id);
      if (!pending) return;
      clearTimeout(pending.timeout);
      this.pending.delete(payload.id);
      if (payload.error) {
        pending.reject(
          new ImsgRpcError(
            payload.error.message || `${pending.method} 调用失败`,
            payload.error.code,
            payload.error.data
          )
        );
      } else {
        pending.resolve(payload.result);
      }
      return;
    }

    if (payload.method === "message" && payload.params?.message) {
      this.emit("message", normalizeImsgMessage(payload.params.message));
      return;
    }

    if (payload.method === "watch.overflow") {
      this.emit("overflow", payload.params || {});
    }
  }

  rejectPending(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pending.clear();
  }

  handleProcessError(error) {
    this.rejectPending(error);
    this.stdoutReader?.close();
    this.stdoutReader = null;
    this.child = null;
    this.subscription = null;
    this.emit("process-error", error);
  }

  handleExit(code, signal) {
    const wasStopping = this.stopping;
    this.rejectPending(
      new Error(`imsg RPC 已退出：code=${code ?? "null"}, signal=${signal || "none"}`)
    );
    this.stdoutReader?.close();
    this.stdoutReader = null;
    this.child = null;
    this.subscription = null;
    if (!wasStopping) this.emit("exit", { code, signal });
  }

  async stop() {
    this.stopping = true;
    const child = this.child;
    if (!child) return;

    if (this.subscription !== null && child.stdin.writable) {
      try {
        await this.request("watch.unsubscribe", {
          subscription: this.subscription
        });
      } catch {
        // 子进程可能已经退出，继续关闭即可。
      }
    }

    if (child.stdin.writable) child.stdin.end();
  }
}

module.exports = {
  buildRichReplyArgs,
  ImsgRpcClient,
  ImsgRpcError,
  normalizeImsgMessage
};
