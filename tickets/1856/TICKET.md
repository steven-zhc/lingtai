---
ticket: 1856
title: "verify: a page still aria-busy at settle's bound goes on with a note
  instead of failing the step, and the board's skeleton that never resolves in
  e2e is found"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 4.202433
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/palette.tsx
  - apps/board/unit/palette.test.tsx
  - apps/cli/unit/verify-machine.test.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/settle.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1856/cases.md
  - tickets/1856/cases.steps.json
  - tickets/1856/design.md
landed: 2026-12-18
domain:
  - settle
  - Settling port
  - Page port
  - Playwright page adapter
  - verify run step outcome
  - Palette
  - Skeleton
  - "ticket #1856"
summary: The verify runner's `settle` no longer fails an `open` when only
  `aria-busy` elements remain at its 10 s bound on a stable snapshot. It returns
  a note, which becomes the passed step's message, and still fails when content
  keeps changing. The likely stuck element, the ⌘K palette's skeleton in the
  closed dialog, now draws only while a search is pending; this is inferred from
  code reading and is not confirmed in the e2e environment.
---

# #1856 verify: a page still aria-busy at settle's bound goes on with a note instead of failing the step, and the board's skeleton that never resolves in e2e is found

- [design.md](design.md)
- [cases.md](cases.md)
