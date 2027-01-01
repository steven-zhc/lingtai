# council-evals-r2

Source: the worker's saved chat `d99a2886-fd66-47dc-bfae-cde9cb57430e` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2026-12-31T04:08:01

The intent is to have a dispatched Orca worker do an independent blind review of proposal P-37, on how Lingtai's evals can run in parts.

1. **Worker setup**
   - Task `task_916e26860bf7`, dispatch `ctx_0fdf2bd94dbc`.
   - Worker session `orca_session_id:2a1cecd3-e0ff-4fc7-86d7-3f3d21c29de1`; coordinator session `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`.
   - Configured model=claude-opus-5-6, effort=high.
   - Use `orca orchestration` to ask or escalate, and send `worker_done` exactly once. Then stop, with no polling.
   - Start no helper workers unless the task asks.

2. **Review rules**
   - Read only, at commit `c3b2f0d2ba982dd8ddf37812555808a90f241aac`.
   - No edits, commits, pushes, issues, installs, agents or evals (`--dry` included).
   - Do not ask the owner, or look for the author, other proposals, or other worktrees and chats.
   - Read `CLAUDE.md` in full and follow `doc/council/workflow.md`.
   - Check the proposal's code claims against the files, cite file and line, and never invent evidence.
   - Act as a senior technical product strategist, applying the full rubric.

3. **Deliverable**: at most about 900 words of Markdown in plain English, sent as the `worker_done` body (via a body file) and as the last chat message:
   1. Strengths, with evidence.
   2. Blocking defects, with the rule broken and evidence; "None" is acceptable.
   3. Non-blocking risks, each with an improvement.
   4. Agree or disagree on each of questions 1–7, in one or two lines.
   5. What to cut or put off.
   6. Scores 1–5 with reasons: architecture consistency 25%, reliability and correctness 25%, requirements 20%, maintainability 10%, cost and feasibility 10%, testability 10%.
   7. Recommendation, when it is the wrong choice, and what is uncertain.

4. **Brief**
   - The owner wants to run evals by part or scenario (for example, only click).
   - The draft selects by ability/scenario/case. A partial run does not count as a pass.
   - The seven questions cover levels and scenarios, held-out cases, storing partial results, knowing what needs a rerun, grading effects, realistic page sizes, and the next ability.
   - The owner leans towards having the case name the link to click.

5. **Evidence**
   - Only the layout eval exists, with 20 cases, 6 of them held out.
   - `fill` fails on a `<select>`.
   - In the act trial, 19 cases were right and 1 was wrong in all three runs.
   - The trial also showed that clicking a whole card does nothing when only its title link opens.

6. **Proposal P-37: selection and held-out cases**
   - Selector is `ability/scenario/name`, with one scenario per case and flat files kept.
   - Narrower selections exclude held-out cases.
   - Partial results stay local.
   - Only `--full` can qualify an ability.

7. **Proposal P-37: freshness, grading and order**
   - `--list` shows what is stale and the rerun command, based on a wider set of inputs.
   - Act grades both the choice and its effect.
   - Large pages are synthetic.
   - Act comes next, then seed parameters (`given`) before value or count.
   - Delivery: selection, then scoring and records, then native `select`, then the act eval.

8. **Proposal P-37: limits and open decisions**
   - $5 cap with a $0.30 reserve.
   - Cut held-out-only diagnostics first.
   - The owner still has to decide whether to retire `--held-out`, and whether layout should require zero false alarms.

待确认
- The worker instructions say the `worker_done` body is three sentences, while the task says to return the whole review as that body.
- The shared prompt says to write output at an allocated meeting path and report it, but the task is read only and gives no such path.

---

**Worker** · 2026-12-31T04:08:18

I'll check the revision and read the files the proposal relies on.

---

**Worker** · 2026-12-31T04:08:22

`doc/council/workflow.md` isn't in this commit, so I'll note that. Next, the two ADRs in full and the runner code.

---

**Worker** · 2026-12-31T04:09:21

Most of the proposal's citations check out so far. I still need to test the riskier claims: how the runner corrects an act answer, what would make a pass stale, and who reads it.

---

**Worker** · 2026-12-31T04:10:14

It's about 100 words over, so I'll trim it and send.

---

**Worker** · 2026-12-31T04:10:35

# Blind review of P-37

I checked commit `c3b2f0d2` by reading only; I ran no eval or test. `run.ts`, `layout.ts` and `score.ts` are in `apps/cli/src/evals/`; "runner" is `packages/verify/src/run.ts`.

## 1. Strengths

- **It answers the request.** `act/click` runs only click. Partial runs print `PARTIAL`, stay local and never qualify an ability. Bad names are refused before spending; today a second name is silently dropped (`run.ts:98`).
- **It fixes a real gap in the verdict.** Today each half ends in `passes` alone (`score.ts:39-43`), so each may use layout's one allowed false alarm. P-37 allows one across both, as ADR 0134 §7 says.
- **It is right that prompt and model are not enough.** `promptIdOf` hashes placeholders (`abilities.ts:70-80`, `:319-323`), so page, label and executor changes go unseen.
- **Its effect check is feasible.** `Browser.useCase` hands the page to a body the eval can wrap, and `Page` has `url()` and `text()` (`packages/verify/src/ports.ts:200-262`).
- **Its citations hold up**, including the 11/5 and 3/1 case counts.

## 2. Blocking defects

None. Risks 1 and 2 should be fixed in the text before tickets are cut.

## 3. Risks that do not block

1. **Act grading can fail a step that production gets right.** P-37 compares the model's first raw answer with the label and allows no errors. The runner deliberately corrects some answers: for "press Ctrl+K", a click with no element becomes `press` with the key (runner `:665-669`). An empty `press` value means Enter (`playwright.ts:527`), and a click's value is ignored. *Improve:* grade the action sent to `Page.act`, and report the raw answer separately. Let a label accept more than one element where either is correct, such as a link and the heading inside it.
2. **Freshness depends on someone remembering.** Snapshot, execution and grading revisions are raised by hand. P-37 admits they can be forgotten, and then `--list` wrongly says "fresh". *Improve:* the free dry pass already sees every real prompt. Hash those prompts there, so a snapshot format change shows up by itself. Add a unit test that fails when the grading or action code changes without a new revision.
3. **"Runtime" is undefined as a freshness input.** If it includes the Claude CLI's version, each CLI update makes every pass stale. *Improve:* use the runtime's name, and only record its version.
4. **The owner waits too long for the main feature.** Step 1 gives only listing and dry selection. Paid `act/click`-style runs wait for step 2, which also holds scoring, records, freshness and two ADR amendments. CLAUDE.md asks for tickets that finish in one attempt. *Improve:* ship selection with paid partial runs and `--full` first, then freshness. Split step 4 by verb, click first.
5. **Act has no case count.** *Improve:* state a minimum per verb, with about a third held out (ADR 0134 §7).
6. **The PR-card lesson stays in the eval.** The cases agent is meant to read the ability's entry (ADR 0134 §2), and act's `cannot` and `wrong` do not mention this trap (`abilities.ts:261-266`). *Improve:* add "click a card when only a link inside it opens" there.
7. **Layout's next step is unstated.** Under P-37's rules the two saved reports cannot qualify layout, so it needs one `--full` run, about $0.03. The "different commits" point is weaker than it sounds: `e880c735a` and `66deb422a` have identical trees.

## 4. The seven questions

1. **Levels: agree.** Deriving the scenario from the step or verb avoids moving 20 pages. Click will grow largest, so themes inside it may later need a tag.
2. **Held-out: agree.** But allow a direct name with `--dry`, so an author can check one new label.
3. **Partial results: agree.** Local and uncommitted is right.
4. **What needs a rerun: agree** with putting it in `--list` and including cases and pages; disagree with the number of inputs and hand-raised revisions.
5. **Choice and effect: agree** that both matter; disagree with grading the raw answer (risk 1).
6. **Large pages: agree.** Invented rows in board markup meet the no-real-data rule.
7. **Next ability: agree.** Act, then `given`, matches ADR 0134's order of work. ADR 0133 §5 needs the amendment P-37 names.

## 5. Cut or put off

- **Cut:** `--held-out`. `--full` covers it, and repeated held-out-only runs weaken the split.
- **Cut:** symlink rejection and external request blocking. P-37 assumes trusted fixtures, and the server already refuses paths outside its folder (`run.ts:350-355`).
- **Put off:** versioned report headers, the "newer matching failure" flag, and doctor support. Installed copies would show fixture freshness as unknown.
- **Keep** today's refusal of a second run in the same minute (`run.ts:213-219`); simultaneous starts need no support.

## 6. Scores

| Criterion | Score | Reason |
|---|---|---|
| Architecture consistency (25%) | 4 | Reuses the runner and ports; names the ADR changes |
| Reliability and correctness (25%) | 3 | Strong pass rule; raw-answer grading and manual revisions are weak |
| Requirements (20%) | 4 | Answers all seven; the main feature lands late |
| Maintainability (10%) | 3 | Too many freshness inputs and flag rules |
| Cost and feasibility (10%) | 4 | Runs cost cents; steps 2 and 4 are too large |
| Testability (10%) | 4 | Concrete failure tests with fake ports |

Weighted: 3.65 out of 5.

## 7. Recommendation

**Accept with changes:** fix risks 1 and 2, reorder delivery, and make the cuts above.

**Wrong choice if** full runs stay this cheap and prove quick: a name filter plus `--full` would then do. Also if scenarios must cut across verbs.

**Uncertain:** run time, act's case count, results beyond 613 lines, and how often the runner's corrections apply. `doc/council/workflow.md` is not in this commit, so I followed the task's own rules.

