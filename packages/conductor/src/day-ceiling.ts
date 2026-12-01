/**
 * The daily dollar ceiling (0122 §5, #637): one module, so the conductor, the
 * CLI and the board say the same sentence about the same day.
 *
 * **Unknown cost is not free** (#198). A `spend` row whose `costUsd` is null —
 * every Codex run, and a Claude Code run that was killed — carries the estimate
 * the `spend` reduce stored when it priced the run's usage at its own day's rate
 * (#645, #679, 0122 §5) and is counted as an *estimate*;
 * one nothing could price is *unknown*, and the ceiling cannot see it. A
 * reported figure is never repriced, and the estimate is never printed as part
 * of the reported one. The sentence says how much is estimated and how many are
 * unknown on every surface; a ceiling that left them out would read as a
 * guarantee it is not (#332). A process that died before it appended `RunSpent`
 * leaves no row at all, and is not counted either.
 */
import type { Usage } from '@lingtai/domain'
import { unpricedReason, type RateRow } from '@lingtai/domain/rate-card'
import { addUsage, narrowTokens } from '@lingtai/domain/spend'

export interface DayRow {
  at: Date
  costUsd: number | null
  estimatedUsd: number | null
  estimateFetched: boolean | null
  usage: Usage
}

export interface DaySpend {
  reportedCents: number
  reportedRuns: number
  /** Cents the rate card priced, rounded once over the day's sum. Never part of `reportedCents`. */
  estimatedCents: number
  estimatedRuns: number
  /** Of the estimated runs, those priced at least partly from the fetched snapshot (#658). */
  fetchedRuns: number
  unknown: number
  /** Why each unknown run is, most runs first then by reason; the entries add up to `unknown`. */
  unknownWhy: { reason: string; runs: number }[]
  /** The unknown runs' usage summed; `[]` when none reported any. Counts toward no ceiling. */
  unknownUsage: Usage
}

/** Local midnight at the start of `now`'s day, correct across DST and in any `TZ`. */
export const startOfLocalDay = (now: Date): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate())

/** The next local midnight after `now`. */
export const nextLocalMidnight = (now: Date): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)

/** Today's rows only; each reported row rounded to cents once; estimates are summed first and rounded once. */
export function daySpend(rows: readonly DayRow[], now: Date, snapshot: readonly RateRow[] = []): DaySpend {
  const since = startOfLocalDay(now).getTime()
  const day: DaySpend = {
    reportedCents: 0,
    reportedRuns: 0,
    estimatedCents: 0,
    estimatedRuns: 0,
    fetchedRuns: 0,
    unknown: 0,
    unknownWhy: [],
    unknownUsage: [],
  }
  const why = new Map<string, number>()
  let estimatedUsd = 0
  for (const row of rows) {
    if (row.at.getTime() < since) continue
    if (row.costUsd !== null) {
      day.reportedCents += Math.round(row.costUsd * 100)
      day.reportedRuns += 1
      continue
    }
    if (row.estimatedUsd === null) {
      day.unknown += 1
      day.unknownUsage = addUsage(day.unknownUsage, row.usage)
      const reason = unpricedReason(row, snapshot)
      why.set(reason, (why.get(reason) ?? 0) + 1)
      continue
    }
    estimatedUsd += row.estimatedUsd
    day.estimatedRuns += 1
    if (row.estimateFetched) day.fetchedRuns += 1
  }
  // Summed in dollars and rounded once: a run's estimate is often a fraction of a cent, and rounding each would drop spend the board shows.
  day.estimatedCents = Math.round(estimatedUsd * 100)
  day.unknownWhy = [...why]
    .map(([reason, runs]) => ({ reason, runs }))
    .sort((a, b) => b.runs - a.runs || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0))
  return day
}

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** The reported figure, or the words for there being none while something else stands in its place. */
export const dayFigure = (day: DaySpend): string =>
  day.reportedRuns === 0 && (day.unknown > 0 || day.estimatedRuns > 0) ? 'no reported cost' : dollars(day.reportedCents)

/**
 * The one sentence. Never `$0.00` over unknown rows; always the estimate and the
 * unknown count, ceiling or not — "+ 0 unknown" is a claim and leaving it out is
 * not. Reported and estimated stay two figures, never one sum.
 */
export function daySpendText(
  day: DaySpend,
  ceilingUsd: number | undefined,
  options: { fetchedNote?: boolean } = {},
): string {
  const figure = dayFigure(day)
  const unknown = ` + ~${dollars(day.estimatedCents)} est.${options.fetchedNote ? fetchedNote(day) : ''} + ${unpricedWords(day)}${unknownWhyText(day)}`
  if (ceilingUsd === undefined) return `today ${figure}${unknown} — no daily ceiling (limits.day_usd)`
  return `today ${figure}${unknown} of a ${dollars(Math.round(ceilingUsd * 100))} ceiling — reported and estimated count, unpriced costs are not`
}

/** `588k in · 6.2k out unpriced`, or `N unpriced` when the unpriced runs reported no tokens. */
export const unpricedWords = (day: Pick<DaySpend, 'unknown' | 'unknownUsage'>): string => {
  const tokens = day.unknown === 0 ? undefined : narrowTokens(day.unknownUsage)
  return tokens === undefined ? `${day.unknown} unpriced` : `${tokens} unpriced`
}

const WHY_SHOWN = 3

/** ` (a ×n, b ×m, c ×k, +N more)` after the count: three entries at most, N counting entries and not runs. Empty when nothing is unknown. */
function unknownWhyText(day: DaySpend): string {
  if (day.unknown === 0 || day.unknownWhy.length === 0) return ''
  const shown = day.unknownWhy.slice(0, WHY_SHOWN).map((w) => `${w.reason} ×${w.runs}`)
  const more = day.unknownWhy.length - WHY_SHOWN
  if (more > 0) shown.push(`+${more} more`)
  return ` (${shown.join(', ')})`
}

/** Said only where an estimate is shown that part of it is not from the shipped card; empty otherwise. */
export const fetchedNote = (day: { fetchedRuns: number }): string =>
  day.fetchedRuns > 0 ? ` (${day.fetchedRuns} at fetched LiteLLM prices)` : ''

/** Reached when reported plus estimated cents are at the figure. Unknown rows count toward nothing. */
export const ceilingReached = (day: DaySpend, ceilingUsd: number): boolean =>
  day.reportedCents + day.estimatedCents >= Math.round(ceilingUsd * 100)
