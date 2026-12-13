The shape of #1763 builds what 0108 §5, §9 and §22 and 0118 §1 already say (edited in `856e432`). Nothing here goes against an accepted ADR, so no superseding file is needed.

## 1. Exempt the dispute in one place: `triagedAsk`

`allowedResolutions` (`packages/domain/src/wait.ts:605`), `isPersonAsk` (`:621-627`) and `answerStepOf` (`:670`) all ask the private `triagedAsk` (`:645-650`). Make `triagedAsk` return `null` when the wait is a fixer's dispute. You then fix all three readers with one change, not three:

- the row falls through to `tableResolutions`' `['Approve', 'StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close']` (`:401-402`, and `:431-432` for `ProposedEscalated`), followed by `FixRefusal`;
- the unpushed filter at `:607` still drops `Approve`. That covers the *Unpushed work* edge without a new rule.

A wait counts as a dispute when it is a `FixerDisagrees` reason, or a `ProposedEscalated` whose `proposal._tag === 'FixerDisagrees'`, **and `cases === undefined`**. The ticket says the #1714 row (`cases` set, `wait.ts:119-120`, `attempt-next.ts:207`) is unchanged, so triage's questions still replace that one. Write one exported helper (for example `fixerDisputeOf(reason)`) that returns the dispute body or `null`. Use it everywhere below so the two shapes and the `cases` exclusion are decided once.

Two side effects follow, and both are intended:

- **The person-ask count gets smaller on replay.** `isPersonAsk` stops counting a triaged dispute, so `personAsksSpent` (`packages/domain/src/ticket.ts:94`) gives a lower number for old tickets such as #1760. A dispute is no longer a question, so it should not spend a `personAsks`. This is also what keeps `limitedReason` (`wait.ts:632-641`) from turning a sixth dispute into an `AskLimit` with no `Approve`.
- **No recommendation is drawn.** `recommendedResolution` maps `UndecidedQuestion` to `AnswerQuestions` (`wait.ts:964-965`). That is no longer offered, so it returns `null`. Leave it that way: picking a side is the person's call, and triage only explains (0108 §6, as edited: *"except on `fixer-disagrees`, where it explains and the ruling is a person's"*).

## 2. Record which findings were disputed when the numbers are known, not when Approve is pressed

The fixer sees `brief.context.recheck` numbered 1..n by `findingsHalf` (`packages/conductor/src/fix.ts:767`, `` `### ${i + 1}. …` ``). `offered` is that same list's length (`conduct.ts:6110-6115`). `recheck` is never written to the log: it lives in memory in `runAttempt` (`run-attempt.ts:1621`, `:2355-2358`). Once the pass stops, nothing can turn index 2 back into a finding. You cannot reliably rebuild it from `standingRefusal`, because `recheck` is every finding in the lap (`findingsIn`, `run-attempt.ts:3075-3077`), not one action's.

So resolve the indices in `fixRound`, right after `decideImplementOutcome` (`conduct.ts:6349-6357`), where `findings` is in scope:

- Add an optional `finding` to each entry of the stored `ImplementOutcome.Disputed` (`implement-outcome.ts:24-27`). This copies the precedent of `AlreadyDone`'s `baseSha`/`bodyVersion`, which are *"added where it is stored"* (`:29-34`).
- Fill it only when `refusal.on === 'findings'`. When the refusal is `'output'` or `'conflict'`, index 1 is a command's output or a merge (`:6108-6109`), and there is nothing to file.
- Carry it through: `disputedOf` (`attempt-next.ts:584-593`) and the `Disputed` case (`:303-304`) add `disputed: {finding, why}[]` beside `said` on `Proposal.FixerDisagrees`. Add the same optional field to the `FixerDisagrees` wait reason (`wait.ts:115-121`).

`said` stays as it is, so `wait-words.ts:349-357` / `:406-411` and every existing test that reads it are untouched.

**An old row (no `disputed`) is an unknown value, and it means nothing is voided.** `Approve` on it does what it does today: it continues at `proposed` and files nothing. That is exactly what that button did before #1254.

## 3. Approve appends the void together with the resolution, in one append

`resolveTicketWaitEffect` already writes every event in one version-checked append (`ticket/commands.ts:509`, `appendLost`), and has a `with?: ToAppend[]` slot (`:437-438`). The caller-side hook is `prepare` in `resolve-wait.ts:317`, which runs against the same read.

- Add `with?: readonly ToAppend[]` to `PreparedResolve` (`commands.ts:407-411`) and append it after `events.events`.
- In `prepare`, for `Approve` on a dispute with `disputed` present, build one new event, `FindingsVoided`, on the **ticket** stream. Payload:
  - `waitId`, `runId`, `by`;
  - each `{finding, why}`;
  - the refusing review's `step`/`action` and its `onSha`, read from `standingRefusal(reduceAttempt(runEvents))` (`attempt.ts:973-977`). The backlog key needs these.

  Register it in `events.ts` beside `FindingAccepted` (`:1615`, and the registry at `:3614`).

This settles three edges of the ticket without new code:

- **Double press or retry.** A second `Approve` on an approved wait with the same `onSha` comes back `repeat` from `resolveWaitTransition` (`ticket.ts:1152-1160`). `commands.ts:457` returns before `prepare` and before any append, so nothing is filed twice.
- **Restart between the void and the continuation.** Both are in one append. Nothing can be voided and left unresolved, or resolved and left unvoided. The conductor's continuation reads the event off the ticket stream (§5).
- **Two writers or a stale card.** The version check plus approve.ts's wait-id and sha checks (`approve.ts:224-247`) already refuse these.

`ticketReducer` folds the event onto the wait, for example `voided: Finding[]` on the `waits[]` entry. Bump the reducer version and add a comment line, the way the history at `ticket-codec.ts:184-190` does. Under 0124, a snapshot from the old version is then void instead of wrong.

## 4. Undisputed blocker/major left: Approve is *written* as `FixRefusal`

The ADR says the answer in that case *is* `fixRefusal` on the rest. Everything a person's round depends on is keyed on a `FixRefusal` resolution:

- `grantRef` (`ticket.ts:761`), which feeds `granted` at `conduct.ts:1806` and `atRef` at `conduct.ts:3687`;
- `personFixRoundsOf` (`read-model.ts:425-432`);
- the saved-head check in `prepare` (`resolve-wait.ts:349-360`);
- `requestContinuation` (`resolve-wait.ts:291-301`).

So the decision is: **`prepare` rewrites `Approve` to `FixRefusal{onSha, ref}` (using the saved-head branch it already has) and attaches `FindingsVoided` beside it.** Do not teach the continuation that some `Approve`s are grants. To allow this:

- Relax the kind check at `commands.ts:466-474` for this one pair (Approve → FixRefusal, only when `with` carries a `FindingsVoided`).
- `allowedResolutions` already offers `FixRefusal` on this row, because `said` is non-null whenever there are disputed findings (`wait.ts:602`).
- A second press still comes back `repeat`: the `Approve` branch of `ticket.ts:1158` compares only `onSha`.
- approve.ts's success line (`:269-299`) currently prints `continuationOf(block.reason)`, which is `proposed`. Change it to report from the resolution that was actually written.

"The rest" means the grant's own criterion minus the voided findings. That is the same set a `FixRefusal` on this row briefs today (`declinedBrief`, `wait.ts:489-503`, from the standing refusal's findings). "Every blocker/major of the refusal" is measured against that set too.

Match findings by the stored finding's `file`, `line`, `claim` and `failureScenario`: the event copies them verbatim from the list the fixer was offered. Put this test in one domain function (for example `voidedLeaves(refusalFindings, voided)`) and call it from `prepare` and from §5. If the two places compute it separately, they will disagree.

## 5. Voided findings must leave *every* read of the old refusal, not only the next one

The Watch-out row in the ticket is only part of the trap. On the `proposed` path no new review runs, so `reviewedHeadOf` (`attempts.ts:742-790`) keeps returning the refused review as the last one for the rest of the attempt. Any later continuation in the same run (a conflict round after `merge`, a later grant) would seed the voided findings again. Three places do this:

- `reviewedHeadFindings` at `conduct.ts:1604`, `:1682`, `:1780`, `:1953`, which `run-attempt.ts:1651-1657` adds to `recheck`;
- `grantCriterion(reason, standingRefusal(runState))` at `conduct.ts:1828`. `refusal` is *"not cleared by a later pass or a new head"* (`attempt.ts:231`).

Write one helper, `voidedOn(ticketState, runId)`, that collects all `FindingsVoided` for the run, and subtract its result at those five call sites. In the rewritten-`FixRefusal` case:

- `criterion.findings` is the undisputed rest;
- drop `declined` (the fixer's dispute text). Those findings were ruled void, and the brief at `fix.ts` should not tell the next fixer it was declined over them.

The all-voided path needs no change in the continuation: `continuationOf` already gives `{step: 'proposed'}` (`wait.ts:784-785`, `:793-794`). Add a unit test that proves the walk from there dispatches neither `implement` nor `review`; this is the ticket's own Done-when line. Model it on `packages/conductor/unit/run-attempt.test.ts`, which already builds `FixerDisagrees` passes.

## 6. The backlog projection

`finding_backlog` currently inserts only minors from passing gates, through `findingsRaisedOf` (`packages/projector/src/backlog.ts:247-307`). Add a case for `FindingsVoided`:

- take the subject straight from `parseTicketStream(event.streamId)`, so no `finding_backlog_run` lookup is needed;
- build the key with `findingKey({issue, step, action, file, claim})`;
- insert with the same `on conflict (project, key) do nothing`. That is the projection-level guarantee of *"appears once"*, and a rebuild reproduces it;
- set `severity` to whatever the finding carried (blocker/major).

Update the header comment at `backlog.ts:1-31` (*"Only a passing gate's assessment"*). Leave `findingsRaisedOf` alone. Accept/decline in `packages/conductor/src/backlog.ts` needs nothing: those are keyed by `bkl-<project>-<key>`.

Test this as a unit test with in-memory SQLite, as `packages/projector/unit/backlog-pr.test.ts` does (`createSqliteProjectionStore(openSqliteProjections(':memory:'))`). Reduce a `FindingsVoided` twice and assert one row.

## 7. Board copy

- `resolutionCopyFor` (`apps/board/src/lib/resolution-copy.ts:61-72`): add an `Approve`-on-dispute branch beside the `DiffTooLarge` one, using `fixerDisputeOf`. Title it along the lines of *"The findings do not stand: void them and continue"*. The consequence should say: filed to the backlog, and the attempt continues at `proposed` on this head, or gets a fix round on the undisputed findings when any blocker/major is left.
- `APPROVE_HOVER.disputed` (`apps/board/src/lib/handled.ts:158`) currently says *"let the work land"*. Reword it to match.

## Tests that stand in, all in the unit half

None of this needs `pnpm test:integration`.

- `wait.test.ts`: the triaged dispute row (both shapes) offers `Approve` and `FixRefusal` and not `AnswerQuestions`; `answerStepOf` is `null`; `isPersonAsk` is false; a `cases` row is still replaced; unpushed still drops `Approve`.
- `implement-outcome.test.ts` / `attempt-next.test.ts`: `disputed` is carried from the outcome to the proposal.
- A resolve-wait test on `createMemoryEventStore()`:
  - Approve appends `WaitResolved` and `FindingsVoided` in one append;
  - with a remaining major, the written resolution is `FixRefusal`;
  - a second press is `repeat` and appends nothing.
- `voidedLeaves` / `voidedOn`, and a conductor unit test showing the continuation's `findings` and `reviewedHeadFindings` contain no voided finding.
- `backlog` projection, as in §6.

Whether a real FixerDisagrees wait had `disputed` recorded is settled by the `implement` `StepEnded` for that wait, at `outcome.actions[].result.outcome.findings[].finding`. Whether the void happened is settled by the `FindingsVoided` event that sits beside that wait's `WaitResolved` on the ticket stream.
