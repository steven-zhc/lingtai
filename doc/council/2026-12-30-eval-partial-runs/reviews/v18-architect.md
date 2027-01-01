Subject: Revise the layout error classification before recording the ADR

## Recommendation — revise

### Blocking defect

**Adoption rules, Grader, result JSON and sample report disagree on which errors count.** The sample allows two “logo not found” answers on `bar-middle` as one false alarm, even though it marks the result unjudged. The logo exists (`evals/layout/cases/bar-middle/page.html:28`). ADR 0134 §7 and `apps/cli/src/evals/layout.ts:208–215` distinguish `not found` from a false alarm, which requires the right elements and a failed step. Only cases whose every wrong attempt was a false alarm qualify (`apps/cli/src/evals/score.ts:25–30`).

Take a passing 60/60 baseline and the sample’s 58/60 candidate. The 3.3% drop falls below row 4’s threshold. Under the existing distinction row 3 mandates **keep**. Under the sample the agent can **adopt**. The proposed items carry no explicit error category. Decide the classification in the ADR, persist a typed failure code from `grader.ts`, put the mixed-attempt rule and allowance in `adopt.ts`, and test this example. If broadening the allowance is deliberate, state that change explicitly.

### Non-blocking implementation risks and corrections

- **Entry and dry run.** `refsOf(expected)` cannot derive browser refs from names. Resolve labels against each call’s snapshot (`apps/cli/src/evals/layout.ts:149–180`). Give the dry responder the request and the grader a typed first-attempt observation including resolved refs and measurement or effect. Keep retries separate. Production retries even a correct null for an absent element (`packages/verify/src/run.ts:926–943`).
- **One grader form.** The illustrated synchronous `Item[]` and closed two-kind union cannot express the promised asynchronous aggregate unchanged. Define an Effect returning validated items with a typed interruption channel (ADR 0101 §6), lift pure checks, allow aggregate metadata and preserve each vote’s reason. Inject one budgeted model port with atomic reservations so three parallel judges cannot each spend the same remaining funds. For model graders, define a free dry check of the rubric and response format. A real score cannot be verified offline.
- **Package direction.** Register `evals` in `pnpm-workspace.yaml:1–4` with its own typecheck script (`package.json:11`). Have the CLI import evals, inject the runtime (as in `apps/cli/src/evals/run.ts:298–310`) and own report rendering. Keep contracts in `define.ts` and pass computed facts to `summary.ts`. Move CLI-owned prompt calls such as `apps/cli/src/verify-seed.ts:550–558` into a shared production package before adding their evals to avoid a reverse dependency.
- **Report reconstruction.** Supply both result files and prior run history to the renderer. Freeze the effective rules with each result so a later tolerance edit cannot contradict saved advice. Store sample schemas too. A schema-only change alters the hash with no text diff. The sample also omits the window branch (`packages/verify/src/run.ts:139–140`).
- **Comparison.** Scope 80% overlap to full adoption comparisons. Otherwise a one-case partial run against 20 live cases has only 5% overlap and cannot show the promised improvement. Require equal repetitions for raw counts. Changing `runsPerCase` from three to two would turn two perfect runs into an apparent 60-to-40 regression.
- **False generalization to cut.** “The model is in the recipe” misses layout’s `STEP_MODEL` (`packages/verify/src/run.ts:441–446`, `packages/verify/src/ports.ts:7–8`). Resolve defaults through each entry.

Static review only. No evals run.

### Scores

Architecture **4/5** for clear ownership. Reliability and correctness **2/5** for the verdict conflict. Requirements **4/5** for broad coverage with an incomplete report contract. Maintainability **4/5** for centralized rules. Cost **4/5** for a shared cap with concurrency unspecified. Testability **4/5** for injectable dependencies. **Weighted 3.5/5.**
