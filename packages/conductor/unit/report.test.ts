import { describe, expect, it } from 'vitest'

import {
  handledProblems,
  report,
  resolveWindow,
  reviewPassed,
  survivalCurve,
  ticketMoney,
  type ReportInput,
  type ReportSpendRow,
  type ReportTicketRow,
} from '../src/report.ts'

const W = { from: new Date(2026, 9, 28), to: new Date(2026, 9, 29) }
const inside = new Date(2026, 9, 28, 12)
const before = new Date(2026, 9, 20, 12)

let n = 0
const ticket = (o: Partial<ReportTicketRow> = {}): ReportTicketRow => ({
  ticket: `t${++n}`,
  project: 'p',
  kind: 'bug',
  outcome: 'landed',
  outcomeAt: inside,
  passes: 1,
  fixRounds: 0,
  machineMs: 1000,
  intervalsEmpty: 0,
  intervalsOpen: 0,
  unknownClaims: 0,
  passTimes: [inside.toISOString()],
  reviews: [],
  waits: [],
  problems: [],
  cost: {},
  ...o,
})

const spend = (o: Partial<ReportSpendRow> = {}): ReportSpendRow => ({
  at: inside,
  ticket: 't',
  project: 'p',
  purpose: 'Action',
  round: 0,
  costUsd: 1,
  estimatedUsd: null,
  estimateFetched: null,
  kind: 'bug',
  ...o,
})

const run = (tickets: ReportTicketRow[], rest: Partial<ReportInput> = {}) =>
  report({ tickets, spend: [], window: W, project: null, kinds: null, ...rest })

let seq = 0
/** Reviews that block until the last, which passes when `passes`. */
const reviewsOf = (m: number, passes: boolean, at = inside) =>
  Array.from({ length: m }, (_, i) => ({
    seq: String(++seq),
    at: at.toISOString(),
    round: i,
    blocking: passes && i === m - 1 ? 0 : 1,
    cleared: passes && i === m - 1,
  }))

const expand = (table: [rounds: number, count: number][], make: (rounds: number) => Partial<ReportTicketRow>) =>
  table.flatMap(([r, c]) => Array.from({ length: c }, () => ticket(make(r))))

describe('the §3 baseline', () => {
  it('reproduces the survival curve over 174 reviewed tickets', () => {
    const passedAt: [number, number][] = [
      [1, 80],
      [2, 37],
      [3, 10],
      [4, 14],
      [5, 12],
      [6, 3],
      [7, 2],
    ]
    const tickets = [
      ...passedAt.flatMap(([k, c]) => expand([[k, c]], (m) => ({ reviews: reviewsOf(m, true) }))),
      ...expand([[8, 16]], (m) => ({ reviews: reviewsOf(m, false) })),
    ]
    expect(tickets).toHaveLength(174)
    const pct = (k: number) => Math.round(run(tickets).survival[k - 1]!.survival * 100)
    expect([1, 2, 3, 4, 5, 7].map(pct)).toEqual([54, 33, 27, 19, 12, 9])
  })

  it('has 10% of 167 landed tickets at five rounds or more', () => {
    const tickets = expand(
      [
        [0, 70],
        [1, 50],
        [3, 30],
        [5, 17],
      ],
      (fixRounds) => ({ fixRounds }),
    )
    const r = run(tickets)
    expect(r.landed.landed).toBe(167)
    expect(Math.round(r.landed.fiveOrMoreShare! * 100)).toBe(10)
    expect(r.landed.zeroOrOneShare).toBeCloseTo(120 / 167)
    expect(r.landed.fixRounds.median).toBe(1)
  })
})

describe('the survival curve', () => {
  it('censors a ticket that never passed at its last review', () => {
    const steps = survivalCurve([
      ticket({ reviews: reviewsOf(1, true) }),
      ticket({ reviews: reviewsOf(2, false) }),
      ticket({ reviews: reviewsOf(2, true) }),
    ])
    expect(steps.map(({ survival: _, ...rest }) => rest)).toEqual([
      { k: 1, atRisk: 3, passed: 1, censored: 0 },
      { k: 2, atRisk: 2, passed: 1, censored: 1 },
    ])
    expect(steps.map((s) => s.survival)).toEqual([expect.closeTo(2 / 3), expect.closeTo(1 / 3)])
  })

  it('reduces reviews past the sixth into one 7+ step and leaves steps 1-6 alone', () => {
    const tickets = [
      ...[1, 2, 3, 4, 5, 6, 7, 9, 12].map((m) => ticket({ reviews: reviewsOf(m, true) })),
      ticket({ reviews: reviewsOf(34, false) }),
      ticket({ reviews: reviewsOf(8, false) }),
    ]
    // The uncapped Kaplan–Meier, recomputed here.
    const spans = tickets.map((t) => ({ k: t.reviews.length, passed: t.reviews.some(reviewPassed) }))
    let s = 1
    const uncapped = Array.from({ length: 34 }, (_, i) => {
      const k = i + 1
      const atRisk = spans.filter((x) => x.k >= k).length
      const passed = spans.filter((x) => x.k === k && x.passed).length
      s *= 1 - passed / atRisk
      return { k, atRisk, passed, censored: spans.filter((x) => x.k === k).length - passed, survival: s }
    })
    const steps = survivalCurve(tickets)
    expect(steps).toHaveLength(7)
    expect(steps.slice(0, 6)).toEqual(uncapped.slice(0, 6))
    const last = steps[6]!
    expect(last).toMatchObject({ k: 7, plus: true, atRisk: 5, passed: 3, censored: 2 })
    expect(last.atRisk).toBe(last.passed + last.censored)
    expect(last.survival).toBeCloseTo(uncapped[33]!.survival)
  })

  it('draws no 7+ step when no ticket reaches seven reviews', () => {
    const steps = survivalCurve([ticket({ reviews: reviewsOf(6, true) })])
    expect(steps).toHaveLength(6)
    expect(steps.some((x) => x.plus)).toBe(false)
  })

  it('does not count an interrupted review as passed', () => {
    const interrupted = { seq: '1', at: inside.toISOString(), round: 0, blocking: 0, cleared: false }
    const steps = survivalCurve([ticket({ reviews: [interrupted] })])
    expect(steps).toEqual([{ k: 1, atRisk: 1, passed: 0, censored: 1, survival: 1 }])
  })

  it('orders reviews by seq as a number: 9 before 10', () => {
    const at = inside.toISOString()
    const steps = survivalCurve([
      ticket({
        reviews: [
          { seq: '10', at, round: 1, blocking: 0, cleared: true },
          { seq: '9', at, round: 0, blocking: 2, cleared: false },
        ],
      }),
    ])
    expect(steps[0]).toMatchObject({ k: 1, passed: 0 })
    expect(steps[1]).toMatchObject({ k: 2, passed: 1 })
  })

  it('includes only tickets whose first review is in the window, whatever their outcome', () => {
    const r = run([
      ticket({ outcome: 'open', outcomeAt: null, reviews: reviewsOf(1, false) }),
      ticket({ reviews: reviewsOf(1, true, before) }),
    ])
    expect(r.survival).toHaveLength(1)
    expect(r.survival[0]!.atRisk).toBe(1)
  })
})

describe('placing tickets', () => {
  it('places an open ticket by any pass in the window, and not by a pass that began before it', () => {
    const r = run([
      ticket({ outcome: 'open', outcomeAt: null, passTimes: [before.toISOString(), inside.toISOString()] }),
      ticket({ outcome: 'open', outcomeAt: null, passTimes: [before.toISOString()] }),
      ticket({ outcome: 'closed' }),
      ticket({ outcome: 'landed', outcomeAt: before }),
    ])
    expect(r.counts).toEqual({ landed: 0, closed: 1, open: 1 })
  })

  it('keeps unclassified as its own kind and honours the kind filter', () => {
    const tickets = [ticket({ kind: null }), ticket({ kind: 'bug' }), ticket({ kind: 'feature' })]
    expect(run(tickets).kinds.map((k) => [k.kind, k.landed])).toEqual([
      ['bug', 1],
      ['feature', 1],
      [null, 1],
    ])
    const only = run(tickets, { kinds: [null] })
    expect(only.counts.landed).toBe(1)
    expect(only.kinds.map((k) => k.kind)).toEqual([null])
  })

  it('filters by project', () => {
    expect(run([ticket({ project: 'a' }), ticket({ project: 'b' })], { project: 'a' }).counts.landed).toBe(1)
  })
})

describe('money', () => {
  const cost = {
    Work: { reportedCents: 100, reportedRuns: 1, estimatedUsd: 0.004, estimatedRuns: 1, unknown: 1 },
  }

  it('keeps the ticket cost whole and counts unknown claims', () => {
    expect(ticketMoney(ticket({ cost, unknownClaims: 2 }))).toEqual({
      reportedCents: 100,
      estimatedCents: 0,
      unknown: 3,
    })
  })

  it('counts a spend row outside the window in the ticket cost and not in the window spend', () => {
    const r = run([ticket({ cost })], {
      spend: [spend({ at: before, costUsd: 5 }), spend({ costUsd: 2 }), spend({ costUsd: null, estimatedUsd: 0.5 })],
    })
    expect(r.spend.total).toEqual({ reportedCents: 200, estimatedCents: 50, unknown: 0 })
    expect(r.landed.cost.meanReportedCents).toBe(100)
  })

  it('makes the tile the sum of the chart bars, with unknown beside both', () => {
    const r = run([], {
      window: { from: new Date(2026, 9, 27), to: new Date(2026, 9, 29) },
      spend: [spend({ at: new Date(2026, 9, 27, 3), costUsd: null }), spend({ costUsd: 0.333 })],
    })
    expect(r.spend.days.map((d) => d.day)).toEqual(['2026-10-27', '2026-10-28'])
    expect(r.spend.days.map((d) => d.unknown)).toEqual([1, 0])
    expect(r.spend.total).toEqual({ reportedCents: 33, estimatedCents: 0, unknown: 1 })
  })

  it('keeps sub-cent estimates in the purpose bars, which sum to the day', () => {
    const r = run([], {
      spend: [
        spend({ costUsd: null, estimatedUsd: 0.004, round: 0 }),
        spend({ costUsd: null, estimatedUsd: 0.004, round: 1 }),
      ],
    })
    const day = r.spend.days[0]!
    expect(day.estimatedCents).toBe(1)
    expect(r.spend.total.estimatedCents).toBe(1)
    expect(day.byPurpose.reduce((n, p) => n + p.money.estimatedCents, 0)).toBe(1)
  })

  it('narrows window spend by the kind and project each run recorded', () => {
    const r = run([], {
      spend: [spend({ kind: 'bug' }), spend({ kind: null }), spend({ project: null, ticket: null })],
      project: 'p',
      kinds: ['bug'],
    })
    expect(r.spend.total.reportedCents).toBe(100)
  })

  it('reports a median that includes an estimate as such', () => {
    const est = { Work: { reportedCents: 0, reportedRuns: 0, estimatedUsd: 2, estimatedRuns: 1, unknown: 0 } }
    const r = run([ticket({ cost: est })])
    expect(r.landed.cost).toMatchObject({ medianCents: 200, medianIncludesEstimate: true })
  })
})

describe('waits and the top eight', () => {
  const wait = (reason: string, cause: string | null) => ({
    waitId: reason + cause,
    at: inside.toISOString(),
    reason,
    triage: cause === null ? null : { attempt: 1, result: 'TriageAdvised', cause },
    resolution: 'Approved',
    by: null,
    onSha: null,
  })

  it('cross-tabulates reason by triage cause, null meaning no cause', () => {
    const r = run([
      ticket({ waits: [wait('FixableLines', 'x'), wait('FixableLines', 'x'), wait('ConflictingHunks', null)] }),
    ])
    expect(r.waitCauses).toEqual([
      { reason: 'FixableLines', cause: 'x', count: 2 },
      { reason: 'ConflictingHunks', cause: null, count: 1 },
    ])
  })

  it('takes eight, most rounds first, cost then ticket breaking ties', () => {
    const tickets = Array.from({ length: 10 }, (_, i) => ticket({ ticket: `a${i}`, fixRounds: i % 3 }))
    const top = run(tickets).top
    expect(top).toHaveLength(8)
    expect(top.map((t) => t.fixRounds)).toEqual([2, 2, 2, 1, 1, 1, 0, 0])
    expect(top.slice(0, 3).map((t) => t.ticket)).toEqual(['a2', 'a5', 'a8'])
  })

  it('can sort by cost', () => {
    const c = (cents: number) => ({
      Work: { reportedCents: cents, reportedRuns: 1, estimatedUsd: 0, estimatedRuns: 0, unknown: 0 },
    })
    const top = run([ticket({ ticket: 'a', fixRounds: 9, cost: c(1) }), ticket({ ticket: 'b', cost: c(50) })], {
      sortBy: 'cost',
    }).top
    expect(top.map((t) => t.ticket)).toEqual(['b', 'a'])
  })

  describe('costliest and spend by purpose', () => {
    const c = (cents: number, unknown = 0) => ({
      Work: { reportedCents: cents, reportedRuns: 1, estimatedUsd: 0, estimatedRuns: 0, unknown },
    })

    it('is cost first whatever sortBy says, any outcome, unknown last', () => {
      const tickets = [
        ticket({ ticket: 'a', fixRounds: 9, cost: c(1) }),
        ticket({ ticket: 'b', outcome: 'closed', cost: c(50) }),
        ticket({ ticket: 'o', outcome: 'open', outcomeAt: null, cost: c(20) }),
        ticket({ ticket: 'u', fixRounds: 12, cost: c(0, 3) }),
      ]
      const byRounds = run(tickets, { sortBy: 'rounds' })
      const byCost = run(tickets, { sortBy: 'cost' })
      expect(byRounds.costliest.map((t) => t.ticket)).toEqual(['b', 'o', 'a', 'u'])
      expect(byCost.costliest).toEqual(byRounds.costliest)
      expect(byRounds.top[0]!.ticket).toBe('u')
      expect(byRounds.costliest.map((t) => t.outcome)).toEqual(['closed', 'open', 'landed', 'landed'])
      expect(byRounds.costliest[3]!.cost.unknown).toBe(3)
      expect(run(Array.from({ length: 10 }, (_, i) => ticket({ ticket: `x${i}` }))).costliest).toHaveLength(8)
    })

    it('sums the days’ purposes to the total, field by field', () => {
      const day2 = new Date(2026, 9, 29, 12)
      const rows = [
        spend({ purpose: 'Action', costUsd: null, estimatedUsd: 0.004 }),
        spend({ purpose: 'Action', costUsd: null, estimatedUsd: 0.004 }),
        spend({ purpose: 'Judge', costUsd: null, estimatedUsd: 0.004 }),
        spend({ purpose: 'Judge', costUsd: 2.5 }),
        spend({ purpose: 'Judge', costUsd: null, estimatedUsd: null }),
        spend({ at: day2, purpose: 'Action', costUsd: null, estimatedUsd: 0.004 }),
        spend({ at: day2, purpose: 'Judge', costUsd: null, estimatedUsd: 0.004 }),
        spend({ at: day2, purpose: 'Judge', costUsd: null, estimatedUsd: 0.004 }),
      ]
      const r = run([], { spend: rows, window: { from: W.from, to: new Date(2026, 9, 30) } })
      const sum = r.spend.byPurpose.reduce(
        (n, p) => ({
          reportedCents: n.reportedCents + p.money.reportedCents,
          estimatedCents: n.estimatedCents + p.money.estimatedCents,
          unknown: n.unknown + p.money.unknown,
        }),
        { reportedCents: 0, estimatedCents: 0, unknown: 0 },
      )
      expect(sum).toEqual(r.spend.total)
      expect(r.spend.byPurpose.reduce((n, p) => n + p.money.unknown, 0)).toBe(1)
      expect(r.spend.byPurpose.map((p) => p.purpose)).toEqual(r.spend.byPurpose.map((p) => p.purpose).sort())
    })

    it('is empty over a window with no runs', () => {
      expect(run([]).spend.byPurpose).toEqual([])
    })
  })

  it('writes the sentence from the ticket’s own facts', () => {
    const cost = {
      Answering: { reportedCents: 72, reportedRuns: 1, estimatedUsd: 0, estimatedRuns: 0, unknown: 0 },
      Work: { reportedCents: 28, reportedRuns: 1, estimatedUsd: 0, estimatedRuns: 0, unknown: 0 },
    }
    const t = ticket({
      fixRounds: 6,
      passes: 3,
      cost,
      waits: [wait('FixerDisagrees', null), wait('FixerDisagrees', null), wait('MergeRefused', null)],
    })
    expect(run([t]).top[0]!.sentence).toBe(
      '72% fixing review findings over 6 fix rounds · 3 attempts · waited 3 times (for a call between the fixer and the reviewer ×2, for a decision on a refused merge)',
    )
  })

  it('uses singulars, leaves out no waits, and says when cost is unknown', () => {
    const t = ticket({ fixRounds: 1, passes: 1, unknownClaims: 2 })
    expect(run([t]).top[0]!.sentence).toBe('unpriced over 1 fix round · 1 attempt · 2 runs unpriced')
    const once = ticket({ waits: [wait('X', null)] })
    expect(run([once]).top[0]!.sentence).toBe('no cost over 0 fix rounds · 1 attempt · waited once (for X)')
  })

  it('words a wait in English, never its tag', () => {
    const t = ticket({ waits: [wait('SignoffRequired', null)] })
    const sentence = run([t]).top[0]!.sentence
    expect(sentence).toContain('waited once (for your approval)')
    expect(sentence).not.toContain('SignoffRequired')
  })
})

describe('the charts’ data', () => {
  it('keeps two sub-cent estimates as a cost, not as no cost', () => {
    const cost = {
      Work: { reportedCents: 0, reportedRuns: 0, estimatedUsd: 0.004, estimatedRuns: 1, unknown: 0 },
      Answering: { reportedCents: 0, reportedRuns: 0, estimatedUsd: 0.004, estimatedRuns: 1, unknown: 0 },
    }
    const t = run([ticket({ cost })]).top[0]!
    expect(t.cost.estimatedCents).toBe(1)
    expect(t.purposeShares.map((p) => p.share)).toEqual([0.5, 0.5])
    expect(t.sentence).not.toContain('no cost')
  })

  it('buckets landed tickets by refusal fixes, stacked by kind, with 5+ together', () => {
    const r = run([
      ticket({ fixRounds: 0, kind: 'bug' }),
      ticket({ fixRounds: 0, kind: null }),
      ticket({ fixRounds: 5, kind: 'bug' }),
      ticket({ fixRounds: 9, kind: 'feature' }),
    ])
    expect(r.roundBuckets.map((b) => [b.bucket, b.total])).toEqual([
      ['0', 2],
      ['1', 0],
      ['2', 0],
      ['3', 0],
      ['4', 0],
      ['5+', 2],
    ])
    expect(r.roundBuckets[0]!.kinds).toEqual([
      { kind: 'bug', count: 1 },
      { kind: null, count: 1 },
    ])
  })

  it('counts landings per day by kind and spend per day by purpose', () => {
    const day2 = new Date(2026, 9, 29, 9)
    const r = run([ticket({ outcomeAt: day2, kind: 'bug' }), ticket({ outcomeAt: inside, kind: 'feature' })], {
      window: { from: new Date(2026, 9, 28), to: new Date(2026, 9, 30) },
      spend: [spend({ round: 0 }), spend({ round: 2, costUsd: 3 }), spend({ purpose: 'Judge', costUsd: 4 })],
    })
    expect(r.landingDays).toEqual([
      { day: '2026-10-28', total: 1, kinds: [{ kind: 'feature', count: 1 }] },
      { day: '2026-10-29', total: 1, kinds: [{ kind: 'bug', count: 1 }] },
    ])
    expect(r.spend.days[0]!.byPurpose.map((p) => [p.purpose, p.money.reportedCents])).toEqual([
      ['Answering', 300],
      ['Judge', 400],
      ['Work', 100],
    ])
    expect(r.spend.days[1]!.byPurpose).toEqual([])
  })
})

describe('an empty window', () => {
  it('says so everywhere and produces no NaN', () => {
    const r = run([ticket({ outcomeAt: before, passTimes: [before.toISOString()] })])
    expect(r.counts).toEqual({ landed: 0, closed: 0, open: 0 })
    expect(r.landed.fixRounds).toEqual({ mean: null, median: null })
    expect(r.landed.fiveOrMoreShare).toBeNull()
    expect(r.survival).toEqual([])
    expect(r.kinds).toEqual([])
    expect(r.top).toEqual([])
    expect(r.spend.days).toHaveLength(1)
    const walk = (v: unknown): void => {
      if (typeof v === 'number') expect(Number.isNaN(v)).toBe(false)
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(r)
  })
})

describe('resolveWindow', () => {
  const now = new Date(2026, 9, 28, 15)
  it('resolves today, seven local days and an inclusive range', () => {
    expect(resolveWindow('today', now)).toEqual({ from: new Date(2026, 9, 28), to: new Date(2026, 9, 29) })
    expect(resolveWindow('7d', now)).toEqual({ from: new Date(2026, 9, 22), to: new Date(2026, 9, 29) })
    expect(resolveWindow({ from: new Date(2026, 9, 1, 9), to: new Date(2026, 9, 3, 9) }, now)).toEqual({
      from: new Date(2026, 9, 1),
      to: new Date(2026, 9, 4),
    })
  })
})

describe('report().handled (#1284)', () => {
  const p = (kind: string, answeredBy: 'system' | 'you', d: Date): ReportTicketRow['problems'][number] => ({
    kind: kind as never,
    at: d.toISOString(),
    attempt: 1,
    answeredBy,
    waitId: null,
  })
  const day = (n: number, h = 12) => new Date(2026, 9, n, h)
  const now = new Date(2026, 9, 28, 15)

  it('counts the window’s problems by kind, day and answerer, and prices answering apart from work', () => {
    const t = ticket({
      problems: [
        p('review-fixed', 'system', day(28)),
        p('review-fixed', 'system', day(28, 9)),
        p('review-fixed', 'you', day(27)),
        p('stopped', 'system', day(22)),
        p('mystery', 'system', day(1)),
      ],
    })
    const other = ticket({ kind: 'feature', problems: [p('conflict', 'system', day(26))] })
    const r = run([t, other], {
      window: resolveWindow('7d', now),
      spend: [
        spend({ purpose: 'Action', round: 1, costUsd: 2 }),
        spend({ purpose: 'Judge', costUsd: 0.5 }),
        spend({ purpose: 'Triage', costUsd: null, estimatedUsd: 0.25 }),
        spend({ purpose: 'Triage', costUsd: null, estimatedUsd: null }),
        spend({ purpose: 'Action', round: 0, costUsd: 9 }),
      ],
    })
    const h = r.handled
    expect(h.kinds.map((k) => k.kind)).toEqual([
      'review-fixed',
      'review-restarted',
      'base-moved',
      'conflict',
      'build',
      'stopped',
      'disputed',
      'too-big',
      'asked',
      'setup',
      'other',
    ])
    expect(h.kinds.find((k) => k.kind === 'review-fixed')).toMatchObject({ system: 2, you: 1 })
    expect(h.kinds.find((k) => k.kind === 'conflict')).toMatchObject({ system: 1, you: 0 })
    // outside the window: dropped, not folded into `other`
    expect(h.kinds.find((k) => k.kind === 'stopped')).toMatchObject({ system: 1, you: 0 })
    expect(h.kinds.find((k) => k.kind === 'other')).toMatchObject({ system: 0, you: 0 })
    expect(h.days).toHaveLength(7)
    expect(h.days.map((d) => d.day)).toEqual(r.spend.days.map((d) => d.day))
    expect(h.days.at(-1)).toMatchObject({ system: 2, you: 0 })
    expect(h.latest.map((x) => x.at)).toEqual(
      h.latest
        .map((x) => x.at)
        .sort()
        .reverse(),
    )
    expect(h.latest[0]).toMatchObject({ ticket: t.ticket, kind: 'review-fixed' })
    expect(h.answeringCost).toEqual({ reportedCents: 250, estimatedCents: 25, unknown: 1 })
  })

  it('prices a script’s model calls with the round they were made in: a fix round’s are answering, the first’s are work', () => {
    const t = ticket({ problems: [p('build', 'system', day(28))] })
    const r = run([t], {
      window: resolveWindow('7d', now),
      spend: [
        spend({ purpose: 'Acceptance', round: 1, costUsd: 2 }),
        spend({ purpose: 'Acceptance', round: 0, costUsd: 9 }),
      ],
    })
    expect(r.handled.answeringCost).toEqual({ reportedCents: 200, estimatedCents: 0, unknown: 0 })
  })

  it('breaks each day into its kinds, and lists every problem newest first with the ticket’s outcome', () => {
    const t = ticket({
      outcome: 'landed',
      problems: [
        p('conflict', 'system', day(28, 9)),
        p('review-fixed', 'system', day(28, 10)),
        p('review-fixed', 'you', day(28, 11)),
        p('stopped', 'system', day(1)),
      ],
    })
    const input = { tickets: [t], spend: [], window: resolveWindow('7d', now), project: null, kinds: null }
    const r = report({ ...input, sortBy: 'rounds' })
    const last = r.handled.days.at(-1)!
    expect(last.kinds).toEqual([
      { kind: 'review-fixed', system: 1, you: 1 },
      { kind: 'conflict', system: 1, you: 0 },
    ])
    for (const d of r.handled.days) {
      expect(d.kinds.reduce((n, k) => n + k.system, 0)).toBe(d.system)
      expect(d.kinds.reduce((n, k) => n + k.you, 0)).toBe(d.you)
    }
    const all = handledProblems(input)
    expect(all.map((x) => x.kind)).toEqual(['review-fixed', 'review-fixed', 'conflict'])
    expect(all.every((x) => x.outcome === 'landed')).toBe(true)
    expect(r.handled.latest).toEqual(all)
  })

  it('counts NEEDED YOU by (kind, move) and the sums equal the you counts (#1288)', () => {
    const m = (kind: string, move: string | null | undefined, d: Date) => {
      const q = p(kind, 'you', d)
      return move === undefined ? q : { ...q, yourMove: move }
    }
    const t = ticket({
      problems: [
        m('review-fixed', 'Approve', day(28)),
        m('review-fixed', 'Approve', day(27)),
        m('review-fixed', 'FixRefusal', day(27)),
        m('review-fixed', null, day(26)),
        m('review-fixed', undefined, day(26)),
        p('review-fixed', 'system', day(26)),
      ],
    })
    const h = run([t], { window: resolveWindow('7d', now) }).handled
    expect(h.needed.filter((n) => n.kind === 'review-fixed')).toEqual([
      { kind: 'review-fixed', move: 'Approve', count: 2 },
      { kind: 'review-fixed', move: 'FixRefusal', count: 1 },
      { kind: 'review-fixed', move: null, count: 1 },
      { kind: 'review-fixed', move: 'unknown', count: 1 },
    ])
    for (const k of h.kinds) {
      expect(h.needed.filter((n) => n.kind === k.kind).reduce((a, n) => a + n.count, 0)).toBe(k.you)
    }
  })

  it('respects the kind filter', () => {
    const t = ticket({ problems: [p('build', 'you', day(28))] })
    const r = run([t], { kinds: ['feature'], window: resolveWindow('7d', now) })
    expect(r.handled.kinds.every((k) => k.system === 0 && k.you === 0)).toBe(true)
  })
})
