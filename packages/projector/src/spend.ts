/**
 * `spend` — one row per `RunSpent` ([0110](../../../doc/decisions/0110-tokens-on-the-event-money-at-display.md)
 * §11, `#497`).
 *
 * **It is a reducer and nothing else, and it reads `RunSpent` and no other spend
 * source.** `RunFinished`, `DiscussionAnswered` and
 * `DiscussionHeld` are the old places a cost briefly lived or still lives for
 * another reason — `task_view` and `finding_backlog` must keep not reading
 * `RunSpent` (0110 §13), and this reduce must keep not reading them. `TriageAgent`
 * held one too, until 0118 removed it; it stays named here because it is still
 * an exported type a later edit could reach for.
 *
 * **An event never carries a price; a projection may store an estimate, kept
 * apart from what was reported** (0110 §5, #679). `cost_usd` is written exactly
 * as the runtime reported it, `null` staying `null` rather than becoming a free
 * lunch. Where it is null the reducer prices the run's usage at the rate in force
 * on the run's own `at` — the shipped card, then the snapshot's dated rows
 * (`estimateRow`) — and stores `estimated_usd` and `estimate_fetched` beside it,
 * or null where nothing can price it, which stays *unknown* and never `0`. The
 * snapshot is read through a port and never fetched, and no clock is read: the
 * same log reduces to the same figures. A reported figure is never repriced.
 * Readers sum the stored columns and none prices.
 *
 * ## `kind`
 *
 * The ticket's kind as its run's claim carried it when the row was reduced
 * (0123 §3), and not updated afterwards. A continuation written as a second
 * claim carries none and never clears it; a triage or discussion row takes the
 * ticket's `TicketState.kind` as of that `RunSpent`, reduced by domain's
 * `reduceTicketEvent` (D4) and stored in `spend_ticket`.
 *
 * **`spend_ticket` is a stored `TicketState`, and that has a price.** A change
 * to `reduceTicketEvent`'s result shape makes `decodeTicket` refuse the stored rows
 * until the table is rebuilt, so every such change carries `lingtai projection
 * rebuild spend` in its runbook. It is the price of 0123 §6 — a projection
 * never reads another projection's table — which is why this cannot borrow
 * `ticket_report.ticket_state`.
 *
 * ## Filling `ticket`
 *
 * `RunSpent` names no ticket directly — it names the stream it is paid on, and
 * which ticket that stream is about is recorded by an earlier event on the
 * same stream, on the ticket's own stream, or on the control stream for a
 * discussion. `spend_stream` is that link, kept here rather than read from
 * `task_view_run` or `finding_backlog_run` for `backlog.ts`'s own reason:
 * another projection's table is at another projection's checkpoint.
 *
 *   `pass-…`  (action, judge)  — linked by this stream's own `RunStarted`, and
 *                               by `TicketClaimed` on the ticket's stream
 *                               (below), whichever lands first
 *   `ticket-…`   (triage)         — needs no link; the stream id is the ticket
 *   `chat-…` (discussion)     — linked by `DiscussionRequested`, keyed on
 *                               `chatStream(chatId)` because that event lands
 *                               on `ctl-conductor`, not on the chat stream
 *
 * **`TicketClaimed` links a run stream before `RunStarted` can.** `claim`
 * appends it to the `ticket-…` stream carrying the run stream's id as `runId`,
 * and `admit` — which can refuse the pass outright, leaving no `RunStarted`
 * ever appended to that run stream — runs after `claim`. A `Judge` `RunSpent`
 * dispatched on such a refusal still names that run stream, so without this
 * link it would read as untraceable when the claim already said whose ticket
 * it was.
 *
 * **A `RunSpent` with no link keeps its row, `ticket` and `project` null
 * rather than dropped.** That happens only when neither link event was ever
 * appended — there is nothing to backfill a null from later, since both links
 * are always written before the `RunSpent` that would need them: `claim`
 * precedes `admit` precedes dispatch, and a discussion is only ever dispatched
 * in reaction to its own `DiscussionRequested`.
 */
import type { PayloadOf, Usage } from '@lingtai/domain'
import {
  chatStream,
  encodeTicket,
  isAttemptStream,
  isTicketStream,
  parsePrStream,
  parseTicketStream,
} from '@lingtai/domain'
import type { RateRow } from '@lingtai/domain/rate-card'
import { estimateRow } from '@lingtai/domain/rate-card'
import { Effect } from 'effect'

import { withStoreEffect } from './choose.ts'
import { readRateSnapshot } from './rate-snapshot.ts'
import type { Projection, SpendQuery } from './store.ts'
import { backfillStateRows, reduceStoredTicket, ticketBefore } from './ticket-row.ts'

export const SPEND_TABLE = 'spend'

export interface SpendPorts {
  /** The fetched snapshot's rows — read, never fetched. Called at most once per batch. */
  snapshot: () => readonly RateRow[]
}

export const spendProjectionWith = (ports: SpendPorts): Projection => ({
  name: SPEND_TABLE,

  create(ctx) {
    return Effect.gen(function* () {
      yield* ctx.query(`
      create table if not exists spend (
        seq         bigint primary key,
        at          timestamptz not null,
        stream_id   text not null,
        ticket      text,
        project     text,
        pass        text,
        purpose     text not null,
        step        text,
        action      text,
        round       integer,
        spent_for   jsonb not null,
        runtime     text not null,
        turns       integer not null,
        duration_ms bigint not null,
        cost_usd    double precision,
        usage       jsonb not null,
        estimated_usd    double precision,
        estimate_fetched boolean,
        kind        text
      )`)
      // `readSpend({ ticket })`, `readSpend({ project })` and `readSpend({ stream })` are all filters on
      // a table that grows with the log's whole lifetime (0110 §10's six
      // places, several per pass) — without these, every board render scans
      // every row ever to bill the handful of cards on screen.
      yield* ctx.query('create index if not exists spend_ticket_idx on spend (ticket)')
      yield* ctx.query('create index if not exists spend_project_idx on spend (project)')
      yield* ctx.query('create index if not exists spend_stream_idx on spend (stream_id)')

      // Which ticket a stream `RunSpent` arrives on is about. Kept here and not
      // read from another projection's run-link table, for `backlog.ts`'s
      // reason: another projection's table is at another projection's
      // checkpoint.
      yield* ctx.query(`
      create table if not exists spend_stream (
        stream_id text primary key,
        ticket    text not null,
        kind      text
      )`)
      // The ticket's `TicketState`, reduced by `reduceTicketEvent`: a triage or discussion row's kind.
      yield* ctx.query(`
      create table if not exists spend_ticket (
        ticket text primary key,
        state  jsonb not null
      )`)
    }).pipe(Effect.withSpan('projector.spend.create'))
  },

  reset(ctx) {
    return Effect.gen(function* () {
      yield* ctx.query('drop table if exists spend')
      yield* ctx.query('drop table if exists spend_stream')
      yield* ctx.query('drop table if exists spend_ticket')
      // The table this projection kept before the ticket reduce; a rebuild removes it.
      yield* ctx.query('drop table if exists spend_kind')
    }).pipe(Effect.withSpan('projector.spend.reset'))
  },

  backfill(ctx, log, beforeSeq, after, limit) {
    return backfillStateRows(
      [{ table: 'spend_ticket', key: 'ticket', column: 'state', shape: 'ticket' }],
      SPEND_TABLE,
      ctx,
      log,
      beforeSeq,
      after,
      limit,
    )
  },

  reduce(events, ctx, log) {
    return Effect.gen(function* () {
      let snapshot: readonly RateRow[] | null = null
      for (const event of events) {
        const seq = event.seq.toString()

        switch (event.type) {
          case 'RunStarted': {
            const d = event.data as PayloadOf<'RunStarted'>
            yield* ctx.query(
              `insert into spend_stream (stream_id, ticket) values ($1, $2)
             on conflict (stream_id) do nothing`,
              [event.streamId, d.ticketId],
            )
            break
          }

          // `TicketContinued` is a continuation by type (domain `claims.ts`) and reduces
          // as the old form does: a claim with a null kind. The stream insert is
          // idempotent per run. The ticket's own kind is not decided here: the claim
          // reaches it through the ticket reduce after the switch.
          case 'TicketContinued':
          case 'TicketClaimed': {
            const d =
              event.type === 'TicketContinued'
                ? { ...(event.data as PayloadOf<'TicketContinued'>), kind: null }
                : (event.data as PayloadOf<'TicketClaimed'>)
            yield* ctx.query(
              `insert into spend_stream (stream_id, ticket, kind) values ($1, $2, $3)
             on conflict (stream_id) do update set kind = coalesce(spend_stream.kind, excluded.kind)`,
              [d.runId, event.streamId, d.kind],
            )
            break
          }

          case 'DiscussionRequested': {
            const d = event.data as PayloadOf<'DiscussionRequested'>
            yield* ctx.query(
              `insert into spend_stream (stream_id, ticket) values ($1, $2)
             on conflict (stream_id) do nothing`,
              [chatStream(d.chatId), d.ticketId],
            )
            break
          }

          case 'RunSpent': {
            const d = event.data as PayloadOf<'RunSpent'>

            let ticket: string | null
            let kind: string | null = null
            let fromTicket = true
            if (isTicketStream(event.streamId)) {
              ticket = event.streamId
            } else {
              const [link] = yield* ctx.query<{ ticket: string; kind: string | null }>(
                'select ticket, kind from spend_stream where stream_id = $1',
                [event.streamId],
              )
              ticket = link ? link.ticket : null
              // A pass stream's kind is its own claim's, null included: it never borrows the ticket's.
              if (isAttemptStream(event.streamId)) {
                kind = link ? (link.kind ?? null) : null
                fromTicket = false
              }
            }
            if (fromTicket && ticket !== null) {
              const [latest] = yield* ctx.query<{ state: unknown }>(
                'select state from spend_ticket where ticket = $1',
                [ticket],
              )
              if (latest) {
                const before = yield* ticketBefore(latest.state, ticket, event.seq, SPEND_TABLE, log)
                kind = before.state.kind
                // Written back at once: a `RunSpent` on a pass or chat stream does not reach the reduce below.
                if (before.reReduced) {
                  yield* ctx.query(
                    `insert into spend_ticket (ticket, state) values ($1, $2::jsonb)
                   on conflict (ticket) do update set state = excluded.state`,
                    [ticket, encodeTicket(before.state)],
                  )
                }
              } else kind = null
            }
            let estimate: { usd: number; fetched: boolean } | null = null
            if (d.costUsd === null) {
              snapshot ??= ports.snapshot()
              estimate = estimateRow({ at: event.at, usage: d.usage }, snapshot)
            }
            // A PR's run has no ticket: its project is the one its stream names (#1313).
            const project =
              ticket === null
                ? d.for._tag === 'Pr'
                  ? (parsePrStream(event.streamId)?.project ?? null)
                  : null
                : (parseTicketStream(ticket)?.project ?? null)
            const pass = isAttemptStream(event.streamId) ? event.streamId : null
            const acted = d.for._tag === 'Action' || d.for._tag === 'Acceptance' ? d.for : null
            const step = acted === null ? null : acted.step
            const action = acted === null ? null : acted.name
            const round = acted === null ? null : acted.round

            yield* ctx.query(
              `insert into spend
               (seq, at, stream_id, ticket, project, pass, purpose, step, action, round,
                spent_for, runtime, turns, duration_ms, cost_usd, usage,
                estimated_usd, estimate_fetched, kind)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16::jsonb,
                     $17, $18, $19)
             on conflict (seq) do nothing`,
              [
                seq,
                event.at,
                event.streamId,
                ticket,
                project,
                pass,
                d.for._tag,
                step,
                action,
                round,
                JSON.stringify(d.for),
                d.runtime,
                d.turns,
                d.durationMs,
                d.costUsd,
                JSON.stringify(d.usage),
                estimate === null ? null : estimate.usd,
                estimate === null ? null : estimate.fetched,
                kind,
              ],
            )
            break
          }

          default:
            break
        }

        // Every event on a ticket stream goes through the ticket reduce, the ones the switch names or not.
        // After the switch on purpose: a triage `RunSpent` reads the state as of the events before it.
        if (isTicketStream(event.streamId)) {
          const [row] = yield* ctx.query<{ state: unknown }>('select state from spend_ticket where ticket = $1', [
            event.streamId,
          ])
          const reduced = yield* reduceStoredTicket(row?.state, event, SPEND_TABLE, log)
          yield* ctx.query(
            `insert into spend_ticket (ticket, state) values ($1, $2::jsonb)
           on conflict (ticket) do update set state = excluded.state`,
            [event.streamId, encodeTicket(reduced.after)],
          )
        }
      }
    }).pipe(Effect.withSpan('projector.spend.reduce'))
  },
})

export const spendProjection: Projection = spendProjectionWith({ snapshot: () => readRateSnapshot() })

/**
 * A `spend` row, as the board reads it — what was reported, and an estimate
 * stored beside it, never added into it (0110 §5).
 *
 * `purpose` is `RunSpent.for._tag` exactly as written: `step`, `action` and
 * `round` are filled only where it is `'Action'`, and null otherwise, the same
 * split the table itself keeps. Deciding *Work* from *Answering* within
 * `'Action'` is a reader's job (`apps/board/src/lib/spend.ts`'s `billOf`), not
 * this row's — a fact one layer down the stack must not also decide its own
 * purpose.
 *
 * `costUsd` stays `null` rather than becoming a free lunch (0110 §4); so does
 * `project` and `ticket` on the one row shape that can carry both null — a
 * `RunSpent` whose stream linked to neither (`spend.ts`'s own header).
 */
export interface SpendRow {
  seq: string
  at: Date
  streamId: string
  ticket: string | null
  project: string | null
  pass: string | null
  purpose: PayloadOf<'RunSpent'>['for']['_tag']
  step: string | null
  action: string | null
  round: number | null
  runtime: string
  turns: number
  durationMs: number
  costUsd: number | null
  usage: Usage
  /** The reducer's estimate where `costUsd` is null and the run was priceable; null is unknown, never 0. */
  estimatedUsd: number | null
  /** Whether the snapshot priced any of `estimatedUsd`; null exactly when `estimatedUsd` is. */
  estimateFetched: boolean | null
  /** The ticket's kind as its run's claim carried it when reduced; null where unclassified. */
  kind: string | null
  /** The wait a person's grant resolved, when this row paid for a granted round; null otherwise. */
  grant: string | null
}

/** `spent_for.grant` where the row is an `Action` and names one; null otherwise. */
export function grantOfFor(spentFor: unknown): string | null {
  if (typeof spentFor !== 'object' || spentFor === null) return null
  const f = spentFor as { _tag?: unknown; grant?: unknown }
  return f._tag === 'Action' && typeof f.grant === 'string' ? f.grant : null
}

export interface ReadSpendOptions extends SpendQuery {
  url?: string
}

/**
 * Oldest first — a ledger is read the way a log is written. `postgres.ts`'s
 * and `sqlite.ts`'s own queries, since #219, including the one thing that is
 * easy to lose: **a database no projector has ever started has no table, and
 * that is no spend rather than a failure.**
 */
export const readSpendEffect = Effect.fn('projector.readSpend')(function* (options: ReadSpendOptions = {}) {
  const { url, ...query } = options
  return yield* withStoreEffect({ url, max: 1 }, (p) => p.spend(query))
})

/** The promise face (0101 §7). */
export function readSpend(options: ReadSpendOptions = {}): Promise<SpendRow[]> {
  return Effect.runPromise(readSpendEffect(options))
}
