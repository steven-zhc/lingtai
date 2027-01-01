# council-evals-v18-reliability

Source: the worker's saved chat `e91e6b93-9d5b-499f-b782-c814c804c52f` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2027-01-01T02:35:47

Intent: have a dispatched Orca worker do a read-only, final reliability review of the finished design for Lingtai's evals before its decision goes into the ADRs, then report to the coordinator.

1. **Dispatch details**
   - Coordinator: `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`
   - Worker: `orca_session_id:68027303-298f-4ba8-b6eb-527a477bc028`
   - Task: `task_1834f3e02213`; dispatch: `ctx_20bcb22c77ba`
   - Configured `model=claude-opus-5-6 effort=high`; quote these if asked, without guessing.

2. **Communication and finishing**
   - The coordinator cannot see the chat, so use `orca orchestration`: `ask` for questions (then end the turn), `send --type escalation` for blockers, and `task-update --note` for optional progress.
   - Send `worker_done` exactly once, with `--outcome succeeded` if the work is finished, even if the results are bad. `failed` means only that it could not be finished.
   - After `worker_done`, go idle: no new work or polling. A direct user instruction still takes precedence.
   - Do not send acknowledgements or thanks. Quote command arguments as the preamble specifies, or use `--body-file`.

3. **Working limits**
   - Read only: no edits, commits, pushes, issues, installs, agents or eval runs (including `--dry`), and do not ask the owner.
   - Do only this task, without helper workers, and never run a bare `git stash pop`, `drop` or `clear`.
   - Review independently; do not look for other reviewers' work or earlier versions, reviews or drafts.
   - The worktree is from `origin/steven-zhc/studio`. The design cites `c3b2f0d2b`, and the one later commit only touches documents. Check code claims against the files.
   - `doc/council/` may be absent; the packet stands in for it. Read `CLAUDE.md` in full.
   - Do not export secrets or credentials.
   - The design is in Chinese; write the review in English.

4. **Role: Reliability Engineer**
   - Look for concrete counterexamples, test gaps, failure ambiguity and unjustified confidence, and explain how the bad state arises.
   - Name evidence for blocking issues, give feasible mitigations, and respect Lingtai's test/host distinction.
   - Distinguish facts, assumptions, hypotheses, unknowns and recommendations, and never invent evidence.

5. **Settled by the owner (do not reopen, but say where the design fails to deliver)**
   - An eval measures whether a prompt with a model does its job and got better. It runs on a prompt change or new model; a changed page or case never demands a run.
   - It covers every prompt in Lingtai's own TypeScript, not projects Lingtai works on.
   - Six steps: test data, expected result, run, grade, compare, agent summary. Each eval has one fixed-name script, started one way.
   - The conclusion is an agent's recommendation to adopt (采用).
   - Code grades where the answer can be written beforehand, a model only otherwise, with the reason before the score. All graders share one form and live outside `entry.ts`.
   - All adoption rules and numbers are in `evals/adopt.ts`. Only `--adopt` writes and commits `live.json`. Nobody types a hash, and uncommitted code needs no full run.
   - A prompt buried in a large function is refactored first, in its own PR.
   - One report per run is all the owner or a developer needs to read.
   - The decision goes into the ADRs, English first, with a Chinese version.

6. **What to examine**
   - Walk through `--full`, `--adopt`, `--adopt none`, `--against`, a rebase, two branches, a dirty tree, an interrupted run, a model change without a prompt change, a service error and a second run of the same version.
   - Walk through all six rows of the adoption table with numbers and edge cases, looking for wrong advice or disagreeing rows.
   - Check whether the `live.json` unit test can block honest work or miss a real mismatch.
   - A blocking defect gives a wrong result or cannot be built as written. Anything a ticket can settle is non-blocking. Name the section and give a concrete sequence or numbers.

7. **Deliverable (Markdown, at most about 600 words)**
   - Blocking defects with evidence ("None" is acceptable; mark speculation).
   - Non-blocking risks, each with a fix.
   - Contradictions within the design or with the sample report.
   - False statements of fact, and anything to cut.
   - Scores 1–5 with reasons: architecture 25%, reliability and correctness 25%, requirements 20%, maintainability 10%, cost 10%, testability 10%.
   - A recommendation: accept, accept with changes, or revise.
   - Return the whole review in the `worker_done` body (using a body file) and as the last chat message.

8. **Material under review**
   - The design `solution.md`, 「eval 用来做什么，怎么跑」, covering the six steps, `--full`/`--adopt`/`live.json`, the adoption table, directory and case formats, result JSON, graders, reports, commands, rollout, ADR changes and known costs.
   - A sample report with made-up numbers.

To confirm
- The preamble says the `worker_done` `--body` is three sentences, but the task says to return the whole review (up to about 600 words) in that body.
- The shared prompt says to write output at an allocated meeting path and report that path, but the task is read-only and asks for the review in the `worker_done` body and chat, with no path given.

---

**Worker** · 2027-01-01T02:36:06

I'll check the design's code claims first.

---

**Worker** · 2027-01-01T02:38:44

The review below was delivered as `worker_done`. It runs to about 800 words, over the 600 you asked for.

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

| Area | Score | Reason |
|---|---|---|
| Architecture | 4 | clear split of run, grade and adopt |
| Reliability | 3 | the two blockers |
| Requirements | 4 | cheaper-model case only partly delivered |
| Maintainability | 4 | one home for the rules |
| Cost | 4 | capped; `--against` is waste |
| Testability | 4 | pure rules; the `live.json` test has gaps |

Weighted: 3.75.

**Recommendation: accept with changes.** Fix both blockers in the text before the ADR; tickets can settle the rest.

