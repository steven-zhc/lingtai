# #1649: design note for `AcceptanceLooked`

## Where the observation comes from

The `look:` result is already in memory when the run ends. Today one function drops it. Carry it through. Do not add a reader for `allure-results/`.

- `runScript` records each `look:` on its step as `StepOutcome.look = { verdict, reason, model, screenshotPath, screenshotSource }` (`packages/verify/src/result.ts:3-13`, `:23-24`; filled at `packages/verify/src/run.ts:293-297`).
- The machine maps the outcomes for the action and does not read the files back: *"nothing here reads `allure-results/` back — the same outcome is written there for a person and mapped here for the action"* (`apps/cli/src/verify-machine.ts:5-8`). `toAllure` serialises that same `look` as the `verdict` and `reason` attachments (`packages/verify/src/allure.ts:50-55`). So it is "from the Allure results" in substance, and the run does not parse twice.
- `readOf` (`apps/cli/src/verify-machine.ts:67-79`) builds each `VerifyStepRead` and does not copy `s.look`. Add an optional `look?: { verdict: 'YES' | 'NO' | 'INVALID'; reason: string; model: string | null }` to `VerifyStepRead` (`packages/actions/src/verify-action.ts:31-38`) and copy it there.
- Take `screenshot` from the existing `VerifyStepRead.screenshot`, not from `look.screenshotPath`. When the stash fails, `screenshotPath` is null, but the bytes are still attached when the use case is written (`run.ts:272-274`, `allure.ts:49`). `readOf` already resolves whichever attachment exists to a path (`verify-machine.ts:248-251`).

## Who appends, and how a refusal is handled

Add a new optional callback on `ActionContext`, next to `spentAt` (`packages/actions/src/action.ts:549-557`), and fill it in the pipeline where `spentAt` is filled (`action.ts:1133-1158`). The pipeline already knows `step`, `action.name` and `round` (`action.ts:1100`).

Its refusal rule is not `spentAt`'s, and this is the decision that is easiest to get wrong:

- **`spentAt`:** a refused append kills the run and is raised as the pass's own failure (`action.ts:1152-1155`, `:1205-1209`: *"the refusal is the pass's, and not the action's, so it is raised and not judged"*).
- **The new callback:** it appends at once through `emit` and returns the refusal as a sentence, `AcceptanceLooked not recorded: …`. The conductor's `emit` does not remember an `AcceptanceLooked` refusal as the pass's defect (`OBSERVATIONS` in `conduct.ts`), because a lost observation is not a red. `verify` puts the sentence in its evidence and its verdict stands.
- **The one exception is a stop with no verdict:** an interrupted run has no evidence to carry the sentence, so the pipeline raises it as the pass's own failure rather than let the interruption hide it.
- Make the callback `Effect.uninterruptible`, as `spentAt` is, so an abort cannot cut an append in half.

Widen `ActionEvent` (`action.ts:759-762`) with `{ type: 'AcceptanceLooked'; data: PayloadOf<'AcceptanceLooked'> }`. `AttemptEvent` includes `ActionEvent` (`packages/conductor/src/run-attempt.ts:848-849`), so the event reaches the pass's `emit` with no conductor change.

Nothing in `src/` may branch on `e.type === 'AcceptanceLooked'`. `packages/domain/unit/one-reducer.test.ts` counts such branches outside domain, and the ticket wants none yet. An object literal with `type:` is not a branch.

## When it is called

In `makeVerifyAction`, call it once after each `Read` answer: after `runOnce(1)` (`verify-action.ts:264`) and after `runOnce(2)` (`:277`). Do it before the broken, red and green branches, so every verdict path is covered.

- `Interrupted`, `Locked` and `EnvironmentFailed` carry `completed`: the use cases that finished before the stop, so their observations are appended whatever stopped the run after them.
- Write an event for every step with `look` set. That includes an `INVALID` with no screenshot (`run.ts:270`).
- Write nothing for a `look:` that was skipped because an earlier step halted the use case (`run.ts:440-445`), or that was interrupted (`run.ts:284`). It observed nothing. "One per `look:`" therefore means one per `look:` that the run reached.

## The payload

Put this in `packages/domain/src/events.ts`, next to `AcceptanceModeDecided` (`:2168-2193`):

| field | type | from |
|---|---|---|
| `script` | `string` | the placed path (`verify-action.ts:225`) |
| `useCase` | `string` | `VerifyUseCaseRead.name` |
| `line` | `int ≥ 0` | `VerifyStepRead.line` (the `look:` line, not the use case's) |
| `step` | `string` | `VerifyStepRead.name`, the line as written (`result.ts:17-18`) |
| `verdict` | `enum YES/NO/INVALID` | `result.ts:5` |
| `reason` | `string` | |
| `screenshot` | `string \| null` | see above |
| `model` | `string \| null` | null when no call was made (`result.ts:7-8`) |
| `mode` | `z.enum(['observe'])` | |
| `action`, `round`, `attempt` | `string`, `int ≥ 0`, `1 \| 2` | pipeline / `VerifyRunSpec.attempt` |

**`step` is the script line, not the pass step.**
- 0132 §9 lists *"the script, the use case, the step"* as properties of the script.
- `verify:` is served only at `build` (`packages/recipe/src/recipe.ts:1562`), so a pass step would always say `build`.
- Rule 2 (`events.ts:12-13`) needs the question itself on the event, because the script is in a worktree that will not last.
- State this in the field's doc comment, because `SpentFor`'s `step` means the pass step (`events.ts:715`).

**`action`, `round` and `attempt` are added beyond the ticket's list**, because otherwise the ticket's own edge is false. The §17 rerun (`verify-action.ts:276-277`) and every fix round run the script again on the same `pass-…` stream. Counting by `runId` alone would then count one `look:` two or more times within one run. `(action, round, attempt, line)` identifies one observation, the same way `SpentFor.Acceptance` identifies one call (`events.ts:708-720`). Adding these fields is a design decision, not a change to what was asked.

**`mode` is an enum with one member, not a literal.** 0132 §9 says *"Making it one changes `mode`, not the event"*, so the later gate is an added member, and per `events.ts:17-21` an addition is not a payload change.

**Required with the type:**
- One `@summary` sentence, for example *"An acceptance script's look step recorded what the model saw on the page."*
- `EVENT_AT` row: `AcceptanceLooked: ['build']` (`events.ts:3478` onwards).
- Register the type in `EVENTS` (`:3380` onwards).
- Run `pnpm events:generate` (`package.json:37`).

## A required change the ticket does not list

`apps/board/unit/history.test.ts:76-398` keeps `SAMPLES` total over `EventType` (`satisfies { [K in EventType]: … }`, `:398`). So a new type is a `tsc` error there until it has a schema-valid sample. `:429-445` also requires each type to produce a real sentence rather than the fallback.

So the change must add:
- a `SAMPLES` row;
- a `FORMAT` entry in `apps/board/src/lib/history.ts:314`, for example *"look at e2e/…:12 answered NO: …"*.

A `FORMAT` key is a lookup table keyed by type, which `one-reducer.test.ts:12-13` exempts, so it needs no allowlist row. It is one history sentence, not the page that Out of scope excludes.

## Edges

- **A daemon killed mid-run:** each model call's `RunSpent{for: Acceptance}` is already in the log (`verify-machine.ts:225-227`), but no `AcceptanceLooked` is written for that run, because events are written after the run. The evaluation counts the observations it has. Writing per use case inside the machine's `write` would close this gap, but it is not this ticket.
- **Two passes at once:** each pass has its own stream and results directory (`verify-machine.ts:52-64`), so nothing is shared.
- **A step redone:** covered by `round` and `attempt` above, and a new `runId` for a new pass.
- **Cost to later tickets:** the new `ActionContext` field is optional, and existing tests and actions that build a context need no edit.

## Tests

- **Conductor unit test** (the ticket's Done-when), in `packages/conductor/unit/a-script-at-build-is-a-verdict.test.ts`.
  - Its fake port (`:71-95`) returns `VerifyUseCaseRead`s. Give one use case two `look:` steps with `look` set, for example one YES and one NO.
  - Assert two `AcceptanceLooked` in `events`, carrying those verdicts, `line`, `step`, `round: 0` and `attempt: 1`.
  - Add a case whose `emit` throws only for `AcceptanceLooked`: the verdict stands and the evidence says `AcceptanceLooked not recorded`; the same refusal in an interrupted run ends the step `did-not-finish`, naming it; and a case per stop (`Locked`, `EnvironmentFailed`, `Interrupted`) whose `completed` looks are still appended.
- **`readOf` test** in `apps/cli/unit/verify-machine.test.ts`: a step outcome with `look` produces a `VerifyStepRead` with `look` and the screenshot path.

All of this is unit-level. Nothing here needs `pnpm test:integration`.
