---
ticket: 1793
title: "fix(cli): service status and service install draw one status block,
  through output.ts"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.619205
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/service.test.ts
  - apps/cli/src/cli.ts
  - apps/cli/src/output.ts
  - apps/cli/src/service-status.ts
  - apps/cli/src/service.ts
  - apps/cli/unit/service-status.test.ts
  - tickets/1793/design.md
landed: 2026-12-15
domain:
  - service status
  - service install
  - ServiceStatus
  - renderServiceStatus
  - readServiceStatus
  - serviceStatusJson
  - supervisor job (conductor)
  - board job
  - beacon (daemon_status)
  - output.ts renderers (keyValues, things, under, renderNote, printJson)
  - cli.ts closing lines
  - service note lines
  - service remedy lines
summary: "`lingtai service status` and `service install` now draw their output
  through one `renderServiceStatus` in `output.ts`, one `keyValues` block per
  job with continuation lines as empty-key facts, so no command writes its own
  indentation or colour. `--json` for `service status` is built through
  `printJson` and kept byte-identical, and the `report`/`reportBoard` helpers
  are deleted in favour of a shared `readServiceStatus`. Notes use a flush-left
  `NOTE` badge via a new `renderNote`, and the `cli.ts` closing lines are no
  longer `muted`."
---

# #1793 fix(cli): service status and service install draw one status block, through output.ts

- [design.md](design.md)
