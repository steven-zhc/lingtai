---
ticket: 1822
title: "verify: a check reads what a form field shows — a text field's value, a
  select's chosen option, a checkbox's state"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.571811
  estimated: 0
  unpriced: 2
files:
  - apps/cli/unit/verify-machine.test.ts
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/shown.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1822/design.md
landed: 2026-12-16
domain:
  - Page port (ports.ts)
  - Playwright adapter (playwright.ts)
  - verify runner provenance check (run.ts)
  - translation RULES (translation.ts)
  - check step
  - ADR 0132 §2
summary: "A `check:` now reads what a form field shows: a text field's or
  textarea's value, a select's chosen option text, or `checked`/`not checked`
  for a checkbox or radio, with other elements still read as `textContent`. The
  decision is that a checkbox state must match whole rather than as a substring,
  so an unticked box cannot pass `= checked`; the port's `textContent` read is
  renamed `shown` and returns `{ text, href, state }`, and the browser read is
  one `evaluate` call with a pure chooser."
---

# #1822 verify: a check reads what a form field shows — a text field's value, a select's chosen option, a checkbox's state

- [design.md](design.md)
