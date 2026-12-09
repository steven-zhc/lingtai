# Design: #1585, a thrown action is a crash and never a verdict

## Where the change goes

There are four edits, and each follows from the one before it.

1. **`packages/actions/src/action.ts:1289-1298`**: the catch returns `{ verdict: 'did-not-finish', interrupted: 'crash', evidence: 'the <name> action threw: <message>', findings: [] }`. The evidence string stays the same. Leave `because` unset: the pipeline's `did-not-finish` branch (`:1437-1481`) treats it as optional, and `endingOf` falls back to `'did-not-finish'` (`run-attempt.ts:3452`).
2. **`packages/domain/src/attempt-next.ts:509-511`**: change `interruptedAs`'s guard so it refuses only `claim` and `end`. The guard is still needed to narrow `step` to `AgentCrashed.step`'s type (`wait.ts:238`). It can never fire, because `nextOf` throws first for those two steps (`attempt-next.ts:184-185`).
3. **Comments.** These must match the new behaviour. The ticket's list is incomplete:
   - `action.ts:1289-1291`.
   - `step-outcome.ts:234-236`. It says *"never a throw: `runActionPipeline`'s catch always answers `verdict: 'failed'`"*.
   - `step-outcome.ts:247`, in the `failed` cell of `commitResultOf`: *"or any commit-yielding action's dependency throwing"*. A throw no longer lands in this cell.
   - `step-outcome.ts:161-164`. It says every `did-not-finish` from a verdict action is *"an agent's crash, timeout, abort or ceiling"*. A thrown `run:` or `verify:` now arrives here too.
   - `step-outcome.ts:189-193`, in `signoffResultOf`. It says *"Every instance of these three verdicts is `runActionPipeline`'s own catch (`action.ts:729-737`)"*. Only `did-not-finish` is now, and the line reference is stale.
   - `run-attempt.ts:3404-3406`. It says *"has already turned a throwing action into a verdict"*.
   - **`wait.ts:228-234`**. It says `attempt-next`'s guard *"is narrower, and stays narrower: it is still about what an agent's outcome may claim"*. This ticket is the decision to widen that guard, so the comment has to say that a thrown action can stop at `admit`, `prepared` and `build` as well.
4. **Tests.** Details are in the next two sections.

Nothing else is needed in `run-attempt.ts`. The in-place redo at `:2845-2862` already handles `design`, `implement` and `review`, and at any other step the wait reaches a person. `rerunInPlace` (`packages/domain/src/failure/respond.ts:603-614`) redoes any `crash` whose detail is not the account limit, up to `BOUNDS.stepRedos: 3` (`:581`). The detail it reads is our evidence string, so a throw counts as *"a crash no rule recognises"*. If the thrown message is the runtime's account-limit text, the classifier still catches it and the wait goes to a person (§11). That is correct.

## Tests the ticket does not count

There are five assertions on the old answer, not three. Two of them are in `packages/domain`:

- `packages/domain/unit/attempt-next.test.ts:515` *"AgentCrashed cannot happen at build"* and `:521` *"AgentCrashed cannot happen at prepared"* will go red. They are the ticket's own "Done when" turned upside down. Rewrite each to expect `WaitOnPerson{AgentCrashed{step, cause: 'crash'}}`, and add an `admit` case. Next to them, add one test that `nextOf` still throws `ImpossibleOutcomeError` for `claim` and for `end`.

In `packages/actions/unit/action-ports.test.ts` the change is more than the verdict string:

- `:89` `expect(result.failedAt).toBe('wt')` and `:179` `expect(result.failedAt).toBe('two')`. A did-not-finish leaves `failedAt: null` and sets `didNotFinishAt: { action, detail }` (`action.ts:1456-1481`). Assert `didNotFinishAt` and that `failedAt` is null.
- `:92` uses `toEqual` on the whole entry, so the expected object now needs `verdict: 'did-not-finish'` and `interrupted: 'crash'` too (the spread at `action.ts:1360` puts the field on).
- `:75`: `verdict: 'did-not-finish', interrupted: 'crash'`.
- Rename the three `it(...)` titles that say *"into a failed verdict"*.

This also means the step's recorded ending changes, from `failed` to `did-not-finish` with `because: 'did-not-finish'` (`endingOf`, `run-attempt.ts:3444-3455`). On the log, a thrown action now shows as a `StepEnded` whose action entry has `result: {_tag: 'Interrupted', cause: 'crash'}` (the pipeline's `verdict: 'did-not-finish'` / `interrupted: 'crash'` are read into that by `step-outcome.ts`, and are not stored) and whose evidence starts with `the <name> action threw:`. Old events keep `failed`, and nothing upcasts them.

## The two conductor tests in "Done when"

Both fit `walkOnTestClock` in `packages/conductor/unit/run-attempt.test.ts`. The model is `:3319-3328`, *"holds the fourth transient crash of an attempt"*. It asserts three `StepRedone` and then `WaitOnPerson{AgentCrashed{cause: 'crash'}}`.

- **Review that always throws.** Use an `actionsAt` whose `review` action is `run: () => Effect.die(new Error('port died'))` on every call. Assert exactly `BOUNDS.stepRedos` `StepRedone` events with `step: 'review'`, then `AgentCrashed{step: 'review', cause: 'crash'}`. Also assert that no fix round was bought: no `FixRound` or `ReviewFindings` / `ReviewEmpty` route on the stream. That second assertion is what proves the throw is a crash rather than a refusal.
- **Build action that throws.** Use a `verdict` action at `build` that throws. Assert the walk ends at `WaitOnPerson{AgentCrashed{step: 'build', cause: 'crash'}}`, with no `BuildRed` proposal and no `StepRedone`.

Both are unit tests, so nothing here depends on `pnpm test:integration`.

## Decisions the ticket leaves open

- **The other actions in the step.** The pipeline already stops at a `did-not-finish` and lists the rest as `skipped` (`action.ts:1480`), exactly as it did for `failed`. At `review`, if reviewer 1 passed and reviewer 2 threw, the redo runs the whole step from its first action. Reviewer 1 runs again, as 0108 §12 says: *"The step runs again from its first action, never from the action that was cut off."* Do not try to keep reviewer 1's verdict.
- **`merge` yield.** It is not in the ticket's list. `mergeResultOf` (`step-outcome.ts:313-345`) never reads `verdict` except for `passed`, so a thrown merge lane becomes `IntegrationRefused` either way. Leave it alone for the same reason the ticket gives for `worktree`, `nothing` and `signoff`: the union has no `Interrupted`.
- **`admit`.** The only plugin served there is `worktree` (`packages/recipe/src/recipe.ts:883`), so a throw at `admit` still becomes `SetupRefused` through `worktreeResultOf`. Widening `interruptedAs` to `admit` is about the types; no action can reach it today. The `admit` test should call `nextOf` with a literal `Interrupted` outcome, not run a pipeline.
- **Sandbox.** `sandboxRefusedOr` (`attempt-next.ts:417-445`) rewrites only a `Propose`. A thrown `build` action while `outcome.sandbox.unavailable` is set used to become `BuildRed` and then `SandboxRefused`. Now it is `AgentCrashed`, and at `review` it is redone up to three times against a sandbox that is gone. Accept this; do not extend `sandboxRefusedOr` to waits. When it happens, the `StepEnded` shows it, carrying both `sandbox.unavailable` and `result: {_tag: 'Interrupted', cause: 'crash'}`. If that pair turns up on the log, it is a ticket of its own.

## ADR

0120's union line `type Interrupted = { …cause… } // agents only` (`doc/decisions/0120-a-reason-is-a-type.md:122`) no longer holds once a `run:` or `verify:` throw produces `Interrupted`. Its table row *"any | `Interrupted{crash | timeout | aborted}` | `WaitOnPerson{AgentCrashed}`"* (`:495`) already allows it. Don't edit the ADR in this diff. Say in the PR body that the "agents only" note no longer holds, so the operator can record the change the way the project records decisions.
