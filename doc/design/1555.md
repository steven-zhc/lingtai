## Design: #1555, the number of attempts that may run at once

### The function, and where it lives

Put it in `packages/recipe/src/settings.ts`, next to `concurrencyOf` (`settings.ts:186–192`, *"How many passes of this project may run at once (0122 §1): the recipe's `runtime.concurrency`, and 2 where it says nothing"*). The input for the ceiling has three states, not a boolean:

```ts
type CeilingRead = 'set' | 'unset' | { unread: string }
type AtOnce =
  | { atOnce: number; clamped: null }
  | { atOnce: 1; clamped: 'no-ceiling' }
  | { unknown: string }
export function attemptsAtOnce(recipe: Recipe, ceiling: CeilingRead): AtOnce
```

The third state exists because `status.ts` has to say "unknown" and the card has to say the same thing. If the function took a boolean, each printer would decide on its own what a failed read means, and the rule would end up in two places, which is what the ticket's *Watch out* forbids. Export one sentence for the reason, `no daily ceiling is set, so one attempt runs in all`. Both printers use it, and so does the conductor's existing line.

### The conductor (`apps/cli/src/conduct.ts:407–412`)

Replace `wanted` and `limit` with the new function. `slots.ceilingSet` is a boolean (`conduct.ts:170`) that comes from `machineDayCeiling() !== undefined` (`conduct.ts:769`), so pass in `slots.ceilingSet ? 'set' : 'unset'`. Without `slots`, keep today's behaviour: `limit = concurrencyOf(recipe)`. Concretely, `const limit = slots ? attemptsAtOnce(recipe, …).atOnce : concurrencyOf(recipe)`.

The `say(...)` at `conduct.ts:411–412` keeps its own condition: it speaks only when the recipe *asked* for more than one (`runtime.concurrency !== undefined && wanted > 1`) and the result is `clamped`. Do not make it fire whenever `clamped` is set. A recipe that says nothing, on a machine with no ceiling, would then print "runtime.concurrency 2 is ignored" on every look, and today it prints nothing. Leave everything else alone: `detached` and `isFull` (`conduct.ts:418–422`) and `anyWantsMany` (`conduct.ts:864`, `880`, which asks what a project *wants*, not what it is allowed). The existing `conduct-*.test.ts` files must stay green without being edited. That is the evidence the behaviour did not change.

### The card

There is no setup question for concurrency, and asking for it is out of scope. So the row must **not** be added as a `presentation` entry in `packages/setup/src/project-list.ts`. `setupRows` (`setup-list.ts:70`) only draws question descriptors, and a descriptor-only entry would also put the row in the preview list before `use this setup?`.

Instead, add it the way `next` and `labels` are added: put a fact `atOnce?: AtOnce` on `SetupCardFacts` (`setup-card.ts:55`), and have `extra(title)` in `renderSetupCard` (`setup-card.ts:199–211`) return the `['at once', …]` row when `title === 'limits'`. Leave it absent and the card is unchanged, which keeps the existing card tests stable. The row's text:

- `2`
- `1 — no daily ceiling is set, so one attempt runs in all`
- `unknown — <why>`

The callers compute the fact: `add.ts:299` and `add.ts:541`, which already hold the resolved recipe and pass it to `world.machine(recipe)`, and `init.ts:850` on the path that adds a project. Read the ceiling through an injectable seam on the world (live: `machineDayCeiling` from `packages/env/src/index.ts:1073`) so that a unit test never reads a real `config.yml`. A throw maps to `{ unread: err.message }`.

### `lingtai status`: the decision the ticket leaves open

Today `status.ts:771–776` catches a `machineDayCeiling()` throw and sets `configured = undefined`, which is the same value as "not set". Fed into the function as it stands, a broken `limits.day_usd` would print `1 — no daily ceiling is set`. That breaks the ticket's edge *"never as 1 or 2"*. So keep the three states at that catch, and store a `CeilingRead` on `StatusReport` next to `ceiling`.

What "the ceiling cannot be read" means here is the **figure** (`machineDayCeiling` throwing), not the control-state read behind `ceilingUnreadLine` (`status.ts:818`). The number depends only on the configured figure, which is all `conduct.ts:769` reads. If the log's lock state cannot be read, the number is still known. For the same reason, a raise made today (`CeilingFacts.raised`, `packages/domain/src/ceiling-lock.ts:43`) and a ceiling reached today (`reached`) do not change the number. Leave the lock line (`status.ts:820–823`) as it is.

Per project, `renderStatus` calls `attemptsAtOnce(p.filter.recipe, report.ceilingRead)` only when `p.filter.ok`. When the recipe did not resolve, there is no row; the filter facts already say why. Add the row to the `Project` section's `keyValues` (`status.ts:836–839`) as `['at once', text]`, after `base`.

For `--json`, add `atOnce` to each project in `statusJson` (`status.ts:976–990`): `{ atOnce, clamped }`, `{ unknown }`, or `null` when the filter is not ok. `doc/cli.json` holds help text, not a schema (its lines are usage strings like `"--base"`), so it does not need to change.

### Tests (all unit)

- `packages/recipe/unit/settings.test.ts`: the four edges (unset gives 1 and the reason whatever the recipe says; set and silent gives 2; set with `concurrency: 1` gives 1; unread gives unknown).
- `apps/cli/unit/setup-card.test.ts`: the `at once` row inside *limits* for each outcome, and no row when the fact is absent.
- `apps/cli/unit/status.test.ts`: `configuredCeiling` (`status.ts:259`, already injectable) returns a figure, returns `undefined`, and throws. The throw case must print `unknown`, not `1`. Add one `--json` assertion.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` cover all of this. Nothing here depends on the integration half.
