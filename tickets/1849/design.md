# #1849 — the commit beside each acceptance result and each fix round

No seed changes, no new event or field, and no ADR conflict. Everything here is board-side: `apps/board/src/lib/*` and `apps/board/src/app/*`. Four decisions are not obvious from the ticket.

## 1. Which sha the acceptance facts line names: the results directory's own `commit`, falling back to the `verify` action's `onSha`

The board already reads the commit the results were written at. Each execution directory holds a file `commit`. It is written by `apps/cli/src/verify-machine.ts:185` with `git rev-parse HEAD` in the worktree, before the run starts. The comment there says: *"Whose commit these results are (#1651): the board compares it with the commit its verdicts are about"*. `acceptance-read.ts:227–228` reads it into `sha`, and `staleOf` (`:182–183`) hands that `sha` to `onThisCommit` to decide `stale`.

So the sha printed is that same `sha`:

- **Agreement.** The commit named and the *earlier commit* label are decided by one value, so they can never disagree.
- **Running round.** This is the only source that is right while the round is still running. At that point there is no `StepEnded` for the top round yet. The `verify` verdict in `state.steps` is the previous round's, which is what `onThisCommit`'s `running` branch (`acceptance-view.ts:295`) already refuses to trust. The ticket's edge *"the sha shown is the one the results were written for"* is exactly this case.

**Fallback.** When the directory recorded no `commit` (`sha === null`), or the directory is gone (`goneView`, `acceptance-read.ts:184`), take the `onSha` of the reached `verify` action in the last `StepEnded{ outcome.step: 'build' }` whose `outcome.round` equals the directory's round. That is the ticket's *"pass the `verify` action's `onSha`"*.

The directory's round is `context.round` (`packages/actions/src/verify-action.ts:383`), and the outcome's is `StepOutcome.round` (`packages/domain/src/action.ts:358`). That the two count the same thing is my reading. The field that would settle it is `StepEnded.outcome.round` beside the `<round>-<k>` directory name of the same run.

If both are present they are equal by construction: one is `rev-parse HEAD` at the action's turn, the other is *"Where the branch stood when this action's turn came"*. Do not compare them.

**Edges:**
- Skip a `verify` result tagged `NotReached` or `NeverStarted`.
- Treat `''` as unknown. Use one helper, `sha7(x): string | null`, that returns null for `''`, null or undefined. Every new line goes through it, and a null prints nothing. That covers `apps/board/src/app/actions.ts:332`'s `onSha: ''` and every other source.
- **Rerun.** Each execution `<round>-<k>` has its own `commit` file. `readAcceptance` already reads the earlier executions (`:220–224`). Read their `commit` too, and carry the distinct values oldest first. One value prints `on e92ea5d`. Two print `on a1b2c3d, then e92ea5d`.

**Shape:**
- `AcceptanceView` gains `onSha: string[]`, empty meaning unknown.
- `stale` becomes `{ round: number; onSha: string | null; now: string | null }`.
- `now` is the attempt's head, the same value `attempt-tab.tsx:233` prints as `head …`. A page that says `(78ed5a0)` in the note and `head 78ed5a0` in the attempt line can then never show two different heads.
- Wherever `now` is null, the note drops the parenthesis.

## 2. The sha goes into the facts line, not into `acceptanceLine`

`acceptanceLine` (`acceptance-view.ts:224`) is also the build row's collapsed summary: `evidence.tsx:236` prints `${acceptanceLine(acceptance)} · ${oneLine(g, state)}`. The mock puts `· on <sha7>` on the facts line only, so it goes in `acceptance-block.tsx` right after `{acceptanceLine(view)}` (`:91`) and before the duration (`:92`). That position matches the mock: summary, then `· on e92ea5d`, then `· 3.4 min`.

The *Done when* example `acceptance · 2 of 5 red · on 3f2a9c1 · 41 s` has the same order. The mock's text wins over the example's wording, which `acceptanceLine` does not produce. Leave the stale lead at `acceptance-view.ts:226` (`acceptance of an earlier commit (round N): `) as it is; the mock does not touch it.

The note at `acceptance-block.tsx:105` becomes the mock's sentence: `These results are of round 5, on e92ea5d — an earlier commit than this one (78ed5a0).` Keep the existing second clause, *"this commit's build has not written any yet"*. The mock replaces the first clause only.

## 3. The two `evidence.tsx` lines need `onSha` on `StepEvidence`

`StepEvidence` (`evidence.tsx:33–45`) has no `onSha`. The attempt view already computes one per verdict (`task.ts:1685`, `onSha: s.onSha ?? null`), and it is dropped at the type boundary.

**Changes:**
- Add `onSha: string | null` to `StepEvidence`.
- Carry the distinct non-empty values of the group's stale verdicts in `StepSays`.
- Print `about an earlier commit, e92ea5d` at `:160` and `:268`.

**Edges:**
- If the stale verdicts name more than one commit, name each, oldest first.
- If none is known, the line stays exactly as it is today.

## 4. The fix-round line is a new pure fold over `attemptEvents`, and *head stays* is the action's own `onSha`

Write `fixRoundsOf(events)` in a new `apps/board/src/lib/fix-rounds.ts`:

- **Input.** Read every `StepEnded` with `outcome.step === 'implement'` and `outcome.round >= 1`. Round 0 is the implement itself, not a fix round: *"implement is round 0, and only a fix round counts from 1"*, `packages/domain/src/events.ts:712`.
- **Grouping.** Group by round. One round can end more than once: a judge's split visits (#1825, `StepStarted.lineRound`, `events.ts` near `:1450`) or a redo.
- **A round's head** is the last non-null `headOf(outcome)` (`action.ts:530`) across its outcomes. `headOf` already skips a null within one step, so this extends the same rule across visits.
- **Interrupted.** The round is interrupted when its last outcome's `commit` action is `Interrupted`.
- **Running round.** A round still running has no `StepEnded` and is not listed. This is the same fold as the row, so a stale page is never newer than its row.

**Wording**, latest first, then the rest in parentheses, newest first:

| Case | Text |
|---|---|
| Committed | `round 5 left e92ea5d` |
| No commit (`head` null) | `round 4 committed nothing` — never the previous round's head |
| Interrupted with a head | `round 4 interrupted at a1b2c3d` |
| Interrupted, no head | `round 4 interrupted, committed nothing` |

The newest round reads `fix round 6 · committed nothing · head stays e92ea5d`. Take *head stays* from that round's `commit` action's own `onSha`, not from a previous round's head. It is where the branch stood when the round's turn came, so it stays right after a clean base merge or a person's commit between rounds. When it is `''`, drop `· head stays …`.

**Where it is computed and drawn:**
- Compute it in `loadTask` beside `readAcceptance` (`task.ts:2777–2806`), from the same `attemptEvents`.
- Pass it into `StepRows` (`evidence.tsx:198`).
- Draw it as one `<p className="facts">` under the `implement` row's summary. Draw nothing when there is no fix round.

## Tests, and what checks them

Everything is unit:

- `apps/board/unit/acceptance-block.test.tsx` pins:
  - the facts line with `· on <sha7>`;
  - the stale note with both shas, and without `now`;
  - nothing printed for `''`;
  - two shas after a rerun.
- `readAcceptance` with a fake `VerifyIo` pins:
  - the directory `commit` winning;
  - the fallback to the `StepEnded` `verify` action's `onSha` when `commit` is absent or the directory is gone;
  - a `NotReached` `verify` giving nothing.
- A `fix-rounds` unit test pins:
  - committed, `head: null` (*committed nothing*, never the earlier head);
  - interrupted with and without a head;
  - a split round where the code visit committed and the cases visit did not (the round left the code visit's head);
  - newest-first ordering.
- Pin the `evidence.tsx` lines through `oneLine` and `StepRows` with a `StepEvidence` carrying `onSha`.

`realVerifyIo` reaching the disk is the integration half and is not run in a pass. The fake-io `readAcceptance` test above is the unit-level claim that stands in for it.

The PR carries the before and after of each changed line, as the ticket asks.
