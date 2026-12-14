---
ticket: 1778
title: "fix(cli): doctor's continuation lines and --verbose checks are drawn by
  output.ts"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.602647
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/lib/recipe.ts
  - apps/cli/src/doctor.ts
  - apps/cli/src/output.ts
  - apps/cli/unit/doctor-progress.test.ts
  - apps/cli/unit/doctor-render.test.ts
  - apps/cli/unit/doctor-spellings.test.ts
  - apps/cli/unit/doctor-titles-projects.test.ts
  - tickets/1778/design.md
landed: 2026-12-14
domain:
  - doctor report
  - output.ts renderer
  - continuation helper
  - Thing renderer
  - CheckResult
  - provenance facts
  - doctor --json output
  - spelling fixes report
  - renderDoctor
  - recipe row provenance
summary: Doctor's continuation lines, `--verbose` checks, provenance and
  spelling-fix output are now drawn through `output.ts` instead of hand-built
  indents, with the default view kept pixel for pixel. Provenance moved from
  padded text in `detail` to structured `facts` pairs on `CheckResult`, which
  adds a `facts` field to `doctor --json` and leaves the other JSON fields
  unchanged.
---

# #1778 fix(cli): doctor's continuation lines and --verbose checks are drawn by output.ts

- [design.md](design.md)
