# #1243: design note

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

Every claim below is about the code as it stands at `cd1e403b`.

## 1. Where the keep runs, and what makes it run only once

`keepUncommittedWork` (`packages/conductor/src/conduct.ts:2503`) keeps its job: commit a dirty tree while `stoppedBy` names a stop. What changes is its guard and who calls it.

- **Guard.** Today the guard is `stoppedBy === null || wip !== null || wipParent !== null` (`:2505`). The new guard is:
  - `stoppedBy` is `null`, or `'no-commits'` → nothing is kept;
  - the dispatch was a conflict round → nothing is kept (see §3);
  - otherwise, `git status --porcelain` decides, as it already does at `:2534-2547`.

  The clean tree is what stops a second call. The `wip !== null` test is deleted, because it is the thing the ticket's *Watch out* names.
- **A successful keep consumes the stop.** Set `stoppedBy = null` in the same `Effect.uninterruptible` region that commits (`:2560-2574`). A keep that failed leaves `stoppedBy` set, so the finalizer's call still retries it. That retry path is what `wipFailure`'s clearing at `:2528-2532` was written for.
- **Callers.**
  1. `firstDispatch`'s abnormal end, right after `stoppedBy = outcome.failure.kind` (`:5022`), before the `return { stopped: … }`.
  2. `fixRound`'s two places that set `stoppedBy` from `fixed.failure`. One is the stopped branch (`:5333`). The other is **the committed-then-cut-off branch (`:5358`), which goes on to `build`**. The comment there says *"a fixer that committed half the fix and then hit `out-of-turns` left the rest in the worktree"*.
  3. `publishWhatIsCommitted` (`:2656`) keeps its call. That is where `'interrupted'` (set at `:4944` / `:5196`, before the run) is still kept, because an interrupted dispatch never reaches lines 1 or 2.

**The decision that is not in the ticket: caller 2b changes what `build` and `review` see.** Today the half-fix's leftover edits sit uncommitted while `build` runs, and the WIP is made only after `runAttempt` returns (doc at `:2490-2496`: *"No step of this pass ever sees this commit"*). After this change the WIP is on `HEAD` before `build`. So `build` and `review` check it, and #1209's *what lands is the head build and review checked* covers it. This is intended, and it is the reason the lane refusal can go. Delete the `:2490-2496` paragraph rather than reword it. Add a unit test for this path: a fix round that committed, then ended `out-of-turns` with a dirty tree, reaches `build` with `HEAD` at the WIP.

## 2. `wip` and `wipParent` become one list

Replace both variables (`:2367`, `:2379`) with:

```
let wips: Array<{ parent: string; stoppedBy: string; sha: string | null }> = []
```

- An entry is pushed the moment `git commit` succeeds, with `sha: null`. This keeps #468's rule that the commit's existence is recorded before its sha is read (`:2370-2378`).
- Read the sha in the keep itself, with the `rev-parse HEAD` at `:2585` that today only feeds the run log. If that read succeeds, fill `sha`.
- If it fails, `publishWhatIsCommitted` resolves every entry still `sha: null` before it pushes. Use `git rev-list --reverse --ancestry-path <parent>..HEAD` and take the first line: the WIP was committed directly on `parent`, so that line is the WIP even if a later rerun committed on top of it. Do **not** carry over today's *"fill from the publish's own `rev-parse HEAD`"* (`:2680-2688`). With two WIPs in a claim, `HEAD` is only the last one.
- An entry whose sha still cannot be resolved goes into `wipFailure`'s detail (as at `:2376-2383`). It gets no `RunKeptUncommitted` row, because a row must name a fetchable sha.

`notedKept` (`:2600`) becomes a `Set<string>` of shas whose row landed. `noteKept` runs once per resolved entry, in list order, from each of the three places that call it today (`:2769`, `:2848`, `:2896`). Each row still counts `parent..sha` (`:2613`), which is exactly that one WIP.

Other readers of `wip`:

- `standingFor` (`:5828`, `packages/domain/src/wait.ts:486-491`) only asks whether anything was kept. Pass `wips.length > 0`, or narrow its input to a boolean.
- The restart check (`:5951-5954`) allows `armPublished === wipNow.sha && wipNow.parent === headSha`. That case cannot happen for new rows (see §4). Delete the WIP disjunct along with the `as` cast and its comment (`:5944-5951`).

## 3. Conflict rounds keep nothing

Delete the whole `conflictMergeStood` block in the keep (`:2507-2527`) and replace it with an early return.

Leave a standing merge alone. `mergeForConflict` already aborts a merge left standing before the next round merges again (`:4015-4025`: *"An earlier uncommitted resolution was never built or reviewed"*). The worktree is removed at scope close. The publish pushes `HEAD`, which a merge that was never committed does not move.

`conflictMergeStood` stays, because `mergeForConflict` (`:4025`, `:4082`) and `fixRound` (`:5122`) still use it. Only the keep stops reading it, which leaves nothing in the keep that can produce a `MERGE_HEAD could not be read` failure.

## 4. The publish: `agent/<n>` at `HEAD`

Delete `branchHead` (`:2697-2707`). Every branch that read it now reads `head`:

| Place | Becomes |
|---|---|
| `nothing-committed` test (`:2708`) | stays `head === cutBase`. A WIP on the base moves `HEAD`, so it now publishes rather than leaving `agent/<n>` alone. |
| refspecs (`:2777-2788`) | `--force-with-lease` always, then `HEAD:refs/heads/${branch}` and `+HEAD:refs/heads/${arm}`, the shape every ending without a WIP already had. |
| `recordDiff` (`:2763`, `:2895`) | called with `head` unconditionally. `RunProducedDiff.headSha` may now name a WIP. That is §20, and the reason `events.ts:900-903`'s *"this commit must never be offered to either"* is rewritten. |
| `noteRefs` (`:2751-2757`, `:2885-2891`) | `branchCarries` true; no `armSha` argument. |
| the `ls-remote` lease recovery (`:2793`) | loses its `branchHead !== null` condition. |
| the run-log sentence (`:2874-2880`) | one line. |

`kept`'s mirror ref (`:2346`) is unchanged.

A new row then reads `Saved` in `savedHeadOf` (`packages/domain/src/attempt.ts:787-806`), at the WIP head. In `rerunHeadOf`'s `Saved` case (`:822-830`) `published.armSha` is absent, so `carry` is `null` and the re-cut happens at the WIP itself. That is the *continue from the attempt's own head* the ticket wants. The old-row paths there (`WipHead`, a carry found via `armSha`) are untouched.

## 5. `RunKeptUncommitted.arm` → `ref`

- **Schema and upcast.** Change the schema at `packages/domain/src/events.ts:910-921` and rewrite its doc (`:895-908`). Bump `SCHEMA_VER.RunKeptUncommitted` and add the step in `packages/domain/src/upcast.ts`. The rule at `:111` is *"Add a step here in the same commit that bumps that type's `SCHEMA_VER`"*.
- **New rows** write `ref: branch` (`conduct.ts:2618`, which today writes `arm`).
- **Readers.** These currently touch `.arm`, and the agent must sort a `RunKeptUncommitted`'s `.arm` from a `RunRefsPublished`'s `.arm` (which stays):
  - `packages/domain/src/attempt.ts:798`, `:833`: `k.arm === saved.arm` becomes `k.ref === saved.arm`. That is still right for old rows, whose `ref` is the arm's name.
  - `packages/conductor/src/carry-wip-port.ts`, `attempts.ts`, `triage.ts`, `resolve-wait.ts`.
  - `apps/board/src/lib/saved-fix-work.ts`, `apps/board/src/app/page.tsx`, `apps/board/src/app/task/[id]/layout.tsx`.
  - `apps/cli/src/status.ts`.

## 6. The lane

- Delete the subject scan at `packages/repo/src/integrate.ts:528-535`, and the `WIP_COMMIT_PREFIX` import at `:65` if nothing else there uses it.
- `'wip-commit'` stays in `packages/domain/src/vocabulary.ts:64` and in `packages/domain/src/failure/explain.ts:225`, `:457`, because old rows carry it. Its doc gets a history note like `lane-busy`'s.
- `WIP_COMMIT_PREFIX` itself stays, because `conduct.ts:2569` still writes the message. Its doc at `vocabulary.ts:90-107` loses *"exists for the lane's refusal"*, since the sha on `RunKeptUncommitted` is how a WIP is told apart (§20).
- Also rewrite `conduct.ts:3837`, which describes the lane refusing.

## Checks

All of this can be checked at unit level. `integrate.test.ts:221`'s replacement runs in the unit project if that file does today. Check its folder before assuming, and do not add a `pnpm test:integration` `Done when`.

On the log, the field that settles §1 is `RunKeptUncommitted.sha`, which equals the `RunProducedDiff.headSha` and the `RunRefsPublished.headSha` of the same publish, with no `armSha` on that row.

`effect-ratchet.baseline.json` does not move. The sha resolution in §2 is an `Effect.gen` over `gitAskedEffect`, like the rest of the keep.

No ADR conflict: 0108 §20 already says all of this, and its *Not built yet* names these two places.
