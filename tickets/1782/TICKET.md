---
ticket: 1782
title: "fix(cli): close's verdicts name #n and put the command to run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.403888
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/close.ts
  - apps/cli/unit/close-outcome.test.ts
  - tickets/1782/design.md
landed: 2026-12-14
domain:
  - close
  - closeVerdict
  - blank refusal
  - no-project refusal
  - noProject
  - asIssue
  - Verdict next
  - ticket subject (#n)
  - close-outcome unit test
summary: The `lingtai close` refusals now put their runnable command in the
  verdict's closing `next:` instead of in the prose, and a person sees `#n`
  rather than the `ticket-<project>-<n>` stream id. The rewrite is done in the
  CLI (`asIssue` in `close.ts`) rather than in the conductor, so other callers
  and pinned conductor tests are untouched. The no-project refusal gets a local
  `noProject` copy, not an import from `approve.ts`.
---

# #1782 fix(cli): close's verdicts name #n and put the command to run in next:

- [design.md](design.md)
