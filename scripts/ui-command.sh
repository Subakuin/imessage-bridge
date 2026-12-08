#!/bin/bash
set -uo pipefail
BRIDGE_UI_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd -- "$BRIDGE_UI_ROOT"
case "$(uname -m)" in arm64) BRIDGE_UI_ARCH=arm64 ;; x86_64) BRIDGE_UI_ARCH=x64 ;; *) BRIDGE_UI_ARCH=unknown ;; esac
BRIDGE_UI_NODE="$BRIDGE_UI_ROOT/runtime/node-darwin-$BRIDGE_UI_ARCH/bin/node"
if [[ ! -x "$BRIDGE_UI_NODE" ]]; then
  BRIDGE_UI_NODE="$(command -v node || true)"
fi
if [[ -z "$BRIDGE_UI_NODE" || ! -x "$BRIDGE_UI_NODE" ]]; then
  for BRIDGE_UI_CANDIDATE in "$HOME/.hermes/node/bin/node" "$HOME/.local/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$BRIDGE_UI_CANDIDATE" ]]; then BRIDGE_UI_NODE="$BRIDGE_UI_CANDIDATE"; break; fi
  done
fi
BRIDGE_UI_EXIT=0
BRIDGE_UI_MODE="${1:-start}"
if [[ -z "$BRIDGE_UI_NODE" || ! -x "$BRIDGE_UI_NODE" ]]; then
  echo "未找到 Node.js。请使用包含 runtime 的离线包或安装 Node.js 22.5+。"
  BRIDGE_UI_EXIT=1
elif [[ "$BRIDGE_UI_MODE" == "stop" ]]; then
  "$BRIDGE_UI_NODE" scripts/stop-config-ui.js || BRIDGE_UI_EXIT=$?
elif [[ "$BRIDGE_UI_MODE" == "setup" ]]; then
  "$BRIDGE_UI_NODE" scripts/setup.js || BRIDGE_UI_EXIT=$?
elif [[ "$BRIDGE_UI_MODE" == "start" || "$BRIDGE_UI_MODE" == "bridge" ]]; then
  if [[ ! -f config/app.json || ! -f .env ]]; then
    "$BRIDGE_UI_NODE" scripts/offline-bootstrap.js || BRIDGE_UI_EXIT=$?
  fi
  if [[ "$BRIDGE_UI_EXIT" == 0 ]]; then
    BRIDGE_UI_TARGET=ui
    if [[ "$BRIDGE_UI_MODE" == "bridge" ]]; then BRIDGE_UI_TARGET=bridge; fi
    BRIDGE_CONFIG_UI_OPEN="${BRIDGE_CONFIG_UI_OPEN:-1}" "$BRIDGE_UI_NODE" scripts/start-background.js "$BRIDGE_UI_TARGET" || BRIDGE_UI_EXIT=$?
  fi
  if [[ "$BRIDGE_UI_EXIT" == 0 ]]; then
    if [[ -t 0 && -t 1 && "${TERM_PROGRAM:-}" == "Apple_Terminal" && "${BRIDGE_KEEP_TERMINAL:-0}" != 1 ]]; then
      echo "启动成功，正在尝试自动关闭本次启动窗口；若窗口保留，可直接手动关闭，后台不受影响。"
      BRIDGE_LAUNCH_TTY="$(tty 2>/dev/null || true)"
      "$BRIDGE_UI_NODE" scripts/schedule-terminal-close.js "$BRIDGE_LAUNCH_TTY" "$$" || true
    fi
    exit 0
  fi
else
  echo "未知操作：$BRIDGE_UI_MODE（支持 start / bridge / stop / setup）。" >&2
  BRIDGE_UI_EXIT=1
fi
if [[ -t 0 && -t 1 ]]; then
  read -r -p "按回车关闭此窗口…" BRIDGE_UI_REPLY || true
fi
exit "$BRIDGE_UI_EXIT"
