---
ticket: 1837
title: a red base's hint names the fix(base) ticket and says the ticket comes
  back by itself, never start-new-attempt
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.122025
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/lib/queued.ts
  - apps/board/unit/queued.test.ts
  - packages/conductor/src/base-fix.ts
  - packages/conductor/src/base-red.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/src/why-nothing-runs.ts
  - packages/conductor/unit/a-base-that-is-red-buys-no-round.test.ts
  - packages/conductor/unit/base-fix.test.ts
  - packages/conductor/unit/base-red-look.test.ts
  - packages/conductor/unit/why-nothing-runs.test.ts
  - packages/domain/src/wait-words.ts
  - packages/domain/unit/wait-words.test.ts
  - tickets/1837/design.md
landed: 2026-12-18
domain:
  - base (integration branch)
  - red base
  - fix(base) ticket
  - base-red route
  - baseRedText
  - BASE_RED_WAYS_BACK
  - baseIsRed
  - baseStateOf
  - Requeued{BaseRed} release
  - PassRouted.why
  - passOverBaseRed
  - proposeBaseFix
  - start-new-attempt
  - why-nothing-runs status root
  - board queued skip reason
  - recipe build command
  - ProposedEscalated{BaseRed} legacy wait
summary: A red base's hint now names the fix(base) ticket when one exists, or
  says Lingtai is opening one, and says the ticket is taken again by itself once
  the base moves or the recipe's build command changes. It no longer tells the
  person to run start-new-attempt, which refuses on a backlog ticket. The shared
  wording lives in wait-words, the legacy pre-#1208 wait card gets facts only,
  and proposeBaseFix logs an existing fix ticket's number instead of returning
  silently; Requeued{BaseRed}'s schema is unchanged.
---

# #1837 a red base's hint names the fix(base) ticket and says the ticket comes back by itself, never start-new-attempt

- [design.md](design.md)
