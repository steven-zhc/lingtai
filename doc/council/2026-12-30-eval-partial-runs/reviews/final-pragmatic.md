<!-- ctx_f79fb520e1b0, codex gpt-6.3-astra, final review of version 13, verbatim -->

raw: ## Accept with changes

**Ready for a ticket writer. No blocking defects.** The following changes fit in implementation tickets. This was a read-only code review at `c3b2f0d2b`. No eval was run.

### Delivery order and scope

1. Ship the measurement fix alone after the ADR edits. Production retries failed `seen` and `window` calls (`packages/verify/src/run.ts:974–987,1001–1005`). The grader combines the first answer with the final step status, so a failed measurement can earn “right” on an expected failure (`apps/cli/src/evals/layout.ts:201–216,264–267`). Record errors at the page boundary. Test both repeated failure and successful retry as interrupted.
2. Split step 2. First deliver one useful command for a layout subset with item reasons and local JSON. Pass the actual snapshot to `dryAnswer` because element refs only exist there (`apps/cli/src/evals/layout.ts:169–180`). Keep the automatic free check before spending (`apps/cli/src/evals/run.ts:174–189`). Then deliver full JSON, comparison and advice for layout. Extract seed selection in its own PR before #1940 and use it to check the shared interface. Start act with clicks. Only select cases need dropdown support.
3. Defer history, multi-eval invocation, generated pages and model-grader infrastructure. Keep one entry contract and one command. Avoid copying error handlers into each act page by installing one shared browser listener.

### Non-blocking risks and factual corrections

- **Adding the next eval.** For an exported prompt with existing dependencies, implement the entry (including validation, scenario selection and dry answers), label cases, add grader tests, then dry-check. Minimum for three cases including one held out is five files, eight with pages, plus two generated files per full run. Remove exact fixture counts during migration or case 21 breaks two tests (`apps/cli/unit/evals-layout-cases.test.ts:81–92`, `apps/cli/integration/evals-layout.test.ts:34`).
- **Package setup.** Include `pnpm-workspace.yaml:1–4`, the lockfile, a package typecheck script and tsconfig in the first migration. Root typechecking skips packages without that script (`package.json:11`).
- **Daily use.** Show the live run, model and mismatch warning before spending, then print the exact `live` edit on completion. Retire duplicate measurement bookkeeping in `packages/verify/src/abilities.ts:47–67,331–339`. Test first deployment separately from a missing baseline and calculate the 10% drop on identical cases only.
- **Seed example.** The real chain includes project before ticket and attempt (`e2e/seeds/ticket/SEED.md:4`, `e2e/seeds/attempt/SEED.md:4`). Resolve the leaf through production `chainOf` and hash the resolved seed inputs (`packages/verify/src/seed-loop.ts:93–107,199–205,297`).
- **Raw answers.** A model wrapper cannot recover pre-repair input. The runtime returns the corrected value (`packages/agent/src/claude-code.ts:695–704`, `apps/cli/src/verify.ts:159–165`). Drop that promise or budget a separate capture hook.

### ADR coverage

Edit both in place (`CLAUDE.md:24–27`). The section list is incomplete. Also update 0133’s title, status, introduction and Consequences (lines 1–10,113–118), 0134’s status, score table and closing sequencing note (3–10,397), and `doc/README.md:120–121`. Create matching Chinese files after English. Leave the unrelated `zh/0133-an-agent-tries-its-work-through-the-conductor.md` intact.

### Scores

| Criterion | /5 | Reason |
|---|---:|---|
| Architecture 25% | 4 | Reuses production paths |
| Reliability and correctness 25% | 3 | Retry evidence and stale baselines need safeguards |
| Requirements 20% | 5 | All six steps and human deployment choice |
| Maintainability 10% | 3 | Duplicate state and fixture coupling |
| Cost 10% | 4 | Shared budget, extra summary calls |
| Testability 10% | 4 | Good fakes, browser effects need integration coverage |

**Weighted score 3.85/5.**
