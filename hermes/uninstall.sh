#!/bin/bash
# Removes the iMessage Bridge skill and MCP server from Hermes. The Bridge itself is not touched.
set -euo pipefail
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
hermes mcp remove imessage_bridge || true
if [ -d "$HERMES_HOME/skills/imessage-bridge" ]; then
  mv "$HERMES_HOME/skills/imessage-bridge" "$HOME/.Trash/imessage-bridge-skill-$(date +%Y%m%d-%H%M%S)"
  echo "Moved the skill to the Trash."
fi
echo "Restart Hermes (hermes gateway restart, or reopen the chat) to finish."
