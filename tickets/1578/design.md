# #1578 — design note

## Where it goes

All of it goes in the writer entry's `write`, in `packages/setup/src/project-list.ts:1120–1185`. No other module needs to change. One constant is optional, covered below.

## The rule changes which runtime it asks

Today the #547 rule reads the answer's capabilities (`project-list.ts:1147`):

> `const capabilities = everyRuntime().find((r) => r.capabilities.id === answer)?.capabilities`

The comment above it says: *"A runtime that cannot hold a turn count is not asked to promise one (#547), and only where the file does not already declare `turns`"* (`:1145–1146`). The runtime `doctor` judges is `runtime.agent`'s (`apps/cli/src/doctor.ts:3638`), and since #1540 that is `target` (`:1132`), not `answer`.

- Look up `target`'s capabilities instead. `target` is already `null` only where `offers.reviewer` is empty, and `inForce` refuses that case earlier (`:1096–1098`). Treat `null` as "write nothing", the same way `capabilities === undefined` is treated today.
- Leave both guards exactly as they are: `atStart(ctx, ['runtime','limits','run','turns']) === null` (`:1153`) and `answer !== before` (`:1154`).

## The second write sits inside the same guard, not beside it

When the unbounded change is pushed, `target !== answer`, and the answer's own capabilities include `'turns'`, the implement action also gets `limits.turns` set to the schema default.

This write must share the first write's condition. Do not make it a separate `if` that checks only the answer's capabilities. If `runtime.limits.run.turns` was already written as a number (say 200), `:1153` skips the unbounded write. A `limits.turns: 300` on the action would then be refused when the recipe resolves: *"asks for 300 turns; runtime.limits.run.turns is 200, and a step may only narrow it (0070 §5)"* (`packages/recipe/src/recipe.ts:3644–3647`). Against `unbounded`, the comparison is skipped (`ceiling.turns !== UNBOUNDED`, `:3644`). So 300 is legal only when the unbounded write lands in the same batch.

**How the action is written.** The existing code below the rule has two branches (`:1158–1169`):

- **No agent action at `steps.implement`.** The code pushes `[{ name: 'write the change', agent: answer, prompt: '' }]`. Put `limits: { turns }` inside that object instead of adding a second change on a path that does not exist yet.
- **An agent action exists at `action.index`.** Push `{ path: ['steps','implement', action.index, 'limits','turns'], value: turns }`, and only where `action.action['limits']?.turns` is absent. A number somebody wrote on the action stays a number, for the same reason as `:1153`.
  - `editRecipe` applies changes with `doc.setIn(path, value)` (`packages/recipe/src/emit.ts:169`), and that creates the intermediate `limits` map.

The simplest order is to compute the rule's decision as one boolean before the implement-action block, then use it in both branches.

**Where 300 comes from.** The schema writes `300` as a literal in three places: `TurnLimitSchema.default(300)` (`recipe.ts:3414`), `.default({ turns: 300, wall: '2h' })` (`:3433`) and `run: { turns: 300, wall: '2h' }` (`:3469`). Export one constant, for example `DEFAULT_RUN_TURNS`, from `recipe.ts`. Use it at all three sites and in the writer, so the action's number cannot drift from the default it replaces. If that adds noise, a literal with a comment pointing at `:3414` is acceptable. It must not be read from `ctx`: at this point the file declares no turns, so there is nothing to read.

**Only the implement action gets the limit.** `declaresTurnsOn` matches a step by the runtime it names (`packages/recipe/src/settings.ts:105–112`). A `limits.turns` on any step naming `target` (codex) would bring the failure back. The implement action names `answer`, so it is safe.

## A rerun that changes the writer: decided here

The ticket does not cover this case. This change creates it.

1. A first run with writer copilot writes `runtime.limits.run.turns: unbounded`, plus `limits.turns: 300` on an implement action whose agent is copilot.
2. A rerun switches the writer to codex. `:1153` sees `unbounded` (not `null`) and writes nothing. The action's `agent` is rewritten to codex (`:1160–1161`), and its `limits.turns: 300` stays.
3. `declaresTurnsOn(recipe, 'codex')` is now true, and `doctor` fails the same row again (`doctor.ts:2977`).

**Decision:** when `answer !== before`, the answer's capabilities do not include `'turns'`, and the existing implement action carries `limits.turns`, push `{ path: ['steps','implement', index, 'limits','turns'], value: undefined }`. `value: undefined` deletes the key (`emit.ts:167`). This follows `doctor`'s own remedy, *"write runtime.limits.run.turns: unbounded (and drop any step's limits.turns)"* (`doctor.ts:3013–3015`). It is limited to the implement action this entry owns, and it happens only on a writer change, which a person chose explicitly. It does not break "a number somebody wrote must stay a number": that guard is about the ceiling at `:1153`, and a per-action number on a runtime that cannot hold it promises nothing.

The opposite switch, copilot to claude-code, keeps the 300. claude-code enforces turns, so the number is kept, not just declared.

## Tests

All tests go in `packages/setup/unit/project-list.test.ts`, next to *"writes an unbounded turn ceiling for a runtime that cannot hold one, once"* (`:815`). Use the same `ports({ runtimes: … found(...) })` / `walk` helpers.

- **Writer copilot.** Runtimes: copilot and codex signed in, claude-code signed out.
  - `ctx.pending` contains `runtime.agent = codex` and `runtime.limits.run.turns = unbounded`, and the implement action has `limits: { turns: 300 }`.
  - Resolve `textOf(ctx.pending)` through the recipe package and check that it resolves. That is the "no widening refusal" check.
  - Check that `limitsRow(name, recipe, codexCapabilities)` returns `status: 'ok'`. `limitsRow` is exported from `apps/cli/src/doctor.ts:2974`. If importing from `apps/cli` into `packages/setup` breaks the dependency direction, assert the two facts it reads instead: `ceilingOf(recipe).run.turns === UNBOUNDED` and `declaresTurnsOn(recipe, 'codex') === false`. Say so in the test.
- **Rerun.** Running the same writer again on the written text adds no turns changes.
- **Copilot to codex rerun.** The action's `limits.turns` is removed.
- **Writer copilot with claude-code signed in.** `target` is claude-code, and no turns change is written.
- Leave the existing codex-writer and claude-code-writer tests unchanged.

Check whether `init-golden.fixture.json`'s world has copilot as the writer before touching it. Regenerate it only if it does.

Everything above is checked in the unit half: `pnpm typecheck` and `HOME=/nonexistent pnpm test`. The ticket's visual check (`lingtai init --local … --agent copilot --defaults`, then `lingtai doctor`) needs a real machine and is for a person.
