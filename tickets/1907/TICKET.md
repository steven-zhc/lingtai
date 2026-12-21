---
ticket: 1907
title: the tutorial overview offers the Express or the Django LocalLibrary, and
  says what each needs
kind: documentation
mode: brief
attempts: 2
spend:
  reported: 2.344623
  estimated: 0
  unpriced: 1
files:
  - doc/tutorial/index.md
  - tickets/1907/design.md
landed: 2026-12-21
domain:
  - tutorial overview page (doc/tutorial/index.md)
  - MDN LocalLibrary example
  - Express LocalLibrary fork
  - Django LocalLibrary fork
  - project choice block (#1890)
  - GitHub + Team way row
  - Chapter Garden example (retired in 0.17.0)
summary: "The tutorial overview stops naming Chapter Garden and offers the MDN
  LocalLibrary as two forks, Express (Node 24 only) and Django (Python 3.12+,
  SQLite), chosen once through #1890's project block. The block sits under the
  table rather than in the GitHub row, because project markers must stand at the
  top level of the page, and the word-count and table checks in docs.test.ts are
  kept unchanged."
---

# #1907 the tutorial overview offers the Express or the Django LocalLibrary, and says what each needs

- [design.md](design.md)
