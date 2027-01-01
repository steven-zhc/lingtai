# Draft 6: what changed from draft 5

Base `c3b2f0d2b`, and `ddfa1ae1c` (on `steven-zhc/studio`) for the glossary. Nothing published, no code, no eval run. Draft 5 is untouched. `E4`, `E7`, `E8` are byte-for-byte the same.

## Files

| File | What changed | Why |
|---|---|---|
| `E2c.md` (**new**) | Layout is graded by item (`answer`, `element`, `result`), each with expected and got; a table gives today's grades from the items; ADR 0133 §4 gets the three sentences and the link. | Decision 1. |
| `E2b.md` | The result is one JSON file for full runs and parts, in place of the Markdown summary, with its form, the screen lines made from it, and `prompt`. Blocked by E2c. ADR 0133 title, §1, §7, §8, *Consequences*, ADR 0134 §2, the 0133 row of `doc/README.md`, and *Scenario*, *Part*, *Full run* in the glossary's *Words in the evals*. | Decisions 2 and 3; ruling 4. |
| `E3.md` | `request` and `case` are fields of each case in that file; there is no second record. Every rule on which run decides is kept. One row added: another `grader` means run again. | Decision 2; the `grader` rule of `results-format.md`. |
| `E5.md` | Four items. `result` passes only where the page shows the labelled effect and no other, and its `got` lists every line gained or lost. What `result` cannot see. "The effect's text was not there before" moved from the grade to the faults. | Decision 1; rulings 1, 2 and 5. |
| `E6.md` | Cases graded by E5's items; two edges for `result` (hover, scrolling); "four conditions" gone. | E5 changed. |
| `E1.md`, `E2a.md` | A sentence or two that called what a run writes a *summary*. | No longer true. |
| `edit-1942.md` | Also the title, the *Problem* row, the *Edges* line and *Done when*: result, not summary; links `evals/grading.md`. | Decisions 1 and 2. |
| `edit-1940.md` | The runner paragraph: items (a `conflict` passes `answer` and fails rule 3), the result file, `prompt`, E3's hashes. | Same; ruling 3. |
| `edit-1642.md` | One sentence: items, result file, hashes. | Same. |
| `edit-1938.md` | The title, ten sentences of the body (result file, not summary; `--dry` writes nothing), and one added line with the `prompt` sentence. | Same; ruling 3. |
| `plan.md` | E2c, R24–R26, the display and the model grader as later work, commit `evals/grading.md` before publishing. | Above. |

## Rulings on the first version of this draft

1. `nothing else` is inside `result`. A missing element's `result` expects `nothing`, so every act case has the same four items.
2. No `other` control, and `--dry` clicks nothing extra. A unit test with a fake page that writes the effect and one thing more proves `result` fails.
3. `prompt` is `promptIdOf`; the #1938 edit says how an eval on no list gets one.
4. E2b adds the three words to the glossary.
5. `expect`, `measured`, the split and the fault are kept.

## Why E2b is split

E2b was already the largest ticket, and grading by item is a decision that can be checked alone: no verdict changes, and the reasons show on the screen and in `grade.json` as soon as it lands. The JSON result stays in E2b, because it replaces what that ticket has to rewrite anyway, and today's two half runs are neither a `part` nor a `full` run.

## Passing layout does not change

A run is right where `answer`, `element` and `result` all pass, which is exactly today's `right` (`apps/cli/src/evals/layout.ts:201-217`). `miss`, `wrong element`, `false alarm`, `not found` and `no answer` are derived from the items and the case's expected result (table in `E2c.md`). The case grade over three runs, the verdict and the one allowed false alarm are untouched.

## What still does not fit

1. **The judge's eval (#1938) has no way to commit a result yet.** E2b gives parts, `--full` and committing to what is on the list of abilities and actions, and the design leaves the judge's eval undecided. Its issue asks for a committed result; the edit keeps that and only renames it. To decide when its hold is lifted.
2. **`results-format.md`, on `prompt` for seed params** (line 65): "can change when it need not" is one direction only. It also stays the same when `paramsSchema` changes, since the entry's ask has `schema: null` (`packages/verify/src/abilities.ts:284`). `request` catches that, so what says a new run is needed is still right.

Words left on purpose: `E2b` and `E2c` call today's Markdown file a *summary* where they describe it or replace it; the `OLD` blocks quote the live issues; `E3` says there is no second record.
