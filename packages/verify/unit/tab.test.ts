import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { awaitOpened, type TabWatch } from '../src/playwright.ts'

/** A context with no browser: `opensAfter` ms from the start a second page is listed and the page event fires. */
function fake(opts: { listed?: boolean; opensAfter?: number; pending?: string | null }) {
  const first = 'first'
  const pages: string[] = opts.listed ? [first, 'earlier'] : [first]
  const waiters: Array<(p: string) => void> = []
  let waits = 0
  if (opts.opensAfter !== undefined)
    setTimeout(() => {
      pages.push('late')
      for (const w of waiters) w('late')
    }, opts.opensAfter)
  const watch: TabWatch<string> = {
    pages: () => pages,
    nextPage: (timeout) => {
      waits++
      return new Promise((resolve, reject) => {
        waiters.push(resolve)
        setTimeout(() => reject(new Error('timeout')), timeout)
      })
    },
    pendingUrl: () => opts.pending ?? null,
  }
  return { first, watch, waits: () => waits }
}

const run = (f: ReturnType<typeof fake>, bound: number) =>
  Effect.runPromise(awaitOpened(f.watch, f.first, bound).pipe(Effect.result))

describe('awaitOpened', () => {
  it('finds a tab whose first load completes after the step starts', async () => {
    const f = fake({ opensAfter: 30 })
    const r = await run(f, 1000)
    expect(r._tag === 'Success' && r.success).toBe('late')
  })

  it('takes a tab already listed without waiting', async () => {
    const f = fake({ listed: true })
    const r = await run(f, 1000)
    expect(r._tag === 'Success' && r.success).toBe('earlier')
    expect(f.waits()).toBe(0)
  })

  it('fails after the bound saying no tab opened when none was seen', async () => {
    const r = await run(fake({}), 40)
    expect(r._tag === 'Failure' && r.failure.message).toBe('no tab was opened by the page within 0.04 s')
  })

  it('fails after the bound naming the url of a tab that opened and never loaded', async () => {
    const r = await run(fake({ pending: 'http://x/report' }), 40)
    expect(r._tag === 'Failure' && r.failure.message).toBe(
      'a tab opened (http://x/report) but its first load did not finish within 0.04 s',
    )
  })
})
