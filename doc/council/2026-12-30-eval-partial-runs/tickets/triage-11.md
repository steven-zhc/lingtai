raw: Draft 12 of the layout tickets: an independent audit found draft 11 not ready. The Chair checked each finding against the code and ADR 0133. Make the changes below, in the same worktree and under the same limits as before.

Copy `tickets/draft-11/` to `tickets/draft-12/` and edit there; leave draft 11 as it is. Keep eight tickets and the #1942 edit. Put a change in the fewest words; where a body grows, cut trial stories and stock edges ("a restart: does not apply") to pay for it.

**Accepted**

1. L2, command line. `pnpm evals --dry` with no name checks every eval, as ADR 0133 §5 writes it. A second name, and flags that exclude each other, are refused before anything starts; today a second name is dropped (`apps/cli/src/evals/run.ts:98`). There is a usage text. Unknown fields in a `case.json` are refused at every level.
2. L2, samples. They are built by calling production's `placePrompt` on fixed inputs, with production's answer form and `STEP_MODEL`, and are never literals. A literal would leave the test on `live.json` green for ever. Name the tests of the old grades that change (`apps/cli/unit/evals-score.test.ts`, `apps/cli/integration/evals-layout.test.ts:34`).
3. L4, three and three more. Say it exactly: three runs; three more only when exactly one was wrong; two or three wrong ends it. The done-when line says something else now.
4. L4, what is tried again. Not the whole attempt: **the one call to the model that failed**, once, with a call id and record of its own, inside the recording model. Then a good first answer is not thrown away when production's second ask hits a service error, and the ADR's sentence stands as it is. A second service error, or one of each, interrupts. A second timeout is handed on to production as a failed call; where that was the first ask, the run is wrong even if production's second ask recovers. An answer that does not fit its form is the model's and is not tried again. Drop your ADR correction on this.
5. L4 and L7, the $5. One call may spend $0.50 (`apps/cli/src/verify.ts:141`), so $0.30 kept back does not hold the cap. Keep back $0.50 for each call that is out, and $1.00 for the summary's two attempts. Count retries. Four at a time stays. A real run costs about $0.05, so this changes nothing in practice. The CLI checks its own limit between turns, so do not promise "never a cent over".
6. L4. The selected cases are still checked for free before the first paid call, as now (`run.ts:174-189`); the same check in a paid run prints a line only for a problem, so that `--full` does not list held-out names. Done when also: no personal path and no session id in `result.json`.
7. L4, L5, models. A malformed or foreign `--model` is refused on a part too. A well-formed name that the service does not have ends as an interrupted run; test both.
8. L5, held-out fault. The report and the screen do not name the case: they say that a held-out case stopped the run, on which kind of fault, and that the JSON beside it has the name. Then ADR 0133 §8 stands; drop your correction and point 6 for the owner.
9. L6. An unreadable `live.json` is *没法比* with the reason, and not a crash.
10. L7. The facts compare right runs on the shared cases and their first three runs only; say so at the 5% rule. The report names no `--adopt` command; L8 adds that line, for a finished full run only. The summary may not point the reader to the report: on the one real call it ended with "费用和耗时见报告". That call cost $0.0051 (1,934 tokens in, 124 out), so the price of the launch with nothing in use to compare is now proven; the wording of a comparison is not.
11. L8. `--adopt` and `--adopt none` refuse uncommitted changes outside `results/` and `live.json`, as `--full` does. Otherwise a model changed but not committed passes the check while the commit still has the old one. Whether there is anything to commit is asked of git and not read from the file, so that a commit that failed can be tried again. "Beside none" with none today is the same, and is the first adoption.
12. L8, and your question 4. ADR 0133 §7 has a person decide. So whether an agent may run `--adopt none` is the owner's to say. Write L8 so that either answer fits: the message names both commands, and says nothing of who runs them. Put the question in `plan.md` with both consequences: if only a person may, every agent ticket that changes the prompt stops with a red test.
13. L1. Add a test of a failed read in a paid run whose free check was clean.
14. L3. The pages: no margins on headings; in the two that pass, the edges named in the step are equal to the pixel, and say which coordinates. No "Export" anywhere on the third page.
15. #1942. A result with an empty reason is refused.
16. Order. L3 and L4 touch the same runner, so the chain stays. Say in `plan.md` that it is a choice, and not a need, for L3 to L4.

**Not taken, and why**

- One case at a time: accepted reserve of $0.50 settles the cap.
- A lost call record making a run incomplete: the answer, items and cost are in the JSON. Keep "said on the screen; the run goes on", say it in the report too, and name the old test that changes (`apps/cli/unit/evals-layout.test.ts:452`).
- Serialised adoption, hashing large inputs, checking a stored hash against stored samples, checking the agent's prose against the verdict: not in the design, and one person runs one command.

Go through your ADR corrections again: keep only those that still hold, and mark each as wording or as a change of what was decided. In `plan.md` cut "For the owner" down to what is truly theirs, in plain words, each with a recommendation and what happens otherwise.

Return as `worker_done`: for each of the 16, the ticket and line where it is done, or why not; the remaining owner questions; the remaining ADR corrections with their mark; body lengths.
