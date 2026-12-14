---
ticket: 1772
title: "fix(cli): the verdict renderer draws its detail through output.ts and
  closes on a flush next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.551692
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/answer-questions.ts
  - apps/cli/src/ask.ts
  - apps/cli/src/cli.ts
  - apps/cli/src/close.ts
  - apps/cli/src/conductor-note.ts
  - apps/cli/src/fix-refusal.ts
  - apps/cli/src/output.ts
  - apps/cli/src/redo-step.ts
  - apps/cli/src/start-new-attempt.ts
  - apps/cli/src/verdict.ts
  - apps/cli/unit/answer-cli.test.ts
  - apps/cli/unit/conductor-note.test.ts
  - apps/cli/unit/verdict.test.ts
  - tickets/1772/design.md
landed: 2026-12-14
domain:
  - verdict renderer (renderVerdict)
  - Verdict
  - output.ts section and indent helper
  - "next: closing line"
  - conductor note (noteConductor)
  - answerWith
  - usage errors
  - verdict JSON document (--json)
  - close
  - ask
  - fix-refusal
  - redo-step
  - start-new-attempt
  - answer-questions
summary: The verdict renderer now draws its detail and any conductor note as a
  section through output.ts, and closes on a flush-left `next:` line whose
  command is accent-painted, so it no longer hand-writes indents or muted
  colour. The conductor note moves from a stdout print into a `note` field on
  Verdict, drawn after the verdict line (and written to stderr under --json,
  which leaves the JSON document unchanged), and usage errors gain the ✗ prefix.
---

# #1772 fix(cli): the verdict renderer draws its detail through output.ts and closes on a flush next:

- [design.md](design.md)
