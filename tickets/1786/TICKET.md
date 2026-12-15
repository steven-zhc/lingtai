---
ticket: 1786
title: "fix(cli): pr's report draws its draft and open PR through output.ts,
  with 0121's glyphs and a closing next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 3.675546
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/pr.ts
  - apps/cli/src/verdict.ts
  - apps/cli/unit/ci-lines.test.ts
  - apps/cli/unit/pr-closing-next.test.ts
  - apps/cli/unit/pr-fix-lines.test.ts
  - apps/cli/unit/pr-local.test.ts
  - apps/cli/unit/pr-names.test.ts
  - apps/cli/unit/verdict.test.ts
  - tickets/1786/design.md
landed: 2026-12-15
domain:
  - PR report
  - Next PR draft
  - open PR
  - PR step
  - CI verdict
  - conflict wait (ours/theirs)
  - fixing wait
  - catch-up row
  - pr summary verdict
  - Verdict
summary: "`lingtai pr` now draws its report through `output.ts`: a heading, a
  `Next PR` table, the open PR as key/value with its steps as a table,
  `●`/`signal` for a wait on a person, `✗`/`fail` for red CI, muted ids and
  shas, and a closing `next:` line. The decision was to flatten the nested
  `ours`/`theirs` and fixing details into their own sections, keep `--json` and
  the command's behaviour unchanged, and give `pr summary` a separate text block
  after the verdict line instead of putting the whole summary on that line."
---

# #1786 fix(cli): pr's report draws its draft and open PR through output.ts, with 0121's glyphs and a closing next:

- [design.md](design.md)
