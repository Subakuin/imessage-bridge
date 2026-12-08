#!/bin/bash
BRIDGE_COMMAND_ROOT="$(cd -- "$(dirname -- "$0")" && pwd -P)"
exec /bin/bash "$BRIDGE_COMMAND_ROOT/scripts/ui-command.sh" bridge
