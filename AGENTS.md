## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues for `0oWoodenDooro0/EchoFlow` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Verification & debugging

- Run `./scripts/check.sh` before committing or opening a PR (`Cargo.toml` excludes `apps/desktop/src-tauri`, so `--workspace` alone skips the desktop crate).
- Enable local pre-commit guardrails with `git config core.hooksPath .githooks`.
- Run with `RUST_LOG=echoflow_core=debug` to capture Gemini Live frames and controller state transitions without temporary debug edits.
