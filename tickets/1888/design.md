No design note is needed for #1888. The ticket already describes the whole change, and I checked it against the worktree:

- **Where the change goes:** `SEED_SHELL_PREFIX` is at `packages/sandbox/src/seed-shell.ts:21` and is currently `'export no_proxy= NO_PROXY=; unset CLAUDE_CODE_TMPDIR'`. The comment above it at `:14-20` says srt puts `HTTP(S)_PROXY` into the child's environment itself. Adding `NODE_USE_ENV_PROXY=1` to that same `export`, after `NO_PROXY=`, keeps the start that the existing test checks.
- **The test:** `packages/sandbox/unit/seed-shell.test.ts:123` checks that the script starts with `'export no_proxy= NO_PROXY=;'`. That stays true. The new assertion belongs beside `:124`'s `toContain('unset CLAUDE_CODE_TMPDIR')`, as `toContain('NODE_USE_ENV_PROXY=1')`.
- **A seed's own setting:** `seedShellScript` at `:24` puts the prefix on the line before the model's command. So a seed that sets the variable on its own command line still wins, as the ticket's Edges section says.

None of the ticket's edges is left undecided, so there is nothing to ask. No directory under `e2e/seeds` changes, so no frontmatter is needed either.
