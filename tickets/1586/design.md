# #1586: design note

Most of this ticket is clear enough to build straight from it. This note covers four places where the code makes the shape less obvious than the ticket says.

## 1. Recording the host number: read the project stream inside the retry, and append only when `PrDraftOpened` appends

`recordPrDraftOpened` (`packages/project/src/pr.ts:543-555`) goes through `transitionPr` (`:348-363`). That function writes to one stream only: it reads the PR, calls `transition`, and writes with `appendOnPr`. It can't carry a second stream. So don't add a branch to `transitionPr`. Give `recordPrDraftOpened` its own body, modelled on `requestPrSubmit` (`:397-405`):

- Inside `withOneRetry`, read the PR, then call `draftOpenedTransition`.
- If the transition gives `null` (already opened), return without writing anything. **Don't write `ProjectPrHosted` on its own.** A retry of the open step must not record the host number a second time.
- Otherwise, read the project stream's version and call `store.appendAll([own, hostedBatch])`. `hostedBatch` is `{ streamId: projectStream(project), expectedVersion: <project version read>, events: [ProjectPrHosted { n, number }] }`.

The store has no "any version" append: `expectedVersion: number` (`packages/event-store/src/event-store.ts:67`). So the project-stream write has to be pinned, and that brings in a cost the ticket doesn't name:

- The project stream is not quiet. `ProjectSandboxObserved` (`packages/project/src/commands.ts`), recipe changes, pauses and `ProjectPrNumbered` all append to it.
- If any of them lands between the read and the write, the batch fails with `ConcurrencyError`.
- `withOneRetry` (`commands.ts:33-40`) runs the whole attempt once more, so the project version **must be read inside the retried Effect, not outside it**. Otherwise the retry fails the same way.
- A second collision fails the record. The open step then fails, and its next run finds the GitHub PR by its branch (the `found: 'existing'` path, `packages/conductor/src/pr.ts:454-466`) and records both events. No event is lost and none is written twice, because the batch is atomic.

A unit test should cover this: an unrelated project event appended between the read and the write still ends with both events recorded.

The no-host open path (`recordPrOpened` with `host: 'none'`, `conductor/src/pr.ts:447-452`) writes **no** `ProjectPrHosted`. There is no host number to record.

In the reducer (`packages/domain/src/project.ts`, next to `ProjectPrNumbered` at `:150-153`): `hosted` is a new `Map` copied from the old one with `set(number, n)`. Never mutate the old map, because snapshots cache this state (0124). Check whether `ProjectState` goes through a snapshot serialiser. If it does, a `Map` won't survive JSON. In that case use `Readonly<Record<number, number>>` instead and bump the reducer version, as the snapshot rule requires.

## 2. How `prName` decides "not yet opened"

`PrState` has no "opened on host X" field. The only facts available are:

- `host`: non-null only after `PrDraftOpened` (`domain/src/pr.ts:380-386`).
- `steps`: `PrOpened` with `host: 'none'` records `step: 'open'` and sets status `in-review` (`:399-405`).

So the four cases are decided in this order:

1. `pr.host !== null` → `PR #${pr.host.number}`
2. `pr.status === 'draft'` → `Next PR`
3. `codeHost === 'github'` and status is `requested`, `in-progress` or `waiting`, and `!pr.steps.some(s => s.step === 'open')` → `the PR being submitted`
4. otherwise → `` `PR ${pr.n}` ``

The `steps` check in case 3 is what keeps the ticket's last test case true. A PR opened with `host: 'none'` on a project that later gained GitHub has `host === null`, but its `open` step is recorded, so it stays `PR <n>`. Its status can still be `waiting` after the open, so the status check alone would call it "being submitted".

A `refused` or `closed` PR that never opened falls to case 4, `PR <n>`. Don't call a dead PR "being submitted".

The type is `codeHost: 'github' | 'none'`. That is `prHostOf`'s return type (`conductor/src/pr.ts:248`). Repeat that literal type in domain rather than importing it from conductor, because domain must not depend on conductor.

The six refusals (`domain/src/pr.ts:665, 1276, 1308, 1370, 1390, 1407`) already hold a `PrState` (`previous` or `state`). Each one needs a `codeHost` parameter, and so do their callers in `@lingtai/project` (`requestPrSubmit` at `:376`, and so on).

Those callers are reached from the CLI and the board. Both are out of scope here, but both must still typecheck. Where a caller has the recipe, pass `prHostOf(recipe)`. Where it doesn't, find the recipe the same way `apps/cli/src/pr.ts:210` does. Don't default the parameter to `'github'`: a silent default is how the no-host case would quietly print `#`.

`project` drops out of the name: `PR 3 of foundry` becomes `PR 3`. The refusals' `detail` strings already name the project where they need to.

For the board, `apps/board/src/lib/pr-board.ts:185-187` becomes a re-export. Its existing callers pass `Pick<PrState,'host'|'n'>`. Widen what they pass, or keep a two-argument wrapper that #1588 deletes. Pick whichever keeps `pnpm typecheck` green without touching the pages.

## 3. `prByAddress`: the fallback read

Use `readPrsUpTo(project, highest, store)` (`project/src/pr.ts:153-160`, through `numberedPrs`), not a loop of `readPr` calls. Don't use `numberingOf`'s probe loop either (`:143-148`): it's a writer's tool, and the ticket says "no probing". When `highestPr` is `null`, that's an unrecorded project, and the ticket rules out probing, so the fallback reads nothing and the lookup answers by `n` only. Write that down in the function's doc comment.

When the input is not `next` and not a positive integer, answer `{ kind: 'none' }` without reading anything.

## 4. The catch-up subject

`after PR ${n}` (`conductor/src/pr-sync.ts:392-393`) becomes `` `after ${prName(state, prHostOf(recipe))}` ``. Check whether that function already reads the recipe. If it doesn't, read it through `ports.recipe(project)`, as the open step does (`conductor/src/pr.ts:446`). Don't add a port.

Edit ADR 0131 §10's *Merged* bullet in place. ADR 0131 is a `doc/decisions/` topic ADR, and the ticket says §10 was committed today, so this is an edit and not a superseding file.

## The branch name

`frozenSha` is in scope at `conductor/src/pr.ts:798`: it is used at `:784`. The sha7 needs no guard. The freeze can't get there without a commit, and `-2` already covers a clash, which the ticket decided.

Rewrite the comment at `:796-797` to say the name comes from the frozen commit, and that a retry reuses the recorded `prBranch`.

## Tests

Everything above can be tested in the unit half with `createMemoryEventStore()`. Nothing needs `pnpm test:integration`.

For fixtures: `git grep -- '-pr-[0-9]'` in the conductor's freeze tests finds the names this change touches. Change only tests whose fixture **lets the freeze choose** the name. Leave every test that seeds a `PrInProgress` with a `prBranch` as it is.
