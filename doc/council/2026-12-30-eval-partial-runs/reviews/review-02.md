raw:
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
