The ticket already gives the change: add a row to the table in `packages/domain/src/wait.ts`. This note only adds what I checked against the code and the ticket does not say.

**One row, nothing else in `src`.** `case 'EnvironmentFailed'` is a fallthrough at `wait.ts:452-455`. It currently shares `return ['StartNewAttempt', 'Close']` with `SetupRefused` and `SandboxRefused`. Give it its own `case` that returns `['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close']`. Leave #1157's comment above the two remaining cases. If you want a comment on the new case, say why it differs: an environment stop can be answered by changing the ticket's scope, which a host repair cannot. Quote `packages/domain/src/action.ts:150-165` and 0108 §18 so it is clear no round is bought. Don't touch `grantCriterion` or `rerunStepOf`. The `EnvironmentFailed` branch at `wait.ts:933` must keep returning `null`, so `allowedResolutions` (`wait.ts:646-658`) adds neither `FixRefusal` nor `RedoStep`.

**The recommended move does not change.** `waitMoves` (`wait.ts:1165-1184`) takes `first` from `recommendedResolution`. `packages/domain/unit/wait-words.test.ts:299` pins that to `'StartNewAttempt'` for an environment stop, and nothing here should change it. `EditBodyAndStartNewAttempt` therefore goes into `rest`. `waitEntries` (`apps/cli/src/wait-command.ts:40-54`) folds both restart tags into a single entry. With `StartNewAttempt` also offered, and the reason not one that `asksForAnswer` matches (`wait-command.ts:32-33`, only `AgentQuestion` or `InputNeeded`), the entry reads `lingtai start-new-attempt <p> --issue <n> [--into-body "<text>"]`. This also holds for the `answerRefused` case. The `wait-command` test in Done-when should assert that exact string for both variants.

**Tests already pinning `EnvironmentFailed` that should stay green as they are:**
- `packages/domain/unit/answer-targets.test.ts:68-81`. It asserts `AnswerQuestions` is absent for `answerRefused` and present for a plain environment stop that triage answered. Both go through `triagedAsk` (`wait.ts:722-732`), which comes before the table, so the new row doesn't affect them.
- `wait.test.ts:410-417`. Change its title and expectation (for example *"EnvironmentFailed: Requeue, body edit, Close — the scope may be the way round it, and no round is on offer"*), and add an `answerRefused: true` reason to the same case. Keep the `SandboxRefused` case after it unchanged, and add an assertion that `SetupRefused` is still `['StartNewAttempt', 'Close']`.

If a test in another file goes red, it means that file pinned the old row. Fix that test's expectation, not the row.

**The `editBodyAndRequeueHoldingEffect` test.** Put it beside the existing unit tests for `packages/conductor/src/edit-body.ts`, using `createMemoryEventStore()` and the fake `IssueChannel` those tests already use. Have it check three things:
- the appended `WaitResolved` has `_tag: 'EditBodyAndStartNewAttempt'` and the open wait's `waitId`;
- the fake channel received the section;
- the ticket's fold is back in the queue.

Assert on those event fields, not on wording. Running the CLI end to end is an integration test, so it is out of reach inside a pass. This unit test is what stands in for it.

**No ADR changes.** 0108 §18 says *"no round is bought, since no diff can fix it"* (`doc/decisions/0108-a-refusal-buys-a-round.md:464`). A body edit followed by a new attempt buys no round, so this change agrees with it.
