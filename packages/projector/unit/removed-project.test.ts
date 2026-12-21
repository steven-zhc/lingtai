/**
 * #1932 (ADR 0128 §9): `ProjectRemoved` deletes a project's rows from `task_view` and `finding_backlog` and leaves
 * `spend` and `ticket_report` alone. Every reduce runs on `createSqliteProjectionStore(openSqliteProjections(':memory:'))`.
 *
 * Batches of 1, 3 and all: the batch of all puts the project's earlier events and its `ProjectRemoved` in one
 * `Cache`, which is what catches a missed eviction.
 */
import type { Envelope } from '@lingtai/domain'
import { aClaim } from '@lingtai/domain/test/events'
import { scenarios } from '@lingtai/domain/test/histories'
import { makeStream } from '@lingtai/domain/test/support'
import { describe, expect, it } from 'vitest'

import { backlogProjection } from '../src/backlog.ts'
import { spendProjection } from '../src/spend.ts'
import { createSqliteProjectionStore, openSqliteProjections } from '../src/sqlite.ts'
import { createFace, reduceFace } from '../src/store-face.ts'
import type { Projection, ProjectionRow } from '../src/store.ts'
import { taskViewProjection } from '../src/task-view.ts'
import { ticketReportProjection } from '../src/ticket-report.ts'

const SHA = 'a'.repeat(40)

const runStarted = (stream: ReturnType<typeof makeStream>, ticketId: string): Envelope =>
  stream('RunStarted', {
    ticketId,
    runtime: 'claude-code',
    model: 'm',
    promptVersion: '1',
    baseSha: SHA,
    configHash: 'c0ffee',
    worktree: '/tmp/x',
    invocation: null,
  })

const finding = (claim: string) => ({
  file: 'src/a.ts',
  line: 3,
  claim,
  failureScenario: 'breaks',
  severity: 'major' as const,
})

const voided = (stream: ReturnType<typeof makeStream>) =>
  stream('FindingsVoided', {
    waitId: 'w-1',
    runId: 'run-1',
    by: 'human:steven',
    step: 'review',
    action: 'review',
    onSha: 'c'.repeat(40),
    findings: [{ finding: finding('a claim'), why: 'out of scope' }],
  })

/** `ticket-{project}-1` claimed by `pass-{project}-1`, which started, and a void on the ticket. */
function lifeOf(project: string): Envelope[] {
  const ticket = makeStream(`ticket-${project}-1`)
  const run = makeStream(`pass-${project}-1`)
  return [...aClaim(ticket, `pass-${project}-1`), runStarted(run, `ticket-${project}-1`), voided(ticket)]
}

const removal = (project: string): Envelope =>
  makeStream(`prj-${project}`)('ProjectRemoved', { project, by: 'human:steven', archive: `removed/${project}` })

/** What comes after the removal: a new ticket, a new run on it, a void on it. */
function lateOf(project: string): Envelope[] {
  const ticket = makeStream(`ticket-${project}-2`)
  const run = makeStream(`pass-${project}-2`)
  return [...aClaim(ticket, `pass-${project}-2`), runStarted(run, `ticket-${project}-2`), voided(ticket)]
}

type Tables = Record<string, ProjectionRow[]>

async function reduce(projection: Projection, events: readonly Envelope[], batch = events.length): Promise<Tables> {
  const db = openSqliteProjections(':memory:')
  try {
    const store = createSqliteProjectionStore(db)
    await store.transact((ctx) => createFace(projection, ctx))
    for (let i = 0; i < events.length; i += Math.max(batch, 1)) {
      await store.transact((ctx) => reduceFace(projection, events.slice(i, i + batch), ctx))
    }
    return await store.transact(async (ctx) => {
      const names = await ctx.query<{ name: string }>(
        `select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`,
      )
      const out: Tables = {}
      for (const { name } of names) out[name] = await ctx.query(`select * from "${name}"`)
      return out
    })
  } finally {
    db.close()
  }
}

/** The tables a projection owns, minus the shared bookkeeping, which names a checkpoint and not a project. */
const OWN: Record<string, string[]> = {
  task_view: ['task_view', 'task_view_run', 'task_view_ticket', 'task_view_removed_run'],
  finding_backlog: ['finding_backlog', 'finding_backlog_run'],
}
const rowsOf = (t: Tables, names: string[]): Tables => Object.fromEntries(names.map((n) => [n, t[n] ?? []]))

for (const [projection, name] of [
  [taskViewProjection, 'task_view'],
  [backlogProjection, 'finding_backlog'],
] as const) {
  describe(`${name} reduces ProjectRemoved`, () => {
    const foo = lifeOf('foo')
    const fooBar = lifeOf('foo-bar')
    const log = [...foo, ...fooBar, removal('foo')]

    it('leaves none of the project rows, and foo-bar exactly as it would be without foo', async () => {
      const after = await reduce(projection, log)
      const without = await reduce(projection, fooBar)
      // The removed set is the one thing foo leaves behind, so it is not compared.
      const rows = OWN[name]!.filter((n) => !n.endsWith('_removed_run'))
      expect(rowsOf(after, rows)).toEqual(rowsOf(without, rows))
      // foo-bar really has rows, or the comparison above proves nothing.
      expect(after[name]!.length).toBeGreaterThan(0)
      expect(after[`${name}_removed`]!.map((r) => r.project)).toEqual(['foo'])
    })

    it('rebuilds to the same tables whatever the batch', async () => {
      const all = await reduce(projection, log)
      expect(await reduce(projection, log, 1)).toEqual(all)
      expect(await reduce(projection, log, 3)).toEqual(all)
    })

    it('drops an event of the project reduced after its removal', async () => {
      const withLate = [...log, ...lateOf('foo')]
      const own = [...OWN[name]!, `${name}_removed`]
      const all = rowsOf(await reduce(projection, log), own)
      // The checkpoint moves past a dropped event, so only the projection's own tables are compared.
      for (const batch of [1, 3, withLate.length])
        expect(rowsOf(await reduce(projection, withLate, batch), own)).toEqual(all)
    })

    it('drops a late event of a run deleted with the project, in one batch and across batches', async () => {
      const run = makeStream('pass-foo-1')
      const failed = run('RunFailed', { kind: 'timeout', detail: 'late' })
      const withLate = [...log, failed]
      const own = [...OWN[name]!, `${name}_removed`]
      const all = rowsOf(await reduce(projection, log), own)
      for (const batch of [1, withLate.length])
        expect(rowsOf(await reduce(projection, withLate, batch), own)).toEqual(all)
    })

    it('reducing the removal twice changes nothing', async () => {
      const once = await reduce(projection, log)
      const twice = await reduce(projection, [...log, removal('foo')])
      expect(rowsOf(twice, OWN[name]!)).toEqual(rowsOf(once, OWN[name]!))
    })
  })
}

describe('spend and ticket_report keep every row', () => {
  const events = Object.values(scenarios)
    .flatMap((s) => [...s.ticket, ...s.runs.flat(), ...(s.integration ?? [])])
    .sort((a, b) => (a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : 0))
  const project = 'lingtai'

  for (const projection of [spendProjection, ticketReportProjection]) {
    it(`${projection.name}: the same rows with the removal as without`, async () => {
      const before = await reduce(projection, events)
      const after = await reduce(projection, [...events, removal(project)])
      expect(after).toEqual(before)
      expect(Object.values(before).some((rows) => rows.length > 0)).toBe(true)
    })
  }
})
