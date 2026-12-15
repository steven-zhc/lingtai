---
ticket: 1797
title: "fix(cli): account lift answers with a ✓/✗ verdict, its usage error on stderr"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.137305
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/account-lift.ts
  - apps/cli/src/output.ts
  - apps/cli/unit/account-lift.test.ts
  - tickets/1797/design.md
landed: 2026-12-15
domain:
  - account lift
  - usage refusal (stderr)
  - "lift outcome: not-limited"
  - "lift outcome: lifted"
  - output.ts symbol helpers
  - account-lift renderer
  - account-lift tests
summary: "`lingtai account lift` now reports its usage refusal on stderr with a
  ✗ glyph, and its two successful outcomes (not at limit, lifted) with a ✓
  verdict. The symbol helpers gain an optional stream-aware ink parameter so the
  stderr glyph is coloured by stderr's own capability, and the rendering moves
  into a pure function tested on fixed input. Decision: layout only, with no
  change to events, writes, exit codes, or the `--json` surface."
---

# #1797 fix(cli): account lift answers with a ✓/✗ verdict, its usage error on stderr

- [design.md](design.md)
