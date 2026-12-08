#!/bin/bash
# Hermes launches this as a stdio MCP server. Run with --check for a read-only self-test.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"

# Optional overrides (IMESSAGE_BRIDGE_ROOT, IMESSAGE_BRIDGE_NODE) live in .env next to this script.
if [ -f "$SCRIPT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

# Default: this kit sits in <bridge>/hermes/mcp.
export IMESSAGE_BRIDGE_ROOT="${IMESSAGE_BRIDGE_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd -P)}"
if [ ! -f "$IMESSAGE_BRIDGE_ROOT/bridge.js" ]; then
  echo "iMessage Bridge not found at $IMESSAGE_BRIDGE_ROOT" >&2
  echo "Set IMESSAGE_BRIDGE_ROOT in $SCRIPT_DIR/.env to the Bridge folder." >&2
  exit 1
fi

# Prefer the Node bundled with the offline Bridge package, then the system Node.
case "$(uname -m)" in
  arm64) ARCH=arm64 ;;
  *) ARCH=x64 ;;
esac
NODE_BIN="${IMESSAGE_BRIDGE_NODE:-}"
if [ -z "$NODE_BIN" ] && [ -x "$IMESSAGE_BRIDGE_ROOT/runtime/node-darwin-$ARCH/bin/node" ]; then
  NODE_BIN="$IMESSAGE_BRIDGE_ROOT/runtime/node-darwin-$ARCH/bin/node"
fi
if [ -z "$NODE_BIN" ]; then
  for candidate in "$(command -v node 2>/dev/null || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then NODE_BIN="$candidate"; break; fi
  done
fi
if [ -z "$NODE_BIN" ]; then
  echo "Node.js 22.5+ not found. Use the offline Bridge package (it bundles Node) or set IMESSAGE_BRIDGE_NODE." >&2
  exit 1
fi
if ! "$NODE_BIN" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=5)?0:1)'; then
  echo "Node.js 22.5+ is required; $NODE_BIN is $("$NODE_BIN" --version)." >&2
  exit 1
fi
export PATH="$(dirname "$NODE_BIN"):/usr/bin:/bin:/usr/sbin:/sbin"

case "${1:-}" in
  --check) exec "$NODE_BIN" "$SCRIPT_DIR/server.js" --check ;;
  --help|-h)
    echo "Usage:"
    echo "  ./start_mcp_stdio.sh --check   read-only self-test"
    echo "  Register this script as a stdio MCP server command in Hermes."
    exit 0 ;;
  "") ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac

if [ -t 0 ]; then
  echo "This is a stdio MCP server for Hermes; it has no interactive prompt." >&2
  echo "Run ./start_mcp_stdio.sh --check to test it, or let Hermes start it." >&2
  exit 2
fi

exec "$NODE_BIN" "$SCRIPT_DIR/server.js"
