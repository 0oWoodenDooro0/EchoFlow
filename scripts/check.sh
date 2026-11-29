#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> [rust-core] cargo fmt --check"
cargo fmt --check

echo "==> [rust-core] ADR-0001 dependency boundary check (echoflow-core stays Tauri/OS-GUI-free)"
"$ROOT_DIR/scripts/check-core-deps.sh"

echo "==> [rust-core] cargo clippy"
cargo clippy --workspace --all-targets --all-features -- -D warnings

echo "==> [rust-core] cargo test"
cargo test --workspace --all-features

echo "==> [frontend] lint, test, build"
(
  cd apps/desktop
  npm run lint
  npm test
  npm run build
)

echo "==> [tauri-desktop] cargo fmt --check"
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check

echo "==> [tauri-desktop] cargo clippy"
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings

echo "All checks passed."
