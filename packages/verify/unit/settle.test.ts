import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type Settling, settle } from '../src/playwright.ts'

/** A page with no browser: time does not pass, and every read is logged. */
function fake(opts: { snap: (n: number) => string; busy: (n: number) => readonly string[] | Error }) {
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
      log.push(`busy ${b instanceof Error ? 'threw' : b.length}`)
      return b instanceof Error ? Promise.reject(b) : Promise.resolve(b)
    },
  }
  return { page, log, counts: () => ({ snaps, busies }) }
}

const run = (page: Settling) => Effect.runPromise(settle(page).pipe(Effect.result))

const NONE: readonly string[] = []
const TWO = ['div.skeleton in dialog.palette', 'status']

describe('settle', () => {
  it('returns null after two equal snapshots and one busy read when nothing is busy', async () => {
    const f = fake({ snap: () => 'same', busy: () => NONE })
    const r = await run(f.page)
    expect(r._tag === 'Success' && r.success).toBeNull()
    expect(f.counts()).toEqual({ snaps: 2, busies: 1 })
  })

  it('waits while an element is aria-busy, and returns null only after the last busy read was empty', async () => {
    const f = fake({ snap: () => 'same', busy: (n) => (n < 3 ? TWO : NONE) })
    const r = await run(f.page)
    expect(r._tag === 'Success' && r.success).toBeNull()
    expect(f.counts().busies).toBe(4)
    expect(f.log.at(-1)).toBe('busy 0')
  })

  it('goes on at the bound, after 40 tries, with a note naming what stayed busy', async () => {
    const f = fake({ snap: () => 'same', busy: () => TWO })
    const r = await run(f.page)
    expect(r._tag).toBe('Success')
    if (r._tag === 'Success') {
      expect(r.success).toBe('still aria-busy: 2 elements (div.skeleton in dialog.palette, status)')
    }
    expect(f.counts().snaps).toBe(40)
  })

  it('fails at the bound when its content never stops changing', async () => {
    const f = fake({ snap: (n) => `tick ${n}`, busy: () => NONE })
    const r = await run(f.page)
    expect(r._tag).toBe('Failure')
    if (r._tag === 'Failure') {
      expect(r.failure.message).toMatch(/^the page never settled.*kept changing/)
      expect(r.failure.unsettled).toBe(true)
    }
    expect(f.counts()).toEqual({ snaps: 40, busies: 0 })
  })

  it('does not take a busy read that throws once as not busy, but settles when the next is clear', async () => {
    const f = fake({ snap: () => 'same', busy: (n) => (n === 0 ? new Error('detached') : NONE) })
    const r = await run(f.page)
    expect(r._tag === 'Success' && r.success).toBeNull()
    expect(f.counts().busies).toBe(2)
  })

  it('goes on with a could-not-count note when every busy read throws', async () => {
    const f = fake({ snap: () => 'same', busy: () => new Error('detached') })
    const r = await run(f.page)
    expect(r._tag === 'Success' && r.success).toBe('still aria-busy: its busy elements could not be counted')
  })
})
