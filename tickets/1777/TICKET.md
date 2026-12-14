---
ticket: 1777
title: "fix(cli): events opens with a heading line"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 0.770558
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/events.ts
  - apps/cli/unit/events.test.ts
  - tickets/1777/design.md
landed: 2026-12-14
domain:
  - renderEvents
  - heading
summary: "`lingtai events` now opens with a `heading('events')` line and a blank
  line, matching ADR 0121 §1, and the rest of its output is unchanged. The
  change is limited to `renderEvents`: `renderEvent` (the single-event view) and
  `--json` are left alone, and the existing `renderEvents(small)` unit test is
  extended to check the heading in plain mode."
---

# #1777 fix(cli): events opens with a heading line

- [design.md](design.md)
