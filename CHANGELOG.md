# Changelog

## 0.1.0 (2026-11-27)

- Initial release: `PreToolUse` command safety gate (`deny` / `force_ask` / `ask`), sandbox-aware permission preservation, `PreInvocation` per-turn git working-tree checkpoints under `refs/agent-guard/`, undoable rollback CLI, and `agent-guard` skill.
- Distribution: npm package `@echoqili/agent-guard` with a `npx` one-line installer (no Git required) that copies into `~/.gemini/config/plugins` and runs self-tests.
