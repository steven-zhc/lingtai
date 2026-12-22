---
ticket: 1895
title: "safety: only agents and a seed's shell run in the sandbox; a project's
  own commands run on the host with only their declared names"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.938241
  estimated: 0
  unpriced: 1
files:
  - doc/safety.md
  - tickets/1895/design.md
landed: 2026-12-21
domain:
  - doc/safety.md
  - Wrapped card
  - sandbox
  - agent
  - seed shell
  - "run: command"
  - base check
  - verify environment
  - subscriber
  - merge lane git
  - RUNNABLE environment names
  - LINGTAI_* refusal
  - recipe
summary: "The *Wrapped* card in doc/safety.md is rewritten to match ADR 0127 §15
  as it stands now: only agents and a seed's shell run in the sandbox, and a
  seed's shell reaches only its run's declared ports. Every project-owned
  command (run:, the base check, the verify environment's setup/start/reset,
  subscribers, the merge lane's git) runs on the host with only six base names
  plus the names the recipe declared, never a LINGTAI_* name. The change stays
  inside the existing card with no new H2, so the docs word-count and heading
  tests keep passing."
---

# #1895 safety: only agents and a seed's shell run in the sandbox; a project's own commands run on the host with only their declared names

- [design.md](design.md)
