## Design: #1709, `runtime.concurrency` holds with or without a daily ceiling

### Fixing `attemptsAtOnce` alone changes nothing at runtime

The ticket's Fix covers `attemptsAtOnce` and the "is ignored" line. The clamp is also written into the conductor's slot logic and into the board, and neither goes through `attemptsAtOnce`:

- `apps/cli/src/conduct.ts:442-443`: `detached = slots !== undefined && ((slots.ceilingSet && (limit > 1 || slots.anyMany === true)) || slots.set.size > 0)`. With no ceiling a look never detaches, so it waits for its own pass to finish.
- `apps/cli/src/conduct.ts:445-446`: `isFull = (): boolean => detached && (slots.ceilingSet ? slots.set.of(name).length >= limit : slots.set.size >= 1)`. The comment above it says: *"No ceiling means one pass in all: any pass in flight, in any project, fills the installation."*
- `apps/cli/src/conduct.ts:793-795`: `const ceilingSet = machineDayCeiling() !== undefined` and `anyMany = options.slots && ceilingSet && projects.length > 1 ? … : false`.
- The board: `apps/board/src/lib/queued.ts:489-511` `inFlightOf(…, ceilingSet)` returns `{ running, slots: 1 }` across every project when there is no ceiling. Its doc says *"`runtime.concurrency` is ignored without a daily ceiling (`conduct.ts`)"*. `apps/board/src/lib/task.ts:2389-2397` reads the recipe only `if (ceilingSet)`.

If only `attemptsAtOnce` changes, `limit` becomes 2 but `isFull` still answers `slots.set.size >= 1` and the look still waits. `lingtai status` would then say `at once 2` while the daemon runs one attempt, and the board's in-flight panel would still show one slot. So the shape is: **after this change, nothing that decides slots reads the ceiling.**

### The shape

**1. `packages/recipe/src/settings.ts:585-608`**

- `AtOnce` becomes `{ atOnce: number; unread: string | null }`. `atOnce` is always there; `unread` carries the reason when the ceiling could not be read.
- `attemptsAtOnce(recipe, ceiling)` returns `{ atOnce: concurrencyOf(recipe), unread: typeof ceiling === 'object' ? ceiling.unread : null }`.
- `atOnceText` returns `unknown — ${unread}` when `unread` is set, as the Watch-out row asks, and `String(atOnce)` otherwise.
- Delete `NO_CEILING_REASON` and the `clamped` member.

This is the one place the unread case is decided. Because the type has no variant without a number, the conductor reads `.atOnce` with no `'atOnce' in rule` check (today's guard is at `conduct.ts:427`). That is how "an unread ceiling no longer stops the conductor using the recipe's number" is enforced by the type rather than only by a test.

Keep the signature `(recipe, CeilingRead)`. The setup card (`setup-card.ts:141`), status (`status.ts:496`) and both `add` paths (`first-project.ts:785`, `add-github.ts:671`) already pass a `CeilingRead`, so they only change how they render.

**2. `apps/cli/src/conduct.ts`**

- Replace `TurnSlots.ceilingSet: boolean` (`:182`) with `ceiling: CeilingRead`.
- At `:793`, build that value with `ceilingReadOf(() => machineDayCeiling())`.
  - `ceilingReadOf` is in `apps/cli/src/setup-card.ts:60`: *"a throw is `unread`, never `unset`"*. Move it beside `CeilingRead` in `settings.ts` so the conductor doesn't import the card.
  - Today a throw from `machineDayCeiling()` at `:793` escapes the turn. After this change it becomes `{ unread }` and the conductor carries on.
- `:426-437` becomes `const limit = slots ? attemptsAtOnce(resolved.recipe, slots.ceiling).atOnce : concurrencyOf(resolved.recipe)`. Delete `wanted`, the `say(…is ignored…)` call and the `NO_CEILING_REASON` import (`:61`).
- `detached = slots !== undefined && (limit > 1 || slots.anyMany === true || slots.set.size > 0)`.
- `isFull = () => detached && slots.set.of(name).length >= limit`. Slots are per project, as 0122 §1 says: *"Slots are per project, and the installation has no cap of its own."*
- `:795`: drop the `ceilingSet &&` gate, so `anyMany` is worked out whenever there are slots and more than one project. This adds one recipe read per project per turn on installations without a ceiling, which `anyWantsMany` already pays on installations with one.
- Rewrite the comments that state the old rule: `:176-177`, `:421-425`, `:438-441`, `:444`.

The ceiling's own stop is not touched. It is the `DayCeilingReached` lock, *"appended by the guard checked before work is taken"* (0122 §5, ADR text at `doc/decisions/0122-several-passes-share-one-conductor.md:125-129`). It is separate from `isFull`. So *"the ceiling stops new work when reached"* stays true without any change in `conduct.ts`. Changing that path is out of scope.

**3. The board, which the ticket doesn't list but has to change too**

- `inFlightOf` (`queued.ts:495`) loses its `ceilingSet` parameter. It always returns `{ running: running.filter((r) => r.project === project), slots: concurrency }`, and `null` when `concurrency === undefined`, because a recipe that wasn't read is unknown and not 1.
- `inFlightOnce` (`task.ts:2387`) always reads the recipe and no longer calls `machineDayCeiling()`.
- Update `apps/board/unit/queued.shape.test.ts` to match.

### Tests (all unit)

- **`packages/recipe/unit/settings.test.ts:631-653`:**
  - `'unset'`, `'set'` and `{ unread }` each give `atOnce === concurrencyOf(recipe)`, for `asking(1)`, `asking(4)` and the default.
  - `atOnceText` gives `'4'` for unset and `'unknown — bad figure'` for unread.
  - Add one assertion that no `AtOnce` from any of the three reads has a `clamped` key or a `'no-ceiling'` value. This covers the ticket's "no `no-ceiling` value is produced".
- **`apps/cli/unit/conduct-continuing.test.ts`:**
  - `:318`, `:349` and `:422` change `ceilingSet: …` to `ceiling: 'set' | 'unset'`.
  - Replace the `describe('conductWork: the "is ignored" line…')` block at `:336-365` with two cases:
    - With `ceiling: 'unset'` and a recipe that says `concurrency: 2`, no line contains `is ignored`.
    - With `ceiling: { unread: 'x' }` and one pass already in `slots.set` for the project, the look still starts a second pass, i.e. `isFull()` is false at one of two.
  - The second case is the unit-level stand-in for "two attempts overlap on a no-ceiling daemon". That claim is only settled by the log after a restart onto this code. The evidence would be a `ConductorStarted` whose commit includes this change, followed by two attempt-start events for the same project where the second starts before the first's attempt has ended.
- **`apps/cli/unit/setup-card.test.ts:219`, `:362-363`** and **`apps/cli/unit/status.test.ts:416-417`:** the expected text becomes `at once 2` for unset, or the recipe's own number, and the JSON becomes `{ atOnce: 2, unread: null }`.
- `pnpm test:integration` is not needed. Nothing here crosses a process boundary that the unit tests can't inject.

### Docs

- `config.example.yml:101-103`: replace *"`runtime.concurrency` above 1 needs this ceiling: without one it is ignored and the installation runs one pass in all"* with the 0122 Consequences sentence. Keep the `LINGTAI_LIMITS_DAY_USD` line.
- `doc/checks-and-spend.md:43`: remove *"…before you raise `runtime.concurrency` above 1, which is ignored without one"*. Keep the advice to set the ceiling before running unattended.
- `doc/from-symphony.md:45`: remove *"but only once a daily ceiling is set; without one it is ignored and one attempt runs in all"*.
- **ADR 0122.** The amendment the ticket quotes is on `main` and not on this branch: `git diff HEAD main -- doc/decisions/0122-…` shows only the Status line and the Consequences bullet. On both branches §5 still says *"While none is set, the installation runs one attempt in all, whatever each project's `concurrency` says … `lingtai doctor` says so"* (`:115-119`).
  - Copy `main`'s two hunks into this file verbatim, so that bringing `main` in later doesn't conflict.
  - Also remove that §5 sentence, which `main` missed. Replace it with: the slots are each project's own, with or without a figure, and the ceiling is what bounds a day.
  - This is an edit to the ADR, not a new superseding file. CLAUDE.md says that for `doc/decisions/` from 0100, *"A decision that changes is an edit to its topic's ADR, not a new file beside it,"* and `main` already amended 0122 in place.
  - §5's claim about `lingtai doctor`: no doctor line about one attempt or concurrency turned up in a search of `apps/cli/src/doctor.ts`. If the implementer finds one, it goes too; otherwise the sentence is simply false and is removed.
- `~/.lingtai/lingtai/recipe.yml`'s comment is the operator's file, outside the worktree. Say in the PR body which sentence to delete there; don't write the file.

### Edges

- **A running daemon:** it keeps the clamp until `lingtai restart`, as CLAUDE.md says: *"A running daemon holds the code it started with."*
- **A pass in flight across the restart:** `isFull` counts only this project's entries in `slots.set`. Another project's pass no longer fills this project's slot, which is 0122 §1's rule.
- **Cost to later tickets:** the `clamped` variant and `ceilingSet` are gone from every type, so a later reader has no clamp left to re-add by accident.
