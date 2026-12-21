---
ticket: 1916
title: install's appendix names what each LocalLibrary fork needs on the machine
kind: documentation
mode: brief
attempts: 2
spend:
  reported: 1.382362
  estimated: 0
  unpriced: 1
files:
  - doc/install.md
  - doc/zh/install.md
  - tickets/1916/design.md
landed: 2026-12-21
domain:
  - install page (doc/install.md)
  - install page (doc/zh/install.md)
  - extra-tools table
  - Express LocalLibrary fork
  - Django LocalLibrary fork
summary: The install page's extra-tools table in the English and Chinese docs no
  longer ties Node to building Chapter Garden. The Node row now names Node.js 24
  with npm for the Express LocalLibrary fork, and a new row names Python 3.12 or
  later for the Django LocalLibrary fork, each linked to its download page. The
  decision was to keep the change to these two table rows, with no MongoDB or
  SQLite rows, because the reader installs neither.
---

# #1916 install's appendix names what each LocalLibrary fork needs on the machine

- [design.md](design.md)
