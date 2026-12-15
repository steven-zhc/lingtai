---
ticket: 1773
title: "fix(cli): the setup card draws its rows with keyValues, and add's
  refusals carry ✗"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.920271
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/add.ts
  - apps/cli/src/first-project.ts
  - apps/cli/src/setup-card.ts
  - apps/cli/unit/add.test.ts
  - apps/cli/unit/setup-card.test.ts
  - tickets/1773/design.md
landed: 2026-12-14
domain:
  - setup card
  - summary card
  - keyValues renderer (output.ts)
  - runtime probe state (did-not-start)
  - add command
  - add refusal (AddWorld.fail)
  - first-project tickets line
  - init command
summary: The setup summary card that `add` and `init` print now builds its rows
  through the shared `keyValues` renderer, with notes as their own rows, so
  indentation comes from `output.ts` and not from hand-counted spaces. The
  runtime state that was marked `?` now reads "did not start" in words, because
  a runtime that fails to start is not a sign-in failure. The two `add` refusals
  print a `✗` whose ink matches the stream that carries them, and the `init`
  tickets line also goes through `keyValues`. The card keeps one value column
  across all groups, so its shape stays the same.
---

# #1773 fix(cli): the setup card draws its rows with keyValues, and add's refusals carry ✗

- [design.md](design.md)
