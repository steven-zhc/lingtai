---
ticket: 1924
title: "add: the sandbox question says only agents are sandboxed, and a
  .venv/bin command is not reported missing from PATH"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.996786
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/sandbox-step.ts
  - apps/cli/unit/sandbox-prompt.test.ts
  - packages/setup/src/detect-setup.ts
  - packages/setup/src/sandbox-step.ts
  - packages/setup/unit/detect-setup.test.ts
  - packages/setup/unit/project-list.test.ts
  - tickets/1924/design.md
landed: 2026-12-20
domain:
  - sandbox question (apps/cli sandbox-step prompt)
  - SANDBOX_OFF_LINE (packages/setup sandbox-step)
  - DetectedSetup.build tool field
  - Django build entry (detect-setup)
  - PATH probe (project-list install entry)
  - PATH probe (setup-build printFound)
summary: "The `add` wizard's sandbox prompt and off line now say only agents are
  sandboxed, since build commands have run on the host since #1843. The Django
  build entry declares `tool: 'python3'`, so the PATH probe checks the machine's
  interpreter instead of the `.venv/bin/python` the install creates, which
  stopped a false \"not on PATH\" warning. The fix goes in the detector's `tool`
  field so both PATH probes are corrected together, rather than special-casing
  paths in each probe."
---

# #1924 add: the sandbox question says only agents are sandboxed, and a .venv/bin command is not reported missing from PATH

- [design.md](design.md)
