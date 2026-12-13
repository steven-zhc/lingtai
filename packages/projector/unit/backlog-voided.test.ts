/** The findings a person voided are backlog entries under the ticket, each once (#1763, 0108 §9). */
import { makeStream } from '@lingtai/domain/test/support'
import { describe, expect, it } from 'vitest'

import { backlogProjection } from '../src/backlog.ts'
import { createSqliteProjectionStore, openSqliteProjections } from '../src/sqlite.ts'
import { createFace, reduceFace } from '../src/store-face.ts'

const finding = (claim: string, severity: 'blocker' | 'major' = 'major') => ({
  file: 'src/a.ts',
  line: 3,
  claim,
  failureScenario: 'breaks',
  severity,
})

const voided = (stream: ReturnType<typeof makeStream>, waitId: string) =>
  stream('FindingsVoided', {
    waitId,
    runId: 'run-1',
    by: 'human:steven',
    step: 'review',
    action: 'review',
    onSha: 'c'.repeat(40),
    findings: [
      { finding: finding('a seed with needs cannot take a trial'), why: 'out of scope' },
      { finding: finding('another one', 'blocker'), why: 'out of scope' },
    ],
  })

async function rowsOf(events: ReturnType<ReturnType<typeof makeStream>>[]) {
  const store = createSqliteProjectionStore(openSqliteProjections(':memory:'))
  await store.transact((ctx) => createFace(backlogProjection, ctx))
  await store.transact((ctx) => reduceFace(backlogProjection, events, ctx))
  const rows = await store.backlog({})
  await store.close()
  return rows
}

describe('finding_backlog under a void', () => {
  it('files each voided finding under its ticket with the severity it carried', async () => {
    const ticket = makeStream('ticket-lingtai-1760')
    const rows = await rowsOf([voided(ticket, 'w-1')])
    expect(rows).toHaveLength(2)
    for (const r of rows) {
      expect(r.project).toBe('lingtai')
      expect(r.issue).toBe('1760')
      expect(r.taskId).toBe('ticket-lingtai-1760')
      expect(r.runId).toBe('run-1')
      expect(r.step).toBe('review')
      expect(r.status).toBe('open')
    }
    expect(rows.map((r) => r.severity).sort()).toEqual(['blocker', 'major'])
  })

  it('reduces the same void twice to one row per finding', async () => {
    const ticket = makeStream('ticket-lingtai-1760')
    const rows = await rowsOf([voided(ticket, 'w-1'), voided(ticket, 'w-1')])
    expect(rows).toHaveLength(2)
  })
})
