#!/bin/bash
# Shared by the offline package launchers. Never resolves a global Node install.
set -euo pipefail
BRIDGE_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "此离线包仅支持 macOS。" >&2
  exit 1
fi
BRIDGE_MAC_MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
if [[ "$BRIDGE_MAC_MAJOR" -lt 14 ]]; then
  echo "内置 imsg 需要 macOS 14 或更高版本。" >&2
  exit 1
fi
case "$(uname -m)" in
  arm64) BRIDGE_NODE_ARCH=arm64 ;;
  x86_64) BRIDGE_NODE_ARCH=x64 ;;
  *) echo "不支持的 CPU 架构。" >&2; exit 1 ;;
esac
BRIDGE_NODE_DIR="$BRIDGE_ROOT/runtime/node-darwin-$BRIDGE_NODE_ARCH/bin"
BRIDGE_NODE="$BRIDGE_NODE_DIR/node"
if [[ ! -x "$BRIDGE_NODE" ]]; then
  echo "缺少内置 Node.js：$BRIDGE_NODE。请完整解压离线包。" >&2
  exit 1
fi
export PATH="$BRIDGE_NODE_DIR:/usr/bin:/bin:/usr/sbin:/sbin"
cd -- "$BRIDGE_ROOT"
