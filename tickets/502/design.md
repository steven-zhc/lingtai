# #502 design: the switch

**`tickets/464/design.md` is this ticket's design.** It was written when #464 was the whole of phase 2. #464 then narrowed to the stored renames, which landed as its commit 1 (`3958bb09`). So read `464.md` from *Commits, in order* step 2 onward. Its seven choices, its *Where each event is written*, the `WIP_COMMIT_PREFIX` trap, its *What can be checked before the merge* and its reset-step placement all stand. Do not re-decide them. This note covers only what changed since it was written and the gaps it left.

I re-checked the writer sites `464.md` cites against this worktree, and they are still at those lines:

- `packages/actions/src/action.ts:712` (`StepRequested`), `:745` (`StepStarted`) and `:842–938` (the terminals, `ApprovalRequested` at `:922`)
- `packages/conductor/src/conduct.ts:3168` (`RunFailed`), `:3296` (`FixRequested`), `:3380` (`FixApplied`), `:4001` (`PassRestarted`), `:4101` (`ApprovalRequested`) and `:4125` (`WorkItemBlocked`)
- in the same file, `holdOf` at `:3849`, `holdOfPass` at `:3885` and `legacyColumns` at `:4028`
- `routing.ts:273` and `:292` still build `ProposedEscalated`, which is what choice 1 rests on

## Where `464.md` is now out of date

**Choice 6, the old-log guard, half landed in `bfb01633`/`a997463e`.**

- `logPredatesHold` already refuses on the first stored type `isEventType` rejects (`packages/event-store/src/event-store.ts:313–315`), and `decodeRow` throws the same error (`:253`).
- What is left is deleting the `WorkItemBlocked` payload branch: `:264–268`, `:317–319` and `blockPredatesHold`. After the switch `WorkItemBlocked` is not an `EventType`, so the unknown-type branch covers it.
- **Do not rename the guard.** `LogPredatesHoldError`/`logPredatesHold` and their four callers (`daemon.ts:116`, `doctor.ts:1325`, `projection.ts:29`, `projector.ts:58`) are code-only names, and those are #489's. Do rewrite the `"predates the Hold event"` message at `:191`, because the branch that produces it is deleted.
- **Why the unknown-type check is enough, and the trap.** `StepStarted` keeps its name and changes its payload: from per-action `{step, action, runId, onSha}` to `{runId, step, round}`. So a pre-switch `StepStarted` has a known type and fails to parse.
  - The guard still catches a pre-switch log, because `action.ts:712` writes a `StepRequested` immediately before every `StepStarted` at `:745`, and `StepRequested` becomes unknown.
  - Write that dependency in the guard's comment.
  - Pin it with a unit test against a fake `typeCounts` holding `{StepRequested, StepStarted}`, so the claim stays checkable once `StepRequested` is gone from the code.

**`triageRuns` is already gone.** `043680f5`, cited at `tickets/490/design.md:22`, deleted it. That Done-when box is satisfied by a grep, and there is nothing to delete.

**The pinning commit is half there.**

- `packages/conductor/unit/what-a-pass-writes-today.test.ts` imports `stepOutcomesOf`, `routesOf`, `waitsOf` and `releaseCauseOf` (`:62–71`). But it checks waits by round-tripping through `holdOf` (`:127–142`), and `theHold` reads `WorkItemBlocked.hold` (`:110–113`). Both stop compiling at the switch.
- Do `464.md`'s step 2 as written: replace those assertions with literal `WaitReason`, `StepOutcome`, route and release values, captured from the code as it is now. Commit that before the switch.
- That file is the unit-level claim that the readers did not move, and it only works if its literals predate the switch.

**There are more spend readers than `464.md` listed.** Its six are all still present:

- `apps/board/src/lib/history.ts:223`, `:325`, `:333` and `:451`
- `apps/board/src/lib/task.ts:874`
- `apps/board/src/app/discussion.tsx:638`
- `apps/cli/src/discuss.ts:403`

It missed two in the conductor:

- `packages/conductor/src/attempts.ts:242` copies `RunFinished.costUsd` into the receipt that the next agent's prompt prints at `:428`: *"It spent N turn(s) and $X getting there."*
- `packages/conductor/src/discuss.ts:650`'s `spendOf` sums `DiscussionAnswered.costUsd`. It is fed by the writer at `:528–545`.

**The rule for all of them follows `0303ca2f`** (*"a review's and a design's evidence carries no dollar figure"*, #324): drop the dollar figure and keep the turns.

- 0110 is *tokens on the event, money at display*.
- A per-line or per-turn dollar figure re-derived from `RunSpent` would be a second pricing site, and the totals the board shows already come from the `spend` projection (`discussion.tsx:108`'s comment, #498).
- Do not add a `RunSpent` fold to any of these.
- Name every one of them in the commit body as readers the prep tickets missed, which the ticket asks for.

**Some subscribers name removed types.**

- `.lingtai/config.yaml:426` and `:430` subscribe to `ApprovalRequested` and `WorkItemBlocked`.
- `packages/extension/src/index.ts:105–108` switches on the same two types.
- `SubscribedEvent` refuses the **whole** recipe when one entry names a type that is not in `EVENTS` (`a997463e`'s note in `doc/operating.md`).
- So in the repository:
  - Change both `on:` lists to `WaitStarted`. A sign-off is a `WaitStarted{SignoffRequired}` now.
  - Make the extension describe a `WaitStarted` from its `reason._tag`.
  - Nothing reads the repository's yaml as the conducting recipe, but `packages/recipe`'s tests resolve it (`3958bb09`'s body).
- The conducting machine's `~/.lingtai/lingtai/recipe.yml` is outside the worktree, so its edit is a reset step for the person (below), never something you do.

## The #487 wait writers are adapters too

`packages/domain/src/adapters.ts:634–751` holds five writers besides `eventOf`/`holdOf`: `waitStartedOf`, `waitResolvedOf`, `waiverOf`, `approvalOf` and `approvedMergeRefusedOf`. Their callers are `ask.ts:74` and `:158`, and `approve.ts:327`, `:394`, `:555` and `:639`. They go with the module.

- **Write `WaitStarted`/`WaitResolved` inline at each caller, and add no replacement helper.** What those helpers did was translate between shapes; the new payload is the value itself. Each writer mints its own `waitId` (choice 2).
- **`waiverOf`'s caller (`approve.ts:639`) is the standalone `waive()`.** 0120's appendix says it *"has no caller"*. Delete it together with `StepWaived`, and do not port it.
- **`approvalOf` (`:327`) becomes `WaitResolved{Approve{onSha}}` on the ticket stream** (choice 3). `approve.ts` still integrates directly afterwards. Continuing the run is #465's.
- **`approvedMergeRefusedOf` (`:394`) is choice 1's one exception.** It writes `ProposedEscalated{because: NotAsked}`, with the proposal built by the mapping that is pulled out of `pass-next.ts`.

## Test builders

`packages/domain/test/events.ts` builds its events through `eventOf`/`holdOf` today (`adapters.ts:2–6`). After the switch:

- `aRun` and its step helpers emit `StepStarted{round}` and `StepEnded{outcome}` directly from the `StepOutcome` they are given.
- `aWait` emits `WaitStarted{waitId, reason}`.
- `aRoute` emits `PassRouted`.
- **Delete every builder for a removed event** (`:355–442`): `aFixDeclined`, `anApprovalRevoked`, `aRepairRequested`, `aStepWaived`, `anApprovalGranted`, `aFixApplied` and `aLegacyHold`. Also delete the test cases that call them. Those cases assert how the read model folds a shape that will no longer exist, so there is nothing to port. A case that asserts a reader *behaviour* (for example rounds counted, or a restart counted) is rebuilt on `aRoute`/`aRelease`.

## Commit body: reset steps

Use `464.md`'s placement (drain, merge, reset, rebuild all three projections, restart), with two additions:

1. Before the daemon restarts, edit `subscribers.on` in `~/.lingtai/lingtai/recipe.yml`: replace `ApprovalRequested` and `WorkItemBlocked` with `WaitStarted`. Otherwise every pass answers `stage: "recipe"`.
2. The un-reset log refuses daemon start by naming `StepRequested`, or the first other removed type it finds. That is the guard working.

The rebuild over a log written by this code is integration-only, as `464.md` says. In the commit body, say the person proves it as the last reset step. Do not claim it was checked.
