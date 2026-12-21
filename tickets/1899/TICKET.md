---
ticket: 1899
title: "plugins/run: a run: runs on the host with six names and the project's
  declared ones, never inside the sandbox"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.9821
  estimated: 0
  unpriced: 1
files:
  - doc/plugins/run.md
  - doc/zh/plugins/run.md
  - tickets/1899/design.md
landed: 2026-12-21
domain:
  - "run: plugin"
  - sandbox
  - Safety chapter
  - RUNNABLE
  - runnableEnv
  - doc/plugins/run.md
  - doc/zh/plugins/run.md
summary: The `run:` plugin page now says a `run:` runs on the host, outside the
  sandbox, with the six names (`PATH`, `HOME`, `TMPDIR`, `LANG`, `USER`,
  `LOGNAME`) and its declared `env` names, never a `LINGTAI_*` name, and links
  the Safety chapter; the Chinese page gets the same sentence. The decision was
  to state where the command runs without claiming the environment changed in
  0.17, since 0.16 already gave `run:` only those names and the sandbox is what
  changed.
---

# #1899 plugins/run: a run: runs on the host with six names and the project's declared ones, never inside the sandbox

- [design.md](design.md)
