import type { Model, ModelAnswer } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { Grade, Graded } from '../src/evals/layout.ts'
import {
  budgeted,
  caseGrade,
  newLedger,
  runIdOf,
  summaryOf,
  totalOf,
  verdictOf,
  withModel,
  type SummaryInput,
} from '../src/evals/score.ts'

const g = (grade: Grade, recovered: boolean | null = null): Graded => ({ grade, recovered })

describe('caseGrade', () => {
  it('is right only when all three runs are', () => {
    expect(caseGrade(['right', 'right', 'right'])).toBe('right')
    expect(caseGrade(['right', 'miss', 'right'])).toBe('miss')
  })
  it('is a false alarm only when every wrong run was one', () => {
    expect(caseGrade(['false alarm', 'right', 'false alarm'])).toBe('false alarm')
    expect(caseGrade(['false alarm', 'right', 'no answer'])).toBe('no answer')
  })
  it('takes the first of the table among the runs', () => {
    expect(caseGrade(['wrong element', 'miss', 'not found'])).toBe('not found')
  })
})

describe('verdictOf', () => {
  it.each<Grade>(['miss', 'no answer', 'not found', 'wrong element'])('fails on a %s', (w) => {
    expect(verdictOf(['right', w], false, 1)).toBe('fails')
  })
  it('passes on one false alarm and fails on two, at a limit of 1', () => {
    expect(verdictOf(['right', 'false alarm'], false, 1)).toBe('passes')
    expect(verdictOf(['false alarm', 'false alarm'], false, 1)).toBe('fails')
  })
  it('allows none where the limit is undecided', () => {
    expect(verdictOf(['false alarm'], false, null)).toBe('fails')
  })
  it('is incomplete once halted', () => {
    expect(verdictOf(['right'], true, 1)).toBe('incomplete')
  })
  it('fails a case with a false alarm and a no answer', () => {
    expect(verdictOf([caseGrade(['false alarm', 'no answer', 'right'])], false, 1)).toBe('fails')
  })
})

const ok = (costUsd: number | null): ModelAnswer => ({ answer: { a: 'e1' }, costUsd, failure: null })

const harness = (costs: (number | null)[]) => {
  const asked: { callId: string; model: string }[] = []
  const written = new Map<string, string>()
  const inner: Model = {
    ask: (q) => {
      asked.push({ callId: q.callId, model: q.model })
      return Effect.succeed(ok(costs[Math.min(asked.length, costs.length) - 1]!))
    },
  }
  const ledger = newLedger()
  const aborts = { n: 0 }
  const model = (n = 1) =>
    budgeted(withModel(inner, 'm-x'), {
      ledger,
      abort: () => void aborts.n++,
      caseName: 'c',
      dir: `d/c/${n}`,
      write: (p, t) => Effect.sync(() => void written.set(p, t)),
      onFirstPrompt: (p) => Effect.sync(() => void written.set('snapshot', p)),
    })
  const ask = (m: Model, id = 'k') =>
    Effect.runPromise(m.ask({ prompt: 'P', schema: {}, model: 'm0', signal: new AbortController().signal, callId: id }))
  return { asked, written, ledger, aborts, model, ask }
}

describe('budgeted', () => {
  it('writes each answer with its cost, takes the snapshot once and replaces the model', async () => {
    const h = harness([0.01])
    const m = h.model()
    await h.ask(m)
    await h.ask(m)
    expect([...h.written.keys()].sort()).toEqual(['d/c/1/call-1.json', 'd/c/1/call-2.json', 'snapshot'])
    expect(JSON.parse(h.written.get('d/c/1/call-1.json')!)).toMatchObject({ costUsd: 0.01, unpriced: false })
    expect(h.asked.map((a) => a.model)).toEqual(['m-x', 'm-x'])
    expect(h.ledger.priced).toBeCloseTo(0.02)
  })

  it('counts an unpriced call as $0.10 and reports it apart', async () => {
    const h = harness([null])
    await h.ask(h.model())
    expect(h.ledger).toMatchObject({ priced: 0, unpriced: 1 })
    expect(totalOf(h.ledger)).toBeCloseTo(0.1)
    expect(JSON.parse(h.written.get('d/c/1/call-1.json')!)).toMatchObject({ costUsd: null, unpriced: true })
  })

  it('stops before the call that could pass the cap, without making it or charging for it', async () => {
    const h = harness([null])
    h.ledger.priced = 4.71
    const answer = await h.ask(h.model())
    expect(h.asked).toHaveLength(0)
    expect(h.aborts.n).toBe(1)
    expect(h.ledger.halt).toMatch(/\$5 cap/)
    expect(answer.answer).toBeNull()
    expect(totalOf(h.ledger)).toBeCloseTo(4.71)
  })

  it('makes a call that fits under the cap', async () => {
    const h = harness([0.01])
    h.ledger.priced = 4.69
    await h.ask(h.model())
    expect(h.asked).toHaveLength(1)
    expect(h.ledger.halt).toBeNull()
  })

  it('keeps the call that made the run stop in its costs, and says which case', async () => {
    const h = harness([0.45])
    await h.ask(h.model())
    expect(h.aborts.n).toBe(1)
    expect(h.ledger.halt).toBe('one call cost $0.45 in case c')
    expect(h.ledger.priced).toBeCloseTo(0.45)
    expect(h.written.has('d/c/1/call-1.json')).toBe(true)
  })

  it('does not stop at exactly $0.30', async () => {
    const h = harness([0.3])
    await h.ask(h.model())
    expect(h.ledger.halt).toBeNull()
  })
})

describe('runIdOf', () => {
  it('is the UTC minute', () => {
    expect(runIdOf(new Date('2026-12-29T09:05:59Z'))).toBe('2026-12-29-0905')
  })
})

const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  run: '2026-12-29-0905',
  commit: 'abc1234',
  model: 'claude-haiku-5-5',
  overridden: false,
  promptId: 'p123',
  measured: 'never',
  scored: [
    { name: 'a', runs: [g('right'), g('right'), g('right')] },
    { name: 'b', runs: [g('miss', true), g('right'), g('right', false)] },
    { name: 'c', runs: [g('false alarm'), g('false alarm'), g('false alarm')] },
  ],
  unfinished: [],
  heldOutRun: false,
  leftOut: 2,
  falseAlarms: 1,
  priced: 0.1234,
  unpriced: 2,
  halt: null,
  writeFailures: [],
  ...over,
})

describe('summaryOf', () => {
  it('counts what the ticket lists, and ends in the verdict', () => {
    const { text, verdict } = summaryOf(input())
    expect(verdict).toBe('fails')
    expect(text).toContain('- right: 1')
    expect(text).toContain('- miss: 1')
    expect(text).toContain('- false alarm: 1')
    expect(text).toContain('- runs differ: 1')
    expect(text).toContain('second call recovered: 1 of 2 runs')
    expect(text).toContain('left out: 2 held-out cases')
    expect(text).toContain('- b: miss')
    expect(text).toContain('priced: $0.1234')
    expect(text).toContain('unpriced calls: 2')
    expect(text).toContain('prompt: p123')
    expect(text.trimEnd().endsWith('fails')).toBe(true)
  })
  it('says --model was used', () => {
    expect(summaryOf(input({ overridden: true, model: 'm-x' })).text).toContain('--model was used')
  })
  it('is incomplete when halted, and names the cases it did not score', () => {
    const { text, verdict } = summaryOf(input({ halt: 'the $5 cap', unfinished: ['z'] }))
    expect(verdict).toBe('incomplete')
    expect(text).toContain('not scored, its runs did not finish: z')
  })
  it('is incomplete when an artifact could not be written, and says which', () => {
    const s = input({
      scored: [{ name: 'a', runs: [g('right'), g('right'), g('right')] }],
      writeFailures: ['/h/x: ENOSPC'],
    })
    const { text, verdict } = summaryOf(s)
    expect(verdict).toBe('incomplete')
    expect(text).toContain('artifacts not written (1): /h/x: ENOSPC')
  })
  it('passes with one false alarm case and nothing else wrong', () => {
    const s = input({ scored: [{ name: 'c', runs: [g('false alarm'), g('right'), g('right')] }] })
    expect(summaryOf(s).verdict).toBe('passes')
  })
})
