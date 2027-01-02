# Writing a case and a grader

How to add to an eval. Running one is in [README.md](README.md).

## A case

A case is a folder `cases/<scenario>/<name>/` with `case.json` and what it asks about.

- **One difficulty** per case. Say which in `why`.
- **Made-up data, or a public page whose licence allows changing and publishing it**, with its source, its
  changes and its licence in the file. Real tickets, spending and personal details stay out, as do pages of
  ordinary web sites. A page loads nothing from the network.
- **An expected result a person settled.** Not what the model answered once.
- **Held out** (`"heldOut": true`) where it is a question no ordinary case asks.

## An item

A grader judges in **items**, each one thing that can go wrong by itself. An item is `pass`, `fail`, or
`not judged` — after an earlier item failed, so that a missing answer is not also counted a wrong element.
All items must pass; there is no total. `layout/grader.ts` has two, `answer` then `element`: when `answer` fails,
`element` is `not judged` with the reason `没有回答，不判` (no answer, not judged).

## A fault is not a wrong answer

A fault means the case or the code is wrong, not the model, and it interrupts the run. In `layout`, elements
all right but the computed result differing from the expected one is a fault, not a fail.

## Code where the answer can be written down

Grade in code wherever the right answer can be written down beforehand. The reason says what was expected and
what came (`要的是 … 给的是 …`: wanted … got …). A result with an empty reason is refused
(`${item} 没有理由`, `apps/cli/src/evals/run.ts`).

## A model as grader — not built

There is no model grader yet. When the first is written (0133 §6): the reason comes before the score and
both are required; each score has a meaning with an example; one item at a time; and a person's own scores
are written first, to compare against.

## Every answer a model gives

The fields come in one order, in the answer form and in the prompt: `reason`, then `feedback` where there is
one, then the conclusion, all required (0133 §6). This holds for a grader's answer, the summary's and the
feedback's, and a new answer form follows it.

## Version

`version` in `define.ts`: *one more whenever what it grades, or how, changes: two versions are not compared.*
Raise it on any change to how the grader grades.
