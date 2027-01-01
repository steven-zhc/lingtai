# Draft: `evals/grading.md` (version 6, not reviewed, not in the repository's docs yet)

ADR 0133 §4 gets the decision in three sentences and links here. `evals/README.md` (#1942) links here.
The parts on items, reasons and the result describe what E2b and E5 are to build; none of it is built today.

---

# Writing a grader

A grader says what a model's answer got right and wrong, and why. A person who reads only the result
should know what to change next.

## Four questions, in this order

| | Question | Graded by | Effect |
|---|---|---|---|
| 1 | Was the run valid? A wrong label, a broken page or a failed measurement is not the model's fault. | code | no grade: a *fault*, and the run is interrupted |
| 2 | Was it right? One item for each thing that can go wrong on its own. | code | every item must pass |
| 3 | Was it steady and cheap? Three runs alike, a second call needed, cost, time. | code | reported only |
| 4 | Was it good, where code cannot tell? | a model, against a rubric (**future work: nothing builds it**) | reported only, until a person has checked it against their own scores |

There is no total score. A total can hide a missed fault behind good marks elsewhere.

## Items for question 2

| Item | Right when | layout | act |
|---|---|---|---|
| `answer` | the first answer could be read | yes | yes |
| `element` | it named the labelled element or elements | yes | yes |
| `action` | the labelled action, and its value where it has one | | yes |
| `result` | act: the page shows the labelled effect **and no other** | | yes |

An item that could not be judged because an earlier one failed is `not judged`, never `failed`.
In layout the model names elements and code measures them. Where the elements are right and the measurement is not what
the case expects, the case or the code is wrong: that is a fault, not an item.
A new ability picks from these and adds one only for a mistake none of them would show.

## Every item has a reason

- **By code**: what was expected and what came, from the values compared:
  `element: expected link "Fix login" (e14), got article "PR #1960" (e12)`.
- **The model's own reason** for its answer is shown beside it. It helps to find the cause. It is never evidence
  that the answer is right.

## When a model grades (future work)

No eval has a model grader yet. These are the rules for the first one.

1. Use it only where code cannot tell: a claim's wording, a page's appearance.
2. One question for each call. Never "is it good?" for everything at once.
3. A score from 1 to 5, with what each score means written down and an example of each. 4 and above passes.
   If two people cannot agree on what separates a 3 from a 4, use pass or fail instead.
4. **The reason comes first, then the score**, in the answer's schema and in the prompt's words. A score written first is
   a guess that the reason then defends. Make both fields required: Claude's structured outputs keep the schema's order for
   required fields only. Another agent may not keep it, so the prompt says it too. A unit test checks the order.
   A score with no reason is not a grade.
5. It may answer `unknown`. That is counted apart and goes to a person.
6. Before its score counts, a person scores about 20 answers without seeing the model's, and the disagreements
   are read. Do it again when the rubric or the grading model changes.

## The result is data

A run saves JSON: for each case whose three runs finished, and each of those runs, the model's answer, and every item as a reason
(what was expected and what came) and then its result; and once for the run, the model, the prompt's hash, the grader's version and the commit. Whatever a person reads is
made from that file, and nothing is kept only in a display. A case that did not finish is named with why, and has no runs.

After a full run an agent reads the scores, the comparison, cost and time, and writes a summary: its reason first, then
whether to adopt the change. Code does the counting and the comparison (ADR 0133 §7).

A run's lines on the screen end with what got better and what got worse since an earlier run, counted from the two files and never stored. A case counts as changed only where two of its three runs did: one is often chance.

**The report is made from it by code, and is the one file a person reads.** In this order: the advice and its reason; the commit, prompt and
model; how many cases passed and each item; the comparison with the version in use; each case that got better, got worse or is still wrong, with its
reasons; and the prompt, with what changed and one full example.

Of the held-out cases the report gives only how many were wrong and in which items. One that led to a change of the prompt
becomes an ordinary case, and a new one is written in its place.

## Check the grader

- One unit test for each item, with an answer that fails that item and no other.
- `--dry` gives the labelled answer to every case and must grade all of them right.
- When a prompt is changed because of a wrong case, open its raw answers first: the grader may be what is wrong.
