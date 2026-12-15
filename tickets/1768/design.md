# #1768: Design note

## Where it goes

There are two entry points. Both feed one new fact on the PR stream, and one existing restart path does the rest. That is the same shape as `PrFixLanded` → `fixOwed` → the restart at the top of the walk.

1. **The check** goes in a new `packages/conductor/src/pr-conflict.ts`, beside `pr-sync.ts`. `pr.ts` is already 1,850 lines, and `pr-git.ts:1` says the git helpers are "shared by `pr.ts` and `pr-sync.ts`".

   Call it `mainConflict(ports, project, n, state, head)`. It returns `{ kind: 'clean' }` or `{ kind: 'conflict', mainCommit, paths }`, and **fails the Effect** on any other git answer.

   It is built only from what the sync already uses:
   - `fetchInto` (`pr-git.ts:46`)
   - `resolve` (`pr-sync.ts:56`)
   - `isAncestor` (`pr-sync.ts:66`). Its comment says: "exit 0 and 1 are the answer, anything else is git failing".
   - Then `ports.git(project, ['merge-tree', '--write-tree', '--name-only', '-z', mainSha, head])`. Exit 0 is clean, exit 1 is a conflict (the paths follow the tree line), and anything else is a failed read.

   **Do not use `conflictedPathsAtEffect` (`packages/repo/src/mirror.ts:176`).** It needs `MirrorOptions`/`home`, which `PrPorts` does not carry. It also reads every blob of each side "because the caller puts it in a triage prompt" (`mirror.ts:178`), and this check only needs the names. A git older than 2.38 answers `merge-tree --write-tree` with a usage error. That is a failed read: nothing is recorded, and behaviour stays what it is today.

2. **The refs are the check's own.** Add two names to `fetchedRef` (`pr-git.ts:10`), for example `'probe-main'` and `'probe-head'`, and drop them in an `Effect.ensuring`, as `pr-sync.ts:202` does.

   Do not reuse `fetchedRef(n, 'main')`. The sync drops that ref when it finishes (`pr-sync.ts:202`, `Effect.ensuring(dropRef(ports, project, fetchedRef(n, 'main')))`). A sweep and a walk of the same PR can overlap right after the sweep records its event, which serves the PR. Each would then delete the other's ref mid-read. Worst case, the sync turns that into `sync-unknown`, a wait on a person caused by nothing real.

3. **The head checked is the PR branch as the host has it, never `state.lastPushed`.** #1767 is the reason. A person pushed `411c0cf` onto the PR branch, so `lastPushed` still conflicts after the conflict is gone. Checking `lastPushed` would send a resolved PR back to sync on every sweep.
   - In `ciStep`, the head is `pull.headSha` (`pr.ts:833`), fetched into the probe ref.
   - In the sweep, it is `remoteSha(ports, project, 'refs/heads/' + prBranch)` (`pr-git.ts:30`), fetched the same way. Do not use `host.headSha`: `learnOnePr` sets `host = null` whenever the host's answer equals the remembered one (`pr.ts:1611`, "An answer equal to the last one ends the host's part here"). `main` moving does not change that key, so a check gated on `host` would never run. Run the conflict check outside that memo.

4. **The fact** is a new event, `PrMainConflicted { mainCommit, head, paths }`:
   - `packages/domain/src/events.ts`, next to `PrFixLanded`.
   - A `mainConflictedTransition` in `packages/domain/src/pr.ts` (modelled on `fixLandedTransition`, `pr.ts:938`) and a `recordPrMainConflicted` in `packages/project/src/pr.ts` (modelled on `recordPrFixLanded`, `:508`).
   - The registry rows in `packages/domain/scripts/events.ts`: a `transitionPr` anchor like `:414`, and `['pr-']` like `:706`.
   - `PR_EVENTS` in `packages/daemon/src/work-loop.ts:119`, so that a sweep's append gets the PR served at once and not only on the next `resume`.

   The reducer sets a new `syncOwed: string | null` (the `main` commit). It does not set `fixOwed`. `fixRestartTransition` (`pr.ts:951`) is gated on `fixOwed` and stamps `because: 'pr-fix'`, which the summary reads as "top up" (`pr-summary.ts:148`, `at: 'submit' | 'pr-fix'`).

5. **The restart** generalises the branch at the top of `walkPr`, which today says: "A pr-fix landed on the PR's branch (#1341): In progress starts again from its first step, on the fix's head" (`pr.ts:1197`–`:1202`).
   - Make it `fixOwed || syncOwed !== null`.
   - Add a sibling transition that appends `PrInProgress` with a new `because: 'main-conflict'` (`events.ts:2750`, today `['submit', 'restart', 'retry', 'pr-fix']`). Its comment says it "is an enum so the tickets that take a PR through In progress again … add their own values".
   - The new transition takes the same head rule as `fixRestartTransition`: `lastPushed ?? target`.
   - The `PrInProgress` reducer (`pr.ts:329`–`:352`) resets `fixOwed: false`, and must reset `syncOwed: null` the same way. When both are owed, one `PrInProgress` serves both; let `'pr-fix'` win the `because`.
   - Add `pr.syncOwed !== null` to `servePendingPrs`'s condition (`pr.ts:1446`–`:1452`), beside `pr.fixOwed`. Otherwise an *In review* or *waiting* PR is never walked.
   - Grep `apps/board` for anything that switches on `because` and give the new value a sentence. The PR page itself is out of scope.

   When others' commits are what conflicts, the sync on `lastPushed` may merge clean. Step 4 then brings those commits in, and a conflict there goes to the agent as `outside-conflict`, by 0131 §4 as it stands. No new case.

## The two entry points

- **`ciStep`.** Put the check after the open/merged return (`pr.ts:830`) and **before** `recordPrCiFollowing` (`:834`). That event resets the 30-minute clock and the `ci` record (`pr.ts:354`–`:371`), and it must not be written for a head that is about to be replaced.
  - On a conflict, answer a new `StepAnswer` kind, `{ kind: 'conflicted', mainCommit, head, paths }` (`pr.ts:245`).
  - `walkPr` handles it after its target fence (`pr.ts:1222`): record `PrMainConflicted`, then `continue`, so the restart branch at the loop's top runs in the same walk. Do not reuse `kind: 'restart'`. `restartTransition` restarts on the old `frozenSha` (`pr.ts:921`), records no `main` commit, and is a different event.
  - A failed check answers `again`, except `PermissionDenied`, which keeps its `denied` route (`pr.ts:1211`).
  - This applies to `provider: none` too. The check sits above `skipped(...)` (`:843`).

- **The sweep (`learnOnePr`, `pr.ts:1585`).** It runs after the merged/closed decisions, only for a PR whose host read did not end it. It looks at a PR whose status is any of:
  - `in-review`;
  - `waiting` with `wait.step === 'ci'`. That is #1767's state once the 30 minutes had passed. With no fix, it sits on `ci-none-started` forever, and nothing else serves a waiting PR. This is my own reading of "a PR at step 8".
  - `waiting` with `wait.reason === 'sync-conflict'` and `wait.conflict.commit !== mainSha`. That is the ticket's "a newer `main` commit that still conflicts does" trigger again.

  On a conflict it calls `recordPrMainConflicted` and nothing else: no walk and no push, per `pr.ts:1844` ("records a fact and takes no work"). A failed check is `say(...)` and nothing recorded. It must not throw out of `learnOnePr`: the merged-ticket closing after it in `learnPrEnds` (`pr.ts:1772`–`:1777`) has to keep running.

## One trigger per `main` commit

This is the transition's job, so the in-walk append and the sweep's append write it once, as `fixLandedTransition`'s comment promises for its own pair. `mainConflictedTransition` returns `null` when:
- the PR is not open, or is `draft`/`requested`;
- `syncOwed === mainCommit`;
- `wait?.reason === 'sync-conflict' && wait.conflict?.commit === mainCommit` (`state.wait` is the whole `PrWaiting` payload, `pr.ts:606`; `ConflictEnd.commit`, `events.ts:2808`).

`sync-locked` is left alone. Its wait already ends when the lock lifts, and the walk re-runs the sync against the `main` of that time.

## ADR

The decision is 0131 §3 at `6695418c2`, which is on `main` and **not in this worktree**. HEAD is `ec9294e9e` on `steven-zhc/studio`, and `doc/decisions/0131-…md:108`–`:113` here still says "never on a claim or a sweep". Read it with `git show 6695418c2`. Do not edit the ADR on this branch: the decision arrives with the next merge of `main`, and the build contradicts no ADR once it does.

## Tests (unit, with fake `ports.git`)

- **`pr-ci.test.ts`**
  - A `merge-tree` exit 1 yields `PrMainConflicted`, then `PrInProgress{because:'main-conflict'}`, and the sync is the next step. No `PrCiFollowing` is written.
  - `is-ancestor` 1 with `merge-tree` 0 behaves as today.
  - `merge-tree` 128 appends nothing.
  - With `provider: none`, the conflict still triggers.
- **`pr-sweep.test.ts`**
  - An *In review* PR gets exactly one `PrMainConflicted`, and a second sweep on the same `main` sha appends nothing.
  - A `sync-conflict` wait on the same commit gets nothing; on a newer commit, one event.
  - A failed `ls-remote` appends nothing and still closes merged tickets.
- **`packages/domain/unit/`**: the transition's `null` cases, and `PrInProgress` clearing `syncOwed`.

The real `git merge-tree` exit codes are an integration claim, the only one here. The unit stand-in is the fake answering 0/1/128, plus the existing `mirror.ts:194` comment: "`merge-tree` exits 1 on a conflict and still writes the tree to stdout".

## Settled by the log, not by this note

Two facts confirm the fix on a live PR:
- **The PR went back to sync:** a `PrMainConflicted` on `pr-<project>-<n>` whose `mainCommit` is the `main` head, followed by `PrInProgress.because === 'main-conflict'`.
- **The per-commit guard held:** no second `PrMainConflicted` with the same `mainCommit` across sweeps, and a `PrWaiting{reason:'sync-conflict'}.conflict.commit` equal to it once the rounds are spent.
