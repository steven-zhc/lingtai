---
ticket: 1900
title: upgrading-to-0.17 says what a 0.16 installation must change and what it
  will see change
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 3.25785
  estimated: 0
  unpriced: 4
files:
  - apps/site/src/lib/docs.ts
  - apps/site/unit/page.test.tsx
  - apps/site/unit/zh.test.tsx
  - doc/upgrading-to-0.17.md
  - tickets/1900/design.md
landed: 2026-12-21
domain:
  - upgrading-to-0.17 page (doc/upgrading-to-0.17.md)
  - docs.ts (PUBLIC_SLUGS, isBilingual, Reference section)
  - page.test.tsx (PUBLIC_SLUGS order, Docs-menu filter)
  - zh.test.tsx (isBilingual list)
  - launchd service jobs (lingtai.daemon, lingtai.board)
  - "GitHub App permissions (Actions: write)"
  - "recipe ticket: and file: actions"
  - tickets/<n>/TICKET.md on landing
  - "acceptance (verify: block, acceptance: claude-code)"
summary: Added `doc/upgrading-to-0.17.md` as a Reference page in the shape of
  the 0.16 upgrade page, covering the steps a 0.16 user must take and the
  changes they will see. Step 1's launchd commands are written from the code and
  marked as not tried on a 0.16 installation, because none is available; the
  body's operator note was followed over the ticket's contrary checkbox. The
  page is registered in `PUBLIC_SLUGS`, `isBilingual` and the Reference section,
  and the three site tests that pin those lists are updated.
---

# #1900 upgrading-to-0.17 says what a 0.16 installation must change and what it will see change

- [design.md](design.md)
