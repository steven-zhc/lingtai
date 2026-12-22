---
ticket: 1851
title: "lingtai's own e2e environment and seeds read E2E_HOME and the board's
  port and host, so its recipe resolves after #1843"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.187094
  estimated: 0
  unpriced: 1
files:
  - doc/design/zh/acceptance-guide.md
  - e2e/env/child-env.ts
  - e2e/env/init.ts
  - e2e/env/reset.ts
  - e2e/env/start.ts
  - e2e/seeds/lib/main.ts
  - e2e/seeds/lib/seeds.ts
  - e2e/seeds/project/SEED.md
  - e2e/unit/child-env.test.ts
  - e2e/unit/seeds.test.ts
  - tickets/1851/design.md
landed: 2026-12-18
domain:
  - e2e environment scripts (init, reset, start)
  - child environment for spawned board and daemon (child-env)
  - e2e seed lib (seeds, main)
  - project seed SEED.md
  - acceptance guide (recipe example and env rules)
  - lingtai recipe verify environment (operator-owned)
summary: "Lingtai's own e2e environment and seeds now read E2E_HOME,
  E2E_BOARD_PORT and E2E_BOARD_HOST instead of the LINGTAI_* names, which #1843
  forbids a verify environment to declare. They set LINGTAI_HOME,
  LINGTAI_BOARD_PORT and LINGTAI_BOARD_HOST only on the processes they spawn,
  via a pure child-env function, and seeds set LINGTAI_HOME on their own process
  before the store loads. Scripts still refuse when E2E_HOME is unset and never
  fall back to an inherited LINGTAI_HOME; the recipe edit stays with the
  operator."
---

# #1851 lingtai's own e2e environment and seeds read E2E_HOME and the board's port and host, so its recipe resolves after #1843

- [design.md](design.md)
