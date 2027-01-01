raw: **Recommendation — revise.** Keep the three levels, ordinary parts and explicit `--full`. The pass needs stronger evidence.

I verified HEAD `c3b2f0d2ba982dd8ddf37812555808a90f241aac`. This was a read-only review. No eval ran. #1996 specifies no event append. These are code-based counterexamples. `doc/council/workflow.md` was absent.

## Blocking defects

1. **A broken measurement can pass layout.** Take `evals/layout/cases/off-left-2px/case.json:2-5`. The model names both correct refs. Reading a rectangle fails, then the retry returns nothing. Production ends the step as failed (`packages/verify/src/run.ts:925-941,974-977,1043`). The grader combines the first refs with that final status and scores “right” (`apps/cli/src/evals/layout.ts:201-216,266-267`). Require evidence of the expected finding on the first attempt. Distinguish measured mismatch, expected absence and measurement error. Treat the error as incomplete, including during preflight.

2. **The missing-target check cannot observe its last condition.** A failed `do` skips the following check, while a failed precondition check allows the action to proceed (`packages/verify/src/run.ts:1081-1086,1155-1161`). Null-ref press and scroll can actually operate on the page (`run.ts:665-685`, `playwright.ts:512-524`). Wrap the page port. Require a passing precondition and, for a present target, one successful labelled call followed by a passing effect check. For absence, prove the target absent from the snapshot, export and reuse `asAct` (`packages/verify/src/run.ts:263-274`) to check the first action and null ref, record zero calls to `Page.act`, and read the marker independently before page teardown. Limit absence cases to actions that reject null until named press and scroll are addressed.

3. **Freshness can preserve a wrong pass.** Tighten layout’s allowed false alarms from one to zero. An old pass with one alarm still matches every proposed hash and dry labels can all succeed (`packages/verify/src/abilities.ts:225`, `apps/cli/src/evals/score.ts:39-43`). Recompute against the current limit from saved counts. Also, if a link and heading are both accepted, dry-running only the link misses a broken heading handler with unchanged snapshot. Exercise each alternative or keep one. Compare a sorted list of hashes retaining duplicates, and reject drift across the three paid first prompts. A format change is detectable only if it changes emitted inputs. Only a matching latest full pass qualifies. Missing, legacy, corrupt, failed or incomplete evidence must never fall back to green.

4. **Step 4 can certify half of act.** Refuse `--full` with any subpath, missing required scenario or empty cohort. Enable full act only with step 5. Require three completed repetitions per case and one combined false-alarm budget across both cohorts (ADR 0134 §7, #1996). The current verdict accepts even an empty array (`score.ts:26-43`).

## Other risks and cuts

- Step 3 can land alone. Both folders expect `fill`, and `do` parses as free text (`packages/verify/src/cases.ts:270-272`, `playwright.ts:526`). Check the resolved native tag during preflight. For single selects choose by unique visible label, reject missing or ambiguous options, and assert the resulting selection. Test a label differing from its stored value in browser integration. For absent targets label the expected control type explicitly.
- Step 1 should use scenario-qualified paths for artifacts and session IDs (`apps/cli/src/evals/run.ts:244-256`). Step 2 should treat earlier summaries as unmeasured. Record incomplete full attempts too, or a prior pass can remain the newest visible result. Today a harness stop returns before the summary and a failed summary write can print “passes” (`run.ts:259-261,286-294`). Finalize before announcing a pass. Update the fixed counts with step 6 (`apps/cli/unit/evals-layout-cases.test.ts:82-92`, `apps/cli/integration/evals-layout.test.ts:34`).
- Cut the three-unanswered-call rule. Keep first-answer failures and the existing spending stops (`score.ts:86-109`, ADR 0133 §§3–4).

## Factual correction

ADR 0134 §2 plans for the cases agent to read the entry. Today the prompt requests sentences for translation (`packages/actions/src/acceptance-action.ts:304-309`, `packages/verify/src/abilities.ts:1-4`). The card example alone changes no instructions.

## Scores

| Criterion | /5 | Reason |
|---|---:|---|
| Architecture 25% | 4 | Clear selection boundary |
| Reliability and correctness 25% | 2 | False passes remain |
| Requirements 20% | 4 | All seven questions answered |
| Maintainability 10% | 3 | Folder rules need explicit validation |
| Cost 10% | 4 | Cheap preflight and focused runs |
| Testability 10% | 3 | Fakes suit scoring, browser evidence needs work |

**Weighted total 3.30/5.**