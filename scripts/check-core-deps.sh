#!/usr/bin/env bash
set -euo pipefail

tree_output="$(cargo tree -p echoflow-core --edges normal --prefix none)"
if printf '%s\n' "$tree_output" | grep -E '^(tauri|cpal|arboard|keyring|rdev|enigo|gtk|webkit2gtk) '; then
  echo "ERROR: crates/echoflow-core must not depend on Tauri or OS GUI/audio/keyring crates (ADR-0001)." >&2
  exit 1
fi
