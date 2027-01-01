---
ticket: 2032
title: "evals: `pnpm evals --list` says what each eval measures, which run is in
  use, and whether the prompt or model is different since"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.855792
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/evals/list.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/unit/evals-list.test.ts
  - doc/council/2026-12-30-evals/solution.md
  - evals/CLAUDE.md
  - evals/README.md
  - tickets/2032/design.md
landed: 2027-01-01
domain:
  - evals CLI command (pnpm evals)
  - --list flag (FLAGS in run.ts)
  - evalsMain
  - evals list formatter (apps/cli/src/evals/list.ts)
  - "eval entry (entry.ts: prompt, model, grader)"
  - prompt hash (promptHashOf)
  - cases (readCases)
  - live.json (run in use)
  - results/ (eval run results)
  - "full run (kind: full, ended: finished)"
  - last-full-run choice (shared with --adopt)
  - in-use state words (inUse in terminal.ts)
  - adopt flow (--adopt)
  - evals README
  - evals CLAUDE.md command table
  - council evals solution doc
summary: "Added `pnpm evals --list`, a free command that prints one block per
  eval: prompt file, function and hash, model, grader, case counts, the run in
  use (from HEAD's live.json), the last finished full run, and whether the
  prompt or model has changed since. It makes no model call, opens no browser
  and writes nothing. One eval that fails to load does not hide the others, and
  the command exits 1. The list says a prompt or model is different, never that
  a run is needed. The choice of last full run is pulled out into one shared
  function that `--adopt` also uses."
---

# #2032 evals: `pnpm evals --list` says what each eval measures, which run is in use, and whether the prompt or model is different since

- [design.md](design.md)
