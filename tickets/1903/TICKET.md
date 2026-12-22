---
ticket: 1903
title: "plugins/verify: the page says what verify does in 0.17 — cases from the
  ticket folder, code decides, a red judged per line, on the host"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 2.168801
  estimated: 0
  unpriced: 2
files:
  - doc/plugins/verify.md
  - tickets/1903/design.md
landed: 2026-12-21
domain:
  - verify plugin
  - verify.md plugin page
  - plugin page template
  - acceptance-red
  - judge
  - blocked line (tooling)
  - verification-path skip
  - ticket folder cases.md
  - cases.steps.json
  - verify.environments.web
  - Express LocalLibrary environment
  - Django LocalLibrary environment
  - evidence retention (30 days)
  - seed (given:)
  - flaky rerun
  - land-not-passed route
  - verify.cases retirement
summary: "Rewrote doc/plugins/verify.md from the plugin template so it describes
  verify as 0.17 runs it: cases come from the ticket folder's cases.md, a model
  finds elements and code compares values, and a red is judged line by line as
  acceptance-red. Blocked tooling lines, the verification-path skip, host
  execution and 30-day evidence retention are now documented, and the false
  sandbox.required refusal and verify.cases claims are removed. The page was cut
  to fit the 120-line budget rather than appended to, with file:line citations
  instead of ADR numbers, and the examples are the Express and Django
  verify.environments.web blocks."
---

# #1903 plugins/verify: the page says what verify does in 0.17 — cases from the ticket folder, code decides, a red judged per line, on the host

- [design.md](design.md)
