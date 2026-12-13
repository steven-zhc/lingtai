---
ticket: 1753
title: "docs: the documents say the cases are written at implement beside the
  implementer, checked by a small model, and rewritten on a red"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 4.294719
  estimated: 0
  unpriced: 3
files:
  - CLAUDE.md
  - doc/README.md
  - doc/design/zh/acceptance-guide.md
  - doc/design/zh/e2e-acceptance.md
  - doc/plugins/acceptance.md
  - doc/plugins/index.md
  - doc/plugins/ticket.md
  - doc/plugins/verify.md
  - doc/reference.md
  - doc/the-attempt.html
  - doc/the-attempt.zh.html
  - scripts/the-attempt.py
  - tickets/1753/design.md
landed: 2026-12-13
domain:
  - acceptance plugin
  - acceptancePlugin recipe declaration
  - acceptance cases
  - cases agent
  - implementer agent
  - ADR 0132
  - verify plugin
  - ticket plugin
  - plugins index
  - reference doc
  - doc README index
  - CLAUDE.md
  - the-attempt drawing
  - acceptance-guide (zh)
  - e2e-acceptance (zh)
summary: "Rewrote the docs that describe acceptance so they match ADR 0132 after
  PR #1750: acceptance cases are written at `implement` beside the implementer,
  checked by a small model, and both agents rerun on a red, with `do: open /path
  at W×H` documented. The decision was docs-only, with no code or ADR changes,
  and the-attempt drawing text (the ticket's \"the-pass.py\" was renamed to
  the-attempt.py) was moved to the implement row and regenerated. Archived ADRs,
  experiments and other tickets' notes were left untouched."
---

# #1753 docs: the documents say the cases are written at implement beside the implementer, checked by a small model, and rewritten on a red

- [design.md](design.md)
