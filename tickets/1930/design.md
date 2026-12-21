## Design note: #1930, `ProjectRemoved`

### The one non-obvious decision: every add path must keep reading the *unfiltered* list

All the add paths find a name in `loadAllProjectsEffect`, not in `loadProjectsEffect`. So a removed project is still found there once `isRegistered` turns false:

- `lingtai add`, `--local` and `init`: `world.project.projects` / `world.projects` is `loadAllProjectsEffect()` (`apps/cli/src/first-project.ts:1280`, `apps/cli/src/init.ts:1398`). `add.ts` gets it through `project: FirstProjectWorld` (`add.ts:77`, `:740`).
- The board's add: `projects: () => loadAllProjects()` (`packages/conductor/src/add-from-page.ts:485`).
- The board's read step: `loadAllProjects()` (`apps/board/src/app/setup/repository/read/page.tsx:84`).

**Do not switch any of these to `loadProjectsEffect`.** If one is switched, a removed name looks free on that path. Only the exact-case floor would then stand, and `Foo` after `foo` would get through. The *any case* tests in Done-when are what catch this.

`alreadyAdded` (`packages/setup/src/apply-setup.ts:122-124`) matches on name alone, case-insensitively. It already returns the removed state. So the change at each site is a check on the `found` that site already holds, placed ahead of every other branch. It is not a new lookup.

### Where the sentence and the check live

`@lingtai/setup` depends on `@lingtai/project` (`packages/setup/package.json:19`), and `applySetup` imports `changeRecipe` from there. The reverse import is impossible. So the floor's refusal and the add paths' refusal can be one sentence only if it lives in `@lingtai/project`:

- **`removedSentence(name, removed, home?)`** goes in `@lingtai/project`, beside `recipePath`. It says: `<name> was removed on <removed.at, as a date> by <by> — its files are in <home>/<archive>; choose another name`.
  - Build the path from `removed.archive`, joined to the home the caller already has. Do not rebuild it from the name: `archive` is the recorded fact (0128 §9: *"the refusal says the project was removed and where its archive is"*).
  - Use the date from `removed.at`, the event's time. Never use a clock.
- **`removedRefusal(found, home?)`** goes in `apply-setup.ts` beside `alreadyAdded` and `alreadyAddedSentence`, re-exported from `@lingtai/setup`. It takes a `ProjectState | undefined` and returns the sentence or `null`. Every site calls it on the `found` it already has:

| Site | Where the check goes |
|---|---|
| `add.ts:380` | Right after `found`, before `reserved` (`:382`) and before `ownerRepair` / `rerun` are computed (`:387-388`). A removed `found` exits 1 there, so `rerun` is never true for it. |
| `add.ts:682` | Check the fresh `projects` under the lock **outside** the `rerun ||` short-circuit, i.e. `removedRefusal(alreadyAdded(projects, answers.project))` first. Otherwise a removal that lands between the first read and the lock (#1933) is let through by `rerun`. |
| `first-project.ts:553` | Right after `found`, before `reserved` (`:556`) and the `found.owner !== null` refusal (`:566`). That keeps it ahead of `draftRecipe` (`:574`). |
| `first-project.ts:1016` | Before the `taken` check, on the same `holder`. |
| `add-from-page.ts:315` | In `checkAndWrite`, ahead of the `alreadyAdded` branch, with `ports.home`. |
| `read/page.tsx:85` | Ahead of the `alreadyAdded` branch, with the same *Choose another* link. |

### The floor

**`changeRecipe`** (`packages/project/src/change.ts:137`) already reads the state and throws it away: `yield* readProjectStateEffect(project, store)`, under the comment *"Before anything is written: a failed read of the log fails the change."*

- Bind that read. If `state.removed !== null`, return `{ ok: false, reason: 'removed', message: removedSentence(...) }` before `files`, `draftRecipe` or the read of `path` run.
- This widens `SaveRecipeTextResult` (`packages/recipe/src/write.ts:140-146`). Add `'removed'` to its reason union and to the doc comment above it. Then `pnpm typecheck` will point at any exhaustive switch on `reason`, which includes the board's recipe save.
- `applySetup` already passes `!changed.ok` up by name (`apply-setup.ts:108-109`, *"A refusal is passed up by name, never reported as written"*), so it needs no change. Its message prefix will read `<path> was not written: <sentence>`. That is acceptable, because the add paths above refuse first and say the bare sentence.

**`registerProject`** (`packages/project/src/commands.ts:127-147`):

- Check `before.removed !== null` **before** the owner guard. A removed name answers `removed` even for another owner, because "removed" is the stronger fact.
- Add `{ kind: 'removed'; removed: NonNullable<ProjectState['removed']> }` to `RegisterAnswer` (`:118-120`). The check runs on the same read whose version the append uses, so `withOneRetry`'s re-read decides it again.
- Update the doc comment (`:122-125`), which today names only the owner guard.
- `onboard.ts:509` and `:563` must branch on `kind`. Read how each one handles `taken` today and add the `removed` arm beside it. `typecheck` catches only a `switch` or `never` there, not an `if (answer.kind === 'taken')`, so read both by hand.

### `ProjectState.removed`

`emptyProject` (`packages/domain/src/project.ts:81`) gets `removed: null`. Most tests that need a state build it by spreading `emptyProject`, and those need no edit. A grep for a literal `configHash: null,` in `.ts` files outside `node_modules` found none. `typecheck` will name any literal that remains.

The reduce takes `seq` and `at` from the envelope, as the `ProjectPaused` case does (`project.ts:147-151`).

**`isRegistered`** (`project.ts:191-194`) and **`isPending`** (`:211-213`) each gain `&& state.removed === null`. Rewrite the comment at `:206-209`. Today it says *"the two are one line drawn once, so a project cannot be both and cannot be neither"*. The new version: the two are complementary over streams that exist and are not removed, and a removed stream is neither. Also edit `isRegistered`'s one-liner, *"Whether this stream has ever been configured"*. That stops being true, since a removed stream was configured and answers false.

### The two lists that are not add paths

- **`onboardedAs`** (`list-repositories.ts:110-125`): return `{ onboarded: 'removed' }` right after `found`, ahead of `taken`. That matches "removed beats taken" in `registerProject`.
  - On the board, `view.ts:13-15` shows the removed sentence on the same row. It needs a `home`, so check whether the view has one. If it does not, use `removed.archive` relative to the home, worded as in the CLI.
  - In the picker (`pick-repository.ts:112`, `:140-148`; `add.ts:128`, `:144`), `'removed'` refuses the pick with the sentence.
- **`init.ts:592`**: filter `world.projects()` by `removed === null` before `registered` (`:593`) and the *already has projects* block (`:596-610`). Do not swap the read for `loadProjectsEffect`: that would also drop pending projects, which the block lists today.

### Board split

`splitRegister` (`apps/board/src/lib/board.ts:1848-1851`): read it and check that nothing derives a count, or an "other" bucket, as `all.length - registered.length`. A removed project must fall in neither half and leave no remainder.

### Checks

Everything in Done-when is unit-level. The store is `createMemoryEventStore()`, and the files go through the `ProjectFiles` port that `changeRecipe` already uses (`change.ts:139`). No integration test is needed.

For *no recipe file is written*, assert on that port's writes. Do not assert on a temporary directory: a temporary directory is the filesystem, and that would make the test integration.

`e2e/seeds/lib/seeds.ts:116` already fails on any answer but `registered`, so no seed changes.

`removedSentence` and `removedRefusal` are synchronous and pure. The floor's check rides on the read `changeRecipe` already makes. So the ratchet's counts do not move.
