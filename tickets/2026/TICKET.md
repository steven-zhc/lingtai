---
ticket: 2026
title: "evals: a paid run ends with its result on the screen: the reason, the
  counts, the comparison, the cost and the time"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.735969
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/terminal.ts
  - apps/cli/unit/evals-run.test.ts
  - apps/cli/unit/evals-terminal.test.ts
  - tickets/2026/design.md
landed: 2027-01-01
domain:
  - RunResult
  - Compared (comparison with the baseline run in use)
  - advice / summary reason
  - held-out case
  - stop category (STOPPED_BY, STOPPED_KIND)
  - cost text (costText)
  - timings (seconds, waitedSeconds)
  - adopt command (--adopt)
  - live.json production record
  - result JSON
  - report
  - terminal.ts after() and cleanReason()
summary: "A paid `pnpm evals` run now prints a result block on screen between
  the heading and the report path: the agent's advice reason (cleaned, and
  replaced by a generic sentence if it leaks held-out names, copied failed-item
  text, or absolute paths), the case and run counts, the comparison with the run
  in use, the cost, the two times, and the `--adopt` command. The decision was
  to offer the adopt command only for a finished full run whose JSON was saved
  in the repository, whose HEAD live-record read succeeded, and whose model is
  the production model; otherwise a sentence says production must use that model
  first, or nothing is offered. Stopped runs show only the stop category and
  counts, never the free-text error or held-out details."
---

# #2026 evals: a paid run ends with its result on the screen: the reason, the counts, the comparison, the cost and the time

- [design.md](design.md)
