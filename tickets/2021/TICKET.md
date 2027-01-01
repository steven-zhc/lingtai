---
ticket: 2021
title: "evals: a part run's screen names the report under `$LINGTAI_HOME`, as a
  full run's does"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.692697
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/evals/run.ts
  - apps/cli/unit/evals-run.test.ts
  - tickets/2021/design.md
landed: 2027-01-01
domain:
  - evals run (part branch, realRun)
  - scrub / scrubber
  - LINGTAI_HOME placeholder
  - run directory
  - report.md
  - result.json
  - evals-run unit test
  - tickets/2021 design note
summary: A part run's final screen line now passes the report path and the run
  directory through the existing `scrub`, so it shows `$LINGTAI_HOME` instead of
  the raw path, matching a full run. The decision leaves the success and
  mixed-failure conditions unchanged, scrubs only the run-directory folder in
  the failure line (not the file system's error text), and updates the test that
  pinned the raw path.
---

# #2021 evals: a part run's screen names the report under `$LINGTAI_HOME`, as a full run's does

- [design.md](design.md)
