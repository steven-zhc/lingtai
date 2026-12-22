/**
 * `finding_backlog` — the minors a passing gate found, and what a person did
 * about each one ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md)
 * §5, `#137`).
 *
 * A `minor` does not refuse, and that is right. Before this it went from a
 * passing gate's accepted assessment's `findings` into nothing at all: the
 * gate passed, so nobody opened it. This is the destination 0038 gives it —
 * **a backlog a person triages in batches, where accepting one opens an
 * issue.**
 *
 * **It is a reducer and nothing else.** No command writes here. An entry exists
 * because a passing gate's assessment carried a minor — read off `StepEnded`
 * through `findingsRaisedOf` (`@lingtai/domain`, #481) — it is closed because
 * a `FindingAccepted` or `FindingDeclined` says so, and an accepted one names
 * its issue once `FindingProposed` does. Dropping the table and
 * replaying the log produces the same rows, which is what
 * `lingtai projection rebuild finding_backlog` does.
 *
 * ## One entry per finding, not per sighting
 *
 * Keyed by `findingKey`, which leaves out the run, the sha and the line. The
 * next attempt's review will likely say the same thing again; it lands on the
 * row that is already there, and `on conflict do nothing` keeps the first
 * sighting — the run and gate an accepted issue cites as its origin. A declined
 * entry therefore stays declined, which is the whole of *does not ask again*.
 *
 * Only a passing gate's assessment, through `findingsRaisedOf` — and, since #1763, a `FindingsVoided`: the findings a
 * person ruled do not stand, of any severity. A refusing one's findings have somewhere to go already — a fix round, and
 * then a person (0038 §1–§4) — and a minor on a failing gate is in the prompt the fixing agent is handed; what a person
 * voids leaves that road and comes here instead (0108 §9).
 */
import type { Finding, FindingState, PayloadOf } from '@lingtai/domain'
import {
  reduceFindingEvent,
  findingKey,
  findingsRaisedOf,
  isBacklogStream,
  isTicketStream,
  parsePrStream,
  parseTicketStream,
} from '@lingtai/domain'
import { Effect } from 'effect'

import { withStoreEffect } from './choose.ts'
import type { Projection } from './store.ts'

export const BACKLOG_TABLE = 'finding_backlog'

interface DecisionRow {
  status: string
  decided_seq: string | number | bigint | null
  proposed_ref: string | null
  proposed_url: string | null
}

/**
 * The row as the reducer's state. Only what a rule of `reduceFindingEvent` reads is
 * real — the status, and whether an issue is recorded; the rest is a
 * placeholder, because the update takes its values from the event and never
 * from this (and the row keeps no labels or proposal seq).
 */
function findingOfRow(row: DecisionRow, id: { project: string; key: string }): FindingState {
  switch (row.status) {
    case 'open':
      return { status: 'open' }
    case 'declined':
      return { status: 'declined', by: '', at: new Date(0), seq: 0n, reason: '' }
    case 'accepted':
      return {
        status: 'accepted',
        by: '',
        at: new Date(0),
        seq: 0n,
        kind: '',
        labels: [],
        proposed: row.proposed_ref === null ? null : { externalRef: row.proposed_ref, url: null, seq: 0n },
      }
    default:
      throw new Error(`finding_backlog ${id.project}/${id.key} has status "${row.status}"`)
  }
}

/**
 * `accepted` with no `proposedRef` is a decision whose issue the log has not
 * recorded yet — opening it is still owed, and safe to repeat.
 */
export type BacklogStatus = 'open' | 'accepted' | 'declined'

export interface BacklogEntry {
  key: string
  project: string
  /** The ticket the finding is about — not the one accepting it opens. Null on a PR's. */
  issue: string | null
  taskId: string | null
  /** The PR whose conflict resolution's review raised it (0130 §6). Null on a ticket's. */
  pr: { stream: string; n: number } | null
  /** The first run whose gate raised it. */
  runId: string
  step: string
  action: string
  onSha: string
  file: string
  line: number | null
  severity: Finding['severity']
  claim: string
  failureScenario: string
  raisedSeq: string
  raisedAt: Date
  status: BacklogStatus
  decidedBy: string | null
  decidedAt: Date | null
  /** The kind an accepted entry's issue carries. */
  kind: string | null
  /** What the store called the ticket it opened, on an accepted entry — null until it is recorded. */
  proposedRef: string | null
  proposedUrl: string | null
  /** Why, on a declined entry. */
  reason: string | null
}

/** What an entry is about — one of three, so a reader never prints `#null`. */
export type BacklogSubject =
  | { kind: 'ticket'; issue: string; taskId: string }
  | { kind: 'pr'; stream: string; n: number }
  | { kind: 'unknown' }

export function subjectOf(entry: Pick<BacklogEntry, 'issue' | 'taskId' | 'pr'>): BacklogSubject {
  if (entry.pr) return { kind: 'pr', stream: entry.pr.stream, n: entry.pr.n }
  if (entry.issue !== null && entry.taskId !== null) return { kind: 'ticket', issue: entry.issue, taskId: entry.taskId }
  return { kind: 'unknown' }
}

export const backlogProjection: Projection = {
  name: BACKLOG_TABLE,

  create(ctx) {
    return Effect.gen(function* () {
      yield* ctx.query(`
      create table if not exists finding_backlog (
        project          text not null,
        key              text not null,
        issue            text,
        task_id          text,
        pr_stream        text,
        pr_n             integer,
        run_id           text not null,
        step             text not null,
        action           text not null,
        on_sha           text not null,
        file             text not null,
        line             integer,
        severity         text not null,
        claim            text not null,
        failure_scenario text not null,
        raised_seq       bigint not null,
        raised_at        timestamptz not null,
        status           text not null default 'open',
        decided_by       text,
        decided_at       timestamptz,
        decided_seq      bigint,
        kind             text,
        proposed_ref     text,
        proposed_url     text,
        reason           text,
        primary key (project, key)
      )`)
      yield* ctx.query('create index if not exists finding_backlog_status_idx on finding_backlog (status)')

      // Which ticket a run belongs to. `StepEnded` is on the run's stream and
      // names only the run; `RunStarted` names the work item. Kept here rather
      // than read from `task_view_run`, because another projection's table is
      // at another projection's checkpoint.
      yield* ctx.query(`
      create table if not exists finding_backlog_run (
        run_id  text primary key,
        task_id text not null
      )`)

      // Projects removed by hand (ADR 0128 §9, #1932): a later event of one is dropped.
      yield* ctx.query(`
      create table if not exists finding_backlog_removed (
        project text primary key,
        seq     bigint not null
      )`)
    }).pipe(Effect.withSpan('projector.backlog.create'))
  },

  reset(ctx) {
    return Effect.gen(function* () {
      yield* ctx.query('drop table if exists finding_backlog')
      yield* ctx.query('drop table if exists finding_backlog_run')
      yield* ctx.query('drop table if exists finding_backlog_removed')
    }).pipe(Effect.withSpan('projector.backlog.reset'))
  },

  reduce(events, ctx) {
    return Effect.gen(function* () {
      const removed = new Set(
        (yield* ctx.query<{ project: string }>('select project from finding_backlog_removed')).map((r) => r.project),
      )
      for (const event of events) {
        const seq = event.seq.toString()

        if (event.type === 'ProjectRemoved') {
          // By `project`, or by parsing the ticket id at its last hyphen: never a prefix (`foo` is not `foo-bar`).
          const project = (event.data as PayloadOf<'ProjectRemoved'>).project
          removed.add(project)
          yield* ctx.query('delete from finding_backlog where project = $1', [project])
          const links = yield* ctx.query<{ run_id: string; task_id: string }>(
            'select run_id, task_id from finding_backlog_run',
          )
          for (const l of links)
            if (parseTicketStream(l.task_id)?.project === project)
              yield* ctx.query('delete from finding_backlog_run where run_id = $1', [l.run_id])
          yield* ctx.query(
            'insert into finding_backlog_removed (project, seq) values ($1, $2) on conflict (project) do nothing',
            [project, seq],
          )
          continue
        }
        if (removed.size > 0) {
          const named =
            (isTicketStream(event.streamId) ? parseTicketStream(event.streamId)?.project : undefined) ??
            parsePrStream(event.streamId)?.project ??
            (event.type === 'RunStarted'
              ? parseTicketStream((event.data as PayloadOf<'RunStarted'>).ticketId)?.project
              : undefined)
          if (named !== undefined && removed.has(named)) continue
        }

        if (isBacklogStream(event.streamId)) {
          // Read the row again for every event: an earlier event of this batch
          // has already updated it, and the reducer must see that.
          const d = event.data as { project: string; key: string }
          const [row] = yield* ctx.query<DecisionRow>(
            `select status, decided_seq, proposed_ref, proposed_url from finding_backlog where project = $1 and key = $2`,
            [d.project, d.key],
          )
          // A finding nothing raised has no row to be wrong about.
          if (!row) continue
          const before = findingOfRow(row, d)
          const after = reduceFindingEvent(before, event)
          if (before.status === 'open' && after.status === 'accepted') {
            const a = event.data as PayloadOf<'FindingAccepted'>
            yield* ctx.query(
              `update finding_backlog
             set status = 'accepted', decided_by = $3, decided_at = $4, decided_seq = $5, kind = $6
           where project = $1 and key = $2`,
              [a.project, a.key, a.by, event.at, seq, a.kind],
            )
          } else if (before.status === 'open' && after.status === 'declined') {
            const x = event.data as PayloadOf<'FindingDeclined'>
            yield* ctx.query(
              `update finding_backlog
             set status = 'declined', decided_by = $3, decided_at = $4, decided_seq = $5,
                 reason = $6
           where project = $1 and key = $2`,
              [x.project, x.key, x.by, event.at, seq, x.reason],
            )
          } else if (after !== before) {
            const p = event.data as PayloadOf<'FindingProposed'>
            yield* ctx.query(
              `update finding_backlog set proposed_ref = $3, proposed_url = $4
           where project = $1 and key = $2`,
              [p.project, p.key, p.externalRef, p.url],
            )
          }
          continue
        }

        switch (event.type) {
          case 'RunStarted': {
            const d = event.data as PayloadOf<'RunStarted'>
            yield* ctx.query(
              `insert into finding_backlog_run (run_id, task_id) values ($1, $2)
             on conflict (run_id) do nothing`,
              [event.streamId, d.ticketId],
            )
            break
          }

          /**
           * **A person ruled these findings do not stand** (#1763, 0108 §9): each is filed as this ticket's own, keyed the
           * way a passing gate's minor is, so the same finding voided twice is one entry. The subject is the ticket stream
           * itself, so no `finding_backlog_run` row is needed. `severity` is what the finding carried.
           */
          case 'FindingsVoided': {
            const d = event.data as PayloadOf<'FindingsVoided'>
            const task = parseTicketStream(event.streamId)
            if (task === null) break
            for (const { finding: f } of d.findings) {
              const key = findingKey({
                issue: task.issue,
                step: d.step,
                action: d.action,
                file: f.file,
                claim: f.claim,
              })
              yield* ctx.query(
                `insert into finding_backlog
                   (project, key, issue, task_id, pr_stream, pr_n, run_id, step, action, on_sha, file, line,
                    severity, claim, failure_scenario, raised_seq, raised_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                 on conflict (project, key) do nothing`,
                [
                  task.project,
                  key,
                  task.issue,
                  event.streamId,
                  null,
                  null,
                  d.runId,
                  d.step,
                  d.action,
                  d.onSha ?? '',
                  f.file,
                  f.line,
                  f.severity,
                  f.claim,
                  f.failureScenario,
                  seq,
                  event.at,
                ],
              )
            }
            break
          }

          /**
           * A passing gate's accepted assessment — the one event type 0120's
           * appendix retires here (`StepPassed, StepFailed, … → StepEnded`).
           * `findingsRaisedOf` (`@lingtai/domain`) is where that rule now lives,
           * so #464's switch to the stored read model only has to change that
           * function, leaving this file untouched (the design for #481).
           */
          default: {
            // `findingsRaisedOf` answers an array since #502 (0120 phase 2): a
            // `StepEnded` may carry more than one accepted verdict-yield action.
            for (const raised of findingsRaisedOf(event)) {
              const minors = raised.assessment.findings.filter((f) => f.severity === 'minor')
              if (minors.length === 0) continue
              // A PR's resolution review is on the PR's stream and has no RunStarted
              // (#1313): the stream id is the subject. A `pr-` id that does not parse
              // names nothing and is dropped, as a ticketless finding is.
              const pr = parsePrStream(event.streamId)
              let subject: { project: string; slot: string; issue: string | null; taskId: string | null } | null = null
              if (pr) {
                subject = { project: pr.project, slot: event.streamId, issue: null, taskId: null }
              } else if (!event.streamId.startsWith('pr-')) {
                const [link] = yield* ctx.query<{ task_id: string }>(
                  'select task_id from finding_backlog_run where run_id = $1',
                  [raised.runId],
                )
                const task = link ? parseTicketStream(link.task_id) : null
                // A pass on a run nothing started names no ticket, and an entry that
                // cannot say which ticket it is about cannot open one that cites it.
                if (link && task)
                  subject = { project: task.project, slot: task.issue, issue: task.issue, taskId: link.task_id }
              }
              if (!subject) continue
              for (const f of minors) {
                const key = findingKey({
                  issue: subject.slot,
                  step: raised.step,
                  action: raised.action,
                  file: f.file,
                  claim: f.claim,
                })
                yield* ctx.query(
                  `insert into finding_backlog
                   (project, key, issue, task_id, pr_stream, pr_n, run_id, step, action, on_sha, file, line,
                    severity, claim, failure_scenario, raised_seq, raised_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                 on conflict (project, key) do nothing`,
                  [
                    subject.project,
                    key,
                    subject.issue,
                    subject.taskId,
                    pr ? event.streamId : null,
                    pr ? pr.n : null,
                    raised.runId,
                    raised.step,
                    raised.action,
                    raised.onSha,
                    f.file,
                    f.line,
                    f.severity,
                    f.claim,
                    f.failureScenario,
                    seq,
                    event.at,
                  ],
                )
              }
            }
            break
          }
        }
      }
    }).pipe(Effect.withSpan('projector.backlog.reduce'))
  },
}

export interface ReadBacklogOptions {
  project?: string
  /** Absent reads every status. */
  status?: BacklogStatus
  key?: string
  /** Only entries first raised for these tickets. */
  taskIds?: readonly string[]
  url?: string
}

/**
 * Oldest first within a project: a backlog is worked from the bottom.
 *
 * Out of whichever store this machine wrote down (#179). The query and the
 * mapping are `postgres.ts`'s and `sqlite.ts`'s since #219 and unchanged by the
 * move, including the one thing that is easy to lose: **a database no projector
 * has ever started has no table, and that is an empty backlog rather than a
 * failure.**
 */
export const readBacklogEffect = Effect.fn('projector.readBacklog')(function* (options: ReadBacklogOptions = {}) {
  return yield* withStoreEffect({ url: options.url, max: 1 }, (p) =>
    p.backlog({
      project: options.project,
      status: options.status,
      key: options.key,
      taskIds: options.taskIds,
    }),
  )
})

/** The promise face (0101 §7). */
export function readBacklog(options: ReadBacklogOptions = {}): Promise<BacklogEntry[]> {
  return Effect.runPromise(readBacklogEffect(options))
}
