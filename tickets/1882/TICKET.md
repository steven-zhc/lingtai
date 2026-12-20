---
ticket: 1882
title: "write-seed: a check asks the data, and a page it must read is matched by
  its visible text, never its markup"
kind: documentation
mode: brief
attempts: 2
spend:
  reported: 2.164278
  estimated: 0
  unpriced: 3
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - tickets/1882/design.md
landed: 2026-12-20
domain:
  - write-seed skill
  - seed
  - taken-if check
  - seed write command
  - seed-branch test
summary: The write-seed skill (§8 and §4 of
  apps/cli/assets/skills/write-seed/SKILL.md) now tells seed writers to ask the
  application's data first, in the order API, CLI, database, with a page last.
  Where only a page shows the state, the check matches the page's visible text,
  never its tags, classes, attributes or markup regexes. A check broken by a
  page change is fixed in the seed, not by changing the page back. `seed
  write`'s prompt and proof are unchanged, and no new enforcement or helper is
  added.
---

# #1882 write-seed: a check asks the data, and a page it must read is matched by its visible text, never its markup

- [design.md](design.md)
