The change lives in two files. The ticket's line numbers have drifted by about thirteen, so find things by name, not by number.

**`packages/recipe/src/recipe.ts`**
- Delete the whole doc comment and `export const TRIAGE_WALL_MAX = 8 * 60_000` (`:2946-2960`). The comment is what makes the claim that no longer holds: *"Triage's own wall must stay under it … The subscriber that will eventually run a triage agent (#388) is the same one `SUBSCRIBER_TIMEOUT_MS` bounds end to end"*.
- In `Triage.limits.wall`, delete the second `.refine` and the two-line comment above it (`:2988-2992`). Keep `.default('5m')` and the positive-duration refine at `:2987` exactly as they are. Once there is no second refine, there is no reason for the *"shape check runs first"* comment, so it goes too.
- Keep the `formatDuration` import (`:22`). It is still re-exported at `:3527`, so it is not dead once the message is gone.
- `Triage` is the only place that reads the constant, and the barrel export goes with the declaration. There is nothing else in `packages/recipe` to change.

**`apps/cli/unit/triage-trigger.test.ts`**
- Delete the test at `:181-183`, *"keeps the recipe triage wall below the subscriber timeout"*. Don't replace it: the order it pinned is the thing this ticket says no longer matters.
- Remove `TRIAGE_WALL_MAX` from the import at `:6`. Also remove the whole `import { SUBSCRIBER_TIMEOUT_MS } from '@lingtai/daemon'` at `:1`, because that test was its only use. If you leave it, `pnpm lint` fails on an unused import, and the ticket's *Done when* never mentions it.

**`packages/recipe/unit/triage.test.ts:75-87`**
There are three tests built around the bound: *refuses at the ten-minute bound* (it matches `/under 8m/`), *refuses past it* (it uses `8m`), and *accepts under it* (`7m`). Replace all three; don't leave any of them behind:
- One test resolves `limits: { wall: 15m }` and expects `recipe.triage?.limits.wall` to be `'15m'`.
- One test sends `limits: { wall: 0m }`, expects a rejection matching `/triage\.limits\.wall/`, and also matches `/positive duration/`. That second match shows it is the remaining refine doing the refusing, not some other error.

**Leave these alone**
- `tickets/411/design.md` and `tickets/428/design.md` still name `TRIAGE_WALL_MAX`. They are design notes for tickets that are already closed, they record why the bound existed, and the ticket's grep only covers `packages apps`.
- The `Triage` doc comment (`recipe.ts:2962-2970`) says *"started by the daemon's own subscriber … nothing calls it yet"*. That is stale too, but it has nothing to do with the cap.
- 0118 §3 belongs to #579.
- Enforcing the wall on reads belongs to #577.

**Check**
`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` must all be green, and `git grep -n TRIAGE_WALL_MAX packages apps` must find nothing. Everything here is unit-level; no integration test reaches this refine.
