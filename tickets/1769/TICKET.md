---
ticket: 1769
title: "feat(cli): --help highlights each invocation, wraps its prose to the
  terminal, and answers a subcommand alone"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 6.144738
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/cli-doc.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/help.ts
  - apps/cli/unit/help.test.ts
  - doc/cli.json
  - doc/cli.md
  - doc/decisions/0121-the-cli-output-and-input-contract.md
  - tickets/1769/design.md
landed: 2026-12-14
domain:
  - commandHelp
  - helpCommand
  - commandAsked
  - usage
  - invocation
  - block
  - subcommand
  - width
  - section
  - renderCliPage
  - jsonOnEveryInvocation
  - ADR 0121
summary: "`lingtai <command> --help` now paints each invocation in the accent
  colour with a blank line between blocks, wraps prose to min(terminal width,
  100) or 80 when redirected, and answers `<command> <subcommand> --help` with
  only that subcommand's block. The decision: `commands.ts` stores each usage
  paragraph unwrapped, `help.ts` does the wrapping and selection by visible
  width, and `doc/cli.md` is regenerated from the same definitions, per ADR 0121
  §4 and §8."
---

# #1769 feat(cli): --help highlights each invocation, wraps its prose to the terminal, and answers a subcommand alone

- [design.md](design.md)
