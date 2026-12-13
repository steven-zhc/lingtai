## Design note for #1752: the cases agent runs at `implement`

### What makes this more than moving `at`

**1. The race is not only between two `emit` calls. The implementer's own run writes at a version it cached.**
During `implement`, the attempt's stream (`runId`) has more than one writer in this process:

- **The hook server** appends at the version it keeps in memory: `store.append(run.runId, run.version, …)` at `packages/agent/src/hook-socket.ts:194`. It writes `RunAwaitingInput` and `RunContextExhausted` during the run (`:237`, `:245`) and the `RunTouchedFile` rows at flush (`:300`).
- **The receipts** go through `appendFrom(runId, version, …)` (`conduct.ts:5818`, `:5889`), at `server.get(runId)?.version` captured when the run ends (`:5787`).
- **`emit`** (`conduct.ts:5507`, through `appendOnce` in `append-once.ts:19`) reads the head and then appends.
- **`recordPrompt`** reads and then appends (`record-prompt.ts:112`). Its doc already names the trap: *"a record appended after it would make the hook's next append a `ConcurrencyError`"* (`:64-66`).
- **The sandbox rows** go through `appendInvocation` (`conduct.ts:1056-1064`).

The cases agent writes a `RunPrompted`, sandbox rows and a `RunSpent` (`action.ts:1376`) while the implementer is still running. Each of those moves the head under the hook server's cached `run.version`, with two results:

- **`RunTouchedFile` is lost and nothing says so.** The flush's refusal is swallowed: `server.flush(runId).catch(() => {})` at `conduct.ts:5786`.
- **The receipt append is refused.** That becomes `unappended`, and the pass is re-raised as a defect (`conduct.ts:1010-1020`).

Serialising `emit` alone does not fix this.

**Decision: one writer per pass for the attempt stream, holding a `Semaphore` with one permit.**

- The writer runs one *append unit* at a time: read the head, decide, append at that head.
- `appendAt`, `appendFrom`, `appendInvocation`, and `emit`'s `appendOnce` each run as one unit. `appendOnce`'s look and its write sit in the same permit, so its no-duplicates rule (`append-once.ts:7-17`) still holds.
- The hook server (`host.serve({ store })`, `conduct.ts:5638`) and `recordPrompt` are handed a store whose `append` on `runId` goes through the writer. The expected version they pass is replaced by the head the writer read inside the permit.
- That replacement is safe. The cached version exists only so these writers don't race this process's own read-then-append writers (#1164, `conduct.ts:1047-1050`), and the writer removes that race. A write from another process between the writer's read and its append is still a version conflict, as it is today.
- The `append` facing promises runs its Effect with `Effect.runPromiseWith(yield* Effect.context())`, which the ratchet does not count (`schedule.ts`). Do not add an `async` function.

**2. Run the two at once inside `runActionPipelineEffect`, not around it.**
Today the loop at `action.ts:1554` runs one action at a time.

- At step `implement`, fork the `acceptance`-kind port before the loop and run the rest in order as now.
- Hand the forked port the context the loop *would* have handed it: fold `afterHanding` (`:1119`) over the entries before it. That way `recorded`, `redo` and `rerun` are spent as before.
- The port gets one more thing in its context: an Effect that resolves once the other actions have ended, to *keep* when they all passed and *discard* otherwise.
- `makeAcceptanceAction` waits for that Effect just before its second `whoWrote` (`acceptance-action.ts:692`). On *discard* it returns its result without calling `keep`.
- So the cases commit always lands after the implementer's last commit, including a `run:` that commits after the agent (`keptRun`, #390).
- The implement-time guard `acceptanceCasesCheck(ref, startedAt)` (`conduct.ts:5869`, `:5945`) runs inside the work action. It therefore still measures only the implementer's commits.

**Never interrupt the cases agent because the implementer failed. Wait for it.**
An interrupted action records no `RunSpent` (`action.ts:1331-1337`), and its result is thrown away either way.

### Ordering, so the head and the outcome read right

- In `actionsAt('implement')` (`conduct.ts:5448`), move the acceptance port to the end of the returned list. `run-attempt.ts:3274-3278` hoists that list so `results[i]` belongs to `pipelineActions[i]`, and `headFrom` takes the *last* result that has a head (`run-attempt.ts:3605`). With the port last, the step's head is the cases commit. `implement`'s body reports no head of its own (`attempt-steps.ts:824`), so nothing overrides it.
- When the other actions stop the pipeline, `stoppedAt` puts every later action under `skipped` (`action.ts:1609`). Take the acceptance port out of `skipped` and put its entry in `setAside` (`action.ts:931`, set at `:1690`), not in `results`: it ran, and its answer is set aside, so it must not be the step's deciding action. The outcome names what it said.
- **An `implement:` list holding only `acceptance:` must still run the implementer.** Today any declared entry replaces the default (`conduct.ts:5455`). If no declared entry is the work action, put `defaultsAt('implement')`'s work action in front of it.
- **Fix rounds:** leave the acceptance port out of the list on the same condition that makes `conduct.ts:6400` choose `fixRound` (`brief.again !== null`, i.e. `context.again` is set). Filter it where `pipelineActions` is hoisted, so the zip with results stays aligned. An account-resumed run carries `again` only when it resumes a round, `redo.for.round > 0` (`run-attempt.ts:3289-3300`), and then it is treated as a round. An account-resumed *first* implementation (round 0) has no `again`, and neither has a redo of the first `implement`, so both run the cases agent too.

### How the two outcomes combine

The pipeline's answer is built only once both branches have ended:

- **The other actions did not pass:** their answer, exactly as today. The cases are not committed.
- **They passed, and the cases agent passed** (cases committed, `no-cases`, or a person's cases kept): `ok`.
- **They passed, and the cases agent asked** (`missing-seed` on a `spec` ticket, `acceptance-action.ts:524-531`): `askedAt`, as at `design` today.
- **They passed, and the cases agent ended any other way** (it failed with `unreadable`, it did not finish, or it crashed): `didNotFinishAt` with `environment: { said: … }`. That reaches `EnvironmentFailed` for a person and is offered to no judge (`run-attempt.ts:3007-3015`), so no round is bought.
  - Build this branch yourself. `stoppedAt` does not copy `result.environment` into `didNotFinishAt` (`action.ts:1498-1511`), and a plain `failed` at `implement` would be read as the implementer's.
  - Leave `never-ran` (the account wall) as it is, since that is about the account and not the cases.

### The cases agent sees no worktree

The ADR text says it *"does not touch the worktree"*. Today it runs with `cwd: context.cwd` (`acceptance-action.ts:473`, `:479`, and the check at `:566-574`), and that worktree is now the one the implementer is writing.

- Give it an empty directory of its own as its cwd, through a new dependency the conductor provides. Its check uses the same directory.
- Remove from `acceptanceText` (`:157`) the sentences *"You have … the worktree as it stands now"*, *"Read the application's routes from the repository"* and *"Read whatever you need to in this worktree…"*. Also remove each seed's `more:` path (`:141`), which points into the worktree.
- One consequence: `do: open /path` routes now come from the ticket and the design note only. A route that does not exist goes red at `build` and buys a round, which is the intended trade.
- **The design note** is `context.design.document`: the text `designOn(reached)` hands every `implement` action (`run-attempt.ts:3320`), the same text the implementer is briefed with. Put it under a heading that names `<ticket folder>/design.md`. Do not read it from the worktree while the implementer is writing there. If it is absent or `''`, the prompt says there is none.
- Change the hard-coded `design` to the step in these places:
  - the session ids `${context.runId}:design:${spec.name}…` (`:461`, plus the `again` and `check` variants);
  - `step: 'design'` in `sandboxFor` (`:480`, `:574`);
  - the log tag (`:462`).

### Readers keyed on `design`

- `declinedReasonOf` returns `null` unless `outcome.step === 'design'` (`packages/domain/src/action.ts:502`).
- `declinedReasonIn` takes the last `design` `StepEnded` (`events.ts:1550-1559`). The PR body's *no cases* reason comes from it (`conduct.ts:5141`).
- Keying them on `implement` instead would be wrong: a fix round's `implement` `StepEnded` has no acceptance action and would wipe the reason.
- **Read the last `StepEnded` whose outcome contains an `acceptance` action, at any step.** This also reads correctly an attempt that began under the old code and recorded its cases at `design`. That is not a compatibility branch.

### Recipe

- In `recipe.ts`, `acceptancePlugin.at` becomes `{ implement: notBuiltYet }` (`:1584`), and its doc comment says so.
- At `recipe.ts:2195`, `whyNoKindAt` answers `acceptance` at `design` with a sentence saying it moved to `implement:`. At every other step it answers with a replacement for `ONLY_DESIGN_WRITES_THE_SCRIPT` (`:1822`): the author is a separate agent that never sees the code.
- The `design` step's sentence drops `acceptance:` (`:2245-2255`), and the `implement` sentence names it.
- `step-matrix.test.ts:1001` (`serving.get('design')`) and its count comment (`:889`) follow.
- **ADR:** don't edit it in this worktree. 0132 §7 here still reads `design` (`doc/decisions/0132-…md:120-131`) because PR #1750, the in-place edit, is not on this branch. This change follows that edit, so it needs no superseding file.

### Tests, all unit

- **The writer:**
  - Use `createMemoryEventStore()`. Start a hook-server-style append at a cached version and an `emit` at the same moment.
  - Assert that both events are in the stream and nothing was refused.
  - Run it once against the old path first and see it red, or it proves nothing.
- **The pipeline, beside `pipeline-design-in-order.test.ts`:**
  - At `implement`, both actions start before either ends.
  - The acceptance port's `keep` is called after the work port's commit, and only when the work passed.
  - The acceptance entry is last in `results` when the other actions passed, and in `setAside` (never `results`) when they did not.
  - A cases agent that fails twice gives `didNotFinishAt.environment` and no `failedAt`.
- **The conductor (`conductor/unit`):**
  - The implementer's round-0 `RunPrompted` does not contain the cases text.
  - The step's head is the commit `test(acceptance): the cases for #<n>`.
- The real two-client race on Postgres is reachable only through `pnpm test:integration`. The memory-store test above is the unit claim that stands in for it.

### What settles it in the log once it runs

For an attempt run after this lands:

- **Both started together:** `RunPrompted` with `for: { _tag: 'Action', step: 'implement', name: 'cases' }` appears between the implementer's `RunStarted` and its `RunFinished`.
- **No receipts were lost:** `RunTouchedFile` events are present for an implementer that edited files. Their absence is the silent loss described in section 1.
- **The cases commit is the step's head:** the `implement` `StepEnded` outcome's acceptance action has a `Drafted` head equal to the step's head.
- **The race is gone:** no `did-not-finish` or defect detail contains `is no longer at version`.

### Cost to later changes

Every new append to an attempt's stream in `conduct.ts` must go through the writer. A direct `store.append(runId, …)` reopens #1722 only when two actions overlap, which is exactly when nobody is looking. Put the writer next to `appendAt` (`conduct.ts:980`) and say so in its doc comment.
