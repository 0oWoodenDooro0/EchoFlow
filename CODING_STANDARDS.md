# EchoFlow Coding Standards

Standards enforced during code review. Mechanical checks (`cargo fmt`, `cargo clippy -D warnings`, `echoflow-core` Tauri-free dependency check, `biome lint`, `tsc`) are enforced by `./scripts/check.sh` and CI; this file covers judgement calls that linters cannot catch.

## Architecture & Boundaries

- **Platform integration belongs behind `PlatformAdapter` (ADR-0001)**: Even when a dependency is technically allowed, keep OS-specific audio, hotkey, clipboard, and keyring behavior in `apps/desktop/src-tauri` behind `PlatformAdapter` traits rather than leaking platform assumptions into `crates/echoflow-core`.
- **Single source of truth**: Do not duplicate domain validation rules, capability probes, or IPC type definitions across modules or between Rust and TypeScript. Keep one authoritative implementation and delegate to it.

## Clarity & Decomposition

- **Keep orchestration handlers focused**: Break long state-machine or event-loop handlers (e.g., >100 lines with multiple phases) into named helper methods per phase rather than nesting deeply in one function.
- **No silent degradation**: Every fallback path (missing microphone, unavailable Secret Service, unsupported display-server insertion, mid-stream disconnect salvage) must emit a structured `DEGRADED` log and surface actionable user feedback when relevant.

## Domain Language

- **Use canonical terms from `GLOSSARY.md`**: Prefer `Dictation Session`, `Push-to-Talk Hotkey`, `Draft Transcript`, `Final Transcript`, `Text Insertion`, `Fallback Delivery`, `Clipboard Preservation`, `Custom Vocabulary`, `History Entry`, and `Provider Credential` in code, IPC names, and UI copy. Avoid avoided synonyms listed in `GLOSSARY.md`.
