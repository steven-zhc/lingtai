/**
 * The report's one computation (0123 §6, #688): `ticket_report` rows and
 * `spend` rows in, every figure of §3 and §4 out. The page and `lingtai report`
 * both call it, so they cannot disagree. No I/O and no clock — a reader hands it
 * rows and a resolved window.
 *
 * **Unknown is never zero** (0110 §5): every dollar figure is a `Money` with its
 * own unknown count. **Two bases** (0123 §3): the window's spend is by run day
 * from `spend`; a ticket's own cost is all of its cost from `ticket_report`.
 * Each figure's population is named on its field.
 */
import { PROBLEM_KINDS } from '@lingtai/domain'
import type { Problem } from '@lingtai/domain'
import type { Cause, Resolution, WaitReason } from '@lingtai/domain/wait'
import type { PurposeCost, ReportReview, ReportWait, SpendRow } from '@lingtai/projector'

import { nextLocalMidnight, startOfLocalDay } from './day-ceiling.ts'

/** A `ticket_report` row as this function reads it; the next ticket's reader maps SQL onto it. */
export interface ReportTicketRow {
  ticket: string
  project: string | null
  kind: string | null
  outcome: 'open' | 'landed' | 'satisfied' | 'closed'
  outcomeAt: Date | null
  passes: number
  fixRounds: number
  machineMs: number
  intervalsEmpty: number
  intervalsOpen: number
  unknownClaims: number
  passTimes: string[]
  reviews: ReportReview[]
  waits: ReportWait[]
  /** What a step raised and who finally answered it (0123 §2, #1284). */
  problems: Problem[]
  cost: Record<string, PurposeCost>
  /** The ticket's title; absent where the reader has none (#1349). */
  title?: string | null
  /** Why `title` is not the ticket's: its stored state could not be read (#1349). Null or absent: it is real. */
  unread?: string | null
  /** The title was recovered from the log on this read, so the report names the ticket (#1349). */
  recovered?: boolean
}

export type ReportSpendRow = Pick<
  SpendRow,
  'at' | 'ticket' | 'project' | 'purpose' | 'round' | 'costUsd' | 'estimatedUsd' | 'estimateFetched' | 'kind'
>

export interface ReportWindow {
  from: Date
  /** Exclusive. */
  to: Date
}

export type WindowSpec = 'today' | '7d' | { from: Date; to: Date }

/** Local days: `today`, the last seven local days ending today, or a range of dates, both included. */
export function resolveWindow(spec: WindowSpec, now: Date): ReportWindow {
  if (spec === 'today') return { from: startOfLocalDay(now), to: nextLocalMidnight(now) }
  if (spec === '7d') {
    const today = startOfLocalDay(now)
    return { from: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6), to: nextLocalMidnight(now) }
  }
  return { from: startOfLocalDay(spec.from), to: nextLocalMidnight(spec.to) }
}

/** Reported and estimated cents are two figures, never one sum; `unknown` is a count of runs nothing could price. */
export interface Money {
  reportedCents: number
  estimatedCents: number
  unknown: number
}

export interface Spread {
  /** Null when there is no landed ticket to average. */
  mean: number | null
  median: number | null
}

/** Landed tickets only (0123 §3). */
export interface LandedFigures {
  landed: number
  passes: Spread
  fixRounds: Spread
  waits: Spread
  machineMs: Spread
  cost: {
    meanReportedCents: number | null
    meanEstimatedCents: number | null
    /** Of reported plus estimated cents, the sum `ceilingReached` makes. */
    medianCents: number | null
    /** Whether any landed ticket's cost includes an estimate. */
    medianIncludesEstimate: boolean
    unknown: number
  }
  zeroOrOneShare: number | null
  fiveOrMoreShare: number | null
}

export interface SpendDay extends Money {
  /** Local date, `YYYY-MM-DD`. */
  day: string
  /** The day's spend split by purpose: `Action` is Work at round 0 and Answering after. */
  byPurpose: { purpose: string; money: Money }[]
}

export interface KindCount {
  /** Null is unclassified. */
  kind: string | null
  count: number
}

/** Landed tickets by refusal fixes: 0, 1, 2, 3, 4, then 5 or more, each stacked by kind. */
export interface RoundBucket {
  bucket: '0' | '1' | '2' | '3' | '4' | '5+'
  total: number
  kinds: KindCount[]
}

/** Landed tickets by the local day they landed, stacked by kind; every day of the window is present. */
export interface LandingDay {
  day: string
  total: number
  kinds: KindCount[]
}

export interface KindRow extends LandedFigures {
  /** Null is unclassified: a value of its own, never dropped. */
  kind: string | null
  /** Spend in the window by the kind `spend` recorded per run. */
  spend: Money
}

export interface SurvivalStep {
  k: number
  atRisk: number
  passed: number
  censored: number
  /** Share not yet past review after k reviews, 0..1. */
  survival: number
  /** The step holds every ticket with `k` or more reviews, not exactly `k`. */
  plus?: true
}

/** The curve has one step per review up to here; later reviews reduce into a last `7+` step. */
export const SURVIVAL_CAP = 7

export interface WaitCauseCell {
  reason: string
  /** Null: no triage cause, whether untriaged or triaged without an advice. */
  cause: string | null
  count: number
}

export interface TopTicket {
  ticket: string
  kind: string | null
  outcome: ReportTicketRow['outcome']
  /** Null where the row carries none, or could not be read. */
  title?: string | null
  passes: number
  fixRounds: number
  cost: Money
  /** Largest first; only purposes that cost something. */
  purposeShares: { purpose: string; share: number }[]
  waits: { reason: string; cause: string | null; resolution: string | null }[]
  sentence: string
}

/** A ticket whose stored state could not be read (#1349): said, never dropped. */
export interface UnreadTicket {
  ticket: string
  unread: string
}

/** A placed ticket whose title was recovered from the log (#1349): named even with no fix rounds. */
export interface RecoveredTicket {
  ticket: string
  title: string
}

export interface Report {
  window: ReportWindow
  /** Placed tickets: landed and closed by their outcome's time, open by any pass. */
  counts: { landed: number; closed: number; open: number }
  /** Passes skipped across placed tickets (0123 §2). */
  intervals: { empty: number; open: number }
  landed: LandedFigures
  /** Placed landed tickets. */
  roundBuckets: RoundBucket[]
  /** Placed landed tickets, by the day of their landing. */
  landingDays: LandingDay[]
  /** Every run whose `at` is in the window, whatever its ticket's outcome. */
  spend: { total: Money; days: SpendDay[]; byPurpose: { purpose: string; money: Money }[] }
  kinds: KindRow[]
  /** Tickets whose first review is in the window, any outcome. */
  survival: SurvivalStep[]
  waitCauses: WaitCauseCell[]
  top: TopTicket[]
  /** The eight placed tickets that cost most, any outcome; its own order, whatever `sortBy` says. */
  costliest: TopTicket[]
  /** *Handled for you* (#1284): the problems steps raised in the window, by who finally answered them. */
  handled: Handled
  /** Tickets in scope (project and kind, any window) whose state could not be read; their figures are the row's own. */
  unread: UnreadTicket[]
  /** Placed tickets whose title was recovered from the log. */
  recovered: RecoveredTicket[]
}

export interface HandledCount {
  system: number
  you: number
}

export interface HandledProblem extends Problem {
  ticket: string
  /** The ticket's outcome now — LATEST says `landed` when it has. */
  outcome: ReportTicketRow['outcome']
}

/** One day's problems, by kind: only the kinds with a count, in `PROBLEM_KINDS` order. */
export interface HandledDayKind extends HandledCount {
  kind: string
}

export interface Handled {
  /** Every kind of `PROBLEM_KINDS`, in its order, a zero included. */
  kinds: ({ kind: string } & HandledCount)[]
  /** The same days as `spend.days`. */
  days: ({ day: string; kinds: HandledDayKind[] } & HandledCount)[]
  /** NEEDED YOU by (kind, move), #1288: `move` is `Problem.yourMove` as stored, `'unknown'` where the key is absent (stored before the rebuild), null while open. `PROBLEM_KINDS` order, then count descending. */
  needed: { kind: string; move: string | null; count: number }[]
  /** The eight newest problems, newest first. */
  latest: HandledProblem[]
  /** What answering them cost in the window: the `Answering`, `Judge` and `Triage` purposes, reported and estimated apart. */
  answeringCost: Money
}

export interface ReportInput {
  tickets: readonly ReportTicketRow[]
  spend: readonly ReportSpendRow[]
  window: ReportWindow
  /** Null is every project. */
  project: string | null
  /** Null is every kind; a null inside is unclassified. */
  kinds: readonly (string | null)[] | null
  sortBy?: 'rounds' | 'cost'
}

const inWindow = (at: Date | string, w: ReportWindow): boolean => {
  const t = typeof at === 'string' ? Date.parse(at) : at.getTime()
  return t >= w.from.getTime() && t < w.to.getTime()
}

const BUCKETS: RoundBucket['bucket'][] = ['0', '1', '2', '3', '4', '5+']

const countKinds = (kinds: readonly (string | null)[]): KindCount[] => {
  const m = new Map<string | null, number>()
  for (const k of kinds) m.set(k, (m.get(k) ?? 0) + 1)
  return [...m]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => (a.kind === null ? 1 : b.kind === null ? -1 : a.kind.localeCompare(b.kind)))
}

/** The board's split of `Action` into the work and answering a refusal (`ticket-report.ts`'s `purposeOf`). */
const spendPurpose = (r: ReportSpendRow): string =>
  r.purpose === 'Action' || r.purpose === 'Acceptance'
    ? r.round !== null && r.round > 0
      ? 'Answering'
      : 'Work'
    : r.purpose

const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const mean = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length

export const median = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

const share = (xs: readonly number[], hit: (x: number) => boolean): number | null =>
  xs.length === 0 ? null : xs.filter(hit).length / xs.length

/** A ticket's whole cost, from its own row: estimates summed in dollars and rounded once. */
export function ticketMoney(row: ReportTicketRow): Money {
  let reported = 0
  let estimatedUsd = 0
  let unknown = row.unknownClaims
  for (const c of Object.values(row.cost)) {
    reported += c.reportedCents
    estimatedUsd += c.estimatedUsd
    unknown += c.unknown
  }
  return { reportedCents: reported, estimatedCents: Math.round(estimatedUsd * 100), unknown }
}

const ordering = (m: Money): number => m.reportedCents + m.estimatedCents

function landedFigures(rows: readonly ReportTicketRow[]): LandedFigures {
  const moneys = rows.map(ticketMoney)
  const rounds = rows.map((r) => r.fixRounds)
  return {
    landed: rows.length,
    passes: { mean: mean(rows.map((r) => r.passes)), median: median(rows.map((r) => r.passes)) },
    fixRounds: { mean: mean(rounds), median: median(rounds) },
    waits: { mean: mean(rows.map((r) => r.waits.length)), median: median(rows.map((r) => r.waits.length)) },
    machineMs: { mean: mean(rows.map((r) => r.machineMs)), median: median(rows.map((r) => r.machineMs)) },
    cost: {
      meanReportedCents: mean(moneys.map((m) => m.reportedCents)),
      meanEstimatedCents: mean(moneys.map((m) => m.estimatedCents)),
      medianCents: median(moneys.map(ordering)),
      medianIncludesEstimate: moneys.some((m) => m.estimatedCents > 0),
      unknown: moneys.reduce((n, m) => n + m.unknown, 0),
    },
    zeroOrOneShare: share(rounds, (n) => n <= 1),
    fiveOrMoreShare: share(rounds, (n) => n >= 5),
  }
}

/** Reported rounded per run, estimates summed in dollars and rounded once per cell (`day-ceiling.ts`'s `daySpend`). */
function spendMoney(rows: readonly ReportSpendRow[]): Money {
  const m: Money = { reportedCents: 0, estimatedCents: 0, unknown: 0 }
  let estimatedUsd = 0
  for (const r of rows) {
    if (r.costUsd !== null) m.reportedCents += Math.round(r.costUsd * 100)
    else if (r.estimatedUsd !== null) estimatedUsd += r.estimatedUsd
    else m.unknown += 1
  }
  m.estimatedCents = Math.round(estimatedUsd * 100)
  return m
}

/**
 * A day's money split by purpose, so the parts add up to the day: each purpose's
 * estimates are summed in dollars, then the day's one rounded figure is shared
 * out by largest remainder rather than rounding every part on its own.
 */
function splitByPurpose(day: Money, ofDay: readonly ReportSpendRow[]): { purpose: string; money: Money }[] {
  const purposes = [...new Set(ofDay.map(spendPurpose))].sort()
  const parts = purposes.map((purpose) => {
    const rows = ofDay.filter((r) => spendPurpose(r) === purpose)
    const money = spendMoney(rows)
    const exact =
      rows.reduce((n, r) => n + (r.costUsd === null && r.estimatedUsd !== null ? r.estimatedUsd : 0), 0) * 100
    const floor = Math.floor(exact + 1e-9)
    return { purpose, money: { ...money, estimatedCents: floor }, rest: exact - floor }
  })
  let left = day.estimatedCents - parts.reduce((n, p) => n + p.money.estimatedCents, 0)
  const order = [...parts].sort((a, b) => b.rest - a.rest)
  for (let i = 0; left > 0 && order.length > 0; i = (i + 1) % order.length, left--) order[i]!.money.estimatedCents += 1
  return parts.map(({ purpose, money }) => ({ purpose, money }))
}

const addMoney = (a: Money, b: Money): Money => ({
  reportedCents: a.reportedCents + b.reportedCents,
  estimatedCents: a.estimatedCents + b.estimatedCents,
  unknown: a.unknown + b.unknown,
})

const seqOrder = (a: ReportReview, b: ReportReview): number => {
  const x = BigInt(a.seq)
  const y = BigInt(b.seq)
  return x < y ? -1 : x > y ? 1 : 0
}

/** A review got the ticket past review when nothing blocked and every action cleared; an interrupted one did not. */
export const reviewPassed = (r: ReportReview): boolean => r.blocking === 0 && r.cleared

/** Kaplan–Meier over reviews in time order across passes (0123 §3). */
export function survivalCurve(tickets: readonly ReportTicketRow[]): SurvivalStep[] {
  const spans: { k: number; passed: boolean }[] = []
  for (const t of tickets) {
    const reviews = [...t.reviews].sort(seqOrder)
    if (reviews.length === 0) continue
    const first = reviews.findIndex(reviewPassed)
    spans.push(first === -1 ? { k: reviews.length, passed: false } : { k: first + 1, passed: true })
  }
  const maxK = spans.reduce((m, s) => Math.max(m, s.k), 0)
  const steps: SurvivalStep[] = []
  let survival = 1
  for (let k = 1; k <= maxK; k++) {
    const atRisk = spans.filter((s) => s.k >= k).length
    const at = spans.filter((s) => s.k === k)
    const passed = at.filter((s) => s.passed).length
    survival *= 1 - passed / atRisk
    steps.push({ k, atRisk, passed, censored: at.length - passed, survival })
  }
  if (maxK < SURVIVAL_CAP) return steps
  // Reduce after the running product, so steps before the cap are untouched.
  const tail = steps.slice(SURVIVAL_CAP - 1)
  const reduced: SurvivalStep = {
    k: SURVIVAL_CAP,
    atRisk: tail[0]!.atRisk,
    passed: tail.reduce((n, t) => n + t.passed, 0),
    censored: tail.reduce((n, t) => n + t.censored, 0),
    survival: tail[tail.length - 1]!.survival,
    plus: true,
  }
  return [...steps.slice(0, SURVIVAL_CAP - 1), reduced]
}

export const PURPOSE_WORDS: Record<string, string> = {
  Work: 'building',
  Answering: 'fixing review findings',
  Judge: 'AI judge',
  Triage: 'triage',
  Discussion: 'discussion',
}

/** What a wait was for, after "waited for". A tag not here prints as itself. */
export const REASON_WORDS: Record<WaitReason['_tag'], string> = {
  SignoffRequired: 'your approval',
  OwnQuestion: 'an answer to your question',
  AgentQuestion: "an answer to the agent's question",
  FixerDisagrees: 'a call between the fixer and the reviewer',
  NothingProduced: 'a decision after the agent produced nothing',
  ProposedEscalated: 'a decision after its fix rounds ran out',
  CheckRefused: 'a decision on a refused check',
  MergeRefused: 'a decision on a refused merge',
  BudgetExhausted: 'a decision after it ran out of budget',
  AgentCrashed: 'a decision after the agent stopped',
  SetupRefused: 'a fix to the setup',
  AnswerUnreadable: 'a decision on an unreadable answer',
  SatisfiedUnconfirmed: 'your confirmation that it was already done',
  AskLimit: 'a decision after the ticket had asked five times',
}

/** How a wait ended. */
export const RESOLUTION_WORDS: Record<Resolution['_tag'], string> = {
  Approve: 'approved',
  FixRefusal: 'a fix round granted',
  RedoStep: 'the step run again',
  AnswerQuestions: 'answered, and the step continued',
  AnswerQuestion: 'answered',
  ConfirmSatisfied: 'confirmed satisfied',
  StartNewAttempt: 'started over',
  EditBodyAndStartNewAttempt: 'ticket edited, started over',
  Split: 'split',
  Close: 'closed',
}

/** The triage cause, the board's labels lower-cased (`triage-cause.ts`; a test holds the two to agree). */
export const CAUSE_WORDS: Record<Cause['_tag'], string> = {
  UndecidedQuestion: 'a decision for you',
  FixableLines: 'lines to fix',
  WrongApproach: 'the approach is wrong',
  ConflictingHunks: 'merge by hand',
  TicketTooBig: 'ticket too big',
  SetupBroken: 'fix the setup',
  Unfinished: 'did not finish',
}

const wordsFrom = (table: Record<string, string>, tag: string): string => table[tag] ?? tag
export const reasonWords = (tag: string): string => wordsFrom(REASON_WORDS, tag)
export const resolutionWords = (tag: string | null): string =>
  tag === null ? 'still waiting' : wordsFrom(RESOLUTION_WORDS, tag)
export const causeWords = (tag: string): string => wordsFrom(CAUSE_WORDS, tag)
export const purposeWords = (tag: string): string => PURPOSE_WORDS[tag] ?? tag

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** The §4 sentence, a template over the ticket's own facts and nothing else. */
function sentenceOf(t: {
  passes: number
  fixRounds: number
  cost: Money
  purposeShares: { purpose: string; share: number }[]
  waits: { reason: string }[]
}): string {
  const lead = t.purposeShares[0]
  const head = lead
    ? `${Math.round(lead.share * 100)}% ${PURPOSE_WORDS[lead.purpose] ?? lead.purpose}`
    : t.cost.unknown > 0
      ? 'unpriced'
      : 'no cost'
  const parts = [`${head} over ${plural(t.fixRounds, 'fix round')}`, plural(t.passes, 'attempt')]
  if (t.waits.length > 0) {
    const counts = new Map<string, number>()
    for (const w of t.waits) counts.set(w.reason, (counts.get(w.reason) ?? 0) + 1)
    const reasons = [...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([r, n]) => (n > 1 ? `for ${reasonWords(r)} ×${n}` : `for ${reasonWords(r)}`))
    const times = t.waits.length === 1 ? 'once' : t.waits.length === 2 ? 'twice' : `${t.waits.length} times`
    parts.push(`waited ${times} (${reasons.join(', ')})`)
  }
  if (t.cost.unknown > 0) parts.push(`${plural(t.cost.unknown, 'run')} unpriced`)
  return parts.join(' · ')
}

function topTicket(row: ReportTicketRow): TopTicket {
  const cost = ticketMoney(row)
  const byPurpose = Object.entries(row.cost).map(([purpose, c]) => ({
    purpose,
    // Unrounded: two sub-cent estimates must not round to a ticket with no cost.
    cents: c.reportedCents + c.estimatedUsd * 100,
  }))
  const total = byPurpose.reduce((n, p) => n + p.cents, 0)
  const purposeShares =
    total === 0
      ? []
      : byPurpose
          .filter((p) => p.cents > 0)
          .sort((a, b) => b.cents - a.cents || a.purpose.localeCompare(b.purpose))
          .map((p) => ({ purpose: p.purpose, share: p.cents / total }))
  const waits = row.waits.map((w) => ({ reason: w.reason, cause: w.triage?.cause ?? null, resolution: w.resolution }))
  return {
    ticket: row.ticket,
    kind: row.kind,
    outcome: row.outcome,
    title: row.unread === null || row.unread === undefined ? (row.title ?? null) : null,
    passes: row.passes,
    fixRounds: row.fixRounds,
    cost,
    purposeShares,
    waits,
    sentence: sentenceOf({ passes: row.passes, fixRounds: row.fixRounds, cost, purposeShares, waits }),
  }
}

/**
 * Every problem raised in the window by the tickets the filters keep, newest
 * first (ties by ticket). `report()` keeps the eight newest; the board's
 * drill-down reads all of them, which is why they are not on `Report` — the
 * CLI spreads that whole into `--json`.
 */
export function handledProblems(input: ReportInput): HandledProblem[] {
  const { window: w, project } = input
  const kindOk = (k: string | null): boolean => input.kinds === null || input.kinds.includes(k)
  return input.tickets
    .filter((t) => (project === null || t.project === project) && kindOk(t.kind))
    .flatMap((t) =>
      t.problems.filter((p) => inWindow(p.at, w)).map((p) => ({ ...p, ticket: t.ticket, outcome: t.outcome })),
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.ticket.localeCompare(b.ticket))
}

export function report(input: ReportInput): Report {
  const { window: w, project } = input
  const kindOk = (k: string | null): boolean => input.kinds === null || input.kinds.includes(k)

  const filtered = input.tickets.filter((t) => (project === null || t.project === project) && kindOk(t.kind))
  const placed = filtered.filter((t) =>
    t.outcome === 'open' ? t.passTimes.some((p) => inWindow(p, w)) : t.outcomeAt !== null && inWindow(t.outcomeAt, w),
  )
  const landed = placed.filter((t) => t.outcome === 'landed')

  // Spend: by run day, narrowed by the project and the kind the run itself recorded.
  const runs = input.spend.filter(
    (r) => inWindow(r.at, w) && (project === null || r.project === project) && kindOk(r.kind),
  )
  const days: SpendDay[] = []
  for (let d = new Date(w.from); d < w.to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const key = dayKey(d)
    const ofDay = runs.filter((r) => dayKey(r.at) === key)
    const money = spendMoney(ofDay)
    days.push({ day: key, ...money, byPurpose: splitByPurpose(money, ofDay) })
  }
  const total = days.reduce<Money>(addMoney, { reportedCents: 0, estimatedCents: 0, unknown: 0 })

  const kindKeys: (string | null)[] =
    input.kinds !== null
      ? [...input.kinds]
      : [...new Set<string | null>([...landed.map((t) => t.kind), ...runs.map((r) => r.kind)])].sort((a, b) =>
          a === null ? 1 : b === null ? -1 : a.localeCompare(b),
        )

  const sortBy = input.sortBy ?? 'rounds'
  const ranked = placed
    .map((t) => ({ t, cost: ordering(ticketMoney(t)) }))
    .sort((a, b) => {
      const byRounds = b.t.fixRounds - a.t.fixRounds
      const byCost = b.cost - a.cost
      const first = sortBy === 'rounds' ? byRounds : byCost
      const second = sortBy === 'rounds' ? byCost : byRounds
      return first || second || a.t.ticket.localeCompare(b.t.ticket)
    })

  const costliest = placed
    .map((t) => ({ t, cost: ordering(ticketMoney(t)) }))
    .sort((a, b) => b.cost - a.cost || b.t.fixRounds - a.t.fixRounds || a.t.ticket.localeCompare(b.t.ticket))

  // The window's purposes are the days' parts added up, so they add up to `total` exactly.
  const purposes = new Map<string, Money>()
  for (const d of days)
    for (const p of d.byPurpose)
      purposes.set(
        p.purpose,
        addMoney(purposes.get(p.purpose) ?? { reportedCents: 0, estimatedCents: 0, unknown: 0 }, p.money),
      )
  const byPurpose = [...purposes].sort(([a], [b]) => a.localeCompare(b)).map(([purpose, money]) => ({ purpose, money }))

  const cells = new Map<string, WaitCauseCell>()
  for (const t of filtered) {
    for (const wait of t.waits) {
      if (!inWindow(wait.at, w)) continue
      const cause = wait.triage?.cause ?? null
      const key = JSON.stringify([wait.reason, cause])
      const cell = cells.get(key) ?? { reason: wait.reason, cause, count: 0 }
      cell.count += 1
      cells.set(key, cell)
    }
  }

  const raised = handledProblems(input)
  const countOf = (of: readonly Problem[]): HandledCount => ({
    system: of.filter((p) => p.answeredBy === 'system').length,
    you: of.filter((p) => p.answeredBy === 'you').length,
  })
  const handled: Handled = {
    kinds: PROBLEM_KINDS.map((kind) => ({ kind, ...countOf(raised.filter((p) => p.kind === kind)) })),
    days: days.map(({ day }) => {
      const of = raised.filter((p) => dayKey(new Date(p.at)) === day)
      return {
        day,
        ...countOf(of),
        kinds: PROBLEM_KINDS.map((kind) => ({ kind, ...countOf(of.filter((p) => p.kind === kind)) })).filter(
          (k) => k.system + k.you > 0,
        ),
      }
    }),
    needed: PROBLEM_KINDS.flatMap((kind) => {
      const by = new Map<string | null, number>()
      for (const q of raised) {
        if (q.kind !== kind || q.answeredBy !== 'you') continue
        const move = q.yourMove === undefined ? 'unknown' : q.yourMove
        by.set(move, (by.get(move) ?? 0) + 1)
      }
      return [...by].map(([move, count]) => ({ kind, move, count })).sort((a, b) => b.count - a.count)
    }),
    latest: raised.slice(0, 8),
    answeringCost: byPurpose
      .filter((p) => p.purpose === 'Answering' || p.purpose === 'Judge' || p.purpose === 'Triage')
      .reduce<Money>((n, p) => addMoney(n, p.money), { reportedCents: 0, estimatedCents: 0, unknown: 0 }),
  }

  const firstReviewIn = filtered.filter((t) => {
    const first = [...t.reviews].sort(seqOrder)[0]
    return first !== undefined && inWindow(first.at, w)
  })

  return {
    window: w,
    counts: {
      landed: landed.length,
      closed: placed.filter((t) => t.outcome === 'closed').length,
      open: placed.filter((t) => t.outcome === 'open').length,
    },
    intervals: {
      empty: placed.reduce((n, t) => n + t.intervalsEmpty, 0),
      open: placed.reduce((n, t) => n + t.intervalsOpen, 0),
    },
    landed: landedFigures(landed),
    roundBuckets: BUCKETS.map((bucket, i) => {
      const of = landed.filter((t) => (i === 5 ? t.fixRounds >= 5 : t.fixRounds === i))
      return { bucket, total: of.length, kinds: countKinds(of.map((t) => t.kind)) }
    }),
    landingDays: days.map(({ day }) => {
      const of = landed.filter((t) => dayKey(t.outcomeAt!) === day)
      return { day, total: of.length, kinds: countKinds(of.map((t) => t.kind)) }
    }),
    spend: { total, days, byPurpose },
    kinds: kindKeys.map((kind) => ({
      kind,
      ...landedFigures(landed.filter((t) => t.kind === kind)),
      spend: spendMoney(runs.filter((r) => r.kind === kind)),
    })),
    survival: survivalCurve(firstReviewIn),
    waitCauses: [...cells.values()].sort(
      (a, b) => b.count - a.count || a.reason.localeCompare(b.reason) || (a.cause ?? '').localeCompare(b.cause ?? ''),
    ),
    top: ranked.slice(0, 8).map((r) => topTicket(r.t)),
    costliest: costliest.slice(0, 8).map((r) => topTicket(r.t)),
    handled,
    recovered: placed
      .filter((t) => t.recovered === true && t.title !== null && t.title !== undefined)
      .map((t) => ({ ticket: t.ticket, title: t.title! }))
      .sort((a, b) => a.ticket.localeCompare(b.ticket)),
    unread: filtered
      .filter((t) => t.unread !== null && t.unread !== undefined)
      .map((t) => ({ ticket: t.ticket, unread: t.unread! }))
      .sort((a, b) => a.ticket.localeCompare(b.ticket)),
  }
}
