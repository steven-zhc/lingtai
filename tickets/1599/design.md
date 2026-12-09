# Design: #1599 — keep a review's verdict and spend when the restore after it fails

## The shape in one paragraph

Two halves, in two packages. In `packages/actions`, the review path reads the answer before it restores the worktree, and a restore failure becomes a field on the result instead of a `throw`. In `packages/conductor`, the attempt walk reads that field and resets the worktree before the next step's pipeline runs; if the reset fails, the attempt stops. Between the two halves sits a third change the ticket doesn't mention. The pipeline copies only the result fields it names, so `restoreFailed` has to be added there too, or the conductor never sees it.

## 1. `agent-action.ts`: read the answer, then restore

- **Today's order.** `outcome` and `thrown` are fixed at `agent-action.ts:1154-1157`. The restore runs at `:1165`. A `failed` answer throws at `:1170-1177`. `reviewAnswer`/`spentOf` are built only at `:1190-1203`.
- **Change only the success path.** When `thrown === undefined && outcome !== undefined`, build `result` (the `:1190-1203` block, unchanged) before `deps.restore(...)`.
- **Leave the `thrown !== undefined` branches as they are**, including the combined message at `:1174-1176` and the interrupt pass-through at `:1181-1182`. The ticket's edges say *no verdict exists to keep*. Today a failed restore throws before an interrupt is re-raised, and that stays.
- **`outcome === undefined` still throws** `the review returned no outcome` (`:1188`).
- **On `failed`, return the result instead of throwing:**
  - Append the failure sentence (the one already built at `:1171`) to `evidence` through `boundedEvidence`, the same way `restoredNote` is appended at `:1207-1209`.
  - Set `restoreFailed: <that sentence>`.
  - Keep the `context.log?.note('review', failure)` at `:1172`.
  - Don't touch `verdict`, `findings` or `because`. The comment at `:1204-1206` already makes that rule for `restored`: *"`verdict`, `findings` and `because` are not touched: a reviewer that edited the tree has not refused the diff."*
- **Type `restoreFailed` as a string, not `true`.** The conductor's stop has to name the restore failure (Done when, 3rd box). The walk shouldn't recover that from `evidence`, because the ticket says the conductor reads the field, *"never the evidence's words"*.

## 2. `action.ts`: the field has to survive the pipeline

The pipeline pushes a fresh object per action with named spreads (`action.ts:1150-1165`). An unknown key is dropped. Add `restoreFailed` in three places:

| Where | Line | Follow the pattern of |
|---|---|---|
| `ActionResultFields` | `action.ts:121-146` | `sandboxUnavailable`, `action.ts:142` |
| the per-action result type | `action.ts:801-802` | — |
| the spread | `action.ts:1164` | `...(result.sandboxUnavailable === undefined ? {} : { … })` |

The `RunSpent` the ticket is after needs nothing new. It's emitted from `result.spent` before the push (`action.ts:1139-1148`), so returning instead of throwing is enough to emit it.

## 3. `run-attempt.ts`: reset before whatever runs next in that worktree

**Read the field.** In `runStep`, read it where `sandboxUnavailable` is read: `result.results.find((r) => r.restoreFailed !== undefined)` (`run-attempt.ts:3246`). Carry it out to the walk in a walk-scoped `unrestored: string | null`, next to `onSha` (`:1591`).

**Where the reset goes: the next `runStep` visit, whatever step it is, not only `implement`.** Put it before the pipeline, next to where `visitContext` is built (`:2525-2556`).

- A refusal reaches `implement` through the router.
- A pass reaches `merge`, which also stands in this worktree (0108 §2: the worktree's *"scope encloses the merge lane"*).
- The router's own visits are built by `routeProposal`'s `record()` and never go through `runStep` (comment at `:2560-2563`). They touch no tree, so they need no reset.

The ticket wants *whatever runs next in that worktree* to reset first. Gating on the step name would leave `merge` uncovered.

**Use the attempt's existing port.** Call `options.resetToHead` (`:1200`), the one the redo path uses at `:1861-1866`. A missing port answers `failed` there too (`'this attempt was handed no way to reset the worktree'`).

- On success, clear `unrestored`.
- The redo path's reset at `:1861` has already put the tree back, so clear `unrestored` there as well, to avoid resetting twice.

**On failure, stop the way the redo path does.** Record a `StepDidNotFinish` (`:397-402`), set `stopped`/`unanswered`/`end` through `unansweredEnd` as `cannot` does at `:1843-1854`, and give it its own `because` (e.g. `'worktree-not-restored'`). Make `detail` name both failures: the review's `restoreFailed` sentence and the reset's `failed`. `'redo-not-started'` is a free string that nothing matches on (it occurs once, at `:1846`), so a new value costs no table entry. Factor `cannot` out rather than copying it.

**The decision the ticket doesn't make: `resetToHead` resets to `HEAD`, not to the reviewed sha.** `kept-run-port.ts:271` runs `reset --mixed HEAD`. `restoreAfterReview` resets to `onSha` and checks first whether HEAD moved or a branch was checked out (`kept-run-port.ts:200-205`). In the Foundry case the restore failed at its first `rev-parse` (`:193`), so nobody knows whether the reviewer committed. If it did, `resetToHead` cleans the files and leaves the reviewer's commit as the fix round's starting point. That is #587's leak by another route.

So: after a successful reset, compare the `head` it answers (`kept-run-port.ts:282-283`) with the walk's `onSha`.

- **They match:** go on. One reset fixed the tree, so the attempt doesn't stop.
- **They differ:** stop as above, with a `detail` that says HEAD is at X and the review was of Y.

This keeps the seam the ticket names, never proceeds on a moved HEAD, and costs one string comparison. The alternative was a new port that resets to `onSha`. I rejected it because a reviewer that committed is rare, and a stop that names it is the honest answer for a case the restore itself could not handle.

**Check this while building: `conduct.ts`'s `resetToHead` keeps uncommitted work first.** It calls `keepUncommittedWork()` before the reset (`conduct.ts:6082-6090`). That function commits a WIP whenever `stoppedBy` is non-null and not `'no-commits'` (`conduct.ts:2790-2792`). Called after a review, it would commit the reviewer's leftovers if `stoppedBy` were still set.

`stoppedBy` is reassigned on every implement run (`conduct.ts:5332`, `:5435`, `:5796`, `:5822`), and a review only runs after `implement` passed. So I expect it to be `null` or `'no-commits'` here, but I haven't proven it. If any path leaves it set into `review`, the conductor's wrapper has to skip the keep when it's called for this reason; it must not commit. A unit test can pin this with the conduct-level fakes `conduct-a-whole-attempt.test.ts` uses.

## ADR

The ticket quotes *"ADR 0108 §24 (`0108:614-616`)"*. **That section doesn't exist.** `doc/decisions/0108-a-refusal-buys-a-round.md` ends its numbered list at §23 (`:553`), `## Consequences` follows at `:575`, and `:614-616` falls in `## Not built yet`, about `redoStep`. No text in `doc/` says *"verdict is recorded before the worktree is restored"*.

- Nothing accepted contradicts this shape, so nothing needs superseding.
- Don't cite §24 in a code comment. Cite #587 and #1599.
- Writing that rule into 0108 is an edit to its topic ADR (CLAUDE.md: *"A decision that changes is an edit to its topic's ADR"*). The ticket puts docs out of scope, so leave it for the person who owns 0108.

## Tests

All unit-level. Nothing here needs `pnpm test:integration`.

- **`packages/actions/unit/agent-action.test.ts`**, which already fakes `restore`. Two cases, each with `restore` answering `{ failed: '…' }`:
  - **Refused with one actionable finding:** returns `verdict: 'failed'`, that finding, a `spent`, `restoreFailed` set, and `evidence` ending with the failure sentence. No throw.
  - **Passed:** returns `verdict: 'passed'` and the same `evidence` tail.
  - Add one assertion through the pipeline (`action.ts`) that `RunSpent` is emitted and that `restoreFailed` survives into `results`. That's the dropped-key trap from section 2.
- **`packages/conductor/unit/run-attempt.test.ts`**, which already drives `resetToHead`. Three cases:
  1. A review result carrying `restoreFailed`, then a refusal routed to `implement`: `resetToHead` is called before the implement pipeline's first action.
  2. `resetToHead` answering `failed`: the attempt ends `did-not-finish`, its `detail` names the restore failure, and `implement` never runs.
  3. `resetToHead` answering a `head` that isn't the walk's `onSha`: the same stop, naming both shas.

## What would settle it on a real log

After the change, a run like Foundry's comic-r4 should show:

- a `RunSpent` whose `for` is the review action;
- the review's verdict and findings in that step's `StepEnded.outcome`, with the restore sentence at the end of the action's evidence;
- then either the next `StepStarted`, or a `StepEnded` that ended `did-not-finish` with the new `because` and a `detail` naming both failures.

There should be no `ReviewEmpty` caused by the throw.
