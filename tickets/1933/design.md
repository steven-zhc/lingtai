---
(no seeds)
---

# #1933 design note: `lingtai remove <name>`

The ticket settles the behaviour. This note covers the five places where its wording leaves the code open, and the decision for each.

## Where it goes

- **`packages/project/src/remove.ts`** (new, exported from `src/index.ts`):
  - `removalCheck`, a read-only check.
  - `removeProject`, which runs the check and then appends.
  - `archiveProject`, which does the moves and names the project's lock files, which it never unlinks.
  - the `ArchivePort` interface.
  - a pure `lockKeyProject(key)` parser.

  `removeProject` reuses `withOneRetry` from `commands.ts:33`. It does not go through `transitionProject` (`commands.ts:47-60`): that helper's `transition` is a pure function of `ProjectState`, and this check needs reads from other streams.
- **`packages/env/src/index.ts`**: add `removedDir(from = process.env)`. It must be written literally as `join(stateDir(from), 'removed')`. The scan in `home-folders.test.ts:26` only sees `join(stateDir(…)|stateDir|home, '<literal>'`, so a template string would leave `removed` still unbuilt as far as the test can tell. Then delete *"`removed` has no builder yet (#1933)"* (`index.ts:1295`) and *"— `removed` has no builder until #1933"* (`home-folders.test.ts:17`). Keep the test one-directional: the other listed folders are not all proven to be found.
- **`apps/cli/src/remove.ts`** (new): asks, prints and calls. It also holds the disk `ArchivePort`. Add a `define({ name: 'remove', … })` in `commands.ts` beside `clean` (`commands.ts:560-569`), and wire it in `cli.ts` the way `clean` is (`cli.ts:1514-1533`).

## Decision 1: `removeProject` takes a `Log`, not an `EventStore`

The project commands take `store: EventStore` (`commands.ts:62-66`). That interface has `append`, `read`, `head`, `readTypes` and `readAll`, and no stream listing (`packages/event-store/src/event-store.ts:364-416`). The claimed-ticket check has to list `ticket-<name>-*` through `queries.projectStreams`, the same call `ticket-history.ts:26` makes.

So `removeProject` takes the `Log` (`{ store, queries }`) that `loadAllProjectsEffect` already takes, for the reason its comment gives: *"this is two questions of the same log and they must not be able to come from different ones"* (`state.ts:104-107`, #221).

**Do not copy that function's `Effect.promise`** (`state.ts:108`, `:111`): a failed read there dies. Here every read goes through `Effect.tryPromise`, and a failed read becomes a refusal, because the ticket says *"unknown is not nothing is running."* The PR reads are already typed this way (`readPrEvents`, `packages/project/src/pr.ts:83-85`).

For the PR check, call `readPrEvents` for `1..highest` (`highestPr`, `pr.ts:98-107`; the same range `listPrs` walks, `pr.ts:124-129`). Read each PR's events once, then use them for both rules: reduce them with `reducePr` to get the status, and look at the last envelope's `type` to find `SyncRoundStarted`. `PrState` keeps `rounds` but not which event came last (`domain/src/pr.ts:147-153`).

## Decision 2: run the checks twice, append at the second read's version

The ticket orders the steps as check, then ask, then append *"at the version read in step 1"*. A person can sit at the prompt for minutes, and the ticket and PR streams are not pinned by the `prj-` version.

So:
- `removalCheck` runs before the prompt, so the person sees the plan and refusals come early.
- `removeProject` runs `removalCheck` again inside its `withOneRetry` attempt, then appends at the `prj-` version **that attempt** read.
- If the stream moved during the prompt (`lingtai resume`, or a board `ProjectRecipeChanged`), the second check catches it. A lost race re-runs both the check and the append.

The guarantee that matters still holds: the check that allows the append and the append are pinned to one read. Say so in the doc comment on `removeProject`.

`removeProject` answers one of:
- `{ kind: 'refused'; holders: Holder[] }`
- `{ kind: 'removed'; archive }`: this run appended.
- `{ kind: 'finish'; archive }`: already removed; this branch appends nothing.

The CLI asks the yes/no question only before the first removal. If the retry finds the project removed by someone else, it goes straight to `finish` without asking again.

## Decision 3: `archive` is home-relative and is always read back from the event

`ProjectRemoved.archive` is *"the folder the project's files were moved into, relative to the home (`removed/<name>`)"* (`domain/src/events.ts:2828`). #1930's tests write it that way (`packages/project/unit/removed.test.ts:31`).

- Append the literal `removed/<name>`.
- On the finish branch, the destination is `join(home, state.removed.archive)` (`domain/src/project.ts:56`). Never recompute it from the name.
- The output prints the absolute path, made with `shownHome` (`env/src/index.ts:1316`).

## Decision 4: the port, and three rules about it

`ArchivePort` is the only way `archiveProject` touches the disk. Every method returns an `Effect`; none is `async` (the ratchet).

| Method | Answers |
|---|---|
| `exists(path)` | true or false |
| `mkdir(path)` | done, recursive |
| `rename(from, to)` | moved, or `'gone'` when `from` hits `ENOENT` |
| `chmod(path, mode)` | done |
| `lockKeys()` | the decoded key set in `lockDir()` |
| `lockHolder(key)` | `FileLocker.holder` (`env/src/lock.ts:113-118`) |

- **There is no read method.** Assert in the test that the port has none. That is how the unit test shows that nothing reads the env file.
- **The disk `rename` is only `node:fs/promises` `rename`.** No `cp` and no fallback: `EXDEV` is a failure that stops the run.
- **Never overwrite a destination.** A file `rename` onto an existing file replaces it silently. So before each move, if the archive path for that entry already exists, leave the entry where it is, name both paths, and exit 1. Losing a second copy of an env file is the failure to avoid.

The recipe tripwire (`packages/project/unit/recipe-file-boundary.test.ts`) passes here:
- `archiveProject` moves `join(home, name)`, the recipe's folder, not a `recipe.yml` path.
- The CLI's `rename(from, to)` receives plain variables.
- What actually satisfies 0128 §7 is that every path is decided in `@lingtai/project`. The CLI port is told what to move and decides nothing.

## Decision 5: what the second run repeats inside step 4

The ticket makes a second run finish the move. Step 4 holds three kinds of action (the move, the chmod, and naming the locks), and each needs its own rule for a repeat:

- **chmod.** If the process dies between the env rename and its chmod, the env file is no longer at its old path, so a second run moving "what is left" would never chmod it. So the chmod is not tied to this run's rename: after the moves, **if `removed/<name>/env/<name>.env` exists, chmod it `0o600`**, on both the first run and the finish branch.
- **Locks are never unlinked** (operator's answer on #1933; `packages/env/src/lock.ts` forbids it). A lock file is inode-backed: a decision that opened the old inode before an unlink can still acquire it while another holds the replacement, and mutual exclusion breaks. Holder-check-then-unlink does not close that window, so it is not done at all. `archiveProject` only names the project's lock keys (`locksLeft`) and the output says they stayed. A key whose holder is non-null is refused in step 1, before the append; one taken between steps 1 and 4 is left whole and is not a refusal.
- **A chmod that cannot apply is not reported as applied.** A symlinked env file is moved as a link. If its real target lies inside the archive (`removed/<name>`), that target is archive-owned and is chmodded `0o600`; if it lies outside (it may be a tracked file in the repository) or dangles, it is not the command's to change. The port answers `'link'` for the latter and the output says no mode was applied rather than *mode 600*.

`lockKeyProject` parses the key prefixes the ticket lists:

| Key | Project part |
|---|---|
| `decide:` | `parseTicketStream` on the rest (`domain/src/streams.ts:36`) |
| `add:` | the rest, compared without case |
| `seed:` and `merge:` | the text before the next `:` |
| anything else | `null`: not this project's |

The unit test includes a `foo-bar` key of each kind.

## Edges the ticket leaves to the code

- **An entry that is a symlink.** `rename` moves the link, not its target. That is correct here; nothing more is needed.
- **The finish branch finds nothing left.** It prints *nothing left to move* plus whatever the lock step did, and exits 0. It still re-applies the chmod rule above.
- **Refusing without a terminal.** Use `refusal('--yes', interactivity(false))` and `askConfirm` from `apps/cli/src/prompt.ts:20-51`. `askConfirm` is `async`, so call it through `Effect.tryPromise` and do not add an `async` wrapper of your own.
- **The value of `by`.** Pass the same one `lingtai pause` passes `pauseProjects` (`apps/cli/src/project-pause.ts:105`).
- **Exit codes.** 0 for a finished move. 1 for a refusal, a move that failed part-way, or a destination that already existed.

## Tests, and what can be verified in the pass

**`packages/project/unit/remove.test.ts`** uses a memory store and a fake `queries.projectStreams`, set up the way `removed.test.ts:42` stubs it. It uses a fake `ArchivePort` that records its calls. It covers every unit-test checkbox in the ticket's `Done when`, plus:
- the env chmod runs on the finish branch after a crash between the rename and the chmod;
- a destination that already exists is not overwritten;
- a held lock is left in place and named.

Check the `loadProjectsEffect`-after-removal assertion against the same fake log.

**`apps/cli/unit/remove.test.ts`** covers only the printed lines:
- the *repository, branches, issues and labels were not touched* line;
- the board line, reusing `lingtai pause`'s phrasing (`project-pause.ts:63`, `IN_FLIGHT_FINISHES`, sits beside it);
- the env file's path appears and its contents never do.

**A real-filesystem test** belongs in `apps/cli/integration/remove.test.ts`: a temporary home, the real `rename` and `chmod`, and `stat().mode & 0o777 === 0o600`. It runs after the merge, not in this pass. Before the merge, the stand-in is the unit claim that the port is asked to chmod `0o600` after the env rename and has no read method. Write the integration test, but do not wait for it to run.
