import type { ToAppend } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { appendOnce } from '../src/append-once.ts'

const receipt = { type: 'RunSpent', actor: 'conductor', data: { costUsd: 0.25 } } as unknown as ToAppend

/** An expected-version log, with a hook on each of its two calls. */
const logWith = (hooks: { append?: (n: number, commit: () => void) => void; read?: (n: number) => void }) => {
  const rows: { type: string; actor: string; data: unknown; version: number }[] = []
  let appends = 0
  let reads = 0
  const commit = (events: readonly ToAppend[]) => {
    for (const e of events) rows.push({ ...(e as object), version: rows.length + 1 } as (typeof rows)[number])
  }
  const store = {
    read: async () => {
      const got = [...rows]
      hooks.read?.(++reads)
      return got as never
    },
    append: async (_stream: string, expected: number, events: readonly ToAppend[]) => {
      const n = ++appends
      let late: (() => void) | undefined
      hooks.append?.(n, () => (late = () => commit(events)))
      if (late !== undefined) throw new Error('acknowledgement lost')
      if (expected !== rows.length) throw new Error('version conflict')
      commit(events)
      return rows.slice(expected) as never
    },
  }
  return { store, rows, commitLate: (events: readonly ToAppend[]) => commit(events) }
}

const run = (log: ReturnType<typeof logWith>, first: WeakMap<object, number>, key: object) =>
  Effect.runPromise(appendOnce(log.store, 'pass-x', first, key, receipt))

describe('a receipt asked of the log again lands once', () => {
  it('finds the commit whose acknowledgement was lost', async () => {
    const log = logWith({
      append: (n) => {
        if (n === 1) log.commitLate([receipt])
      },
    })
    const first = new WeakMap<object, number>()
    const key = {}
    // The first append commits and then throws.
    const real = log.store.append
    log.store.append = async (...args) => {
      const written = await real(...args)
      if (written) throw new Error('acknowledgement lost')
      return written
    }
    await expect(run(log, first, key)).rejects.toThrow()
    log.store.append = real
    await run(log, first, key)
    expect(log.rows.filter((r) => r.type === 'RunSpent')).toHaveLength(1)
  })

  it('does not write a second copy when the first commits after the retry has read', async () => {
    let late: (() => void) | undefined
    const log = logWith({
      // The first append is refused outright, but will commit later.
      append: (n, defer) => {
        if (n === 1) {
          defer()
        }
      },
      // The retry's read returns, and only then does the first commit land.
      read: (n) => {
        if (n === 2) queueMicrotask(() => late?.())
      },
    })
    const first = new WeakMap<object, number>()
    const key = {}
    late = () => log.commitLate([receipt])
    await expect(run(log, first, key)).rejects.toThrow()
    // The retry read the empty log; the late commit then lands; the retry's write must be refused.
    await expect(run(log, first, key)).rejects.toThrow('version conflict')
    // Asked once more, it finds the commit instead of writing again.
    await run(log, first, key)
    expect(log.rows.filter((r) => r.type === 'RunSpent')).toHaveLength(1)
  })
})
