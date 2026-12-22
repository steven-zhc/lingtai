---
ticket: 1740
title: "bug(board): an attempt's step rows stay inside the attempt card"
kind: bug
mode: spec
attempts: 5
spend:
  reported: 5.835873
  estimated: 0
  unpriced: 1
files:
  - apps/board/src/app/globals.css
  - tickets/1740/cases.md
  - tickets/1740/cases.steps.json
  - tickets/1740/design.md
landed: 2026-12-17
domain:
  - Attempt
  - Attempt card
  - Step list
  - Step row
  - Evidence block
  - Admit step
  - Ticket page
  - Board stylesheet
summary: "The attempt's step list (`.steprows`) on the board's ticket page was
  sized by an implicit `auto` grid track, so long unwrapped lines such as
  `admit`'s worktree path pushed it past the attempt card's right edge. The fix
  caps the track with `grid-template-columns: minmax(0, 1fr)`, matching `.atab`
  and `.rbody`, so evidence scrolls sideways inside its own box. The decision
  was to fix the grid track rather than add `overflow: hidden` to the card or
  record, which would clip evidence the user needs to read."
---

# #1740 bug(board): an attempt's step rows stay inside the attempt card

- [design.md](design.md)
- [cases.md](cases.md)
