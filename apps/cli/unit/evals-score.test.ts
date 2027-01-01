import type { Model, ModelAnswer } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type Graded,
  budgeted,
  caseRight,
  newLedger,
  runIdOf,
  runRight,
  summaryOf,
  totalOf,
  verdictOf,
  withModel,
  type SummaryInput,
} from '../src/evals/score.ts'

/** A run that came to the grader's items: the element item fails, with a reason, unless `right`. */
const g = (right: boolean, recovered: boolean | null = null, answer: 'pass' | 'fail' = 'pass'): Graded => ({
  items:
    answer === 'fail'
      ? [
          { item: 'answer', reason: 'timeout', result: 'fail' },
          { item: 'element', reason: '没有回答，不判', result: 'not judged' },
        ]
      : [
          { item: 'answer', reason: 'ok', result: 'pass' },
          { item: 'element', reason: right ? 'ok' : '要的是 `img "Logo"`，说找不到', result: right ? 'pass' : 'fail' },
        ],
  recovered,
})

describe('a run and a case', () => {
  it('is right only where every item passes', () => {
    expect(runRight(g(true))).toBe(true)
    expect(runRight(g(false))).toBe(false)
    expect(runRight(g(true, null, 'fail'))).toBe(false)
  })
  it('is right only when all three runs are', () => {
    expect(caseRight([g(true), g(true), g(true)])).toBe(true)
    expect(caseRight([g(true), g(false), g(true)])).toBe(false)
  })
})

describe('verdictOf', () => {
  it('fails where any case is not right: no wrong answer is allowed', () => {
    expect(verdictOf([true, false], false)).toBe('fails')
  })
  it('passes where every case is right', () => {
    expect(verdictOf([true, true], false)).toBe('passes')
  })
  it('is incomplete once halted, or where a write failed', () => {
    expect(verdictOf([true], true)).toBe('incomplete')
    expect(verdictOf([true], false, 1)).toBe('incomplete')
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
  eval: 'layout',
  items: { answer: '回答', element: '元素' },
  run: '2026-12-29-0905',
  commit: 'abc1234',
  model: 'claude-haiku-5-5',
  overridden: false,
  promptId: 'p123',
  measured: 'never',
  scored: [
    { name: 'align/a', runs: [g(true), g(true), g(true)] },
    { name: 'align/b', runs: [g(false, true), g(true), g(true, false)] },
    { name: 'space/c', runs: [g(true, null, 'fail'), g(true), g(true)] },
  ],
  unfinished: [],
  heldOutRun: false,
  leftOut: 2,
  priced: 0.1234,
  unpriced: 2,
  halt: null,
  writeFailures: [],
  ...over,
})

describe('summaryOf', () => {
  it('counts the cases by the item they failed, lists why, and ends in the verdict', () => {
    const { text, verdict } = summaryOf(input())
    expect(verdict).toBe('fails')
    expect(text).toContain('# layout eval 2026-12-29-0905')
    expect(text).toContain('- right: 1')
    expect(text).toContain('- answer (回答) failed: 1')
    expect(text).toContain('- element (元素) failed: 1')
    expect(text).toContain('- runs differ: 2')
    expect(text).toContain('second call recovered: 1 of 2 runs')
    expect(text).toContain('left out: 2 held-out cases')
    expect(text).toContain('- align/b: run 1: 元素: 要的是 `img "Logo"`，说找不到 | run 2: right | run 3: right')
    expect(text).toContain('- space/c: run 1: 回答: timeout')
    expect(text).not.toContain('false alarm')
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
      scored: [{ name: 'a', runs: [g(true), g(true), g(true)] }],
      writeFailures: ['/h/x: ENOSPC'],
    })
    const { text, verdict } = summaryOf(s)
    expect(verdict).toBe('incomplete')
    expect(text).toContain('artifacts not written (1): /h/x: ENOSPC')
  })
  it('passes where every case is right', () => {
    const s = input({ scored: [{ name: 'c', runs: [g(true), g(true), g(true)] }] })
    const { text, verdict } = summaryOf(s)
    expect(verdict).toBe('passes')
    expect(text).toContain('## Not right\n\nnone')
  })
})
