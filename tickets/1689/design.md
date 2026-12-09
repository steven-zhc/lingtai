# #1689: design note

## Where it goes

There are four places to change, and every other reader picks up the fields through the schema.

1. **`packages/domain/src/failure/port.ts:263-298`**: no change. Use `portFailureOf` as #1595 left it. It walks `failure` and then the `cause` chain (`:285-298`), so an error wrapped by `Effect.tryPromise` or rethrown with `{ cause }` is still classified.
2. **`packages/actions/src/action.ts:1289-1298`** (the #1585 catch).
   - Read `portFailureOf(Cause.squash(exit.cause))` here.
   - If the kind is `lasting`, or `unknown` with `retries ≥ 1`, return `verdict: 'failed'` with `environment`.
   - Otherwise leave the existing `did-not-finish` / `crash` literal exactly as it is.
   - Keep `evidence` as #1585's `the <action> action threw: <message>` in both branches. The run log and `StepFailed.detail` then read the same whichever branch ran.
3. **`packages/conductor/src/step-outcome.ts`**:
   - `verdictResultOf` at `:151` copies the whole `environment` object into the `verdict` cell.
   - `outcomeOf` at `:363-372` sets `StepOutcome.environment` from the last entry of `result.results`.
4. **`packages/domain/src/attempt-next.ts`**:
   - Add `environmentFailedOr` and apply it at `:199-200`.
   - Delete the guard at `:244-248`.

## Decisions the ticket leaves open

### The `<port>` in the ticket's `said` template is not available

`PortFailure` is `{ kind, row, repair, retries }` (`port.ts:263-268`); it has no port name. Do not add one: that is #1595's shape, and #1594/#1596-8 wire it.

Write `said` as `` `the ${action.name} action could not go on: ${failure.row ?? message}` ``, where:
- `message` is the squashed error's message;
- `detail` is that same `message`;
- `retries` and `repair` come from the failure.

#1572 rewords all of this, so pick nothing more elaborate.

### The `EnvironmentFailed` action-result cell stays on the `verdict` yield only

Do not add `EnvironmentFailed` to the `commit`, `worktree`, `merge`, `design`, `signoff` or `nothing` result unions. The step-level field carries it instead. A `failed` result already maps to a non-clearing cell for every other yield, and each of those cells proposes without throwing:

| Yield | Where `failed` maps | Cell it reaches | What it proposes |
|---|---|---|---|
| `commit` | `step-outcome.ts:244-248` | `NotDone` | `SetupRefused` (`attempt-next.ts:313-314`, `:531`) |
| `worktree` | `:306-316` | `NotDone` | `SetupRefused` (`:368`) |
| `merge` | `:345` | `IntegrationRefused{'unexpected'}` | `MergeRefused` |
| `design` | `:289-290` | `NotDone` | `SetupRefused` (`:349-350`) |
| `signoff` | `:192-196` | `NotDone` | `SetupRefused` (`:261`) |
| `nothing` | `:349-351` | `NotDone` | `SetupRefused` (`:399`) |

So `environmentFailedOr` only has to replace a `Propose` (and, defensively, a `WaitOnPerson`). It reads its fields from `outcome.environment`, never from the action.

If a cell were added per yield, every `ResultOf<…>` switch and `cleared` would need a new arm, which buys nothing.

### `StepOutcome.environment` is set in `outcomeOf`, not in `run-attempt.ts:3302-3311` where `sandbox` is set

`outcomeOf` is pure and already holds `result.results`. The pipeline stops at the first action that did not pass (`step-outcome.ts:355-360`), so the last result is the deciding action and the only one that can carry `environment`.

The schema field goes beside `sandbox` (`domain/action.ts:316-321`) as `.optional()`. `repair` is `z.string().nullable().optional()`.

### Order and scope of the rewrite

Write the exit as:

```
environmentFailedOr(outcome, sandboxRefusedOr(outcome, fellShortAs(step, action, run)))
```

The outer wrapper wins, which satisfies "checked before `sandboxRefusedOr`", and `sandboxRefusedOr` (`:411-441`) stays untouched.

Unlike `sandboxRefusedOr`, `environmentFailedOr` does not filter by proposal tag. Rewrite any `Propose` or `WaitOnPerson` when `outcome.environment` is present. Leave `Requeued` alone: it comes only from `never-ran`, which the catch never produces.

The verdict cell at `:244` also builds the proposal with all four fields, so `verify:`'s path (`verify-action.ts:174-179`) gives the same answer whether or not the wrapper is reached.

### Why `verdict: 'failed'` is safe at every step

The walk takes `ending` from `endingOf`:
- `refused` at a refusing step;
- `did-not-finish` with `because: 'action-refused'` at the other five;
- `passed` at `review` (`run-attempt.ts:3497`, `:3509`).

None of these decides where the pass goes. *"Every `Propose` routes, whatever the visit's ending"* (`run-attempt.ts:2822-2830`), and the AgentCrashed redo-in-place (`:2845`) reads `next.reason`, which is now `EnvironmentFailed`. So a revoked token is not redone.

`respond.ts:732-735` offers no round for `EnvironmentFailed` at any `from`. `fromOf` already reads `proposal.from` (`proposal.ts:413`).

The walk therefore ends as `WaitOnPerson{ProposedEscalated, proposal: EnvironmentFailed}`, the shape `a-script-at-build-is-a-verdict.test.ts:433` asserts for `build`.

To settle this from the log, read the `StepEnded` for the step: its `outcome.environment` and the routed proposal's `_tag`. There should be no `StepRedone` for that step.

### A review that throws reaches the classifier

When the restore succeeds, `agent-action.ts:1232` rethrows with `{ cause: thrown.error }`, and `portFailureOf` follows the cause.

When the restore fails, `:1213-1227` returns a `did-not-finish` result and never throws, so it is never classified. That is #1690's case, and this ticket leaves it alone.

## Tests

**Existing assertion to flip**
- `domain/unit/environment-failed.test.ts:36` asserts the `ImpossibleOutcomeError` at `review`. Change it to assert `Propose{EnvironmentFailed, from: 'review'}`.

**New tests in `domain/unit/environment-failed.test.ts`**
- `environment` together with `sandbox.refused` gives `EnvironmentFailed`.
- `EnvironmentFailed` with `said` alone still parses (`Proposal.parse`, `:45`).

**Walk-level tests in `conductor/unit/run-attempt.test.ts`**
- Generalise `throwingAt` (`:3331`) so each action has its real `yields`:
  - `prepared` → `worktree`
  - `implement` → `commit`
  - `review` → `verdict`
  - `merge` → `merge`
- The thrown error is `Object.assign(new Error('HTTP 401'), { kind, row, repair, retries })`.
- Assert `result.end` and that no `StepRedone` occurs.
- The `transient` / `retries: 3` case must keep #1585's `AgentCrashed` and redo count. The existing test at `:3349` is the template.

**Catch test in `actions/unit`**
- At the pipeline level: `lasting` / `retries 0` and `unknown` / `retries 1` give `failed` with `environment`.
- `unknown` / `retries 0`, `transient`, and a plain `Error` stay `did-not-finish` / `crash`.

All of these are unit tests: none needs `pnpm test:integration`.

## ADR

No conflict. 0108 §24 (`:604-608`) already decides that `lasting` goes to `askPerson(environment)` with the repair command. The `:449` table row (*"a `verify:` declared did not start, or a seed failed"*) describes the cases that exist today and does not exclude other steps.
