---
ticket: 1985
title: Cases say what something lines up with, never a number of pixels
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.303846
  estimated: 0
  unpriced: 1
files:
  - packages/verify/src/cases.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1985/design.md
landed: 2026-12-29
domain:
  - CASE_WRITING_RULES
  - RULES
  - badTranslation
  - readTranslation
  - parseCheck
  - ALIGN_FORM
  - SPACE_FORM
  - check step
  - look step
  - translation unit tests
summary: Case-writing rules now say that a position is named by what it lines up
  with, never a pixel count, and the translation form check refuses a `check:`
  that reads a position as text (pixels, edges, borders, rules, computed values,
  alignment or margin words outside quotes). A `look:` that contains a pixel
  amount is also refused, because a `look:` never fails a case. Alignment
  wording in a `look:` is left to the prompt, and stored translations are not
  re-checked.
---

# #1985 Cases say what something lines up with, never a number of pixels

- [design.md](design.md)
