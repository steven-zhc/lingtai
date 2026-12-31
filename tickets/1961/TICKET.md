---
ticket: 1961
title: The ticket page opens on its use cases, each step's screenshot a
  thumbnail that opens large
kind: feature
mode: spec
attempts: 2
spend:
  reported: 33.036399
  estimated: 0
  unpriced: 5
files:
  - apps/board/src/app/acceptance-block.tsx
  - apps/board/src/app/attempt-tab.tsx
  - apps/board/src/app/discussion.tsx
  - apps/board/src/app/evidence.tsx
  - apps/board/src/app/globals.css
  - apps/board/src/app/p/[project]/ticket/[n]/@events/use-cases/page.tsx
  - apps/board/src/app/p/[project]/ticket/[n]/@whole/use-cases/page.tsx
  - apps/board/src/app/p/[project]/ticket/[n]/layout.tsx
  - apps/board/src/app/p/[project]/ticket/[n]/page.tsx
  - apps/board/src/app/p/[project]/ticket/[n]/use-cases/page.tsx
  - apps/board/src/app/record-tab-row.tsx
  - apps/board/src/app/standing.tsx
  - apps/board/src/app/tab-view.ts
  - apps/board/src/app/use-case-row.tsx
  - apps/board/src/app/use-cases-view.tsx
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/src/lib/paths.ts
  - apps/board/src/lib/tabs.ts
  - apps/board/src/lib/task.ts
  - apps/board/unit/acceptance-block.test.tsx
  - apps/board/unit/use-cases.test.ts
  - e2e/seeds/attempt/SEED.md
  - e2e/seeds/attempt/fixture/given-blank-attachment.png
  - e2e/seeds/attempt/fixture/seed-uc1-result.json
  - e2e/seeds/attempt/fixture/seed-uc2-result.json
  - e2e/seeds/attempt/fixture/seed-uc3-result.json
  - e2e/seeds/attempt/fixture/uc1-heading-attachment.png
  - e2e/seeds/attempt/fixture/uc1-open-attachment.png
  - e2e/seeds/attempt/fixture/uc2-click-attachment.png
  - e2e/seeds/attempt/fixture/uc2-heading-attachment.png
  - e2e/seeds/attempt/make.ts
  - e2e/seeds/attempt/results-arg.ts
  - e2e/seeds/attempt/results-taken.ts
  - e2e/seeds/attempt/results.ts
  - e2e/seeds/attempt/taken.ts
  - e2e/unit/seed-results.test.ts
  - packages/domain/src/acceptance-spend.ts
  - tickets/1961/cases.md
  - tickets/1961/cases.steps.json
  - tickets/1961/design.md
landed: 2026-12-26
domain:
  - Ticket
  - Attempt
  - Use case
  - Acceptance step
  - Acceptance case
  - Acceptance results (allure-results)
  - Verify run directory
  - Attempt stepper
  - TabKey
  - AttemptView
  - Use cases view
  - Acceptance block
  - Attempt seed
  - RunSpent
  - Lightbox
summary: The ticket page gains a Use cases view, reached from a new first
  stepper chip and opened by default when the newest attempt has acceptance
  results. It shows each use case's steps as thumbnails that open a lightbox,
  with seed steps as labels and red steps captioned with what they read. The
  view model is pure functions in acceptance-view.ts, the results-exist rule
  reads the log and the verify directory, and the attempt seed can write a
  results fixture. The zip stays as an export link, and ADR 0118 is followed
  without edits.
---

# #1961 The ticket page opens on its use cases, each step's screenshot a thumbnail that opens large

- [design.md](design.md)
- [cases.md](cases.md)
