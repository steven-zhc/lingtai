---
ticket: 1804
title: "fix(cli): token claude/copilot/codex print a heading, ✓/✗ verdicts and
  where the credential lives"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.6477
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/claude-token.ts
  - apps/cli/src/codex-token.ts
  - apps/cli/src/copilot-token.ts
  - apps/cli/unit/claude-token.test.ts
  - apps/cli/unit/codex-token.test.ts
  - apps/cli/unit/copilot-token.test.ts
  - tickets/1804/design.md
landed: 2026-12-15
domain:
  - lingtai token command (claude, copilot, codex)
  - claude token flow
  - copilot token flow
  - codex login flow
  - output.ts renderer (heading, keyValues, under, symbol)
  - credentials step (init/add)
  - token unit tests (claude, copilot, codex)
summary: "`lingtai token claude|copilot|codex` now prints a heading, `✓`/`✗`
  verdict lines, and a key/value block saying where the credential is kept, all
  drawn through `output.ts` and `symbol`/`paint`, with no secret values printed.
  The heading goes in each `…Command` entry point and the verdicts go in the
  `…Flow` functions, so `init`/`add`'s credentials step also gains them. Exit
  codes and command behaviour are unchanged, and `credential-steps.ts` is left
  alone."
---

# #1804 fix(cli): token claude/copilot/codex print a heading, ✓/✗ verdicts and where the credential lives

- [design.md](design.md)
