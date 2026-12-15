---
ticket: 1795
title: "fix(cli): pause and resume print a table of projects and one ✓ line, a
  pause in held"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.392452
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/project-pause.ts
  - apps/cli/unit/project-pause-render.test.ts
  - apps/cli/unit/project-pause.test.ts
  - tickets/1795/design.md
landed: 2026-12-15
domain:
  - project pause
  - project resume
  - ProjectPauseOptions
  - pauseLines
  - resumeLines
  - output.ts table renderer
  - held paint
  - muted paint
  - setup pause (lift)
  - ProjectPaused event
  - ProjectResumed event
summary: "`lingtai pause` and `lingtai resume` now draw their output as a
  `PROJECT  STATE` table through `output.ts`, with a person's pause shown as
  `held`, the clock `muted`, and one closing `✓ paused` or `✓ resumed` line,
  instead of hand-written `project: paused` lines. The split is pure renderers
  (`pauseLines`, `resumeLines`) over rows collected by the unchanged do-loop; if
  a failure happens partway, the rows so far are drawn without the `✓` line, and
  exit codes and events are unchanged."
---

# #1795 fix(cli): pause and resume print a table of projects and one ✓ line, a pause in held

- [design.md](design.md)
