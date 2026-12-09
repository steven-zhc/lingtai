# #1563: the shape of the change

The ticket says where each piece goes. This note records four decisions the ticket leaves to the code. Each one, built the other way, would fail `pnpm typecheck`, break an existing test, or quietly stop matching the rows the log actually holds.

## 1. `redo` is optional on `RunningWatch` (`redo?: … | null`), and a missing field reads as `null`

`RunningWatch` (`apps/board/src/lib/stuck.ts:6-14`) is built as an object literal in three test files today:

- `apps/board/unit/last-event.test.tsx:9-15` (`const watch = (over: Partial<RunningWatch> = {}): RunningWatch => ({ runId, lastEvent, phase, step, ...over })`)
- `last-event-clock.test.tsx`
- `standing.test.tsx:1254` (`watch: { … }`)

If `redo` were required, `tsc` would fail all three. That would break the ticket's line *"the existing three stuck tests stay as they are"*. So declare it `redo?: { step: Step; until: string } | null`, have `stuckOf` and `Ticking` read `watch.redo ?? null`, and have `runningPanelOf` always set it, `null` included. The new tests pass `redo` through the `over` argument of the same `watch()` helper.

## 2. `until` is an ISO string, and `step` is narrowed

- **`at` changes type on the way to the client.** `runningPanelOf` gets `events: readonly Pick<Envelope, 'type' | 'at' | 'data'>[]` (`running.ts:100`), and `stepTimesOf` types `at` as `Date` (`running.ts:63`). The watch is handed to a `'use client'` component (`last-event.tsx:1`), and `lastEvent.at` and `phase.since` already cross that boundary as strings. So compute `until` as `new Date(at.getTime() + waitMs).toISOString()`. Never put a `Date` on the watch.
- **`step` is a bare string on the event.** `StepRedone.step` is `z.string()` (`packages/domain/src/events.ts:1773`), not `Step`. Narrow it against the domain's step list. A value that is not a `Step` gives `redo: null`. That costs nothing: it falls back to today's behaviour.
- **The retired name reads the same.** `StepRerunInPlace` is `StepRedone` (`events.ts:1791`, `export const StepRerunInPlace = StepRedone`), so both rows parse with one schema. Match on `type` with `isStepRedo` (`packages/domain/src/attempt.ts:809`), as the ticket says.

## 3. "Newest" means the last element of the same stream `lastEvent` comes from

`task.ts:2253-2264` passes `newestEvent(streams[i]?.at(-1), …)` as `lastEvent` and `streams[i]` as `events`. Look at `events.at(-1)` only, and do not scan back through the stream:

- `pendingRedoOf` (`attempt.ts:812-824`) walks backwards past rows that are not `StepStarted`. That is right for its question (*"the last `StepRedone` … when no `StepStarted` came after it"*) and wrong for this one.
- The ticket's rule is that anything appended after the `StepRedone` makes `redo` `null`. A `StepRedoPending` stop (`events.ts:321`) is the case that matters: the page must stop saying *waiting* the moment the conductor records that it stopped.

This also keeps `watch.redo` and `watch.lastEvent` describing the same envelope. The waiting line can then never show a countdown beside a last-event sentence about a different event.

Whether the conductor appends anything between `StepRedone` and the sleep is settled by the code, not the log. `run-attempt.ts:1838-1839` emits `StepRedone` and calls `Effect.sleep` on the very next line. If a run shows otherwise, it shows as the `type` of the row whose `seq` follows the `StepRedone` on that attempt's stream.

## 4. The redo check in `stuckOf` comes first and returns `null` outright

It goes ahead of `if (writing === false) return { kind: 'unwritten' }` (`stuck.ts:51`) and ahead of the overdue check (`stuck.ts:52-56`). During the wait, `phase.since` is still the start of the visit that was cut off: `watch.phase` comes from `run.progress.now` (`running.ts:153-154`). A 5-minute wait added onto an `implement` that had nearly used its limit would otherwise show as *overdue* in place of *unwritten*, and the warning would stay red for a different reason.

Once `now >= until + OVERDUE_GRACE_MS`, fall through to today's code unchanged, so the order *unwritten, then overdue, then quiet* (asserted at `last-event.test.tsx:36-42`) still holds. Tie the boundary test to `OVERDUE_GRACE_MS` (`stuck.ts:24`), not to a literal 60 000. The existing overdue test treats exactly the grace as *not yet* (`last-event.test.tsx:23-24`), so the new test should do the same at `until + OVERDUE_GRACE_MS` and flip one ms later.

## Where the words go

- Add a reading for `Ticking` beside `lastEventReading` (`last-event.tsx:27-36`), or as a third field on its return, e.g. `redo: { step, leftMs } | null`. It is non-null only when `stuck` is `null` and `watch.redo` is set.
  - Because it is a pure function of `now`, the "Done when" check *"contains Waiting to redo implement and not Possibly stuck; after the wait and grace it contains Possibly stuck"* can be a `renderToStaticMarkup(<LastEvent … serverNow={…} />)` test like `last-event.test.tsx:55-64`.
  - `serverNow` stands in for the clock, so no timer is mocked.
- Draw it in the existing `triage-then` paragraph (`last-event.tsx:61`), with the redo sentence ahead of `Last event … ago:`. Show `elapsed(leftMs)` (`apps/board/src/lib/progress.ts:262`) while `leftMs > 0`, and *Redoing {step} now.* once it reaches 0. Do not add a third paragraph class. `stuckText`'s note says *"Never amber: amber means a person is waited on (0123 §7)"* (`last-event.tsx:11`), and the same holds here: a redo wait is nobody's to act on.

## Checks

Everything above is pure and lives in `apps/board/unit/`: `stuckOf` and the reading tests beside `last-event.test.tsx`, and a `runningPanelOf` test that feeds `events` arrays ending in `StepRedone`, `StepRerunInPlace`, and `StepRedone` followed by `StepStarted` or `StepRedoPending`. No part of it needs `pnpm test:integration`. `pnpm typecheck` is the check that catches decision 1 being built the other way.

Nothing here contradicts an accepted ADR. #132 (the run log's mtime is the only *is anything writing* signal) is untouched: `writing` is still computed and sent exactly as in `route.ts:71-78`. Only `stuckOf` reads it differently, and only during the time the log says it is waiting.
