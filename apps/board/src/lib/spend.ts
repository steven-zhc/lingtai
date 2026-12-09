/**
 * What a figure says about money, read off `spend` and nowhere else
 * ([0110](../../../../doc/decisions/0110-tokens-on-the-event-money-at-display.md)
 * §7, §11, §13, `#498`).
 *
 * Three readers — the report, the card and the task page — used to read three
 * different sources for the same bill: `task_view.cost_usd`, which `RunFinished`
 * assigns once per run and a card therefore shows its *last pass's implement*
 * alone, and `repair_costs`, summed with a null read as zero. This file is the
 * one place all three now agree, and the one place a null is still a null.
 *
 * **Purpose, not round.** `RunSpent.for._tag` names *Action*, *Judge*,
 * *Triage* or *Discussion* — four of this file's five columns — and an
 * `Action` splits again by its own `round`: round 0 is the work, a round at 1
 * or above is answering a refusal (0039 §3). That split is this file's job and
 * not `spend.ts`'s (`@lingtai/projector`): a fact one layer down the stack must
 * not also decide its own purpose.
 *
 * **Every row goes to exactly one of three arms, and only one of them is
 * money.** `costUsd !== null` is *reported*, counted in cents once and never
 * recomputed from a float a second time (the rule `billOf` keeps).
 * Otherwise the row carries the reducer's stored *estimate* (`estimatedUsd`, 0110 §5) — shown
 * beside the total and never reduced into it (0110 §7). Anything left over is
 * *unknown*, and **no path through this file prints `$0.00` for a bill that has
 * an unknown run in it.** A total is a floor (0110 §2) and every reader says so.
 */
import { fetchedNote } from '@lingtai/conductor'
import { NO_USAGE_REASON, REPRICED_REASON, unpricedModels, unpricedReason } from '@lingtai/domain/rate-card'
import { addUsage, narrowTokens, tokenLines, wideTokens, type Usage } from '@lingtai/domain/spend'
import { readLag, readSpend, type SpendRow } from '@lingtai/projector'

import type { Granted } from './progress.ts'
import { timed } from './timing.ts'

/** `Action` splits by round into *Work* and *Answering*; the other three `RunSpent.for._tag` values are purposes of their own. */
export type Purpose = 'Work' | 'Answering' | 'Judge' | 'Triage' | 'Discussion' | 'PR'

export const PURPOSES: readonly Purpose[] = ['Work', 'Answering', 'Judge', 'Triage', 'Discussion', 'PR']

/** What one purpose's rows add up to — facts, in three piles, never a price invented here. */
export interface Bill {
  /** Cents, summed from rows rounded to the cent once each (`billOf`'s rule). */
  reportedCents: number
  /** How many rows reported a figure. */
  reportedRuns: number
  /** Dollars the rate card priced from a row's usage. Never summed into `reportedCents`. */
  estimates: number[]
  /** Of those estimates, how many were priced at least partly from the fetched snapshot (#658). */
  fetched?: number
  /** Rows with no reported figure and no estimate. Never shown as `$0.00`. */
  unknown: number
  /** The unpriced rows' usage, summed with `addUsage` — what a bill with no money in it shows instead (0110 §7). */
  usage: Usage
  /** The models the rate card has no price for, across the unpriced runs — which entries `why`'s one reason per run does not name. */
  unlisted: string[]
  /** One reason per unpriced run (`unpricedReason`, or the no-row sentence). */
  why: string[]
}

/** Why a run with no row in `spend` at all is unpriced — it has no tokens to show. */
export const NO_SPEND_REASON = 'no spend recorded for this attempt'

export function emptyBill(): Bill {
  return { reportedCents: 0, reportedRuns: 0, estimates: [], unknown: 0, usage: [], unlisted: [], why: [] }
}

/** Two bills, added — the one arithmetic this file does more than once. */
export function addBill(a: Bill, b: Bill): Bill {
  return {
    reportedCents: a.reportedCents + b.reportedCents,
    reportedRuns: a.reportedRuns + b.reportedRuns,
    estimates: [...a.estimates, ...b.estimates],
    ...((a.fetched ?? 0) + (b.fetched ?? 0) > 0 ? { fetched: (a.fetched ?? 0) + (b.fetched ?? 0) } : {}),
    unknown: a.unknown + b.unknown,
    usage: addUsage(a.usage, b.usage),
    unlisted: [...new Set([...a.unlisted, ...b.unlisted])],
    why: [...a.why, ...b.why],
  }
}

/** One run, or several, with not one row in `spend` — unknown, never free (0110 §7). */
export function unknownBill(count: number): Bill {
  return {
    reportedCents: 0,
    reportedRuns: 0,
    estimates: [],
    unknown: count,
    usage: [],
    unlisted: [],
    why: Array.from({ length: count }, () => NO_SPEND_REASON),
  }
}

/** Every purpose's bill, reduced into one — what a single figure on a card or a row shows. */
export function totalBill(bills: Readonly<Record<Purpose, Bill>>): Bill {
  return PURPOSES.reduce((sum, p) => addBill(sum, bills[p]), emptyBill())
}

/** Five empty bills, one per purpose — `billOf`'s own starting point, and the running total. */
export function emptyBills(): Record<Purpose, Bill> {
  return {
    Work: emptyBill(),
    Answering: emptyBill(),
    Judge: emptyBill(),
    Triage: emptyBill(),
    Discussion: emptyBill(),
    PR: emptyBill(),
  }
}

/** Two purpose-keyed bills, added purpose by purpose. */
export function addBills(
  a: Readonly<Record<Purpose, Bill>>,
  b: Readonly<Record<Purpose, Bill>>,
): Record<Purpose, Bill> {
  const sum = emptyBills()
  for (const p of PURPOSES) sum[p] = addBill(a[p], b[p])
  return sum
}

/**
 * A ticket (or a card) known to have run — `attempts` claims, at least one —
 * but whose attempts did not each contribute an `Action` row is unknown,
 * never free (0110 §7): a ticket like `ticket-lingtai-89` that predates
 * `RunSpent` reduces `billOf` to five empty bills otherwise, and an empty bill
 * reads as nothing spent.
 *
 * **Counted per attempt, by distinct `pass`, never by "does any purpose have
 * anything at all".** That first test was true the moment *one* attempt's
 * `Action` row landed — including a `Judge` row with no `Action` row beside
 * it at all — which hid every attempt that reported nothing: a ticket whose
 * later attempt appended `RunSpent` and whose earlier one did not (every
 * ticket that straddles 2026-10-18, and every attempt killed before it
 * returned) read as fully accounted for, though the earlier attempt's cost
 * was still unknown (`#498`'s review). So this counts the distinct runs
 * (`SpendRow.pass`) that contributed an `Action` row and credits only the
 * remainder — independent of whether Judge, Triage or Discussion have data.
 *
 * Credited to Work, since a ticket's cards and rows carry no per-attempt
 * repair flag to split the credit by — `totalsOf`'s own per-run fallback does
 * that split, where a `AttemptView` is available to read it off.
 */
export function withNoSpendFallback(
  bills: Record<Purpose, Bill>,
  attempts: number,
  rows: readonly SpendRow[],
): Record<Purpose, Bill> {
  if (attempts === 0) return bills
  const accounted = new Set(
    rows.filter((r) => (r.purpose === 'Action' || r.purpose === 'Acceptance') && r.pass !== null).map((r) => r.pass),
  ).size
  const unaccounted = attempts - accounted
  if (unaccounted <= 0) return bills
  return { ...bills, Work: addBill(bills.Work, unknownBill(unaccounted)) }
}

/** `Action` at round 0 is the work; at round 1 or above it is answering a refusal (0039 §3). */
function purposeOf(row: SpendRow): Purpose {
  if (row.purpose === 'Pr') return 'PR'
  // The `TICKET.md` summary call (#1724) is work done for the ticket: no column of its own.
  if (row.purpose === 'TicketFile') return 'Work'
  if (row.purpose !== 'Action' && row.purpose !== 'Acceptance') return row.purpose
  return row.round !== null && row.round > 0 ? 'Answering' : 'Work'
}

/**
 * Every row, sorted into its purpose and then into reported, estimated or
 * unknown — the one reduce every reader in this directory goes through.
 */
export function billOf(rows: readonly SpendRow[]): Record<Purpose, Bill> {
  const bills = emptyBills()
  for (const row of rows) {
    const bill = bills[purposeOf(row)]
    if (row.costUsd !== null) {
      bill.reportedCents += Math.round(row.costUsd * 100)
      bill.reportedRuns += 1
      continue
    }
    if (row.estimatedUsd !== null) {
      bill.estimates.push(row.estimatedUsd)
      if (row.estimateFetched) bill.fetched = (bill.fetched ?? 0) + 1
      continue
    }
    bill.unknown += 1
    bill.usage = addUsage(bill.usage, row.usage)
    // The board reads no rate snapshot (`daySpend`'s default): a model priced since the row was reduced reads as "not on the card" until a rebuild.
    bill.unlisted = [...new Set([...bill.unlisted, ...unpricedModels(row, [])])]
    bill.why.push(unpricedReason(row, []))
  }
  return bills
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** How wide the place a bill is drawn in is — the caller knows, the bill does not. */
export type BillWidth = 'wide' | 'narrow' | 'word'

/**
 * What a bill says, in words — the one table every reader renders through.
 *
 * Parts are reported, then `~$x est.`, then the unpriced part, joined with ` + `.
 * The unpriced part is the tokens those runs reported (0110 §7), by width:
 * `narrow` (the default) is `302k in · 3.4k out`, `wide` is the breakdown and the
 * model, and `word` — a tab — is the word `unpriced`. A run with no tokens to
 * show (no usage, or no row at all) stays the word, beside the tokens as
 * ` + N unpriced`.
 *
 * | reported | estimate | unpriced | text (narrow) |
 * |---|---|---|---|
 * | 0 | no | 0 | `—` |
 * | >0 | no | 0 | `$3.10` |
 * | >0 | no | tokens | `$3.10 + 306k in · 4k out unpriced` |
 * | >0 | no | none | `$3.10 + 2 unpriced` |
 * | 0 | no | tokens | `302k in · 3.4k out` |
 * | 0 | no | none | `unpriced` (`2 unpriced` for two) |
 * | 0 | no | tokens + 1 without | `302k in · 3.4k out + 1 unpriced` |
 * | >0 | yes | 0 | `$3.10 + ~$0.50 est.` |
 * | >0 | yes | tokens | `$3.10 + ~$0.50 est. + 306k in · 4k out unpriced` |
 * | 0 | yes | 0 | `~$0.42 est.` |
 *
 * An estimate (`#208`) never reduces into the reported figure. **No row of
 * this table is `$0.00` for a bill that has an unknown run in it.**
 */
export function billText(bill: Bill, options: { fetchedNote?: boolean; width?: BillWidth } = {}): string {
  const width = options.width ?? 'narrow'
  const parts: string[] = []
  if (bill.reportedRuns > 0) parts.push(money(bill.reportedCents))
  if (bill.estimates.length > 0) {
    const est = bill.estimates.reduce((a, b) => a + b, 0)
    parts.push(`~$${est.toFixed(2)} est.${options.fetchedNote ? fetchedNote({ fetchedRuns: bill.fetched ?? 0 }) : ''}`)
  }
  if (bill.unknown === 0) return parts.length === 0 ? '—' : parts.join(' + ')
  const hasMoney = parts.length > 0
  const tokens = width === 'word' ? undefined : width === 'wide' ? wideTokens(bill.usage) : narrowTokens(bill.usage)
  // Runs with nothing to show beside the tokens: no usage, or no row at all. Where no tokens are shown, every run is one.
  const bare =
    tokens === undefined ? bill.unknown : bill.why.filter((w) => w === NO_USAGE_REASON || w === NO_SPEND_REASON).length
  if (tokens !== undefined) parts.push(hasMoney ? `${tokens} unpriced` : tokens)
  if (bare > 0) parts.push(hasMoney || tokens !== undefined || bare > 1 ? `${bare} unpriced` : 'unpriced')
  return parts.join(' + ')
}

/**
 * The ⓘ of a bill: one line per usage entry — its breakdown, the model or `auto`,
 * and why nothing priced it — then any reason the entries do not already
 * explain (no usage, no row, priced since). `undefined` for a bill with no
 * unpriced run, which has nothing to explain.
 */
export function billTitle(bill: Bill): string | undefined {
  if (bill.unknown === 0) return undefined
  const lines = tokenLines(bill.usage, new Set(bill.unlisted))
  const counts = new Map<string, number>()
  for (const w of bill.why) {
    if (w === NO_USAGE_REASON || w === NO_SPEND_REASON || w === REPRICED_REASON) counts.set(w, (counts.get(w) ?? 0) + 1)
  }
  for (const [reason, n] of counts) lines.push(n === 1 ? reason : `${reason} ×${n}`)
  return lines.length === 0 ? undefined : lines.join('\n')
}

/** Whether a bill has anything at all to show — the question a pill's presence answers. */
export function billHasAny(bill: Bill): boolean {
  return bill.reportedRuns > 0 || bill.unknown > 0 || bill.estimates.length > 0
}

export interface SpendCurrency {
  /** Events between the projection's checkpoint and the head, as read. Null when unknown. */
  lag: number | null
  /** Why the lag could not be read. */
  error?: string
  /**
   * The lag was never read because there was nothing on the board to
   * bill — `loadBoard`'s empty-tasks path. Distinct from a bare `lag: null`
   * with no `error`, which only a read that ran and still could not
   * produce a lag yields: a not-measured board is not a failed one, and
   * `spendChip` must not send an operator to rebuild a projection nothing
   * asked anything of (`#498`'s review).
   */
  skipped?: boolean
}

/**
 * How far behind one projection is, as a `SpendCurrency` — one `select`
 * (`readLag`), never a runner. Shared by `currentSpend`, `currentBacklog` and
 * `currentReport` so one failure is worded one way on every page.
 */
export async function lagOf(name: string): Promise<SpendCurrency> {
  try {
    return { lag: Number((await readLag(name)).lag) }
  } catch (err) {
    return { lag: null, error: (err as Error).message }
  }
}

/**
 * Read `spend` from its table and say how far behind it is. The board holds
 * no projector: the conductor lock's holder is the only writer of `spend`
 * (0100 §13), as it is of `task_view`, so a page reports the lag rather than reducing it away.
 * A table nobody built reads as no rows with `lag = head` — *behind N*.
 */
export async function currentSpend(
  query: Parameters<typeof readSpend>[0] = {},
): Promise<{ rows: SpendRow[]; currency: SpendCurrency }> {
  // Lag first, rows second, never in parallel: a follower that commits between
  // the two makes the rows newer than the lag that certifies them (a
  // conservative *behind N*), where the other order would certify stale rows
  // as current.
  const currency = await timed('spend.lag', () => lagOf('spend'))
  const rows = await timed('spend.rows', () => readSpend(query))
  return { rows, currency }
}

/** What the bar says about `spend`'s currency — `backlogChip`'s own shape, for the same reason: a reducer nobody reports on is a figure nobody can trust. */
export function spendChip(c: SpendCurrency): {
  current: boolean
  label: string
  tone: 'live' | 'idle' | 'warn'
  title: string
} {
  const repair = 'lingtai projection rebuild spend'
  if (c.error) {
    return {
      current: false,
      label: c.lag === null ? 'not current' : `behind ${c.lag}`,
      tone: 'warn',
      title: `spend's lag could not be read: ${c.error} — ${repair}`,
    }
  }
  if (c.skipped) {
    return { current: true, label: 'nothing spent', tone: 'idle', title: 'no card on this board has spend to reduce' }
  }
  if (c.lag === null) {
    return { current: false, label: 'unknown', tone: 'warn', title: `could not read spend's lag — ${repair}` }
  }
  if (c.lag === 0) return { current: true, label: 'current', tone: 'live', title: 'spend is at the head' }
  return {
    current: false,
    label: `behind ${c.lag}`,
    tone: 'idle',
    title: `${c.lag} event(s) are not in spend yet — it catches up when something next appends with a projector, or ${repair}`,
  }
}

/**
 * The rounds a person's grant paid for, billed apart from the automatic ones
 * (#573): the `Action` rows that name a grant and a round, summed per
 * `grant:round` — one null cost makes the total null, never `$0.00` — and in
 * round order. Reported `costUsd` only, as the held line always read it.
 */
export function grantedOf(rows: readonly SpendRow[]): Granted {
  const byKey = new Map<string, { round: number; waitId: string; costUsd: number | null }>()
  for (const row of rows) {
    if (row.purpose !== 'Action' || row.grant === null || row.round === null) continue
    const key = `${row.grant}:${row.round}`
    const before = byKey.get(key)
    byKey.set(key, {
      round: row.round,
      waitId: row.grant,
      costUsd:
        before === undefined
          ? row.costUsd
          : before.costUsd === null || row.costUsd === null
            ? null
            : before.costUsd + row.costUsd,
    })
  }
  return [...byKey.values()].sort((a, b) => a.round - b.round)
}

/** Spent, while no agent run of the ticket has ended: not unpriced, just not billed yet. */
export const NOTHING_BILLED = 'nothing billed yet: no agent run has ended'
