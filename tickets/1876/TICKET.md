---
ticket: 1876
title: "setup: a Python project with requirements.txt and no lockfile gets venv
  + pip install, and manage.py test when manage.py is there"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.170346
  estimated: 0
  unpriced: 1
files:
  - doc/recipe.md
  - doc/zh/recipe.md
  - packages/setup/src/detect-setup.ts
  - packages/setup/unit/detect-setup.test.ts
  - tickets/1876/design.md
landed: 2026-12-18
domain:
  - pythonDetector
  - requirements.txt install suggestion
  - manage.py test build
  - uv.lock / poetry.lock precedence
  - lingtai add --defaults
  - doc/recipe.md
  - doc/zh/recipe.md
summary: "A Python project with requirements.txt and no uv.lock or poetry.lock
  now gets the install suggestion `python3 -m venv .venv && .venv/bin/pip
  install -r requirements.txt`, so `--defaults` registers it. When manage.py is
  also at the root, it gets the build `.venv/bin/python manage.py test`. The
  decision: every command calls `.venv/bin/…` rather than a bare python or pip,
  and a uv or poetry lockfile still decides as before."
---

# #1876 setup: a Python project with requirements.txt and no lockfile gets venv + pip install, and manage.py test when manage.py is there

- [design.md](design.md)
