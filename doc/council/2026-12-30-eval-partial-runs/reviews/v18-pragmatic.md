Subject: Revise adoption targeting and live model comparison

**Recommendation — revise before recording the decision.** I checked the design against `c3b2f0d2b`, ADRs 0133/0134 and the committed layout reports without running evals.

## Blocking defects

1. **Adoption steps and sample command.** Run model B at 14:10, then C at 14:20 on the same commit. Both finish and recommend adoption. Follow B’s report and `pnpm evals layout --adopt` commits C. Every stated guard passes. Print a command bound to B’s generated run ID and refuse a stale target if adoption must remain latest-only. No hash entry is needed.

2. **“Always compare with live” and the model reminder.** The recipe claim is false for layout and act. Both call the same hard-coded `STEP_MODEL` (`packages/verify/src/ports.ts:7–8`, `packages/verify/src/run.ts:441–446,650,929–934`). Adopt B for layout and change that constant as instructed. When used, act now runs B while its live record still says A. A warning followed by comparison against A gives advice about the wrong replacement. Show every affected prompt and suppress live-relative advice on a known mismatch until reconciled via `--adopt` or `--adopt none`. No rerun required.

## Contradictions and non-blocking ticket fixes

- **Grading and sample.** The sample calls two missing-logo answers on `bar-middle` a tolerated false alarm despite leaving the result unjudged. Current rules distinguish “not found” from a false alarm with correct elements (ADR 0134 §7, `apps/cli/src/evals/layout.ts:208–216`, `apps/cli/src/evals/score.ts:25–42`). On a first run with only this error, that distinction flips row 2 to row 5. Specify any intentional change, persist a failure category alongside item results, and test mixed failures across three trials. Generate the example from that fixture.
- **Comparison.** One selected case overlaps 5% of a 20-case baseline. Explicitly scope the 80% gate to full advice so partial reports can show the promised delta.
- **Report.** Add prior results beside the attempt count, retry and recovery counts, and the exact production model setting to change. The old report already shows six recoveries alongside 14/14 correct (`evals/layout/results/2026-12-31-0242.md:8–20`). Readers need that distinction without JSON.
- **Daily use.** Put commit before `--full` in the paid-testing walkthrough. Retain automatic label checks before spending (`apps/cli/src/evals/run.ts:174–189`).
- **Prompt identity.** The layout entry omits samples. The report and existing ability show only the two-element form (`packages/verify/src/abilities.ts:226`). Include the window form, where B disappears (`packages/verify/src/run.ts:138–140`). Otherwise a window-only wording change can pass the freshness check. Show both examples as promised.

## Order and cuts

Ship the measurement fix alone, testing a failed read followed by a successful retry (`packages/verify/src/run.ts:974–978`). Then add local case selection and comparison to the existing runner. Split step 3 into deterministic comparison/report fixtures, agent advice and Git adoption. Keep the separate seed extraction PR (#1940). Prove the shared interface with seed’s `entry.ts`, `grader.ts`, cases and unit tests before generalizing browser setup. Defer scenario inference, generated pages and aggregate helpers.

## Scores

| Criterion | /5 | Reason |
|---|---:|---|
| Architecture 25% | 4 | Production reuse and isolated grading |
| Reliability 25% | 2 | Wrong adoption target or baseline |
| Requirements 20% | 4 | Six steps covered, report gaps |
| Maintainability 10% | 4 | Local additions, centralized rules |
| Cost 10% | 4 | Shared cap and partial runs |
| Testability 10% | 4 | Pure rules and injectable ports |

**Weighted score 3.5/5.**
