import type { SpendRow } from '@lingtai/projector'
/**
 * `billOf` and `billText`, the one classifier and one formatter every reader
 * of `spend` goes through (`#498`).
 */
import { describe, expect, it } from 'vitest'

import {
  addBill,
  billHasAny,
  billOf,
  billText,
  billTitle,
  emptyBill,
  PURPOSES,
  spendChip,
  totalBill,
  unknownBill,
  withNoSpendFallback,
} from '../src/lib/spend.ts'

function row(over: Partial<SpendRow> = {}): SpendRow {
  return {
    seq: '1',
    at: new Date('2026-09-10T00:00:00Z'),
    streamId: 'pass-1',
    ticket: 'ticket-pin-1',
    project: 'pin',
    pass: 'pass-1',
    purpose: 'Action',
    step: 'proposed',
    action: 'build',
    round: 0,
    runtime: 'claude-code',
    turns: 1,
    durationMs: 1000,
    costUsd: 0.1,
    usage: [],
    estimatedUsd: null,
    estimateFetched: null,
    grant: null,
    kind: null,
    ...over,
  }
}

describe('billOf sorts every row into exactly one of six purposes', () => {
  it('puts an Action at round 0 in Work', () => {
    const bills = billOf([row({ round: 0, costUsd: 1.0 })])
    expect(bills.Work.reportedCents).toBe(100)
    expect(bills.Answering.reportedRuns).toBe(0)
  })

  it('puts an Action at round 1 or above in Answering, never in Work', () => {
    const bills = billOf([row({ round: 1, costUsd: 2.0 }), row({ round: 3, costUsd: 0.5 })])
    expect(bills.Work.reportedRuns).toBe(0)
    expect(bills.Answering.reportedCents).toBe(250)
  })

  /**
   * `#506`'s own failure scenario: a pass that buys no refusal fix at all still
   * writes an `implement` and a `review` `RunSpent` at round 0, and both must
   * sum into Work rather than the second overwriting the first — the bug a
   * `task_view.repair_costs` column (keyed `run#fix0`) had, and `spend` never
   * did, because `billOf` sums rather than assigns.
   */
  it('sums every round-0 Action rather than letting one overwrite another', () => {
    const bills = billOf([
      row({ action: 'write the change', round: 0, costUsd: 0.42 }),
      row({ action: 'reviewer', round: 0, costUsd: 1.25 }),
    ])
    expect(bills.Answering.reportedCents).toBe(0)
    expect(bills.Work.reportedCents).toBe(167)
  })

  it('puts Judge, Triage and Discussion in their own purpose, untouched by round', () => {
    const judge = billOf([row({ purpose: 'Judge', round: null, costUsd: 1.5 })])
    const triage = billOf([row({ purpose: 'Triage', round: null, costUsd: 0.75 })])
    const discussion = billOf([row({ purpose: 'Discussion', round: null, costUsd: 0.25 })])
    expect(judge.Judge.reportedCents).toBe(150)
    expect(triage.Triage.reportedCents).toBe(75)
    expect(discussion.Discussion.reportedCents).toBe(25)
  })

  it('counts every purpose at once, each in its own bucket', () => {
    const bills = billOf([
      row({ purpose: 'Action', round: 0, costUsd: 1 }),
      row({ purpose: 'Action', round: 1, costUsd: 1 }),
      row({ purpose: 'Judge', round: null, costUsd: 1 }),
      row({ purpose: 'Triage', round: null, costUsd: 1 }),
      row({ purpose: 'Discussion', round: null, costUsd: 1 }),
      // A PR's conflict agent: no ticket, no pass (#1313), filed as `PR`.
      row({
        purpose: 'Pr',
        streamId: 'pr-pin-1',
        ticket: null,
        pass: null,
        step: null,
        action: null,
        round: null,
        costUsd: 1,
      }),
    ])
    for (const p of PURPOSES) expect(bills[p].reportedRuns).toBe(1)
  })
})

describe('billOf splits a row into reported, estimated or unknown', () => {
  it('counts a row with a reported figure as reported, rounded to the cent once', () => {
    const bills = billOf([row({ costUsd: 0.1 }), row({ costUsd: 0.2 })])
    expect(bills.Work).toEqual({ ...emptyBill(), reportedCents: 30, reportedRuns: 2 })
  })

  it('counts a row with no reported figure and no rate card as unknown, never as $0', () => {
    const bills = billOf([row({ costUsd: null })])
    expect(bills.Work).toMatchObject({
      reportedCents: 0,
      reportedRuns: 0,
      estimates: [],
      unknown: 1,
      why: ['no usage reported'],
    })
  })

  it('reads the stored estimate of a row with no reported figure, never into reportedCents', () => {
    const bills = billOf([row({ costUsd: null, runtime: 'codex', estimatedUsd: 0.42, estimateFetched: false })])
    expect(bills.Work).toEqual({ ...emptyBill(), estimates: [0.42] })
  })

  it('counts a row with no stored estimate as unknown and never invents a price', () => {
    const bills = billOf([row({ costUsd: null })])
    expect(bills.Work.estimates).toEqual([])
    expect(bills.Work.unknown).toBe(1)
  })
})

describe('addBill and totalBill', () => {
  it('adds two bills field by field', () => {
    const a = { ...emptyBill(), reportedCents: 100, reportedRuns: 1, estimates: [0.5], unknown: 2, why: ['x', 'y'] }
    const b = { ...emptyBill(), reportedCents: 50, reportedRuns: 1, estimates: [0.25], unknown: 1, why: ['z'] }
    expect(addBill(a, b)).toEqual({
      ...emptyBill(),
      reportedCents: 150,
      reportedRuns: 2,
      estimates: [0.5, 0.25],
      unknown: 3,
      why: ['x', 'y', 'z'],
    })
  })

  it('reduces every purpose into one bill', () => {
    const bills = billOf([
      row({ round: 0, costUsd: 1 }),
      row({ round: 1, costUsd: 2 }),
      row({ purpose: 'Judge', round: null, costUsd: 3 }),
    ])
    expect(totalBill(bills)).toEqual({ ...emptyBill(), reportedCents: 600, reportedRuns: 3 })
  })

  it('an empty bill totals to nothing', () => {
    expect(totalBill(billOf([]))).toEqual(emptyBill())
  })
})

describe('billText renders the one table every reader shows', () => {
  it('says "—" for a bill with nothing reported and nothing unknown', () => {
    expect(billText(emptyBill())).toBe('—')
  })

  it('says a zero estimate rather than nothing for a priced row', () => {
    expect(billText({ ...emptyBill(), estimates: [0] })).toBe('~$0.00 est.')
  })

  it('says the dollar figure for a bill with only reported rows', () => {
    expect(billText(billOf([row({ costUsd: 3.1 })]).Work)).toBe('$3.10')
  })

  it('says the figure plus the unknown count, never $0.00, when both are present', () => {
    const bills = billOf([row({ costUsd: 3.1 }), row({ costUsd: null })])
    const text = billText(bills.Work)
    expect(text).toBe('$3.10 + 1 unpriced')
    expect(text).not.toContain('$0.00')
  })

  it('says unknown rather than $0.00 when nothing at all was reported', () => {
    const bills = billOf([row({ costUsd: null }), row({ costUsd: null })])
    const text = billText(bills.Work)
    expect(text).toBe('2 unpriced')
    expect(text).not.toContain('$0.00')
  })

  it('adds an estimate after the figure and never into it', () => {
    const bills = billOf([row({ costUsd: 3.1 }), row({ costUsd: null, estimatedUsd: 0.5, estimateFetched: false })])
    expect(billText(bills.Work)).toBe('$3.10 + ~$0.50 est.')
  })

  it('pins the estimate arms with unknown runs', () => {
    const est = { ...emptyBill(), reportedCents: 310, reportedRuns: 1, estimates: [0.5], unknown: 2 }
    expect(billText(est)).toBe('$3.10 + ~$0.50 est. + 2 unpriced')
    expect(billText({ ...est, reportedCents: 0, reportedRuns: 0, estimates: [0.42] })).toBe('~$0.42 est. + 2 unpriced')
  })

  it('says the fetched-prices note only when asked', () => {
    const fetched = { costUsd: null, estimatedUsd: 0.5, estimateFetched: true }
    const bill = billOf([row(fetched), row(fetched)]).Work
    expect(billText(bill)).toBe('~$1.00 est.')
    expect(billText(bill, { fetchedNote: true })).toBe('~$1.00 est. (2 at fetched LiteLLM prices)')
  })

  /**
   * A row with no reported figure and no unknown count — every row priced by
   * the rate card — used to fall through `billText`'s first two arms and hit
   * the `—` meant for a bill with nothing in it at all, dropping a priced run
   * on the floor: `billHasAny` agreed, since it only asked about `reportedRuns`
   * and `unknown`, so the pill that would have shown it never rendered either.
   */
  it('shows the estimate alone when nothing was reported and nothing is unknown', () => {
    const bills = billOf([row({ costUsd: null, estimatedUsd: 0.42, estimateFetched: false })])
    expect(bills.Work).toEqual({ ...emptyBill(), estimates: [0.42] })
    expect(billText(bills.Work)).toBe('~$0.42 est.')
    expect(billHasAny(bills.Work)).toBe(true)
  })
})

describe('unknownBill and withNoSpendFallback', () => {
  it('unknownBill credits unknown runs and nothing else', () => {
    expect(unknownBill(2)).toEqual({
      ...emptyBill(),
      unknown: 2,
      why: ['no spend recorded for this attempt', 'no spend recorded for this attempt'],
    })
  })

  /**
   * A ticket like `ticket-lingtai-89` whose runs predate `RunSpent`: `billOf`
   * reduces its (empty) rows to five empty bills, which reads as nothing spent
   * rather than as unknown. `withNoSpendFallback` is the one place every
   * reader (the card, the task page) takes that fallback, credited to
   * Work since neither carries a per-attempt repair flag to split it by.
   */
  it('credits Work with one unknown run per attempt when spend has nothing at all', () => {
    const bills = withNoSpendFallback(billOf([]), 2, [])
    expect(bills.Work).toEqual(unknownBill(2))
    expect(bills.Answering).toEqual(emptyBill())
  })

  it('does nothing for a ticket that never ran', () => {
    expect(withNoSpendFallback(billOf([]), 0, [])).toEqual(billOf([]))
  })

  /**
   * The old test here asserted the opposite — that a `Judge` row with no
   * `Action` row beside it made the fallback a no-op — which was the bug
   * (`#498`'s review): a ticket with 3 attempts and only a `Judge` row has
   * contributed *no* `Action` row for *any* attempt, so all three are still
   * unaccounted, regardless of Judge having data of its own.
   */
  it('still credits every unaccounted attempt when another purpose already has data', () => {
    const rows = [row({ purpose: 'Judge', pass: null, round: null, costUsd: 1 })]
    const bills = withNoSpendFallback(billOf(rows), 3, rows)
    expect(bills.Work).toMatchObject({ reportedCents: 0, reportedRuns: 0, estimates: [], unknown: 3 })
    expect(bills.Judge.reportedCents).toBe(100)
  })

  /**
   * One attempt (`pass-1`) reported an `Action` row; the other (`pass-2`) did
   * not. The straddling case the review named: a ticket whose later attempt
   * appended `RunSpent` and whose earlier one did not must still show the
   * earlier one as unknown, not silently accounted for by the later one.
   */
  it('credits only the attempts with no Action row of their own, when some attempts do have one', () => {
    const rows = [row({ pass: 'pass-1', round: 0, costUsd: 1 })]
    const bills = withNoSpendFallback(billOf(rows), 2, rows)
    expect(bills.Work).toMatchObject({ reportedCents: 100, reportedRuns: 1, estimates: [], unknown: 1 })
  })

  it('does nothing when every attempt already has its own Action row', () => {
    const rows = [row({ pass: 'pass-1', round: 0, costUsd: 1 }), row({ pass: 'pass-2', round: 1, costUsd: 0.5 })]
    const bills = billOf(rows)
    expect(withNoSpendFallback(bills, 2, rows)).toEqual(bills)
  })

  /**
   * `#509`'s own arithmetic: a continuation's `Action` rows carry the same
   * `pass` as the attempt they continue, so `accounted` stays 1 across both
   * approvals. The bug was `task_view.attempts` reading 2 for this ticket —
   * fixed in the reducer, not here — so this pins that the fallback would have
   * added a phantom unknown run had the count stayed wrong.
   */
  it('adds no unknown run when attempts agrees with the one pass that reported, but does once attempts over-counts', () => {
    const rows = [row({ pass: 'pass-A', round: 0, costUsd: 4.21 })]
    const bills = billOf(rows)
    expect(withNoSpendFallback(bills, 1, rows)).toEqual(bills)
    expect(withNoSpendFallback(bills, 2, rows).Work).toMatchObject({
      reportedCents: 421,
      reportedRuns: 1,
      estimates: [],
      unknown: 1,
    })
  })
})

describe('spendChip', () => {
  /**
   * `loadBoard`'s empty-tasks path never attempts the reducer, so it has no lag
   * to report — a fact that used to be indistinguishable from a reducer that ran
   * and could not read its lag, which sent an operator to rebuild a
   * projection nothing had asked anything of (`#498`'s review).
   */
  it('reads a skipped reduce as nothing spent, never as a failure', () => {
    const chip = spendChip({ lag: null, skipped: true })
    expect(chip).toMatchObject({ current: true, tone: 'idle', label: 'nothing spent' })
    expect(chip.title).not.toContain('rebuild')
  })

  it('still reads a bare null lag as a failure, when the reducer was not skipped', () => {
    const chip = spendChip({ lag: null })
    expect(chip).toMatchObject({ current: false, tone: 'warn', label: 'unknown' })
  })
})

describe('an unpriced run shows its tokens, never $0 and never unknown (#1604)', () => {
  const copilot = [{ tokens: { fresh: 71_596, cacheRead: 230_912, cacheWrite: 0, output: 3_401 } }]
  const codex = [
    {
      model: 'gpt-6-sol',
      modelFrom: 'config' as const,
      tokens: { fresh: 24_394, cacheRead: 261_888, output: 1_196, reasoning: 1_621 },
    },
  ]

  it('narrow: the tokens alone when nothing was priced', () => {
    const bill = billOf([row({ costUsd: null, usage: copilot })]).Work
    expect(bill.why).toEqual(['no model recorded'])
    expect(billText(bill)).toBe('302k in · 3.4k out')
  })

  it('narrow: sums both unpriced runs, and keeps money apart in a mixed bill', () => {
    const bills = billOf([
      row({ costUsd: 3.1 }),
      row({ costUsd: null, usage: [{ tokens: { fresh: 306_000, output: 4_000 } }] }),
    ])
    expect(billText(bills.Work)).toBe('$3.10 + 306k in · 4k out unpriced')
    const two = billOf([
      row({ costUsd: null, usage: copilot }),
      row({ costUsd: null, runtime: 'codex', usage: codex }),
    ]).Work
    expect(billText(two)).toBe('588k in · 6.2k out')
    expect(billText(two)).not.toContain('$0')
    expect(billText(two)).not.toContain('unknown')
  })

  it('wide: the breakdown and the model', () => {
    const bill = billOf([row({ costUsd: null, usage: copilot })]).Work
    expect(billText(bill, { width: 'wide' })).toBe(
      'fresh 71,596 · cache read 230,912 · cache write 0 · output 3,401 · model auto',
    )
  })

  it('word: the word, with the figure and reason in the title', () => {
    const bill = billOf([row({ costUsd: null, usage: copilot })]).Work
    expect(billText(bill, { width: 'word' })).toBe('unpriced')
    expect(billText({ ...bill, reportedCents: 310, reportedRuns: 1 }, { width: 'word' })).toBe('$3.10 + 1 unpriced')
    expect(billTitle(bill)).toContain('model chosen by the agent; it does not say which')
  })

  it('names the model with no rate in the title, one line per entry', () => {
    const bill = billOf([row({ costUsd: null, runtime: 'codex', usage: [...copilot, ...codex] })]).Work
    const lines = billTitle(bill)!.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('gpt-6-sol is not on the rate card, which refreshes daily')
  })

  it('does not say a listed model is off the card because another entry made the row unpriced', () => {
    const sonnet = [{ model: 'claude-sonnet-5', tokens: { fresh: 5, output: 1 } }]
    const bill = billOf([row({ costUsd: null, runtime: 'codex', usage: [...sonnet, ...codex] })]).Work
    const lines = billTitle(bill)!.split('\n')
    expect(lines[0]).toContain('claude-sonnet-5:')
    expect(lines[0]).not.toContain('not on the rate card')
    expect(lines[1]).toContain('gpt-6-sol is not on the rate card, which refreshes daily')
  })

  it('a run with no usage and a run with no row stay the word, beside the tokens as + N unpriced', () => {
    const bill = addBill(billOf([row({ costUsd: null, usage: copilot })]).Work, unknownBill(1))
    expect(billText(bill)).toBe('302k in · 3.4k out + 1 unpriced')
    expect(billText(billOf([row({ costUsd: null, usage: [] })]).Work)).toBe('unpriced')
    expect(billText(unknownBill(1))).toBe('unpriced')
    expect(billTitle(unknownBill(1))).toBe('no spend recorded for this attempt')
    expect(billTitle(billOf([row({ costUsd: null, usage: [] })]).Work)).toBe('no usage reported')
  })

  it('a bill with no unpriced run has no ⓘ', () => {
    expect(billTitle(billOf([row({ costUsd: 1 })]).Work)).toBeUndefined()
  })
})
