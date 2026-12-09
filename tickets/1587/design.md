# Design: #1587, `lingtai pr` names the pr-fix tickets on the open PR

## The constraint that changes the ticket's Fix

The ticket wants `readPrFixes`' `task_view` and ticket-stream reads to live inside `@lingtai/project`, with only `step` and `listing` passed in. The package graph does not allow that:

- `@lingtai/conductor` depends on `@lingtai/project` (`packages/conductor/package.json:65`). So `project` cannot import `readState` (`@lingtai/conductor/snapshot-state`, used by the claim read at `apps/board/src/lib/prs.ts:221-230`). It also cannot import `PR_FIX_LABEL` (`packages/conductor/src/labels.ts:30`) without a cycle.
- `project` does not depend on `@lingtai/projector` (`packages/project/package.json` lists domain, env, event-store, recipe and sandbox). Its files may not statically import the `@lingtai/event-store` barrel either. `packages/project/unit/no-store-barrel.test.ts` says: *"the board imports this module, so no file of it may load the store barrel at import"*. That rules out `readThroughSnapshot` and `readTasksEffect` there.

**Decision: the `readPrFixes` that moves into `@lingtai/project` takes every read as a port.** `tasks` and `claim` are required; `step` and `listing` are optional. A missing `step` port means every ticket has `step: null`. A missing `listing` port means no listing, even when `options.listing` is true. The read's logic moves with it unchanged: the row filter, the `ended` and `running` sets, `ISSUE_READ_BUDGET`, `Effect.catch` → `{ kind: 'failed' }`, and the listing dedupe (`prs.ts:262-329`). Each app keeps its own live adapters. That is IO wiring, not the rule. The rule is `fixingOf` plus the step derivation below, and each of those has exactly one definition.

## Where each piece goes

1. **`packages/domain/src/pr-fix.ts`** (new, exported from the domain index):
   - Moves here: `PrFixTicket`, `PrFixRead`, `FixingTicket`, `Fixing`, `NOT_FIXING`, `wordOf`, `fixingOf`, `countsAsWaiting`, `movesToProgress`, `unknownLine` and `claimedFixes` (`claimedFixes` is pure and needs no `ticketPath`).
   - It also gets `PR_FIX_LABEL`, so that `project` can filter rows. `conductor/src/labels.ts:30` changes to re-export it from `@lingtai/domain`, so its six importers (`git grep -n PR_FIX_LABEL`) do not change.
   - Its imports are domain-internal types only. That keeps the header's promise (`pr-fix.ts:2-4`: *"It imports types only, never the store, the projector or GitHub, so a client graph may import it"*).
2. **`apps/board/src/lib/pr-fix.ts`** keeps only `fixingLines`, which needs `ticketPath` (`:110-114`). It re-exports the rest from `@lingtai/domain`, so `pr-board.ts:25-33`, `pr-page.ts:52`, `prs.ts:53` and `apps/board/unit/pr-fix.test.ts:13` compile unchanged.
3. **`packages/project/src/pr-fix-read.ts`** (new, exported from the index): `PrFixReads` (with `step?` and `listing?`) and `readPrFixes(project, pr, options, reads)`. Use the `options` type `{ listing; history?; steps? }` unchanged, so every call in `pr-fix.test.ts:195-253` keeps its meaning.
4. **The board's `prs.ts`** keeps `liveReads` (`:192-249`) as it is, and keeps a thin `readPrFixes(project, pr, options, reads = liveReads(requestStore()))` that delegates to project's. It re-exports `PrFixReads`. Then `waitingPrs`, `fixesFor` and the test's import from `../src/lib/prs.ts` (`pr-fix.test.ts:14`) are untouched.

## The step is a rule too, so it is shared

The board words a running pr-fix as `stepOf(progressOf(a)?.now?.label)` (`prs.ts:232-236`). `now` comes from `nowOf` (`apps/board/src/lib/progress.ts:528-561`). That function picks the latest *live* phase among four: awaiting approval, the merge-lane wait, the agent, and the step. It labels them `agent`, `fixing round N` and `waiting for the merge lane`, and `stepOf` (`:248-251`) turns each of those into `null`.

So during an implement agent the board says `running`, not `running · implement`. The CLI's ready-made `lastStep` reads `AttemptState.step` (`apps/cli/src/status.ts:341-342`), and it would say `running · implement` there. **Do not use `lastStep` for this.**

**Decision:** move `stepOf`, `nowOf`, the `Phase` type and the three label constants (`AGENT`, `FIXING`, `WAITING_FOR_LANE`) into `@lingtai/domain`. They use only `AttemptState`, `STEPS` and `Step`. Add `runStepOf(state: AttemptState): Step | null`, which returns `state.openedAt === null ? null : stepOf(nowOf(state)?.label ?? '')`. That matches `progressOf`'s null guard at `progress.ts:443`.

- `progress.ts` imports and re-exports what moved. `progressOf` keeps `now: nowOf(state)`.
- The board's `liveReads.step` becomes `runStepOf(a)`.
- The CLI's step port uses the same function.
- `since.tsx` (client) already imports `progress.ts`, which already imports `@lingtai/domain`, so nothing new reaches a client graph.

## `lingtai pr`

- **Wiring.** `PrWorld` (`apps/cli/src/pr.ts:79-88`) gains `prFixes: PrFixReads`. `livePrWorld` builds it with Effects only:
  - `tasks`: `readTasksEffect({ project, retentionDays: 36_500 })`, the board's window (`prs.ts:193-195`).
  - `claim`: `readThroughSnapshot(eventStore, ticketReducer, ticketStream(...), 'all', { snapshots: log.snapshots })`, mapped as at `prs.ts:226-229`. This is the pattern already at `status.ts:288`.
  - `step`: the same snapshot read over `attemptReducer`, mapped through `runStepOf`, with `orElseSucceed(() => null)`.
  - No `listing`.
  - No `Effect.run*` and no `async`, so the ratchet does not move.
- **When to read.** Only when `open.status` is `waiting` or `in-review`, which is the board's `fixesFor` guard (`prs.ts:356-358`). Call `readPrFixes(project, open, { listing: false }, world.prFixes)`, then `fixingOf(open, read)`. In every other case nothing is read and no line is printed. That covers merged, closed, requested and in-progress PRs.
- **Lines.** Print them after `stepLines` and before the host URL:
  - `  fixing: #<issue> <title> · <word>` for each `fixing.tickets` (already lowest issue first);
  - then `  ${unknownLine(fixing.unknown)}` when the read failed.

  Landed fixes the PR still owes a restart are drawn even on a failed read (`pr-fix.ts:82-89`), so both kinds of line can appear together.
- **Status line.** When `open.status === 'waiting' && fixing.waitsOn !== null`, the token `waiting` becomes `waiting on you — fixing #<n> waits on you`, and the ` — <prBranch>` suffix stays after it. That condition implies `countsAsWaiting` (`movesToProgress` needs `waitsOn === null`, `pr-fix.ts:106-107`). It is the board's own trigger for `#N is waiting on you` (`pr-board.ts:602`). An `in-review` PR keeps its status word; its `fixing:` line says *waiting on you*.
- **JSON.** Inside `pr`, both keys are always present: `fixing: [{ issue, title, word, waitsOnYou }]`, and `fixingUnknown: string | null`. A failed read is `fixingUnknown` set, and `fixing` may still hold the landed entries. Neither key is omitted on failure.
- **Usage text** (`apps/cli/src/commands.ts:150`): add one clause saying that a pr-fix ticket nobody has claimed yet is not named. Only the board, which asks the ticket source, shows it.

## What only the log settles

Whether a pr-fix is fixing *this* PR depends on its claim's `cutFrom.pr` (`packages/domain/src/events.ts:262`). Its word depends on the `task_view` row's `state`. A disagreement between the CLI and the board on a real project is settled by those two fields and the attempt stream's last `StepStarted`. Arguing from code does not settle it.

## Checks

- **Unit tests** go in a new `apps/cli/unit/pr-fix-lines.test.ts`. Use a `PrWorld` with a memory store holding a waiting or in-review PR, and stubbed `prFixes`. Cover the five cases in Done when.
- **The `running · implement` test** stubs the `step` port to return `'implement'`. Add a domain unit test that `runStepOf` returns `null` while the agent phase is live and `implement` once the step is live. That pins the divergence described above.
- **The one check that cannot run here** is `apps/release/integration/build.test.ts`, the only thing that sees a server import reach a client graph. It is integration, so a pass cannot run it. The unit-level stand-in is that the moved domain files import nothing outside `packages/domain/src`. A reviewer checks that with `grep "^import" packages/domain/src/pr-fix.ts`.

No ADR changes. ADR 0131 §8 is untouched.
