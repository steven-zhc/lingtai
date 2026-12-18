---
ticket: 1862
title: "seed: a landing seed takes a ticket's attempt through merge and lands it"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.39775
  estimated: 0
  unpriced: 2
files:
  - e2e/seeds/landing/SEED.md
  - e2e/seeds/landing/make.ts
  - e2e/seeds/landing/taken.ts
  - e2e/seeds/lib/args.ts
  - e2e/seeds/lib/attempt.ts
  - e2e/seeds/lib/seeds.ts
  - e2e/seeds/lib/taken.ts
  - e2e/unit/seeds.test.ts
  - tickets/1862/design.md
landed: 2026-12-18
domain:
  - landing seed
  - attempt seed
  - ticket
  - TicketLanded event
  - attempt pass stream
  - integration lane
  - IntegrationAttempted event
  - IntegrationSucceeded event
  - merge action
  - seed taken check
summary: "Adds a `landing` seed, which needs `attempt`, that takes a ticket's
  attempt through `proposed` and `merge` and lands the ticket so the task page
  can show a landed ticket. It writes the pass rows, the lane's
  IntegrationAttempted and IntegrationSucceeded (with draft: false), and
  TicketLanded in one append, makes no draft PR (left to pr-history), and
  refuses unless the attempt is waiting at review or the ticket has already
  landed."
---

# #1862 seed: a landing seed takes a ticket's attempt through merge and lands it

- [design.md](design.md)
