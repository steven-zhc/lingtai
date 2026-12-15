---
ticket: 1787
title: "fix(cli): backlog draws each finding as a list of things, and
  accept/decline carry ✓/✗"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.828933
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/backlog.ts
  - apps/cli/unit/backlog.test.ts
  - apps/cli/unit/layout-624.test.ts
  - tickets/1787/design.md
landed: 2026-12-15
domain:
  - backlog
  - finding
  - backlog entry
  - describeEntry
  - renderBacklog
  - finish
  - decideFinding
  - Thing (output.ts list-of-things renderer)
  - backlog accept/decline outcome
summary: The `lingtai backlog` layout now draws each finding as a list-of-things
  entry through the shared `output.ts` renderer, with the key as an unbroken
  accent name and the facts aligned by the renderer instead of hand-written
  indents. `finish` outcomes and every refusal in `decideFinding` are prefixed
  with ✓/✗, and `--json` and command behaviour are unchanged.
---

# #1787 fix(cli): backlog draws each finding as a list of things, and accept/decline carry ✓/✗

- [design.md](design.md)
