---
ticket: 1991
title: Where Lingtai is at fault for a line not checked, a link opens its bug
  form, filled in
kind: feature
mode: brief
attempts: 1
spend:
  reported: 5.397447
  estimated: 0
  unpriced: 6
files:
  - apps/board/src/app/attempt-tab.tsx
  - apps/board/src/app/evidence.tsx
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/src/lib/task.ts
  - apps/board/unit/acceptance-block.test.tsx
  - packages/domain/src/blocked-line.ts
  - packages/domain/src/index.ts
  - packages/domain/src/lingtai-version.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - packages/domain/unit/report-link.test.ts
  - packages/github/unit/report-url.test.ts
  - tickets/1991/design.md
landed: 2026-12-29
domain:
  - BlockedLine
  - blockedWords
  - reportLink
  - AttemptState.blockedLines
  - AttemptView
  - AcceptanceNotPassed.useCases
  - PR description
  - bug.yml issue form
  - LINGTAI_VERSION
summary: Where Lingtai itself caused a blocked line, the ticket page and PR body
  now offer a "Report it to Lingtai" link that opens Lingtai's bug form on
  GitHub pre-filled, and nothing is sent until the reader submits it. The new
  pure function `reportLink` in `packages/domain/src/blocked-line.ts` returns
  null for seed-caused lines and for lines already tied to a ticket, and it puts
  the full quote in a fenced block. The form warns that it is public and asks
  the reader to remove private material. Home paths are rewritten to `~`, and
  the address is capped at 6,000 encoded characters by cutting the quote first,
  then the sentence, with a visible cut mark.
---

# #1991 Where Lingtai is at fault for a line not checked, a link opens its bug form, filled in

- [design.md](design.md)
