# 0124 — A stream's reducer is cached as a snapshot: written by a long-lived process at a commit point, read as snapshot plus tail, void when its reduce or its log changes

**Status** accepted · 2026-10-31

The state of a stream — the conductor's control state, a ticket, a run, a
project, an integration — is a reducer over that stream's events, and the reducer
exists once, in `@lingtai/domain` ([0101](0101-typescript-packages-effect-unbuilt.md) §4).
A **snapshot** is that reduce's result saved at a version of the stream. The
current state is the latest snapshot reduced forward with the events after it.
Snapshots are written asynchronously by the long-lived processes — the daemon
and the board — when a stream reaches a **commit point** (today, every fifth
event). A snapshot is never the truth: it is a cache of the log, any one of them
may be missing or void, and the cost of that is reading more events, never a
different answer.

## Context

0100 §1 makes the log the only source of truth, and §2 makes everything else a
loop, a projection, a subscriber or — since this ADR — a snapshot. Projections
answer questions across streams (`task_view`, `spend`) and are reduced by a
projector that must be running. The state of **one** stream is reduced on demand
by whoever reads it, with `reduceControl` (`packages/domain/src/control.ts:136`),
`reduceTicket` (`ticket.ts:465`), `reduceRun` (`run.ts:417`), `reduceProject`
(`project.ts:109`) and `reduceIntegration` (`integration.ts:124`), each taking
the stream's whole history — and, on the board, by reduces of its own
(`presentRunEvents`, `presentChat`, `foldProgress`) that duplicate them.

That stopped being cheap. On 2026-10-31 the control stream `ctl-conductor` held
297 events and 1.1 MB, 1063 KB of it 48 `Reconciled` events that
`reduceControl` does not read; the board read all of it on every render, 135 ms
warm, 538 ms cold and up to 3.3 s on a busy machine.

## Decision

1. **A reducer is declared once, in step form, with a version and a codec.** A reducer
   that may be snapshotted is `{ name, version, initial, reduceEvent(state, envelope),
   encode, decode }` in `@lingtai/domain`, and the whole-history reducer is
   `events.reduce(reduceEvent, initial)` — one definition, so the snapshot path, the
   full path, the board and the projector cannot drift. `encode`/`decode` carry
   what JSON does not: `bigint` (`lastSeq`, a refusal's `seq`), `Date`, and the
   difference between an absent key and `null`. A unit test per reduce asserts
   `decode(encode(s))` is strictly equal to `s` over its fixture history.
   **The registry, the codec and the version table land with the snapshot
   store, after the reducers have their final shape.** A version exists to
   invalidate a stored snapshot, and until one is stored there is nothing for
   it to invalidate: a reducer reaches its final shape directly
   ([design/one-reduce-per-stream.md](../design/one-reduce-per-stream.md) §5), and
   is registered at version 1 with that shape. A reducer's codec lands earlier
   when a projection stores its state (design §3, D17): it lands with the first
   projection that stores that state, written against the reducer's state as it then is,
   and a stored state of another shape is refused by name, so a later change to what
   the reducer returns is a rebuild of every projection that stores it. The ticket
   reduce's lands with ticket 12 and the run reduce's with ticket 11r-a.

2. **What depends on the clock is not reduced.** A reducer's state is a function of
   the events alone. Whatever depends on *now* — the control state's pause that
   lifts by itself at `until` (0031 §5) — is stored as the instant and evaluated
   by the reader against its own clock after the reducer. `reduceControl(events,
   now)` splits into the reducer and that evaluation, which keeps `now` as a
   parameter for its callers (`packages/conductor/src/day-ceiling.ts`).

3. **A reducer's version is raised by hand, and an append-only table holds it.**
   `version` is an integer the reducer's author raises whenever the reducer's result
   for some history would change. Each reduce keeps a fixture history that contains
   every event type its `reduceEvent` handles, and a committed table of
   `version → hash of the encoded result`, to which rows are only ever added. A
   result whose hash differs from the row for the current version fails the
   test, naming the reducer: changing the expected value without raising the version
   is the one edit the test refuses. A snapshot whose `(name, version)` is not
   the reducer's current one is never read.
   **A field of the state is not a field of an event.** A new optional field on
   an *event* (§4) is absent on the events written before it, and stays absent —
   the event is the fact. A new field of a reducer's *state* derived from events
   already in the log (the last time the conductor was paused, from every
   `ConductorPaused`) is a change to what the reducer computes, and raises its
   version, so that the state is always what the current reduce makes of the whole
   stream and never depends on when a cache happened to be written.

4. **Events do not change; a different event is a new type.** An event's payload
   may only gain optional fields, which every reader treats as `null` when absent;
   that needs no `SCHEMA_VER` and no upcaster. A rename, a removal or a change of
   meaning is a new event type, and the old one goes to `RETIRED`
   ([0100](0100-one-append-only-log.md) §4). The upcasters that exist are frozen
   and no new one is added, so what a stored event reduces to can only change when
   a reducer's version does.

5. **A snapshot is written behind, by a long-lived process, at a commit point.**
   The daemon and the board — and nothing that exits when its command does —
   write snapshots. When one of them appends to a stream, or reads a stream whose
   tail since the latest snapshot has reached a commit point, it starts the reducer
   and the snapshot write **without awaiting it**, on a promise that catches its
   own error and logs it once to stderr. A failed write changes nothing but how
   many events the next reader reduces. The commit point is a policy per reduce —
   **every 5 events** today, crossed when `floor(old version / 5) ≠ floor(new
   version / 5)`, so a batch append that jumps past a multiple still counts; a
   time interval or both are the same seam. The CLI's short commands read
   snapshots and never write them.

6. **A read is the snapshot plus the tail, and the result is the same either
   way.** A reader takes the latest usable snapshot for `(stream, reduce name, reduce
   version)`, reads the stream from that snapshot's version
   (`read(streamId, fromVersion)`, `packages/event-store/src/event-store.ts:349`),
   and reduces what follows on top. With no usable snapshot it reduces from version 1,
   which is the read every caller makes today.

7. **The write cannot go backwards.** A snapshot row is keyed by
   `(stream, reduce name, reduce version)` and replaced only by one at a higher stream
   version, or by one whose stored anchor no longer holds (§8), in one conditional statement. Two attempts (0122), the daemon and the
   board writing at once leave the newest; a slow writer that finishes late
   changes nothing.

8. **A snapshot belongs to one log, named by the event it was reduced to.** Every
   snapshot stores that event's stream version, `seq` and `at` (the `at` to the
   millisecond an envelope carries), and is usable only while `events` still holds
   the event of that stream at that version with that `seq` and `at`. Otherwise it
   is void: `latest` answers none for it, `put` replaces it at any version, and a
   `put` whose own anchor is not in the log is refused and stores nothing. `seq`
   alone is not the anchor, because a reset restarts it and the same start-up
   appends can land on the same `seq`; the `at` cannot repeat. A reset
   ([0100](0100-one-append-only-log.md) §5) therefore needs no step for snapshots,
   and a forgotten one cannot return a pre-reset state (a pause, a standing
   shutdown). A restore of the same events keeps them usable, which is right: it
   is the same log. A snapshot whose stream version is at or before its
   project's latest `ProjectRemoved` is void the same way
   ([0128](0128-the-project-aggregate-holds-every-project-fact.md) §9).

9. **Snapshots live beside the log, in every store, and are disposable.** One
   table, `stream_snapshots`, in the same database as `events`, created on first
   use with `CREATE TABLE IF NOT EXISTS` the way `tickets` is — `createSchema`
   leaves an existing log alone (`schema.ts`), so a migration would never reach
   it — in the Postgres store, the SQLite store and the in-memory store, all held to the event
   store's contract suite (0100 §6). The reducer registry lives in `@lingtai/domain`
   and the storage in `@lingtai/event-store`, which already depends on it.
   Deleting every row is always safe. `lingtai doctor` reports how many
   snapshots are void against their reduce's version or their anchor event; nothing
   repairs a snapshot by hand.
   A projection row that stores a reducer's state and no longer decodes is re-reduced from that
   one stream, by the same `reduceEvent`, when the projection next touches it.
   A stored ticket row of an older shape is also re-reduced from its stream on read, and the writer
   rewrites such rows after start, so a reducer version bump needs no rebuild.

10. **Who reads through a snapshot, in order.** First the board and the CLI's
    read-only commands, for the control stream. The daemon's own reads are a
    separate step, because they are not a reducer from version 1: `readControl(store,
    since)` reduces only what follows its watermark (`packages/daemon/src/control.ts:116-122`),
    and every control appender reads the whole stream for its expected version
    (`daemon/control.ts:131`, `:136`, `:215`, `:343`; `conductor/src/conduct.ts:967`;
    `discuss.ts:446`). Those move to a version-only head read and a watermark
    held in the state, in their own ticket. Then tickets and runs. A stream with no
    registered reduce is appended and read exactly as today.

## Consequences

- Reading a stream's state costs one snapshot row and at most a commit interval
  of events for every reader that reads through it — the board first, the daemon
  once its reads move (§10).
- A reducer is one definition with `reduceEvent`, a codec and, where time matters, an
  evaluation; changing its behaviour means raising its version, and the hash table
  makes forgetting that a failing test.
- Event payloads stop being versioned. A field that would once have been an
  upcaster is optional from the start, or it is a new event.
- On SQLite the write is not free: the store is synchronous (`node:sqlite`'s
  `DatabaseSync`, `packages/event-store/src/sqlite.ts:123-124`), so a snapshot
  upsert runs on the writer's thread and takes the write lock. Keeping writers to
  the long-lived processes and the interval at five keeps that rare.
- The control state's lists (`requested`, `continuing`, `discussions`,
  `control.ts:84-98`) only grow, so its snapshot does too; pruning them is a reducer
  change with a version bump, decided on its own.
- Projections are unchanged in role: they answer questions across streams; where
  a projection reduces one stream's part of a row, it calls the same domain `reduceEvent`
  ([0101](0101-typescript-packages-effect-unbuilt.md) §4).

---
*New topic; amends [0100](0100-one-append-only-log.md) §2 and §4.*
