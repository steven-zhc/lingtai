import type { Envelope, PayloadOf } from '@lingtai/domain'
import type { Problem, Raised, TicketState, TicketWait } from '@lingtai/domain'
import {
  chatStream,
  cleared,
  decodeTicket,
  emptyTicket,
  encodeTicket,
  isAttemptStream,
  isTicketStream,
  parseTicketStream,
  problemsOf,
  reviewSummaryOf,
  TicketCodecError,
} from '@lingtai/domain'
import type { RateRow } from '@lingtai/domain/rate-card'
import { estimateRow } from '@lingtai/domain/rate-card'
/**
 * `ticket_report` — one row per ticket with the facts the report needs
 * ([0123](../../../doc/decisions/0123-the-report-counts-what-the-log-holds.md) §2, #687).
 *
 * **It reduces the log itself and never reads another projection's table** (0123
 * §6): the stream links it needs are its own (`ticket_report_stream`), for
 * `spend.ts`'s reason — another projection's table is at another projection's
 * checkpoint. Everything else lives on the ticket's row, so a batch boundary or
 * a restart loses nothing a replay from the checkpoint would not rebuild.
 *
 * ## The rules
 *
 * - **A pass is one of the ticket reduce's `claims`** (`reduceTicketEvent`, 0109 §5), and
 *   a continuation is not. `ticket_state` is the stored `TicketState`, and
 *   `outcome`, `passes`, `kind` and `waits` are read off it, never reduced here
 *   (D4, D6). **A change to what `reduceTicketEvent` returns makes stored rows stale**:
 *   `decodeTicket` refuses them by name, and §4.5's runbook rebuilds this table.
 *   A claim or continuation opens an interval of machine time only where the
 *   reduce holds that run, so a claim `closed` absorbed opens none.
 * - **Fix rounds are summed over passes**: the distinct `(pass stream, round)`
 *   pairs of `Action` `RunSpent`s at round 1 or above (#658: 14 over 4 passes).
 * - **An interval ends at its last sign of life** between its opening and its
 *   ending event, and contributes 0 — counted in `intervals_empty` — when there
 *   is none. A sign of life is an event on the interval's own pass stream after
 *   the opening, or an `Integration*` event naming the ticket. The ending events
 *   are `TicketLanded`, `WaitStarted`, `TicketReleased` and `TicketClosed`, and
 *   close every interval still open. A triage `RunSpent` is on the ticket's
 *   stream and so is no sign of life: its money counts, its time does not.
 *   `intervals_open` are those still open: in flight, or left by a conductor
 *   that died.
 * - **Money is kept in three places and never added together** (0110 §5): the
 *   reported cents, the estimate priced at the run's own day, and the count of
 *   runs nothing could price — per purpose, `Work`/`Answering` being the
 *   `Action` rounds as the board splits them.
 * - **Unknown claims** are the claims with no `Action` `RunSpent` on their pass
 *   stream. A continuation adds none.
 * - **A `RunSpent` with no link to a ticket is dropped**: there is no row to
 *   put it on (unlike `spend`, which keeps it with a null ticket).
 */
import { Cause, Effect } from 'effect'

import { readRateSnapshot } from './rate-snapshot.ts'
import { columnOf } from './store.ts'
import type { Projection, ProjectionContextPort } from './store.ts'
import { backfillStateRows, reduceStoredTicket, ticketBefore } from './ticket-row.ts'

export const TICKET_REPORT_TABLE = 'ticket_report'

export interface TicketReportPorts {
  /** The fetched snapshot's rows — read, never fetched. Called at most once per batch. */
  snapshot: () => readonly RateRow[]
}

/** What a purpose cost: reported cents, an estimate, and the runs nothing could price. */
export interface PurposeCost {
  reportedCents: number
  reportedRuns: number
  estimatedUsd: number
  estimatedRuns: number
  unknown: number
}

export interface ReportReview {
  seq: string
  at: string
  round: number
  /** Findings at `blocker` or `major` across the review's completed assessments. */
  blocking: number
  /** Every action of the step cleared: an interrupted review has no blockers and has not cleared. */
  cleared: boolean
}

export interface ReportWait {
  waitId: string
  at: string
  reason: string
  triage: { attempt: number; result: string; cause: string | null } | null
  resolution: string | null
  /** Who resolved it; null while open, and on rows stored before this field. */
  by: string | null
  /** The commit the resolution names: only `Approve` and `FixRefusal` carry one. */
  onSha: string | null
}

interface OpenInterval {
  openedSeq: string
  runId: string
  openedAt: string
  lifeSeq: string | null
  lifeAt: string | null
}

/**
 * A `ticket_report` row, as the reducer holds it. What the report reads about the
 * lifecycle is derived from `ticketState` on every save, so none of it is kept here.
 */
interface State {
  ticket: string
  /** The ticket reduce (`reduceTicketEvent`) for this stream. `emptyTicket` until a ticket-stream event arrives. */
  ticketState: TicketState
  machineMs: number
  intervalsEmpty: number
  reviews: ReportReview[]
  cost: Record<string, PurposeCost>
  /** The runs an `Action` `RunSpent` was paid on. Not only claims: only membership is read. */
  paid: string[]
  /** `stream:round`, each distinct pair once. */
  rounds: string[]
  open: OpenInterval[]
  /** Per run: the last diff and the last review summary it produced. Read at `TicketLanded` for the landing run. */
  byRun: Record<string, RunFacts>
  /** Routes and redos as the log wrote them; `problems` is `problemsOf` over these and the ticket's waits, on every save. */
  raised: Raised[]
}

/** What one run left that a landing page shows. A null is unknown, never zero. */
interface RunFacts {
  diff: { files: number; insertions: number; deletions: number } | null
  summary: string | null
  clipped: { read: number; of: number } | null
}

const json = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback
  return (typeof value === 'string' ? JSON.parse(value) : value) as T
}

/**
 * A `ticket_report` row as a reader sees it: what `report()` in the conductor
 * takes, less the reducer's own bookkeeping (`claims`, `rounds`, `open_intervals`).
 * Declared here because the conductor depends on this package.
 */
export interface TicketReportRow {
  ticket: string
  project: string | null
  kind: string | null
  outcome: 'open' | 'landed' | 'satisfied' | 'closed'
  outcomeAt: Date | null
  passes: number
  fixRounds: number
  machineMs: number
  intervalsEmpty: number
  intervalsOpen: number
  unknownClaims: number
  passTimes: string[]
  reviews: ReportReview[]
  waits: ReportWait[]
  /** One per problem a step raised, with who finally answered it (0123 §2, #1284). */
  problems: Problem[]
  cost: Record<string, PurposeCost>
  /**
   * Why the title, merge commit and satisfied-at are not the ticket's: its stored state was of an older
   * shape and has not (or could not) be re-reduced from the log (#1349). Null or absent: they are real.
   */
  unread?: string | null
  /** The title, merge commit and satisfied-at were re-reduced from the log on this read (#1349). */
  recovered?: boolean
  /** The ticket's title, off the stored `ticket_state`. */
  title: string | null
  /** The merge commit, for a landed ticket. */
  mergeCommit: string | null
  /** The base sha a satisfied ticket was found already done at (#1252); null on every other. */
  satisfiedAt: string | null
  /** The landing run: the ticket's last claim (a continuation is not one). Inferred: `TicketLanded` does not name it. */
  landingRun: string | null
  /** That run's number among the ticket's claims, from 1. */
  landingAttempt: number | null
  landingFixRounds: number | null
  diffFiles: number | null
  diffInsertions: number | null
  diffDeletions: number | null
  /** The reviewer's summary of the landing run's last review. */
  summary: string | null
  summaryClipped: { read: number; of: number } | null
}

/** The columns a landed read selects, named so that a table without one is drift and not a silent null. */
export const TICKET_REPORT_COLUMNS = [
  'ticket',
  'project',
  'kind',
  'outcome',
  'outcome_at',
  'passes',
  'fix_rounds',
  'machine_ms',
  'intervals_empty',
  'intervals_open',
  'unknown_claims',
  'pass_times',
  'reviews',
  'waits',
  'problems',
  'cost',
  'ticket_state',
  'landing_run',
  'landing_attempt',
  'landing_fix_rounds',
  'diff_files',
  'diff_insertions',
  'diff_deletions',
  'summary',
  'summary_clipped',
].join(', ')

const orNull = <T>(value: unknown): T | null => (value === null || value === undefined ? null : (value as T))
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value))

/** Both stores' one mapper: SQLite hands JSON back as text and Postgres as a value, `json` takes either. */
// The writer re-reduces a row of an older shape (#1348). This read has no log: it marks the row `unread`, and
// `fillStale` (given a way to read the stream) or the backfill (#1349) is what gives it its state.
export function ticketReportRowOf(row: Record<string, unknown>): TicketReportRow {
  const ticket = String(row.ticket)
  let state: TicketState | null = null
  try {
    state = decodeTicket(columnOf(row, TICKET_REPORT_TABLE, 'ticket_state'), TICKET_REPORT_TABLE, ticket)
  } catch (error) {
    if (!(error instanceof TicketCodecError)) throw error
  }
  return {
    ticket,
    project: (row.project as string | null | undefined) ?? null,
    kind: (row.kind as string | null | undefined) ?? null,
    outcome: row.outcome as TicketReportRow['outcome'],
    outcomeAt: row.outcome_at === null || row.outcome_at === undefined ? null : new Date(row.outcome_at as string),
    passes: Number(row.passes),
    fixRounds: Number(row.fix_rounds),
    machineMs: Number(row.machine_ms),
    intervalsEmpty: Number(row.intervals_empty),
    intervalsOpen: Number(row.intervals_open),
    unknownClaims: Number(row.unknown_claims),
    passTimes: json(row.pass_times, []),
    reviews: json(row.reviews, []),
    waits: json<ReportWait[]>(row.waits, []).map((w) => ({ ...w, by: w.by ?? null, onSha: w.onSha ?? null })),
    problems: json(columnOf(row, TICKET_REPORT_TABLE, 'problems'), []),
    cost: json(row.cost, {}),
    unread: state === null ? STORED_OLDER : null,
    title: state === null ? '' : state.title,
    mergeCommit: state?.lifecycle.status === 'landed' ? state.lifecycle.mergeCommit : null,
    satisfiedAt: state?.lifecycle.status === 'satisfied' ? state.lifecycle.baseSha : null,
    landingRun: orNull<string>(columnOf(row, TICKET_REPORT_TABLE, 'landing_run')),
    landingAttempt: numOrNull(columnOf(row, TICKET_REPORT_TABLE, 'landing_attempt')),
    landingFixRounds: numOrNull(columnOf(row, TICKET_REPORT_TABLE, 'landing_fix_rounds')),
    diffFiles: numOrNull(columnOf(row, TICKET_REPORT_TABLE, 'diff_files')),
    diffInsertions: numOrNull(columnOf(row, TICKET_REPORT_TABLE, 'diff_insertions')),
    diffDeletions: numOrNull(columnOf(row, TICKET_REPORT_TABLE, 'diff_deletions')),
    summary: orNull<string>(columnOf(row, TICKET_REPORT_TABLE, 'summary')),
    summaryClipped: ((v) => (v === null ? null : json<{ read: number; of: number }>(v, null as never)))(
      orNull(columnOf(row, TICKET_REPORT_TABLE, 'summary_clipped')),
    ),
  }
}

const STORED_OLDER = 'stored in an older shape'

/** A stale row's three fields off a re-read state, or the sentence that says it could not be read. */
const unreadRow = (row: TicketReportRow, why: string): TicketReportRow => ({
  ...row,
  unread: why,
  title: `could not read this ticket's state: ${why}`,
  mergeCommit: null,
  satisfiedAt: null,
})

/**
 * Gives every row the mapper marked `unread` its state off the log (#1349): `reread` is one ticket's state,
 * handed in by a caller that holds an event store (the projector does not import the conductor). A failed
 * read, or a stream with no events, is that row shown as unread and never the page's failure. With no
 * `reread` the rows are shown unread as they are.
 */
export function fillStale(
  rows: TicketReportRow[],
  reread?: (ticket: string) => Effect.Effect<TicketState, unknown>,
): Effect.Effect<TicketReportRow[]> {
  const stale = rows.filter((r) => r.unread !== null && r.unread !== undefined)
  if (stale.length === 0) return Effect.succeed(rows)
  const filled = (row: TicketReportRow): Effect.Effect<TicketReportRow> => {
    if (reread === undefined) return Effect.succeed(unreadRow(row, 'not re-read here'))
    return reread(row.ticket).pipe(
      Effect.map((state): TicketReportRow => {
        // `readThroughSnapshot` folds from `emptyTicket` itself, so a stream with no events returns it.
        if (state === emptyTicket) return unreadRow(row, 'the ticket has no events')
        return {
          ...row,
          unread: null,
          recovered: true,
          title: state.title,
          mergeCommit: state.lifecycle.status === 'landed' ? state.lifecycle.mergeCommit : null,
          satisfiedAt: state.lifecycle.status === 'satisfied' ? state.lifecycle.baseSha : null,
        }
      }),
      Effect.catchCause((cause) => Effect.succeed(unreadRow(row, causeMessage(cause)))),
    )
  }
  return Effect.forEach(stale, filled, { concurrency: 8 }).pipe(
    Effect.map((done) => {
      const by = new Map(done.map((r) => [r.ticket, r]))
      return rows.map((r) => by.get(r.ticket) ?? r)
    }),
  )
}

const causeMessage = (cause: Cause.Cause<unknown>): string => {
  const e = Cause.squash(cause)
  return e instanceof Error ? e.message : String(e)
}

const fresh = (ticket: string): State => ({
  ticket,
  ticketState: emptyTicket,
  machineMs: 0,
  intervalsEmpty: 0,
  reviews: [],
  cost: {},
  paid: [],
  rounds: [],
  open: [],
  byRun: {},
  raised: [],
})

/**
 * The row for `ticket`, and its `ticket_state` column as stored: `undefined`
 * for no row, which is the one case that reduces from `emptyTicket`.
 */
function load(ctx: ProjectionContextPort, ticket: string): Effect.Effect<{ s: State; stored: unknown }> {
  return Effect.gen(function* () {
    const [row] = yield* ctx.query<Record<string, unknown>>('select * from ticket_report where ticket = $1', [ticket])
    if (!row) return { s: fresh(ticket), stored: undefined }
    return {
      stored: row.ticket_state,
      s: {
        ...fresh(ticket),
        machineMs: Number(row.machine_ms),
        intervalsEmpty: Number(row.intervals_empty),
        reviews: json(row.reviews, []),
        cost: json(row.cost, {}),
        paid: json(row.paid, []),
        rounds: json(row.rounds, []),
        open: json(row.open_intervals, []),
        byRun: json(row.by_run, {}),
        raised: json(row.raised, []),
      },
    }
  })
}

/** A wait as the report shows it, off the reduce's. */
export function reportWaitOf(w: TicketWait): ReportWait {
  const { started, result } = w.triage
  if (result !== null && started === null) throw new Error(`${w.waitId} holds a triage result with no attempt`)
  return {
    waitId: w.waitId,
    at: w.at.toISOString(),
    reason: w.reason._tag,
    triage:
      result === null || started === null
        ? null
        : {
            attempt: started.attempt,
            result: result._tag,
            cause: result._tag === 'TriageFailed' ? null : result.cause._tag,
          },
    resolution: w.resolution?.resolution._tag ?? null,
    by: w.resolution?.by ?? null,
    onSha:
      w.resolution?.resolution._tag === 'Approve' || w.resolution?.resolution._tag === 'FixRefusal'
        ? w.resolution.resolution.onSha
        : null,
  }
}

function save(ctx: ProjectionContextPort, s: State): Effect.Effect<void> {
  return Effect.gen(function* () {
    const project = parseTicketStream(s.ticket)?.project ?? null
    const t = s.ticketState
    const status = t.lifecycle.status
    const outcome =
      status === 'landed' ? 'landed' : status === 'satisfied' ? 'satisfied' : status === 'closed' ? 'closed' : 'open'
    // `since` is the last lifecycle event's `at` (D11), which is the landing or the close while it is one.
    const outcomeAt = outcome === 'open' ? null : t.since
    // The landing run is the last claim (`claims` already leaves continuations out); `TicketLanded` does not name it.
    const landing = outcome === 'landed' ? (t.claims.at(-1) ?? null) : null
    const facts = landing === null ? null : (s.byRun[landing.runId] ?? null)
    const landingRounds =
      landing === null ? null : s.rounds.filter((k) => k.slice(0, k.lastIndexOf(':')) === landing.runId).length
    yield* ctx.query(
      `insert into ticket_report
       (ticket, project, kind, outcome, outcome_at, passes, fix_rounds, machine_ms,
        intervals_empty, intervals_open, unknown_claims, pass_times, reviews, waits, cost,
        paid, rounds, open_intervals, ticket_state, by_run, landing_run, landing_attempt, landing_fix_rounds,
        diff_files, diff_insertions, diff_deletions, summary, summary_clipped, raised, problems)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb,
             $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
             $20::jsonb, $21, $22, $23, $24, $25, $26, $27, $28::jsonb, $29::jsonb, $30::jsonb)
     on conflict (ticket) do update set
       project = excluded.project, kind = excluded.kind, outcome = excluded.outcome,
       outcome_at = excluded.outcome_at, passes = excluded.passes, fix_rounds = excluded.fix_rounds,
       machine_ms = excluded.machine_ms, intervals_empty = excluded.intervals_empty,
       intervals_open = excluded.intervals_open, unknown_claims = excluded.unknown_claims,
       pass_times = excluded.pass_times, reviews = excluded.reviews, waits = excluded.waits,
       cost = excluded.cost, paid = excluded.paid, rounds = excluded.rounds,
       open_intervals = excluded.open_intervals, ticket_state = excluded.ticket_state,
       by_run = excluded.by_run, landing_run = excluded.landing_run, landing_attempt = excluded.landing_attempt,
       landing_fix_rounds = excluded.landing_fix_rounds, diff_files = excluded.diff_files,
       diff_insertions = excluded.diff_insertions, diff_deletions = excluded.diff_deletions,
       summary = excluded.summary, summary_clipped = excluded.summary_clipped,
       raised = excluded.raised, problems = excluded.problems`,
      [
        s.ticket,
        project,
        t.kind,
        outcome,
        outcomeAt,
        t.claims.length,
        s.rounds.length,
        s.machineMs,
        s.intervalsEmpty,
        s.open.length,
        t.claims.filter((c) => !s.paid.includes(c.runId)).length,
        JSON.stringify(t.claims.map((c) => c.at.toISOString())),
        JSON.stringify(s.reviews),
        JSON.stringify(t.waits.map(reportWaitOf)),
        JSON.stringify(s.cost),
        JSON.stringify(s.paid),
        JSON.stringify(s.rounds),
        JSON.stringify(s.open),
        encodeTicket(t),
        JSON.stringify(s.byRun),
        landing?.runId ?? null,
        landing === null ? null : t.claims.length,
        landingRounds,
        facts?.diff?.files ?? null,
        facts?.diff?.insertions ?? null,
        facts?.diff?.deletions ?? null,
        facts?.summary ?? null,
        facts?.clipped == null ? null : JSON.stringify(facts.clipped),
        JSON.stringify(s.raised),
        JSON.stringify(problemsOf(s.raised, t.waits, t.claims)),
      ],
    )
  })
}

function link(ctx: ProjectionContextPort, streamId: string, ticket: string): Effect.Effect<void> {
  return Effect.gen(function* () {
    yield* ctx.query(
      `insert into ticket_report_stream (stream_id, ticket) values ($1, $2)
     on conflict (stream_id) do nothing`,
      [streamId, ticket],
    )
  })
}

function ticketOf(ctx: ProjectionContextPort, streamId: string): Effect.Effect<string | null> {
  return Effect.gen(function* () {
    if (isTicketStream(streamId)) return streamId
    const [row] = yield* ctx.query<{ ticket: string }>('select ticket from ticket_report_stream where stream_id = $1', [
      streamId,
    ])
    return row ? row.ticket : null
  })
}

/** The board's split of `Action` into the work and answering a refusal (`apps/board/src/lib/spend.ts`'s `purposeOf`). */
const purposeOf = (spentFor: PayloadOf<'RunSpent'>['for']): string =>
  spentFor._tag !== 'Action' && spentFor._tag !== 'Acceptance'
    ? spentFor._tag
    : spentFor.round > 0
      ? 'Answering'
      : 'Work'

const emptyCost = (): PurposeCost => ({
  reportedCents: 0,
  reportedRuns: 0,
  estimatedUsd: 0,
  estimatedRuns: 0,
  unknown: 0,
})

/** Ends every open interval: a sign of life makes it count, none makes it empty. */
function endIntervals(s: State): void {
  for (const interval of s.open) {
    if (interval.lifeAt === null) s.intervalsEmpty += 1
    else s.machineMs += Math.max(0, Date.parse(interval.lifeAt) - Date.parse(interval.openedAt))
  }
  s.open = []
}

/** A sign of life on `runId` (or on the ticket, where `runId` is null) after the interval opened. */
function signOfLife(s: State, event: Envelope, runId: string | null): boolean {
  let touched = false
  for (const interval of s.open) {
    if (runId !== null && interval.runId !== runId) continue
    if (event.seq <= BigInt(interval.openedSeq)) continue
    interval.lifeSeq = event.seq.toString()
    interval.lifeAt = event.at.toISOString()
    touched = true
  }
  return touched
}

const blockingOf = (outcome: PayloadOf<'StepEnded'>['outcome']): number => {
  let n = 0
  for (const action of outcome.actions) {
    if (action.yields !== 'verdict' || action.result._tag !== 'Completed') continue
    for (const f of action.result.assessment.findings) if (f.severity === 'blocker' || f.severity === 'major') n += 1
  }
  return n
}

export const ticketReportProjectionWith = (ports: TicketReportPorts): Projection => ({
  name: TICKET_REPORT_TABLE,

  create(ctx) {
    return Effect.gen(function* () {
      yield* ctx.query(`
      create table if not exists ticket_report (
        ticket          text primary key,
        project         text,
        kind            text,
        outcome         text not null,
        outcome_at      timestamptz,
        passes          integer not null,
        fix_rounds      integer not null,
        machine_ms      bigint not null,
        intervals_empty integer not null,
        intervals_open  integer not null,
        unknown_claims  integer not null,
        pass_times      jsonb not null,
        reviews         jsonb not null,
        waits           jsonb not null,
        cost            jsonb not null,
        paid            jsonb not null,
        rounds          jsonb not null,
        open_intervals  jsonb not null,
        ticket_state    jsonb not null,
        by_run          jsonb not null,
        landing_run        text,
        landing_attempt    integer,
        landing_fix_rounds integer,
        diff_files         integer,
        diff_insertions    integer,
        diff_deletions     integer,
        summary            text,
        summary_clipped    jsonb,
        raised             jsonb not null,
        problems           jsonb not null
      )`)
      yield* ctx.query('create index if not exists ticket_report_project_idx on ticket_report (project)')
      yield* ctx.query(
        'create index if not exists ticket_report_landed_idx on ticket_report (outcome, outcome_at desc, ticket)',
      )
      // Which ticket a pass or chat stream is about — this projection's own, never `spend_stream`.
      yield* ctx.query(`
      create table if not exists ticket_report_stream (
        stream_id text primary key,
        ticket    text not null
      )`)
    }).pipe(Effect.withSpan('projector.ticket_report.create'))
  },

  reset(ctx) {
    return Effect.gen(function* () {
      yield* ctx.query('drop table if exists ticket_report')
      yield* ctx.query('drop table if exists ticket_report_stream')
    }).pipe(Effect.withSpan('projector.ticket_report.reset'))
  },

  backfill(ctx, log, beforeSeq, after, limit) {
    return backfillStateRows(
      [{ table: TICKET_REPORT_TABLE, key: 'ticket', column: 'ticket_state', shape: 'ticket' }],
      TICKET_REPORT_TABLE,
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
        // Which ticket's row this event touches, and what it does to it.
        let ticket: string | null = null
        let change: ((s: State, after: TicketState | null) => void) | null = null

        switch (event.type) {
          case 'RunStarted': {
            const d = event.data as PayloadOf<'RunStarted'>
            yield* link(ctx, event.streamId, d.ticketId)
            break
          }

          case 'DiscussionRequested': {
            const d = event.data as PayloadOf<'DiscussionRequested'>
            yield* link(ctx, chatStream(d.chatId), d.ticketId)
            break
          }

          case 'TicketClaimed':
          case 'TicketContinued': {
            const d = event.data as PayloadOf<'TicketClaimed'>
            // The stream belongs to this ticket whatever the reduce makes of the claim.
            yield* link(ctx, d.runId, event.streamId)
            change = (s, after) => {
              // An interval opens only where the reduce holds this run: a claim `closed` absorbed, and a
              // continuation of a run nobody claimed, open none (D6).
              if (after?.lifecycle.status !== 'claimed' || after.lifecycle.runId !== d.runId) return
              s.open.push({
                openedSeq: event.seq.toString(),
                runId: d.runId,
                openedAt: event.at.toISOString(),
                lifeSeq: null,
                lifeAt: null,
              })
            }
            break
          }

          case 'TicketLanded':
          case 'TicketSatisfied':
            change = endIntervals
            break

          case 'WaitStarted':
          case 'TicketReleased':
          case 'TicketClosed':
            change = endIntervals
            break

          case 'StepEnded': {
            const d = event.data as PayloadOf<'StepEnded'>
            ticket = (yield* ticketOf(ctx, d.runId)) ?? (yield* ticketOf(ctx, event.streamId))
            if (d.outcome.step !== 'review') break
            change = (s) => {
              // The last review wins, a null too: an earlier summary describes a diff that is gone.
              const r = reviewSummaryOf(d.outcome)
              const facts = (s.byRun[d.runId] ??= { diff: null, summary: null, clipped: null })
              facts.summary = r?.summary ?? null
              facts.clipped = r?.clipped ?? null
              s.reviews.push({
                seq: event.seq.toString(),
                at: event.at.toISOString(),
                round: d.outcome.round,
                blocking: blockingOf(d.outcome),
                cleared: d.outcome.actions.every(cleared),
              })
            }
            break
          }

          case 'RunProducedDiff': {
            const d = event.data as PayloadOf<'RunProducedDiff'>
            ticket = yield* ticketOf(ctx, event.streamId)
            change = (s) => {
              const facts = (s.byRun[event.streamId] ??= { diff: null, summary: null, clipped: null })
              facts.diff = { files: d.files, insertions: d.insertions, deletions: d.deletions }
            }
            break
          }

          case 'IntegrationAttempted':
          case 'IntegrationRefused':
          case 'IntegrationSucceeded': {
            const d = event.data as PayloadOf<'IntegrationAttempted'>
            ticket = isTicketStream(d.ticketId) ? d.ticketId : isTicketStream(event.streamId) ? event.streamId : null
            change = (s) => {
              signOfLife(s, event, null)
            }
            break
          }

          case 'ProposalRouted':
          case 'PassRouted': {
            const d = event.data as PayloadOf<'ProposalRouted'>
            ticket = yield* ticketOf(ctx, event.streamId)
            change = (s) => {
              const seq = event.seq.toString()
              if (s.raised.some((r) => r.seq === seq)) return
              s.raised.push({
                _tag: 'Route',
                seq,
                at: event.at.toISOString(),
                runId: d.runId,
                proposal: d.offer.proposal._tag,
                candidate: d.decision._tag === 'Selected' ? d.decision.candidate : null,
                decision: d.decision._tag,
              })
            }
            break
          }

          case 'WaitResolved': {
            const d = event.data as PayloadOf<'WaitResolved'>
            change = (s) => {
              const seq = event.seq.toString()
              if (s.raised.some((r) => r.seq === seq)) return
              s.raised.push({
                _tag: 'Answer',
                seq,
                at: event.at.toISOString(),
                waitId: d.waitId,
                by: d.by,
                resolution: d.resolution._tag,
              })
            }
            break
          }

          case 'StepRedone':
          case 'StepRerunInPlace': {
            const d = event.data as PayloadOf<'StepRedone'>
            ticket = yield* ticketOf(ctx, event.streamId)
            change = (s) => {
              const seq = event.seq.toString()
              if (s.raised.some((r) => r.seq === seq)) return
              s.raised.push({ _tag: 'Redo', seq, at: event.at.toISOString(), runId: d.runId, step: d.step })
            }
            break
          }

          case 'RunSpent': {
            const d = event.data as PayloadOf<'RunSpent'>
            ticket = yield* ticketOf(ctx, event.streamId)
            const onPass = isAttemptStream(event.streamId)
            let estimate: { usd: number } | null = null
            if (d.costUsd === null) {
              snapshot ??= ports.snapshot()
              estimate = estimateRow({ at: event.at, usage: d.usage }, snapshot)
            }
            change = (s) => {
              const purpose = purposeOf(d.for)
              const bill = (s.cost[purpose] ??= emptyCost())
              if (d.costUsd !== null) {
                bill.reportedCents += Math.round(d.costUsd * 100)
                bill.reportedRuns += 1
              } else if (estimate !== null) {
                bill.estimatedUsd += estimate.usd
                bill.estimatedRuns += 1
              } else bill.unknown += 1

              if (d.for._tag !== 'Action' && d.for._tag !== 'Acceptance') return
              if (onPass && !s.paid.includes(event.streamId)) s.paid.push(event.streamId)
              if (d.for.round >= 1) {
                const key = `${event.streamId}:${d.for.round}`
                if (!s.rounds.includes(key)) s.rounds.push(key)
              }
            }
            break
          }

          default:
            break
        }

        // Every event on a ticket stream goes through the ticket reduce, the ones the switch names or not,
        // so the state is current when the next lifecycle event arrives.
        const onTicketStream = isTicketStream(event.streamId)
        if (onTicketStream) ticket = event.streamId

        // Anything else on a pass stream is a sign of life for the interval that opened it.
        if (change === null && !onTicketStream && isAttemptStream(event.streamId)) {
          ticket = yield* ticketOf(ctx, event.streamId)
          if (ticket !== null) {
            const { s, stored } = yield* load(ctx, ticket)
            let reReduced = false
            if (stored !== undefined) {
              const before = yield* ticketBefore(stored, ticket, event.seq, TICKET_REPORT_TABLE, log)
              s.ticketState = before.state
              reReduced = before.reReduced
            }
            // A row re-reduced is written back whether or not this event was a sign of life.
            if (signOfLife(s, event, event.streamId) || reReduced) {
              yield* save(ctx, s)
            }
          }
          continue
        }
        if (ticket === null) continue
        if (change === null && !onTicketStream) continue

        const { s, stored } = yield* load(ctx, ticket)
        let after: TicketState | null = null
        if (onTicketStream) {
          after = s.ticketState = (yield* reduceStoredTicket(stored, event, TICKET_REPORT_TABLE, log)).after
        } else if (stored !== undefined) {
          s.ticketState = (yield* ticketBefore(stored, ticket, event.seq, TICKET_REPORT_TABLE, log)).state
        }
        change?.(s, after)
        // A pass-stream event is also a sign of life, whatever else it did.
        if (isAttemptStream(event.streamId)) signOfLife(s, event, event.streamId)
        yield* save(ctx, s)
      }
    }).pipe(Effect.withSpan('projector.ticket_report.reduce'))
  },
})

export const ticketReportProjection: Projection = ticketReportProjectionWith({ snapshot: () => readRateSnapshot() })
