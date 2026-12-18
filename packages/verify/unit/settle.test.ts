import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type Settling, settle } from '../src/playwright.ts'

/** A page with no browser: time does not pass, and every read is logged. */
function fake(opts: { snap: (n: number) => string; busy: (n: number) => number | Error }) {
  const log: string[] = []
  let snaps = 0
  let busies = 0
  const page: Settling = {
    waitForTimeout: () => Promise.resolve(),
    ariaSnapshot: () => {
      log.push('snapshot')
      return Promise.resolve(opts.snap(snaps++))
    },
    busy: () => {
      const b = opts.busy(busies++)
      log.push(`busy ${b instanceof Error ? 'threw' : b}`)
      return b instanceof Error ? Promise.reject(b) : Promise.resolve(b)
    },
  }
  return { page, log, counts: () => ({ snaps, busies }) }
}

const run = (page: Settling) => Effect.runPromise(settle(page).pipe(Effect.result))

describe('settle', () => {
  it('returns after two equal snapshots and one busy count when nothing is busy', async () => {
    const f = fake({ snap: () => 'same', busy: () => 0 })
    expect((await run(f.page))._tag).toBe('Success')
    expect(f.counts()).toEqual({ snaps: 2, busies: 1 })
  })

  it('waits while an element is aria-busy, and returns only after the last busy read was 0', async () => {
    const f = fake({ snap: () => 'same', busy: (n) => (n < 3 ? 2 : 0) })
    expect((await run(f.page))._tag).toBe('Success')
    expect(f.counts().busies).toBe(4)
    expect(f.log.at(-1)).toBe('busy 0')
  })

  it('fails at the bound, after 40 tries, when still busy', async () => {
    const f = fake({ snap: () => 'same', busy: () => 2 })
    const r = await run(f.page)
    expect(r._tag).toBe('Failure')
    if (r._tag === 'Failure') {
      expect(r.failure.message).toMatch(/^the page never settled/)
      expect(r.failure.message).toContain('2 elements still aria-busy')
      expect(r.failure.unsettled).toBe(true)
    }
    expect(f.counts().snaps).toBe(40)
  })

  it('fails at the bound when its content never stops changing', async () => {
    const f = fake({ snap: (n) => `tick ${n}`, busy: () => 0 })
    const r = await run(f.page)
    expect(r._tag).toBe('Failure')
    if (r._tag === 'Failure') expect(r.failure.message).toMatch(/^the page never settled.*kept changing/)
    expect(f.counts()).toEqual({ snaps: 40, busies: 0 })
  })

  it('does not take a busy count that throws as not busy', async () => {
    const f = fake({ snap: () => 'same', busy: (n) => (n === 0 ? new Error('detached') : 0) })
    expect((await run(f.page))._tag).toBe('Success')
    expect(f.counts().busies).toBe(2)
  })
})
