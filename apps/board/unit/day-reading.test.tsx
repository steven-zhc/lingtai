/**
 * `dayReading`, the pure half of the board's day reading: the fetched-prices
 * note is never in `text` (#677) nor the footer's figures.
 */
import { prerender } from 'react-dom/static'
import { describe, expect, it, vi } from 'vitest'

import { Live } from '../src/app/live.tsx'
import { dayReading, footerCeiling, nearCeiling, readDayReading } from '../src/lib/day-spend.ts'

vi.mock('../src/lib/actor.ts', () => ({ actor: () => 'human:me' }))
vi.mock('@lingtai/projector', async (orig) => ({
  ...(await orig<typeof import('@lingtai/projector')>()),
  readSpend: async () => {
    throw new Error('no db')
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))

const day = {
  reportedCents: 2224,
  reportedRuns: 3,
  estimatedCents: 1656,
  estimatedRuns: 18,
  fetchedRuns: 18,
  unknown: 0,
  unknownUsage: [],
  unknownWhy: [],
}

describe('dayReading', () => {
  it('leaves the fetched-prices note out of text', () => {
    expect(dayReading(day, 200).text).not.toContain('LiteLLM')
  })

  it('hands the footer structured figures, not a string', () => {
    const r = dayReading(day, 200)
    expect(r.day).toBe(day)
    expect(r.figure).toBe('$22.24')
    expect(r.ceilingUsd).toBe(200)
    expect(dayReading(day, undefined).ceilingUsd).toBeUndefined()
  })
})

describe('nearCeiling', () => {
  const at = (reportedCents: number, estimatedCents: number, unknown = 0) => ({
    ...day,
    reportedCents,
    estimatedCents,
    unknown,
  })

  it('is null below 80 %', () => {
    expect(nearCeiling(at(10000, 5900), 200)).toBeNull()
  })

  it('shows at exactly 80 % and over the ceiling, as two figures', () => {
    expect(nearCeiling(at(12000, 4000), 200)).toBe('today $120.00 + ~$40.00 of $200.00')
    const over = nearCeiling(at(15000, 6200), 200)
    expect(over).toBe('today $150.00 + ~$62.00 of $200.00')
    expect(over).not.toContain('$212.00')
  })

  it('names unknown runs only when there are some', () => {
    expect(nearCeiling(at(17000, 0, 2), 200)).toMatch(/ \+ 2 unpriced$/)
    expect(nearCeiling(at(17000, 0, 0), 200)).not.toContain('unknown')
  })

  it('is null with no ceiling or no reading', () => {
    expect(nearCeiling(at(99999, 0), undefined)).toBeNull()
    expect(nearCeiling(null, 200)).toBeNull()
  })
})

describe('Live', () => {
  // `prerender` and not `renderToStaticMarkup`: the answers are promises read
  // under boundaries, and the static renderer draws their fallbacks instead.
  const html = async (near: string | null) => {
    const { prelude } = await prerender(
      <Live code={Promise.resolve(null)} near={Promise.resolve(near)} runnable={Promise.resolve(null)} projectKey="" />,
    )
    return new Response(prelude).text()
  }

  it('draws the sentence after the dot, in .near, without changing the dot', async () => {
    const withNear = await html('today $150.00 + ~$0.00 of $200.00')
    expect(withNear).toContain('<span class="near">today $150.00 + ~$0.00 of $200.00</span>')
    expect(withNear.indexOf('class="dot')).toBeLessThan(withNear.indexOf('class="near"'))
    expect(withNear.replace(/<span class="near">.*<\/span>/, '')).toBe(await html(null))
  })

  it('says nothing extra without one', async () => {
    expect(await html(null)).not.toContain('near')
  })
})

describe('the footer ceiling (#1007)', () => {
  const at = new Date(2026, 10, 11, 16, 40)
  const facts = (by: string) => ({
    configuredUsd: 200,
    todayUsd: 250,
    raised: { fromUsd: 200, toUsd: 250, by, at },
    reached: null,
  })

  it('says you for the actor of this server and the recorded by otherwise', () => {
    const mine = footerCeiling(facts('human:me'))
    const theirs = footerCeiling(facts('human:alice'))
    expect('raised' in mine && mine.raised?.byShown).toBe('you')
    expect('raised' in mine && mine.raised?.at).toBe('16:40')
    expect('raised' in theirs && theirs.raised?.byShown).toBe('human:alice')
  })

  it('carries the control facts when the spend read fails, and the configured figure when control is unread', async () => {
    const r = await readDayReading(new Date(2026, 10, 11, 17, 0), { unread: 'down' })
    expect(r.day).toBeNull()
    expect(r.ceiling).toEqual({ unread: 'down' })
  })
})

describe('dayReading unpriced (#1605)', () => {
  it('carries the unpriced words as data, null when none is unpriced', () => {
    expect(dayReading(day, 200).unpriced).toBeNull()
    const u = { ...day, unknown: 2, unknownUsage: [{ tokens: { fresh: 588_000, output: 6_200 } }] }
    expect(dayReading(u, 200).unpriced).toBe('588k in · 6.2k out unpriced')
  })
})
