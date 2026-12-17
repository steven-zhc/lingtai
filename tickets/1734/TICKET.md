---
ticket: 1734
title: "docs(operating): the macOS service files are lingtai.daemon.plist and
  lingtai.board.plist"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.706049
  estimated: 0
  unpriced: 1
files:
  - doc/milestone/0.17.0/acceptance-zh.md
  - doc/operating.md
  - tickets/1734/design.md
landed: 2026-12-17
domain:
  - doc/operating.md
  - macOS launchd service files
  - conductor service
  - board service
  - doc/milestone/0.17.0/acceptance-zh.md
summary: "The operating guide's macOS service file names for the conductor and
  board were changed from ai.nextloom.lingtai.* to lingtai.daemon.plist and
  lingtai.board.plist, matching the CLI labels from #1733. The 0.17.0 acceptance
  log line had only its old backticked label removed so the ticket's grep comes
  back empty, and no migration note was added because #1733 decided nothing
  warns about an old plist."
---

# #1734 docs(operating): the macOS service files are lingtai.daemon.plist and lingtai.board.plist

- [design.md](design.md)
