---
ticket: 1789
title: "fix(cli): board status and board start/stop draw through output.ts and
  never split a sentence"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.184676
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/board.ts
  - apps/cli/unit/board-cli.test.ts
  - apps/cli/unit/board.test.ts
  - tickets/1789/design.md
landed: 2026-12-15
domain:
  - board status
  - board holder refusal
  - board stop refusal sentence
  - board start/stop/restart refusals
  - board.ts
  - output.ts
summary: 'The board status output and the start/stop/restart refusals now draw
  through output.ts instead of hand-written indentation: `board status` is built
  with `section` and `keyValues` (still returned as a string[]), the holder line
  is a column-0 key/value fact written to stderr with stderr-aware colour, and
  the split "comes back in thirty seconds" sentence is a single error() line.
  Layout only; `--json`, exit codes, streams, and command behaviour are
  unchanged.'
---

# #1789 fix(cli): board status and board start/stop draw through output.ts and never split a sentence

- [design.md](design.md)
