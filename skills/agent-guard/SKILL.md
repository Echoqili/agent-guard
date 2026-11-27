---
name: agent-guard
description: Inspect and roll back the automatic per-turn git checkpoints taken by the agent-guard plugin, and explain its command blocks. Use when the user asks what the agent changed this turn, wants to undo or roll back agent edits, wants a manual snapshot, or a command was blocked or prompted by agent-guard.
---

# agent-guard

The plugin does two things automatically:

1. **Command gate** (`PreToolUse` on `run_command`): denies catastrophic
   commands (killing Antigravity, deleting a drive/system/home root,
   formatting disks), forces a prompt for history-destroying ones
   (`git push --force`, `git reset --hard`, `git clean -f`, `git branch -D`,
   `DROP TABLE`, `npm publish`, system settings), and asks before recursive
   deletes and `curl | sh` style remote scripts.
2. **Per-turn checkpoint** (`PreInvocation`): at the first model call of each
   turn, if the workspace is a git repo, it snapshots the whole working copy
   (tracked + untracked, minus ignored) as a commit under `refs/agent-guard/`.
   It never touches the user's branch, index, stash or working tree. Unchanged
   trees are not duplicated; the newest 50 are kept.

## Commands

The script is `scripts/guard.mjs` in the plugin root (two directories above
this file). Run it from the workspace, or pass `--dir <repo>`:

```
node "<plugin>/scripts/guard.mjs" list                 # numbered, newest first
node "<plugin>/scripts/guard.mjs" diff [1|<id>]        # checkpoint vs. current working copy (default: latest)
node "<plugin>/scripts/guard.mjs" restore <1|<id>>     # make the working copy match the checkpoint
node "<plugin>/scripts/guard.mjs" snapshot "<label>"   # manual checkpoint
```

## Rules

- "What did you change this turn?": run `diff 1` (the latest checkpoint is the
  start of the current turn) and summarise the file list.
- Before `restore`, always show `diff` for the target and get the user's
  explicit confirmation. Restore deletes files created after the checkpoint.
- `restore` first saves the current state as a new checkpoint and prints its
  id. Tell the user that id so they can undo the restore.
- Never roll back with `git reset --hard`, `git checkout .` or `git clean`;
  use `restore`.
- Checkpoints only exist for git repos. If the workspace is not one, say so and
  suggest `git init`.
- When a command was denied, do not rephrase it to slip past the gate. Explain
  the risk and let the user run it in their own terminal if they really want.
- Remove all checkpoints of a repo (only when asked):
  `git for-each-ref --format="%(refname)" refs/agent-guard/` then
  `git update-ref -d <ref>` for each.
