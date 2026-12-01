import { estimateRow, REPRICED_REASON, type RateRow } from '@lingtai/domain/rate-card'
import { machineDayCeiling, machineFileFrom } from '@lingtai/env'
import { describe, expect, it } from 'vitest'

import { ceilingReached, daySpend, daySpendText, unpricedWords, type DayRow } from '../src/day-ceiling.ts'

const now = new Date(2026, 9, 26, 14, 0, 0)
/** A row as the reducer stored it: `estimatedUsd` null is unknown. */
const today = (costUsd: number | null, estimatedUsd: number | null = null, estimateFetched = false): DayRow => ({
  at: new Date(2026, 9, 26, 9, 0, 0),
  costUsd,
  estimatedUsd,
  estimateFetched: estimatedUsd === null ? null : estimateFetched,
  usage: [],
})
const yesterday = (costUsd: number | null): DayRow => ({
  at: new Date(2026, 9, 25, 23, 59, 0),
  costUsd,
  estimatedUsd: null,
  estimateFetched: null,
  usage: [],
})

describe('daySpend', () => {
  it('excludes yesterday, counts null as unknown, and rounds per row', () => {
    const day = daySpend([yesterday(99), today(0.004), today(0.004), today(null)], now)
    expect(day).toEqual({
      reportedCents: 0,
      reportedRuns: 2,
      estimatedCents: 0,
      estimatedRuns: 0,
      fetchedRuns: 0,
      unknown: 1,
      unknownUsage: [],
      unknownWhy: [{ reason: 'no usage reported', runs: 1 }],
    })
  })
})

describe('daySpend estimates', () => {
  it('sums a stored estimate, apart from the reported cents', () => {
    const day = daySpend([today(3.1), today(null, 1)], now)
    expect(day).toMatchObject({ reportedCents: 310, estimatedCents: 100, estimatedRuns: 1, unknown: 0 })
  })

  it('leaves a row the card does not name unknown, adding nothing', () => {
    const day = daySpend([today(null)], now)
    expect(day).toMatchObject({ reportedCents: 0, estimatedCents: 0, unknown: 1 })
  })

  it('never reprices a reported figure', () => {
    const day = daySpend([today(0.5, 1)], now)
    expect(day).toMatchObject({ reportedCents: 50, estimatedCents: 0, estimatedRuns: 0 })
  })

  it('reaches the ceiling by reported plus estimated, and says the estimated part', async () => {
    const day = daySpend([today(3.1), today(null, 1)], now)
    expect(ceilingReached(day, 4.1)).toBe(true)
    expect(ceilingReached(day, 4.11)).toBe(false)
    const text = daySpendText(day, 4.1)
    expect(text).toContain('$3.10 + ~$1.00 est. + 0 unpriced')
  })

  it('counts a fetched estimate and says how many were', () => {
    expect(daySpend([today(null, 2, true), today(null, 1)], now)).toMatchObject({
      estimatedCents: 300,
      estimatedRuns: 2,
      fetchedRuns: 1,
      unknown: 0,
    })
  })
})

describe('daySpendText', () => {
  it('says the fetched-prices note only when asked', () => {
    const day = { ...daySpend([today(null)], now), estimatedCents: 100, estimatedRuns: 2, fetchedRuns: 2 }
    expect(daySpendText(day, 50)).not.toContain('LiteLLM')
    expect(daySpendText(day, 50, { fetchedNote: true })).toContain('~$1.00 est. (2 at fetched LiteLLM prices) + ')
  })

  it('never says $0.00 over unknown rows, and names the unknown count with a ceiling', () => {
    const text = daySpendText(daySpend([today(null)], now), 50)
    expect(text).not.toContain('today $0.00')
    expect(text).toContain('1 unpriced')
    expect(daySpendText(daySpend([today(1)], now), 50)).toContain('+ 0 unpriced')
  })
})

describe('machineDayCeiling', () => {
  const file = (text: string | null) => machineFileFrom('/x/config.yml', text)
  it('reads the file, the environment over it, and none where absent', () => {
    expect(machineDayCeiling({}, file(null))).toBeUndefined()
    expect(machineDayCeiling({}, file('limits:\n  day_usd: 25.5\n'))).toBe(25.5)
    expect(machineDayCeiling({ LINGTAI_LIMITS_DAY_USD: '10' }, file('limits:\n  day_usd: 25\n'))).toBe(10)
  })
  it.each(['0', '-3', 'abc'])('refuses %s by name', (bad) => {
    expect(() => machineDayCeiling({}, file(`limits:\n  day_usd: ${bad}\n`))).toThrow(/limits\.day_usd/)
    expect(() => machineDayCeiling({ LINGTAI_LIMITS_DAY_USD: bad }, file(null))).toThrow(/LINGTAI_LIMITS_DAY_USD/)
  })
})

describe('daySpend sub-cent estimates', () => {
  it('sums a thousand $0.004 estimates to $4.00 and reaches a $1 ceiling', () => {
    const rows = Array.from({ length: 1000 }, () => today(null, 0.004))
    const day = daySpend(rows, now)
    expect(day).toMatchObject({ estimatedCents: 400, estimatedRuns: 1000, unknown: 0 })
    expect(ceilingReached(day, 1)).toBe(true)
  })
})

describe('unknownWhy', () => {
  const at = new Date(2026, 9, 26, 9, 0, 0)
  const used = (model?: string) => [{ ...(model === undefined ? {} : { model }), tokens: { fresh: 10, output: 5 } }]
  const unknownRow = (usage: DayRow['usage']): DayRow => ({
    at,
    costUsd: null,
    estimatedUsd: null,
    estimateFetched: null,
    usage,
  })
  const withUsage = (n: number, usage: DayRow['usage']) => Array.from({ length: n }, () => unknownRow(usage))

  it('names each unpriced model and the no-usage runs, adding up to unknown', () => {
    const rows = [...withUsage(2, used('gpt-x')), unknownRow(used('gpt-y')), unknownRow([])]
    const day = daySpend(rows, now)
    expect(day.unknown).toBe(4)
    expect(day.unknownWhy).toEqual([
      { reason: 'gpt-x', runs: 2 },
      { reason: 'gpt-y', runs: 1 },
      { reason: 'no usage reported', runs: 1 },
    ])
    expect(day.unknownWhy.reduce((n, w) => n + w.runs, 0)).toBe(day.unknown)
  })

  it('counts a row once, under the first model that failed', () => {
    const day = daySpend([unknownRow([...used('gpt-x'), ...used('gpt-y')])], now)
    expect(day.unknownWhy).toEqual([{ reason: 'gpt-x', runs: 1 }])
  })

  it('does not call a row the snapshot prices by its earliest row unknown', () => {
    const snapshot: RateRow[] = [
      { model: 'gpt-z', mode: '', from: '2026-10-27', input: 1, output: 2, cacheRead: null, cacheWrite: null },
    ]
    const row = { at, usage: used('gpt-z') }
    const est = estimateRow(row, snapshot)
    expect(est).not.toBeNull()
    const stored: DayRow = { ...row, costUsd: null, estimatedUsd: est!.usd, estimateFetched: est!.fetched }
    const day = daySpend([stored], now, snapshot)
    expect(day.unknown).toBe(0)
    expect(day.unknownWhy).toEqual([])
  })

  it('names no model for a row a later snapshot prices, since which one the reducer lacked is not known', () => {
    const rate = { mode: '', from: '2026-10-01', input: 1, output: 2, cacheRead: null, cacheWrite: null }
    const snapshot: RateRow[] = [
      { model: 'model-a', ...rate },
      { model: 'model-b', ...rate },
    ]
    const day = daySpend([unknownRow([...used('model-a'), ...used('model-b')])], now, snapshot)
    expect(day.unknownWhy).toEqual([{ reason: REPRICED_REASON, runs: 1 }])
  })

  it('prints the reasons after the count and caps them at three plus +N more', () => {
    const rows = [
      ...withUsage(2, used('gpt-x')),
      unknownRow(used('gpt-y')),
      unknownRow([]),
      unknownRow(used('gpt-w')),
      unknownRow(used('gpt-v')),
    ]
    const text = daySpendText(daySpend(rows, now), undefined)
    expect(text).toContain('+ 50 in · 25 out unpriced (gpt-x ×2, gpt-v ×1, gpt-w ×1, +2 more) —')
    expect(daySpendText(daySpend([unknownRow([])], now), undefined)).toContain('+ 1 unpriced (no usage reported ×1)')
    expect(daySpendText(daySpend([unknownRow(used())], now), undefined)).toContain(
      '+ 10 in · 5 out unpriced (no model recorded ×1)',
    )
    expect(daySpendText(daySpend([], now), undefined)).toContain('+ 0 unpriced —')
  })
})

describe('unpriced tokens (#1605)', () => {
  const unpriced = (usage: DayRow['usage']): DayRow => ({ ...today(null), usage })
  const copilot = unpriced([{ tokens: { fresh: 71_596, cacheRead: 230_912, cacheWrite: 0, output: 3_401 } }])
  const codex = unpriced([
    { model: 'gpt-6-sol', tokens: { fresh: 24_394, cacheRead: 261_888, output: 1_196, reasoning: 1_621 } },
  ])

  it('sums the unpriced rows and prints them before the reasons', () => {
    const day = daySpend([copilot, codex], now)
    expect(unpricedWords(day)).toBe('588k in · 6.2k out unpriced')
    expect(daySpendText(day, undefined)).toContain('+ 588k in · 6.2k out unpriced (')
  })

  it('adds no tokens for a row with usage []', () => {
    const day = daySpend([today(null)], now)
    expect(day.unknownUsage).toEqual([])
    expect(unpricedWords(day)).toBe('1 unpriced')
  })

  it('still says + 0 unpriced when nothing is unpriced', () => {
    const day = daySpend([today(1)], now)
    expect(daySpendText(day, 10)).toContain('+ 0 unpriced')
  })

  it('leaves the ceiling arithmetic alone', () => {
    const withTokens = daySpend([today(3.1), copilot, codex], now)
    const without = daySpend([today(3.1), today(null), today(null)], now)
    for (const c of [1, 3.1, 3.11, 50]) expect(ceilingReached(withTokens, c)).toBe(ceilingReached(without, c))
  })
})
