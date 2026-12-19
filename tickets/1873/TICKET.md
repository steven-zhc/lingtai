---
ticket: 1873
title: "discuss: the brief says which run is which attempt, so a question about
  attempt N is answered about attempt N"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.604622
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/discuss.ts
  - apps/cli/unit/discuss-ask.test.ts
  - packages/conductor/integration/discuss.test.ts
  - packages/conductor/src/discuss.ts
  - packages/conductor/unit/discuss.test.ts
  - tickets/1873/design.md
landed: 2026-12-19
domain:
  - discussion brief
  - DiscussionEvidence
  - gatherEvidence
  - buildBrief
  - ticket runs
  - attempt
summary: The discussion brief now lists each run id on a ticket with the attempt
  number the task page shows (1-based, claim order), so a question about
  "attempt N" is matched to the right `pass-…` run in the log. The lines are
  added as prompt material in the brief only, carried through a new required
  `runs` field on `DiscussionEvidence`; the `reading` text and the
  `DiscussionAsked` event schema are unchanged, so old discussions are not
  rewritten.
---

# #1873 discuss: the brief says which run is which attempt, so a question about attempt N is answered about attempt N

- [design.md](design.md)
