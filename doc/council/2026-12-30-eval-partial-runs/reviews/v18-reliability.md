Subject: Reliability review: accept with changes, 2 blocking

# Reliability review: evals, finished design

Read only; no eval was run. Line numbers are from this worktree.

## Blocking

**1. Nothing tells `adopt.ts` which kind of mistake a case made** (*采用的规则放在哪里*, *grader*). `TOLERANCE.layout.falseAlarms` counts by kind, but `Item` and the result JSON carry only item, reason and result. A miss and a false alarm both read `element: pass, result: fail`; the design's own JSON example is a miss of that shape. Counted as a false alarm, a forbidden miss meets the standard.

The sample report already gets this wrong. It calls `bar-middle`, answered "not found" twice, an allowed false alarm and says 达到标准. ADR 0134 §7 allows no "element not found", and today's code grades it `not found`, which fails (`layout.ts:201-216`, `score.ts` `verdictOf`). On a first deployment that flips row 2 (no) to row 5 (usually adopt).
*Fix:* the grader returns a named kind for each wrong run, stored in the JSON. Copy 0134's definitions and correct the sample.

**2. `--adopt` can record a version nobody uses, and later advice is then wrong** (*采用的步骤*). It always takes the latest full run.
1. Haiku with the new prompt scores 57/60, and you mean to adopt it.
2. You try `--full --model claude-sonnet-5-6`, which scores 60/60, and decide it costs too much.
3. `--adopt` writes Sonnet to `live.json`. The prompt hash matches, so the unit test passes.
4. A better Haiku prompt scores 58/60. Row 3 says 不建议, though it beats the 57/60 in use.

A later interrupted run also blocks adopting an earlier finished one.
*Fix:* `--adopt [<run>]`, refused while the run's model is not the production model.

## Non-blocking

- **"As good but much cheaper" is often refused before the agent sees it.** In use 60/60 at $1, new 59/60 at $0.10: row 3 refuses. In use 59/60, new 57/60: the agent decides. If each answer is right 99% of the time, a 60-answer run is perfect only 55% of the time. *Fix:* send a case that lost one pass of three to the agent. The owner should see this before the ADR.
- **Row 4 cancels the tolerance.** From 60/60, one allowed false alarm failing 3/3 gives 57/60, exactly 5%: refused. With 21 cases it is 4.8%: the agent decides. *Fix:* exclude tolerated cases from row 4.
- **The unit test cannot rebuild every hash.** The hash includes recipe text, but CI has no recipe (`check.yml` sets `LINGTAI_HOME` to a missing path). The first such prompt, such as the reviewer's, stays red. *Fix:* hash recipe text separately, checked only at run time.
- **The hash misses changed input.** The design treats a new snapshot format as a prompt change, but fixed samples cannot show it: test, `--list` and report all say unchanged. *Fix:* also store a hash of each prompt actually sent.
- **Two branches.** B is compared with live L0; A then lands a model-only change, L1. B's `--adopt` still succeeds on stale advice. *Fix:* refuse when the result's `live` differs from `live.json`.
- **`--adopt none` drops the baseline.** An agent with a red build can run the printed command; 57/60 then reaches row 5 instead of row 4. *Fix:* still show the last adopted run.
- **Re-running the in-use version has no steps.** Its commit lacks the new cases. *Fix:* document putting the old prompt into the current tree.
- **Two timeouts count as a wrong answer,** so a hanging service yields 不建议. *Fix:* treat them as interrupted.
- **Results saved only locally** leave `live.json` pointing at a missing file. *Fix:* `--adopt` refuses.
- **The commit is read after the run today** (`evals/run.ts`, `realRun`). *Fix:* read it with the dirty check.
- **Speculative:** an unpriced new model never finishes layout: 60 × $0.10 > $5.

Rebase and dirty tree otherwise hold up.

## Contradictions
- The JSON example's advice says 要求全对; layout allows one false alarm.
- "Service errors are not the model's fault", yet two timeouts are.

## False as stated
- "模型写在配方里，这个测试查不到": layout's and act's model is a code constant, `STEP_MODEL` (`packages/verify/src/ports.ts:8`, used at `run.ts:446`). Changing it leaves the test green; the test could check it.
- `dryAnswer: (expected) => refsOf(expected)` cannot work: refs exist only in the live snapshot (`layout.ts`, `dryModel`). Pass the prompt too.

## Cut
- The paid run in `--against`: compare two stored results for free.

## Scores
| | | |
|---|---|---|
| Architecture | 4 | clear split of run, grade and adopt |
| Reliability | 3 | the two blockers |
| Requirements | 4 | cheaper-model case only partly delivered |
| Maintainability | 4 | one home for the rules |
| Cost | 4 | capped; `--against` is waste |
| Testability | 4 | pure rules; the `live.json` test has gaps |

Weighted: 3.75.

**Recommendation: accept with changes.** Fix both blockers in the text before the ADR; tickets can settle the rest.

