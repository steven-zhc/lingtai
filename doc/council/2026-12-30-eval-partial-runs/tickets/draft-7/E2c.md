| | |
|---|---|
| **Problem** | A wrong layout case is reported by one word, such as `miss` or `wrong element`: nothing says what was expected and what came, so a person opens raw answers to learn what to change. |
| **Want** | Each run of a layout case is graded on three items, `answer`, `element` and `result`, each judged one with what was expected and what came, and what passes layout is what passes today. |
| **Fix** | `gradeCalls` answers the items; today's grade is derived from them and the case's expected result; the screen and `grade.json` show the reasons. |
| **Watch out** | **No verdict may change**: all items must pass for a run to be right, there is no total, and the one false alarm layout is allowed stays. **A held-out case shows its name, grade and failed items only**, never expected and got. The agent never runs `pnpm evals`. |

---

**The evidence.**

- A run's grade is one of six words and `recovered` (`apps/cli/src/evals/layout.ts:183-188`), decided by `gradeCalls` (`:201-217`) over `namedLabelled` (`:192-198`).
- The screen prints the word (`apps/cli/src/evals/run.ts:51-56`) and `grade.json` holds the word (`run.ts:262`). What the model named, and why, stays in the raw answer.

`evals/grading.md` is the guide to graders. It is in the repository already and is not this ticket's to write.

## The items

In this order. Each is `pass`, `fail` or `not judged`.

| Item | Passes when | Not judged when |
|---|---|---|
| `answer` | the first call did not fail, `asPlace` reads its answer and its labels resolved | never |
| `element` | `namedLabelled` (`layout.ts:192-198`), used unchanged, is true of the first call | `answer` failed |
| `result` | the step ended as the case expects: `passed` for `pass`, `failed` for `fail` | `answer` or `element` failed |

`namedLabelled` compares A always, and B only where the label has a B: a null label is matched by naming none, and one ref for both is refused. So in a window case a right A with an extra, different B passes `element`, as it is right today, and a B that is the same ref as A fails it.

A run is *right* where all three pass. A case is right where all its runs are.

## Today's grades from the items

| `answer` | `element` | `result` | the case expects | grade |
|---|---|---|---|---|
| fail: the call failed, `asPlace` returned null or the first labels are null | not judged | not judged | either | `no answer` |
| pass | fail: an element whose label is not null got null, whatever the other got | not judged | either | `not found` |
| pass | fail: any other mismatch | not judged | `fail` | `miss` |
| pass | fail: any other mismatch | not judged | `pass` | `wrong element` |
| pass | pass | fail | `fail` (the step passed) | `miss` |
| pass | pass | fail | `pass` (the step failed) | `false alarm` |
| pass | pass | pass | either | `right` |

*Not found* is decided before any other mismatch (`layout.ts:208-211`): a wrong A with a missing B, where the label has both, is `not found`, never `miss` or `wrong element`. It is the runner's own reading too (`packages/verify/src/run.ts:940-945`).

A case's grade over its runs, and the verdict of a set, stay as they are (`score.ts:26-43`): a false-alarm case is one whose every wrong run is a false alarm, and the list's limit on those is unchanged.

## Reasons

- Every item that was judged holds `expected` and `got`, built by code from the values compared: for `answer`, whether it was read, with the failure where it was not; the snapshot line of each element compared, or `none` (in a window case B only where it made the item fail); a ref that is not in the snapshot, said as such; `passed` or `failed`, with the step's own message where it failed.
- The first answer's `reason` is kept beside the items as the model's reason, or null. It is never read to grade.
- Text from the browser or the model's runtime is written with no path under a person's home and no session id.
- The screen prints, under a wrong case, each failed item as `<item>: expected …, got …`. The last line, `N of M right`, stays.
- A second call is reported as today (`recovered`), and the items are the first answer's and the step's.

## ADR change, in the same diff

`doc/decisions/0133-a-prompt-is-measured-by-evals.md` §4, add: *Each case is graded by item, one for each thing that can go wrong on its own, each with what was expected and what came. A case is right where every item of every run passes; there is no total score. A model's own reason for its answer is shown beside the items and is never evidence that the answer is right. How to write a grader: [evals/grading.md](../../evals/grading.md).*

## Edges

- **One ref for both elements**, a window case too: `element` fails, as today's *other elements*.
- **A label that does not resolve** stops the case before any grade, as today (`layout.ts:156-159`): there are no items.
- **The label says an element is absent** and the model names none for it: `element` passes. Where it names one: `miss` or `wrong element` by what the case expects.
- **A first answer that cannot be read and a second that can**: `answer` fails; the second rescues nothing.
- **A fault of the measuring** (E1) or a harness stop: no items and no grade, as today.
- **Ctrl+C, the cost cap**: unchanged.
- Restarts, two runs at once, a pause: not applicable.

## Out of scope

- The result file, names and `--full`: E2b. The Markdown summary stays as it is here.
- Any change to the runner, a case, a label or `placePrompt`.
- A model grader.

## Done when

- [ ] `apps/cli/unit/` proves with fakes each row of *Today's grades from the items*.
- [ ] For each item, an answer that fails that item while the ones before it pass, the ones after it `not judged`.
- [ ] Both window cases: a right A with an extra, different B passes all three items and is *right*; a B that is the same ref as A fails `element`. A wrong A with a missing B is `not found`, whatever the case expects.
- [ ] Every judged item has `expected` and `got`; a failure message holding a home path and a session id is shown without them; a held-out case's line has neither `expected`, `got` nor the model's reason.
- [ ] The existing tests of the Markdown summary's counts and the verdict still pass with the grades derived from items.
- [ ] ADR 0133 §4 says it.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up.

## Related

- #1995 decided the grades and `recovered`; #1996 the scoring over three runs. Neither changes what passes here.
- The folders ticket (E2a) set `cases/<scenario>/<case>/`.
- ADR 0133 §3 and §4, ADR 0134 §7.
