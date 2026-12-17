---
ticket: 1733
title: "tech-debt(service): the launchd jobs are lingtai.daemon and
  lingtai.board, and doctor names a plist left under ai.nextloom"
kind: tech-debt
mode: brief
attempts: 2
spend:
  reported: 1.570613
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/service.ts
  - apps/cli/unit/board-cli.test.ts
  - apps/cli/unit/board.test.ts
  - apps/cli/unit/service-status.test.ts
  - tickets/1733/design.md
landed: 2026-12-17
domain:
  - LAUNCHD_LABEL
  - BOARD_LAUNCHD_LABEL
  - DAEMON_JOB
  - BOARD_JOB
  - service status targets
  - launchd plist (~/Library/LaunchAgents)
  - board unit tests
  - service-status unit tests
summary: "The macOS launchd labels for the supervised daemon and board changed
  from ai.nextloom.lingtai.daemon and ai.nextloom.lingtai.board to
  lingtai.daemon and lingtai.board, so lingtai service status no longer shows
  the Nextloom name. The decision is to carry no compatibility: no legacy
  constant, doctor row, or detection or migration of an old plist, and a machine
  with the old plist must unload it by hand."
---

# #1733 tech-debt(service): the launchd jobs are lingtai.daemon and lingtai.board, and doctor names a plist left under ai.nextloom

- [design.md](design.md)
