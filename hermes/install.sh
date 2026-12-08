#!/bin/bash
# Installs the iMessage Bridge skill and MCP server into Hermes Agent.
#   ./install.sh                  install with approval required for write actions
#   ./install.sh --trust full     let Hermes run start/stop/config changes without asking
#   ./install.sh --bridge-root /path/to/imessage-bridge
# Respects HERMES_HOME (default ~/.hermes). Safe to run again to update.
set -euo pipefail

KIT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
SERVER_NAME=imessage_bridge
SKILL_NAME=imessage-bridge
TRUST=untrusted

while [ $# -gt 0 ]; do
  case "$1" in
    --trust) TRUST="${2:?--trust needs full or untrusted}"; shift 2 ;;
    --bridge-root) BRIDGE_ROOT_ARG="${2:?--bridge-root needs a folder}"; shift 2 ;;
    -h|--help) sed -n 2,7p "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
case "$TRUST" in full|untrusted) ;; *) echo "--trust must be full or untrusted" >&2; exit 2 ;; esac

if ! command -v hermes >/dev/null 2>&1; then
  echo "The hermes command was not found. Install Hermes Agent first, or follow the manual steps in README.md." >&2
  exit 1
fi

LAUNCHER="$KIT_DIR/mcp/start_mcp_stdio.sh"
chmod +x "$LAUNCHER"

if [ -n "${BRIDGE_ROOT_ARG:-}" ]; then
  BRIDGE_ROOT_ARG="$(cd "$BRIDGE_ROOT_ARG" && pwd -P)"
  printf 'IMESSAGE_BRIDGE_ROOT=%q\n' "$BRIDGE_ROOT_ARG" > "$KIT_DIR/mcp/.env"
  echo "• Bridge folder set to $BRIDGE_ROOT_ARG"
fi

echo "• Checking the MCP server…"
"$LAUNCHER" --check

echo "• Installing the skill into $HERMES_HOME/skills/$SKILL_NAME"
SKILL_DEST="$HERMES_HOME/skills/$SKILL_NAME"
mkdir -p "$SKILL_DEST"
if [ -f "$SKILL_DEST/SKILL.md" ] && ! cmp -s "$KIT_DIR/skills/$SKILL_NAME/SKILL.md" "$SKILL_DEST/SKILL.md"; then
  BACKUP="$SKILL_DEST/SKILL.md.bak-$(date +%Y%m%d-%H%M%S)"
  cp "$SKILL_DEST/SKILL.md" "$BACKUP"
  echo "  Kept your previous version as $BACKUP"
fi
cp "$KIT_DIR/skills/$SKILL_NAME/SKILL.md" "$SKILL_DEST/SKILL.md"

echo "• Registering the MCP server as \"$SERVER_NAME\" (trust: $TRUST)"
hermes config set "mcp_servers.$SERVER_NAME.command" "$LAUNCHER" >/dev/null
hermes config set "mcp_servers.$SERVER_NAME.timeout" 120 >/dev/null
hermes config set "mcp_servers.$SERVER_NAME.connect_timeout" 60 >/dev/null
hermes config set "mcp_servers.$SERVER_NAME.trust" "$TRUST" >/dev/null

echo "• Testing the connection from Hermes…"
hermes mcp test "$SERVER_NAME"

cat <<MSG

Done. Next:
  1. Restart Hermes so it loads the new tools:
       hermes gateway restart        (if you use the gateway / messaging apps)
     or quit and reopen any running "hermes" chat.
  2. Try asking Hermes: "Is my iMessage bridge running?"

MSG
if [ "$TRUST" = untrusted ]; then
  echo "Hermes will ask before it starts/stops the Bridge or changes settings."
  echo "To skip those approvals: ./install.sh --trust full"
fi
