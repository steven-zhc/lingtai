## Shape for #1932

### Where it goes
The change is in two files, `packages/projector/src/task-view.ts` and `packages/projector/src/backlog.ts`, plus new unit test files. `spend.ts`, `ticket-report.ts` and every reader stay untouched. Nothing in `e2e/seeds` changes. ADR 0128 §9 already says what this builds: *"`task_view` and `finding_backlog` delete the project's rows. `spend` and `ticket_report` keep theirs unchanged"* (`doc/decisions/0128-the-project-aggregate-holds-every-project-fact.md:226-229`). Nothing here contradicts an ADR.

### The removed set is read once per reduce call, not once per event
The ticket says this costs nothing on a hot path. A `select … from task_view_removed where project = $1` for every event would be a cost on one.

- **`task_view`:** at the top of `reduce` (`task-view.ts:269-280`), load `select project from task_view_removed` into a `Set` on the `Cache`. The table is tiny and the `Cache` is already per call (`task-view.ts:271`, *"One cache per call (#844)"*). The `ProjectRemoved` branch adds to the set as well as inserting, so a later event in the same batch is dropped too.
- **`finding_backlog`:** its reduce has no cache (`backlog.ts:185-…`), so hold a local `Set` loaded the same way.
- **The insert:** `on conflict (project) do nothing`, so a replayed batch keeps the first `seq`.
- **`reset`:** add `drop table if exists …_removed` to each projection's `reset` (`task-view.ts:242-250`, `backlog.ts:180-185`). Without it a rebuild starts with the old removed set and drops events that came before the removal, so the rebuild-equals-incremental claim would stop meaning anything.

### How each event finds its project, and where to drop it
Attempt streams are `pass-{uuid}` (`packages/domain/src/streams.ts:64-66`) and carry no project. So "drop a later event of the project" means a different lookup for each kind of stream. Put the guard once at the top of each loop, not inside each case.

| event | project read from | `task_view` | `finding_backlog` |
|---|---|---|---|
| `ticket-…` stream | `parseTicketStream(event.streamId)` | drop before `projectTicketEvent` | drop (`FindingsVoided`) |
| `RunStarted` | `parseTicketStream(data.ticketId)` | drop | drop. Otherwise it writes a fresh `finding_backlog_run` row (`backlog.ts:228-235`) |
| other `pass-…` event | `task_view`: the run entry's `taskId`, read with `cache.run(runId, false)`. `finding_backlog`: the `finding_backlog_run` link | drop if `taskId` parses to a removed project | nothing new: the link was deleted, so `subject` is null and it `continue`s (`backlog.ts:…`, *"A pass on a run nothing started names no ticket"*) |
| `pr-…` stream | `parsePrStream(event.streamId).project` | not reduced today | drop |
| backlog stream | `data.project` | — | nothing new: the row is gone, so `if (!row) continue` already drops it |

**One case is left as it is, on purpose.** A late non-`RunStarted` event on a deleted run can't be traced to a project, because its `task_view_run` row is gone. `projectRunEvent` will create an entry with `taskId: null` (`task-view.ts:595`, `:714`) and flush it as a run row with no task. That row:

- makes no card: `projectRunEvent` returns early when `entry.taskId === null` (`task-view.ts:723`);
- matches no project by any column;
- is what the code already does today for a run whose `RunStarted` it never saw.

A rebuild replays the same order and produces the same row. Don't add a third table of removed run ids to avoid it. If someone needs to check that this case really happens, the place to look is a `StepEnded` or `RunSpent` on `pass-{id}` with a `seq` above the project's `ProjectRemoved`.

### Deleting from `task_view`: evict first, then delete
The `ProjectRemoved` branch runs inside the loop, before `cache.flush()` (`task-view.ts:278`). `flush` upserts every dirty entry (`task-view.ts:614-676`).

1. **Evict from the cache:**
   - every `cache.tasks` key whose `parseTicketStream(key)?.project === project`;
   - every `cache.runs` entry whose `taskId` parses to the same project.

   `cache.task()` also pulls in the ticket's latest run (`task-view.ts:568-569`), so after an earlier event of the project in the same batch both maps hold its entries.
2. **Delete the rows:**
   - `task_view` by `where project = $1`. The column exists (`task-view.ts:97`).
   - `task_view_ticket` (`task_id` only, `task-view.ts:236-239`) and `task_view_run` (`task_id` nullable, `task-view.ts:225-230`): select their ids, keep those where `parseTicketStream(task_id)?.project === project`, and delete by exact id.

   `parseTicketStream` splits at the last hyphen (`streams.ts:30-45`, *"A project name may contain `-`, so the split is on the *last* one"*). That is the only rule that keeps `foo-bar`'s rows when `foo` is removed, and it is the same function the writer used (`task-view.ts:290-293`). Never use `LIKE`, as the ticket says.

### Deleting from `finding_backlog`
- `finding_backlog`: `where project = $1` (`backlog.ts:140`). This also covers PR-subject findings, whose project comes from `parsePrStream` (`backlog.ts:…`, `subject = { project: pr.project, … }`).
- `finding_backlog_run`: has only `run_id, task_id` (`backlog.ts:174-177`). Filter it in JS with `parseTicketStream`, the same way as the `task_view` tables.
- This reduce writes per event, with no cache to evict.

### SQL must run on SQLite
Every unit test here runs on `createSqliteProjectionStore(openSqliteProjections(':memory:'))` (`unit/task-view-reduce.test.ts:6`, `:31`). Postgres is covered only by the integration half (803 s), which can't run inside a pass. So:

- write portable SQL: one `delete … where task_id = $1` per id, or an `in (…)` with generated placeholders, and never `= any($1)`;
- treat the SQLite unit test as the claim that stands in for Postgres.

### Tests
- **New files**, e.g. `unit/task-view-removed.test.ts` and `unit/backlog-removed.test.ts`. For incremental against rebuild, reuse the pattern from `unit/task-view-run.test.ts:139` and `unit/task-view-note.test.ts:349`: reduce the same events in batches of 1, 3 and all. The batch of all is the one that catches a missed eviction, because the project's earlier events and `ProjectRemoved` then share one `Cache`.
- **Keep existing pinned files unchanged.** Don't add `ProjectRemoved` to the module-level events of `task-view-rebuild.test.ts` or `backlog-rebuild.test.ts`. Both pin snapshots (`backlog-rebuild.test.ts:370`).
- **The `spend` and `ticket_report` test** reduces each projection over the same log with and without the trailing `ProjectRemoved` and compares every row. That also proves neither reduce throws on an event type it has never seen.
- **One existing test changes on purpose:** `unit/declared-shape.test.ts`'s `EXPECTED` (`:12-…`) lists each projection's tables in DDL order. The two new tables join `task_view` and `finding_backlog` there.
- **Ratchet:** keep the new code inside the existing `Effect.gen` bodies, with no new `async` function or `Effect.run*`, so no number in `effect-ratchet.baseline.json` goes up.

### Existing databases
`create` uses `create table if not exists`, so a running projection gets the new table on its next start without a rebuild. #1933 hasn't landed, so no `ProjectRemoved` is on the log yet and there is nothing to replay.
