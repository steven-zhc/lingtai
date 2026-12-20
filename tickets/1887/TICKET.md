---
ticket: 1887
title: "a given: step's evidence says it runs its seed, not that its translation
  could not be read"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.281352
  estimated: 0
  unpriced: 1
files:
  - packages/conductor/src/judge-agent.ts
  - packages/conductor/src/tooling-filing.ts
  - packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts
  - packages/conductor/unit/tooling-filing.test.ts
  - tickets/1887/design.md
landed: 2026-12-20
domain:
  - evidenceRows
  - tooling-filing
  - judge-agent material
  - "given: step"
  - Translated to evidence row
  - seedOfStep
  - AcceptanceLine.translation
summary: "A `given:` step's acceptance evidence no longer reads \"Translated to:
  (the translation could not be read)\". It now says the step runs its seed and
  is not translated, chosen by the step name via `seedOfStep` and not by whether
  `translation` is null. The same rule applies in the judge's material, and
  every other untranslated step keeps the original row. `translationFor`,
  `AcceptanceLine.translation` and `SOURCE_OF` are unchanged."
---

# #1887 a given: step's evidence says it runs its seed, not that its translation could not be read

- [design.md](design.md)
