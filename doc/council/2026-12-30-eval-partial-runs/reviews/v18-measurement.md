Subject: Measurement review: accept with changes, one blocking defect

# Review: measurement (contrarian)

## Blocking

**The "one false alarm" rule has no input, and the sample applies it wrongly** (§什么时候建议采用, §grader, sample).
- `TOLERANCE.layout.falseAlarms` counts wrong cases by kind. The new `Item` holds only pass, fail or not judged, so `adopt.ts` cannot compute it.
- The sample excuses `bar-middle`, where the model said "not found". Today that grade fails the eval at any limit (`score.ts:36-40`, `evals-score.test.ts:35`), and ADR 0134 §7 forbids it. Without the excuse, 19/20 misses the standard.
- A real false alarm means right elements but a red step (`layout.ts:210-215`). After the model names the elements, code alone decides (`run.ts:912-1046`), so the model cannot cause one.

*Smallest fix:* delete `TOLERANCE` and correct the sample. Otherwise add a `kind` to failed items and key the limit on it.

## Non-blocking, most important first

My estimates assume independent calls with the same pass rate.

**1. An unchanged prompt often fails.**

| True pass rate per call | Fails "60 of 60" | Passes at least once in 3 tries | Fails with the fix |
|---|---|---|---|
| 99% | 45% | 91% | 2% |
| 98% | 70% | 65% | 9% |
| 90% | 99.8% | 0.5% | 86% |

The one real 60/60 (two partial runs) only shows a rate above about 95%. The design's remedy, "再考一次", with `--adopt` taking the latest run, means retrying until lucky; that lucky run then becomes the baseline.
*Fix:* when a case scores 2 of 3, ask it three more times in the same run and require all three. Row 4 uses the first three only. This costs about a cent.

**2. "Better" is often chance.** At 98–99%, an unchanged prompt gains net cases 29–36% of the time, and loses them as often. The sample's two up, one down is a coin flip (p = 0.5).
*Fix:* list a case as changed only if it moves by at least 2 of 3 passes (chance of any such case: 1–4%); call the rest "wavered". Say 变好 only when cases moved up and none moved down.

**3. Twenty cases are about eleven questions.** `placePrompt` receives neither the edge nor any position (`run.ts:139`). From the page sources, the eight Totals/Close cases should therefore send identical text, as should two other pairs. I did not run them to confirm. Three of the six held-out cases (`align-1px-apart`, `align-bottom`, `off-centre-2px`) repeat ordinary ones.
*Fix:* `--dry` hashes each final prompt, prints the distinct count, and refuses a held-out case that matches an ordinary one. Replace those three.

**4. Held-out cases leak.** The folder name states the difficulty by rule, and the report prints it with the failed item. The committed JSON holds everything, and an agent tuning the prompt can search it. Repeated `--full` runs tune to these cases too.
*Fix:* the report gives only a count and the failed items, as the summary agent already sees. Once a prompt is changed because of a held-out failure, that case becomes ordinary and a new one replaces it. Tell tuning agents not to open either source.

**5. 5% means different things by size.** At 20 cases it is one case lost entirely; at 8 cases, two lost passes.
*Fix:* require 5% **and** at least three passes. The 80% rule is fine.

**6. The final agent** adds something only in row 6, weighing cost against equal quality. In row 5 it has no criterion. The sample shows the danger: "现在都能认对", from three calls each.
*Fix:* code supplies the word (better, same, mixed) and the chance note; the agent may not claim more.

**7. Layout's items carry one signal.** If `element` passes and `result` fails, the code or the case is wrong, not the prompt.
*Fix:* report it as such, with no advice against the prompt.

## Contradictions and false statements

- The JSON example blames the model for missing a 2 px gap with both elements right. The prompt forbids judging distance (`PLACE_SYSTEM`), so "先修这一项" sends the developer to the wrong place. "差 2 px 能不能发现" likewise tests code.
- The run count belongs "above the advice" in one section, but in part 2 in the report table and sample.

## Cut

`TOLERANCE`.

## Scores

| Area | Score | Reason |
|---|---|---|
| Architecture | 4 | Clear split of run, grade and adopt |
| Reliability and correctness | 3 | The blocker, and noise read as signal |
| Requirements | 4 | All six steps are there; "better" is weakly supported |
| Maintainability | 4 | One rules file |
| Cost | 5 | About $0.03 a run, so confirmation is nearly free |
| Testability | 4 | Pure rules; add chance cases |

Weighted: 3.85.

**Recommendation: accept with changes.** Fix the blocker, and put 1 and 2 into the ADR, because they define "right" and "better". Tickets can settle the rest.

