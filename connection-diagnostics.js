const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

// launchd starts the background service directly, so macOS checks the Node
// binary itself. In a foreground run it checks the terminal app instead.
function fullDiskAccessHint({ env = process.env, execPath = process.execPath, label = "com.local.imessage-hermes-bridge" } = {}) {
  return env.XPC_SERVICE_NAME === label
    ? `请在“系统设置 → 隐私与安全性 → 完全磁盘访问权限”中添加并开启后台服务使用的 Node：${execPath}（只授权终端无效）`
    : "请确认已安装 imsg，并在“系统设置 → 隐私与安全性 → 完全磁盘访问权限”中授权当前终端应用，然后完全退出并重新打开它";
}

// Node reports every connection failure as "fetch failed" and hides the reason in cause.
function describeFetchError(error, { label = "模型服务", url } = {}) {
  if (error?.message !== "fetch failed") return error;
  const cause = error.cause || {};
  const code = cause.code || cause.errors?.[0]?.code || "";
  const target = new URL(url);
  const local = LOCAL_HOSTS.has(target.hostname);
  const hint = code === "ECONNREFUSED" && local
    ? "；该服务没有运行，请先启动它（Hermes：hermes gateway run；Ollama：ollama serve）"
    : "；请检查服务地址和网络";
  // origin only: a base_url may carry credentials or query values.
  return new Error(`无法连接 ${label}（${target.origin}）：${code || cause.message || "连接失败"}${hint}`, { cause: error });
}

module.exports = { fullDiskAccessHint, describeFetchError };
