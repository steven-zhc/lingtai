# Draft 10: the sixth audit's findings on draft 9

Changed from draft 9: `E2b.md`, `E3.md`, `E9.md`, `edit-1942.md`, `plan.md`. No ticket or edge changed. Nothing is published or run. All four findings hold.

## 1. A half-written result, and one session for two invocations

**Checked**: `apps/cli/src/doc-images.ts:212-245` writes a temporary file and links it. A direct `wx` write can leave part of a file under the final name. `runStamp` is the minute, case and number (`apps/cli/src/evals/run.ts:256`); `callId` is built from it (`packages/verify/src/run.ts:427`), becomes `runId` (`apps/cli/src/verify.ts:132`) and then the session id (`packages/agent/src/claude-code.ts:92-99`).

**Changed**, `E2b.md`: the `wx` instruction is replaced by the audit's sentences; a unique `runStamp` component for each invocation; both in *Done when*. The existing test of the ids (`evals-layout.test.ts:413-416`) is named, since it has to change.

The losing run's local result stays hidden behind the repository's of the same name. It is *incomplete*, so it is never a default, and I added no rule for it.

## 2. *Same* over a lost pass, and the selection rules

**Checked**: `score.ts:26-43` passes a set with a false alarm within the limit and not one with a wrong element, and both are not `right`. `promptIdOf` hashes no model, and its prompts are built over placeholders (`abilities.ts:70-80`, `:319-323`).

**Changed**, `E9.md`:
- The sentence *it is chance or a change to the code* is cut.
- *Which earlier run* and *The same case* are rewritten as the audit words them. The reason table became the second and third pairing steps.
- Beside every word: the compared count, and both verdicts where both runs are full.
- A still-wrong case whose kind of mistake changed says then and now.
- Held-out: name and failed items only. The example, the text and *Done when* agree; the example is now two full runs with one held-out case.

**One addition this needed**, `E2b.md`: each run in a result carries `grade`, E2c's word. Without it, E9 would have to copy E2c's table to rebuild the kind of mistake, and could not tell *not found* from another element.

**Parse errors**: `E2b.md` and `E9.md` say the parser's message is never printed. `apps/cli/src/evals/layout.ts:50` prints it today for a `case.json`, a held-out one included.

## 3. A changed page leaves a false pass

**Checked**: the `hidden-element` page and label; `run.ts:940-945` asks again where the second element is null; the dry model answers null both times (`layout.ts:169-180`); the grade reads the first answer and the step (`:201-216`). A style that lines the other button up turns a right case into a miss while the dry pass stays right.

**Changed**: `E3.md`, the table's second row, *The three fields*, the reason under the table and the test; `edit-1942.md`; `plan.md` marks it as **a change to the approved design (§3.4) the owner must approve with publication**, at the top and in R11. `E9.md` needed nothing: it already compares the page.

## 4. History

**Changed**, `E9.md`: *cannot compare* after an unreadable line, the compared count beside each word, and the line-before baseline said outright. No free `--compare`.

## Not taken

Nothing. Open points 2 to 4 of draft 9 stand.

`results-format.md` is outside the draft and unchanged: it lists neither `page` nor `grade`.
