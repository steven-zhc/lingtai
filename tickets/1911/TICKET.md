---
ticket: 1911
title: tutorial local-team lands a LocalLibrary ticket on lingtai-base and
  merges it by hand
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.870769
  estimated: 0
  unpriced: 2
files:
  - doc/tutorial/local-team.md
  - tickets/1911/design.md
landed: 2026-12-22
domain:
  - Local + Team tutorial page
  - LocalLibrary Express fork
  - LocalLibrary Django fork
  - Ticket 1911 design note
  - "Fixed ticket: book list count heading"
summary: The Local + Team tutorial page (`doc/tutorial/local-team.md`) was
  rewritten to use one LocalLibrary fork clone, Express or Django, in place of
  Chapter Garden, with the fixed "Book List (7)" ticket, one shared project
  directory, and a Django install line that runs `collectstatic` during `init`.
  The design note `tickets/1911/design.md` was added to record these decisions;
  I did not run the tests or lint in this session.
---

# #1911 tutorial local-team lands a LocalLibrary ticket on lingtai-base and merges it by hand

- [design.md](design.md)
