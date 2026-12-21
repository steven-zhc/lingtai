The pass's listing never contains a closed issue: `runnableNowEffect` reads `client.listOpenIssues()` (`packages/conductor/src/discover.ts:609`), which asks for `issues?state=open` (`packages/github/src/client.ts:1099`). A ticket-table project reads `WHERE t.state = 'open'` (`packages/conductor/src/db-tickets.ts:411-418`). The `skip: 'closed'` at `discover.ts:242` is reached only through the `only` path's `getIssue`, and the daemon's pass never passes `only` (`packages/conductor/src/schedule.ts:241-250`). So the pass does not "already read the state" of a closed issue. A waiting ticket whose issue was closed simply stops appearing in the list. The shape below is built around that.

## Where it goes

Add a new module, e.g. `packages/conductor/src/closed-outside.ts`, holding one Effect. The daemon loop in `schedule.ts` calls it right after `listed` (`schedule.ts:241`) and before `if (queue.length === 0) return finish('empty')`. That way it runs every round, including rounds with an empty queue.

Do not put it in `runnableNowEffect`. Its own contract is *"Nothing is appended and nothing is stored"* (`discover.ts:582`), and `lingtai status` (`apps/cli/src/status.ts:532`), the board (`apps/board/src/lib/queued.ts:342`, `board.ts:1010`) and `lingtai now` (`apps/cli/src/conduct.ts:570`) all call it. A close appended there would be appended by readers. The `claim` step's call at `conduct.ts:3602` is also the wrong place: it runs only when a pass is claiming.

`runnableNowEffect` should return the issue numbers it listed, as a new field on `Offered` such as `listed: number[]`. Don't rebuild that set from `runnable ∪ skipped` at the call site. The set has to be exact, because "missing from it" is the trigger for a close.

## The rule

1. **Candidates.** These are the project's tickets the log has waiting on a person whose number is **not** in `listed`. "Waiting on a person" means `lifecycle.status === 'blocked'` (`packages/domain/src/ticket.ts:203`). That is the same set `task_view` writes a `wait_id` for (`packages/projector/src/task-view.ts:440`) and `lingtai status` prints as *Waiting on you* (`status.ts:939`, `p.known.filter((t) => t.wait !== null)`). Find candidates from `task_view` (`readTasksEffect`, `task-view.ts:1128`, filtered to blocked), which the daemon writes. The projection only nominates; the stream decides (step 3).
2. **Confirm with one `getIssue` per candidate.** Use the same source the listing came from (`options.discovery ?? options.client`), so a ticket-table project asks its own table. Close only when the answer is `state === 'closed'`.
   - **Why not close on absence alone:** a deleted or transferred issue is also absent, and a close is final (*"Nothing lifts it"*, `packages/conductor/src/close.ts:70`). That would end a ticket for good with the wrong reason.
   - **Cost:** this is one request per waiting ticket missing from the list, usually zero. The ticket's *"nothing else reads GitHub"* is still kept in spirit: no new listing and no per-ticket poll. It is the same bounded "one request per held ticket, never per ticket" shape #1423 accepted for blocker reads.
   - **Failures:** if `getIssue` fails (404, rate limit, transfer), skip that ticket with a log line and close nothing. Never `orDie`. A deleted issue would otherwise kill every pass from then on.
3. **Close through `closeEffect`** (`close.ts:122`), not by appending `TicketClosed` yourself. Pass:
   - `state: options.project` and `client: options.client`, so `end` runs and `labelsFor('closed')` takes `lingtai:waiting` off (`close.ts:248-258`). That is "what the existing label sync does", and nothing more.
   - `reason`: `closed on GitHub`, or `closed in the ticket table` when `selectionOf(recipe)` says the tickets are the db source.
   - `by: 'conductor'`. That is the actor the conductor already uses for what it appends unasked (`packages/conductor/src/ticket/commands.ts:913`). Don't use `human:…`, because no person decided this.
   - **`ifVersion` and `waitId`, from a fresh read of the stream** (`reduceTicket(store.read(ticketId))`), taken only if that read still says `blocked`.

   This last point is the one design decision that matters. `closeEffect` deliberately closes from **any** non-terminal state, a claimed one included (*"A claimed item closed mid-pass keeps its run"*, `close.ts:64-68`), and `closeTransition` closes a non-blocked ticket without complaint (`ticket.ts:1641`). So "never a running attempt" is not something the close itself guards. What guards it is `ifVersion`: if anything claimed or resolved the ticket between the read and the append, `closeChecks` declines with `changed` (`ticket.ts:1620`), and `appendLost` catches the narrower race (`commands.ts:879-880`).
4. **Idempotence costs nothing extra.** A second pass, or two at once (0122), reads `closed` and `closeChecks` declines with `already-closed` (`ticket.ts:1617`). `decidingEffect` turns a concurrent decider away as `busy` (`close.ts:128-137`). Treat `already-closed`, `changed`, `busy`, `landed` and `recipe-unreadable` as "nothing to do this round": log them and never fail the pass. `recipe-unreadable` closes nothing on purpose (`close.ts:92-95`); the next round tries again.

## Edges the ticket leaves to the design

- **Paused or draining:** `stopIfPaused` runs before the listing (`schedule.ts:228`), so a paused project closes nothing until it resumes.
- **The listing fails:** that already ends the round as a defect (`schedule.ts:240`), so the sweep never runs. That is "GitHub not read, nothing closed".
- **Reopened between the listing and `getIssue`:** the answer is `open`, so nothing happens.
- **An `approved` ticket** (`ticket.ts:237`, a person approved and the landing is in flight) is not `blocked` and is not touched.
- **The ratchet:** write it all as `Effect.gen`, with no `async` and no `Effect.run*` (`packages/domain/unit/effect-ratchet.test.ts`). The baseline does not move.
- **ADRs:** none are contradicted. This uses the existing close (0044's `end` runs, and the *"nothing lifts it"* rule cited at `close.ts:70`) and adds only a new caller.

## What can be checked before the merge

The wiring in `schedule.ts` is reachable only by integration tests (a real client and a store), and nothing runs those inside a pass. Unit tests stand in for it: test the new module against `createMemoryEventStore()`, with a stub `TicketSource` and no `state`/`client` (closing without `end` is the documented test path, `close.ts:18-22`):

- blocked, absent from `listed`, and `getIssue` says closed → exactly one `TicketClosed` with the reason. Run it twice and still see one.
- claimed and closed → no append.
- blocked, but the version moves between the read and the append → no append.
- present in `listed` → no append, and `getIssue` is never called.
- `getIssue` rejects → no append, and the Effect succeeds.
- a ticket-table selection → reason `closed in the ticket table`.

No change to `e2e/seeds`.
