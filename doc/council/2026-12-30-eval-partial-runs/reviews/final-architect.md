<!-- ctx_bb72d66ef193, codex gpt-6.3-astra, final review of version 13, verbatim -->

raw: **Accept with changes.** Yes, a ticket writer can start from this design. I checked the code against `c3b2f0d2b` without running evals.

### Blocking defects

None. The package split is buildable. The following changes can be specified in tickets.

### Non-blocking risks and fixes

- **Keep dependencies one-way.** Let only the developer runner discover and import entries. Keep runtime setup, browser lifecycle, the command-wide ledger, comparison and persistence there. Load Chromium only for browser entries. Today even the installation check and launch assume a browser (`apps/cli/src/evals/run.ts:144–151,366–382`). Register the private package in `pnpm-workspace.yaml:1–4`, add its own tsconfig and typecheck script (`package.json:11`), and retain the runner as the sole eval Effect host (`packages/domain/unit/effect-ratchet.test.ts:106–115`).
- **Complete the entry contract.** Each entry should supply strict input and expected schemas, scenario classification, and a typed result distinguishing wrong answers from service and harness failures. Pass the current snapshot to `dryAnswer`. Labels alone cannot determine browser refs (`apps/cli/src/evals/layout.ts:143–179`). Record each attempt’s measurement before retries can replace it (`packages/verify/src/run.ts:974–986,1001–1005`).
- **Comparison.** Apply the 10% regression rule to identical cases only. If 20 perfect cases become 16 unchanged perfect cases, comparing 60 successes with 48 would wrongly force “keep” despite 100% overlap with the current suite. Test that example and persist the effective tolerance or version it with the grader so historical standards remain reproducible.
- **Seed #1940.** Keep `paramsPrompt`, reuse `asParams(raw, chain)`, and export an injected Effect for choosing params. Test the schema, prior givens, unchanged retry on misfit, corrective retry on conflict, deadline, cancellation and one receipt per ask. Preserve the first rejection for grading (`packages/verify/src/seed-loop.ts:9–14,125–185,297–352`). Resolve and hash the full chain. The illustrative chain omits `project`, required by `ticket`, which `attempt` requires (`e2e/seeds/{ticket,attempt}/SEED.md:4`).
- **Judge #1938.** Export a narrow conductor entry point for the judge (`packages/conductor/package.json:6–54`). Keep `judgePrompt` and let the pure reader take the offer and failed lines alongside text and structured output. Extract schema selection and re-ask logic around injected dispatch. Keep event writes and account locks in the conductor (`packages/conductor/src/conduct.ts:4052–4064,4099–4108,4149–4202,4225–4230`). The verify adapter discards text that `linesIn` accepts (`apps/cli/src/verify.ts:159–170`, `packages/conductor/src/judge-agent.ts:587–610`).
- **Markdown.** Load `prompts/ticket.md` outside the pure builder. Snapshot the final composition including recipe, split, redo and recorded-brief branches (`packages/conductor/src/conduct.ts:6045–6100,6140`). Defer artifact inspection to agent-work evals. Grade the resulting worktree or commit directly. A reply parser only applies where production reads a reply.

### ADRs, cuts and factual corrections

Edit 0133 and 0134 in place under `CLAUDE.md:24–29`. Write English first, then matching Chinese files. The proposed sections cover the main decisions, but the list is incomplete. Include 0133’s title, status, introduction, Context and Consequences (lines 1–23, 113–118), 0134’s score wording and closing dependency (lines 10, 397), and the index (`doc/README.md:120–121`). Preserve the unrelated Chinese `0133-an-agent-tries-its-work-through-the-conductor.md`. Make `live` the sole default baseline. Retire duplicate tracking in `Ability.passed` while retaining production enablement and tolerance (`packages/verify/src/abilities.ts:61–67,331–338`).

Cut the promise that the current local call log exposes pre-repair answers (`apps/cli/src/evals/score.ts:97–105`). Claude returns the corrected value (`packages/agent/src/claude-code.ts:695–704`). Capture originals inside the adapter if needed.

### Scores

Architecture (25%) **4/5** for clear ownership. Reliability and correctness (25%) **3/5** for retry and adapter gaps. Requirements (20%) **4/5** for broad prompt coverage. Maintainability (10%) **4/5** for local entries. Cost (10%) **4/5** if summary retries share the reserve. Testability (10%) **4/5** for injectable calls and fixtures. Weighted **3.75/5**.
