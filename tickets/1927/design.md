The ticket gets the cause wrong in one place, and that decides what the fix and its tests have to do.

## The cause is stale snapshots, not the reduce

The ticket says reads hand stored JSON to the reducer unparsed (`sqlite.ts:182`). They don't. Line 182 is an argument to `decodeRow(...)` (`packages/event-store/src/sqlite.ts:175-186`), and `decodeRow` parses every payload as it reads it:

> *"Upcast, then validate. Validated on the way out as well as in: the store never hands out unvalidated data"*
> (`packages/event-store/src/event-store.ts:254-258`, `data = parseStoredPayload(row.type, row.schemaVer, row.data)`)

`parseStoredPayload` ends in `EVENTS[type].parse(data)` (`packages/domain/src/upcast.ts:358`, `packages/domain/src/events.ts:3934`). That applies `.default(null)`. So a `WaitTriaged` logged before #1812 reaches `reduceTicketEvent` with `target: null`, from the Postgres store (`event-store.ts:233`), from SQLite, and from the memory store (`packages/event-store/test/memory.ts:72` imports `decodeRow`; `append` also calls `parsePayload`).

The answers with no `target` key were written by code, at reducer version 17:

- `63b2c68e8` (2026-12-14 20:09) added `target: AnswerTarget.optional()`. An answer that named no target was stored and reduced with the key absent.
- `9cda9a41d`, 13 minutes later, made it `.nullable().default(null)` and added no version line. So snapshots written by `63b2c68e8` or any older build are still served at version 17, and today's decode refuses them.
- A daemon or board started before `9cda9a41d` keeps writing them: Node caches a module at import, and *"a running daemon holds the code it started with"* (CLAUDE.md). An idle ticket never replaces its bad snapshot, because a new one is written only when a read crosses `COMMIT_EVERY = 5` (`packages/domain/src/reducer.ts:31-36`, `snapshot-read.ts:115`).

**So the version bump is what makes the line go away.** The normalisation in the reduce is defensive: it makes the reduce hold what decode yields, whoever its caller is. Keep it, because the ticket asks for it and it costs one line. But its comment and the PR must not say that reads return raw JSON.

**What would settle which writer it was:** compare the refused `stream_snapshots` rows' `lastAt` with the `ConductorStarted` events' commit `sha` and `at` after 2026-12-14. A snapshot written by a process that started from `9cda9a41d` or later would contradict this account. Then the agent should look for a read path that skips `decodeRow` before trusting this note.

## Where it goes

1. **`packages/domain/src/ticket.ts:157`, in `WaitTriaged`.** Run `TriageResult.safeParse(d.result)` (from `wait.ts:1476`). On success use `.data`; on failure keep `d.result` unchanged.
   - Use `safeParse`, not `parse`. A reducer that throws turns today's slow path (`snapshot-read.ts:92-99`) into a read that fails. A stored value that no longer parses is decode's to refuse, as it does now.
   - Pass the same normalised value to `limitedReason` on line 155, so the wait and its reason come from one value. `limitedReason` copies only `reason` into `AskLimit`, never the triage result (`wait.ts:687-697`), so that line has no snapshot effect.
2. **`packages/domain/src/ticket-codec.ts:208`.** Set `version: 18` and add a comment line after the 17 line, in the style of the others: *"18: a triage answer's `target` is `null`, never absent (#1927); a version-17 snapshot may hold it absent."* The existing lines are not in numeric order (6, 5, 4, 3, 7, …); append, don't re-sort.
3. **Don't touch `firstDifference` or the event schemas.** That is the ticket's *Watch out*, and it still holds.

## The tests, and the two traps in them

- **Done-when 1 (reduce → encode → decode).** Build the `Envelope`s by hand and hand them straight to `reduceAll(ticketReducer, …)`. Going through any store fills `target`, so the test would pass without the fix. Shape the payload like `63b2c68e8`'s: an `UndecidedQuestion` whose answers have no `target` key. Assert the reduced answer has `target: null` and that `ticketReducer.decode(ticketReducer.encode(state))` equals `state`. This is the test that fails before the change.
- **Done-when 2 (`readThroughSnapshot`).**
  - **Through the memory store it is green before the change**: `append` parses (`memory.ts`, `data: parsePayload(e.type, e.data)`). So it proves the read works now; it doesn't pin the bug. To pin the bump, also plant a snapshot the way the old code wrote it: `encode` the reduced state, delete every answer's `target`, store it at `reducerVersion: 17`. Assert the read ignores it (`served(false)`), writes a good snapshot, and a second read is `served(true)`.
  - **`sayOnce` is process-global** (`const said = new Set<string>()`, `snapshot-read.ts:44`). In `packages/event-store/unit/snapshot-read.test.ts` the existing *undecodable* case (line 105) has already said `ticket:decode` before a new test runs. A `console.error` spy asserting "not called" would then pass whatever happens. Put this test in its own file under `packages/event-store/unit/` (vitest gives each file fresh module state), or assert on `ticketReducer.decode` not throwing instead of on the log.

Everything here is unit. Nothing needs `pnpm test:integration`.

## Edges the ticket gets wrong

- **The `events.ts` defaults.** The ticket's line numbers are about 11 lines off. Today they are `events.ts:2044` (`until`), `:2058` (`holdsAcrossStarts`), `:2139` (`force`), `:2175` (`reason`), `:2204` and `:2230` (`handoff`).
  - All six are on control-stream payloads (`ConductorPaused`, `ConductorShutdownRequested`, `ConductorStarted`, `ConductorShutdownWithdrawn`). `reduceTicketEvent` has no case for any of them (its cases are at `ticket.ts:103-169` and `:556-863`), so none reaches `TicketState`.
  - The control reducer already normalises its own reads: `force: d['force'] === true` with *"so the absence reads as `false` rather than as unknown"* (`packages/domain/src/control.ts:165-167`), and *"A `handoff` on a withdrawal written before #167 is read as nothing"* (`control.ts:210`).
  - The PR lists them as checked and not reaching ticket state. No fix is owed.
  - `stepIndex: z.number().int().default(-1)` (`packages/domain/src/blocked-line.ts:26`) reaches run state, not ticket state (`attempt.ts:21`, `run-codec.ts:17`), and `run-codec` uses the same `firstDifference`. It is outside this reducer. List it in the PR as unchecked.
- **Projections.** `ticketBefore` re-reduces from `log.read(stream)` (`packages/projector/src/ticket-row.ts:59-60`). If that read goes through `decodeRow`, the row it writes back already has `target: null`, and the next event decodes it. Then the ticket's *"would fail the same way on the next event"* doesn't follow, and a bad row heals itself the first time its ticket gets an event. The PR names what `ProjectionLog.read` is built on before saying whether `lingtai projection rebuild task_view` or `ticket_report` is worth running.
- **Two writers.** After the bump, a board or daemon still on code before this change writes version-17 snapshots, which the new reader never asks for (`snapshot-read.ts:80`). The one cost: each process restarted onto this change reduces every ticket from version 1 once.
- **Later cost.** Done-when 1 catches a later `.default()` field only if somebody writes the old shape by hand, as this test does. Nothing makes that general, and the PR should not claim it does.

No ADR is contradicted: 0124 already makes a snapshot void on a different reducer version. No seed changes.
