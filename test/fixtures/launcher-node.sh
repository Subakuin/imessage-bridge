#!/bin/bash
# Fake runtime used only in a temporary launcher test directory.
echo "fixture-node:$*"
if [[ "${FIXTURE_LAUNCH_FAIL:-0}" == 1 ]]; then
  echo "fixture startup failure" >&2
  exit 7
fi
case "$1" in
  scripts/start-background.js|scripts/offline-bootstrap.js) exit 0 ;;
  *) echo "unexpected launcher call" >&2; exit 91 ;;
esac
