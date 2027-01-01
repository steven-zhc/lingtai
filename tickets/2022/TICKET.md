---
ticket: 2022
title: "evals: the record of each model call keeps the tokens the runtime reported"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.766466
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/evals/ask.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/unit/evals-ask.test.ts
  - apps/cli/unit/evals-run.test.ts
  - tickets/2022/design.md
landed: 2027-01-01
domain:
  - ModelAnswer
  - recordOf
  - runtimeModel
  - call-<n>.json record
  - summary-<n>.json record
  - usage
summary: Each eval model-call record (`call-<n>.json`) and summary record
  (`summary-<n>.json`) now keeps the `usage` the runtime reported, copied as
  given. The key is added last through a conditional spread and omitted when the
  runtime gave no usage, so records without usage stay byte-for-byte unchanged.
  The value is not narrowed or schema-checked, and `result.json`, the report,
  and cost logic are untouched.
---

# #2022 evals: the record of each model call keeps the tokens the runtime reported

- [design.md](design.md)
