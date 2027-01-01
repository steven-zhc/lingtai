import { describe, expect, it } from 'vitest'

import { adoptRefusal, caseRight, compare, decide, incomparable, liveMismatch, needsConfirming } from '../adopt.ts'
import type { CaseResult } from '../define.ts'
import { LIVE, caseOf, casesOf, liveResult, resultOf } from '../test/results.ts'

const MODEL = LIVE.model
const marks = (s: string) => [...s].map((c) => c === 'v')
const full = (...given: CaseResult[]) => resultOf({ cases: casesOf(20, ...given) })
const live = (...given: CaseResult[]) => liveResult({ cases: casesOf(20, ...given) })
const row = (now: ReturnType<typeof resultOf>, was: ReturnType<typeof resultOf> | null, model = MODEL) => {
  const { row: n, recommend } = decide(now, was, model)
  return [n, recommend]
}

describe('a case', () => {
  it.each([
    ['vvv', true],
    ['vxv', false],
    ['vxvvvv', true],
    ['vxvvvx', false],
    ['xxv', false],
    ['xxvvvv', false],
  ])('%s is right: %s', (runs, right) => expect(caseRight(marks(runs))).toBe(right))

  it('runs three times more only where exactly one of the three is wrong', () => {
    expect(['vvv', 'vxv', 'xxv', 'xxx', 'vxvv'].map((m) => needsConfirming(marks(m)))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ])
  })
})

describe('the comparison', () => {
  it('changes a case at a difference of two and wavers at one, on the first three runs', () => {
    const was = live(caseOf('align/a', 'vxx'), caseOf('align/b', 'vvv'), caseOf('align/c', 'vvv'))
    const now = full(caseOf('align/a', 'vvv'), caseOf('align/b', 'vxvvvv'), caseOf('align/c', 'xxv'))
    const c = compare(now, was)
    expect(c.shared.slice(0, 4).map((s) => s.change)).toEqual(['better', 'wavered', 'worse', 'same'])
    expect(c.overall).toBe('mixed')
    expect(compare(full(caseOf('align/a', 'vvv')), live(caseOf('align/a', 'vxx'))).overall).toBe('better')
    expect(compare(full(caseOf('align/a', 'xxv')), live()).overall).toBe('unchanged')
    expect(compare(full(caseOf('align/case-0', 'xxv')), live()).overall).toBe('worse')
    expect(compare(full(caseOf('align/case-0', 'vxvvvv')), live()).overall).toBe('unchanged')
  })

  it('takes only the cases that are the same question, and not the same name', () => {
    const c = compare(full(caseOf('align/case-0', 'vvv', { hash: 'page changed' })), live())
    expect([c.shared.length, c.nowOnly.length, c.wasOnly]).toEqual([19, 1, 1])
    const moved = compare(full(caseOf('space/new-name', 'vvv', { hash: 'hash of align/case-0' })), live())
    expect(moved.shared).toHaveLength(20)
  })

  it('is not made between two graders, with an unfinished run, or on no shared case', () => {
    expect(incomparable(full(), live())).toBeNull()
    expect(incomparable(full(), liveResult({ grader: { kind: 'code', version: 2 } }))).toContain('打分方式')
    expect(incomparable(full(), liveResult({ grader: { kind: 'model', version: 1 } }))).toContain('打分方式')
    expect(incomparable(full(), liveResult({ ended: 'interrupted' }))).toContain('没有考完')
    expect(incomparable(full(), liveResult({ cases: [caseOf('x/y', 'vvv')] }))).toContain('没有一道共同的题')
  })
})

describe('the rows', () => {
  const alone = (...given: CaseResult[]) => resultOf({ live: null, cases: casesOf(20, ...given) })

  it('1: cannot tell where the run was interrupted, whatever else it shows', () => {
    expect(row(resultOf({ ended: 'interrupted' }), live())).toEqual([1, 'unknown'])
    expect(row(resultOf({ ended: 'interrupted', live: null }), null)).toEqual([1, 'unknown'])
  })

  it('1: cannot tell where production is on a third model', () => {
    expect(row(full(), live(), 'claude-sonnet-5-6')).toEqual([1, 'unknown'])
    // On either of the two it can.
    const other = resultOf({ model: 'claude-sonnet-5-6' })
    expect(row(other, live(), MODEL)[0]).toBe(6)
    expect(row(other, live(), 'claude-sonnet-5-6')[0]).toBe(6)
  })

  it('1: cannot tell where the run in use is not to be found or not comparable', () => {
    expect(row(full(), null)).toEqual([1, 'unknown'])
    expect(row(full(), liveResult({ ended: 'interrupted' }))).toEqual([1, 'unknown'])
  })

  it('1: needs the shared cases to be 80% of each run: 16 of 20 is enough, 15 is not', () => {
    const changed = (n: number) =>
      casesOf(20, ...Array.from({ length: n }, (_, i) => caseOf(`align/case-${i}`, 'vvv', { hash: `new ${i}` })))
    expect(row(resultOf({ cases: changed(4) }), live())[0]).toBe(6)
    expect(row(resultOf({ cases: changed(5) }), live())[0]).toBe(1)
    // Of each: all 20 of this run's, and 20 of the 26 the version in use had.
    expect(row(full(), liveResult({ cases: casesOf(25) }))[0]).toBe(6)
    expect(row(full(), liveResult({ cases: casesOf(26) }))[0]).toBe(1)
  })

  it('2: not without a wrong case where nothing is in use; 5: the agent decides where all are right', () => {
    expect(row(alone(caseOf('align/a', 'vxx')), null)).toEqual([2, 'keep'])
    expect(row(alone(), null)).toEqual([5, null])
    expect(row(alone(caseOf('align/a', 'vxvvvv')), null)).toEqual([5, null])
  })

  it('3: not where the one in use had none wrong on the shared cases and this has', () => {
    // One run in three and then one of the three more: wavered only, and wrong.
    expect(row(full(caseOf('align/case-0', 'vxvvvx')), live())).toEqual([3, 'keep'])
    // A wrong case the version in use was never given does not count.
    expect(row(full(caseOf('align/new', 'xxx')), live())).toEqual([6, null])
    // Nor does one where the version in use had one wrong as well.
    expect(row(full(caseOf('align/case-0', 'vxvvvx')), live(caseOf('align/case-0', 'vxx')))[0]).toBe(6)
  })

  it('4: not where a case got worse and none got better', () => {
    const was = live(caseOf('align/a', 'xxx'), caseOf('align/b', 'vvv'))
    expect(row(full(caseOf('align/a', 'xxx'), caseOf('align/b', 'vxx')), was)).toEqual([4, 'keep'])
  })

  it('4: not where right runs fell by 5% and by three; either alone is not enough', () => {
    const wavering = (n: number, total: number) =>
      casesOf(total, ...Array.from({ length: n }, (_, i) => caseOf(`align/case-${i}`, 'vxvvvv')))
    const of = (n: number, total: number) =>
      row(resultOf({ cases: wavering(n, total) }), liveResult({ cases: casesOf(total) }))
    expect(of(3, 20)).toEqual([4, 'keep']) // 60 → 57: 5% exactly, and three
    expect(of(2, 20)).toEqual([6, null]) // 60 → 58
    expect(of(2, 10)).toEqual([6, null]) // 30 → 28: 6.7%, and only two
    expect(of(3, 21)).toEqual([6, null]) // 63 → 60: three, and 4.8%
    expect(of(7, 47)[0]).toBe(6) // 141 → 134: 4.96%
  })

  it('6: the agent decides where it is better, unchanged or mixed', () => {
    expect(row(full(), live(caseOf('align/case-0', 'vxx')))).toEqual([6, null])
    expect(row(full(), live())).toEqual([6, null])
    const was = live(caseOf('align/a', 'xxx'), caseOf('align/b', 'vvv'), caseOf('align/c', 'xxx'))
    const now = full(caseOf('align/a', 'vvv'), caseOf('align/b', 'vxx'), caseOf('align/c', 'vvv'))
    expect(row(now, was)).toEqual([6, null])
  })
})

describe('--adopt', () => {
  const present = { promptHash: 'new', model: MODEL }
  const refusal = (r: ReturnType<typeof resultOf>, over = present, at: typeof LIVE | null = LIVE, before = false) =>
    adoptRefusal(r, over, at, before)

  it('takes a finished full run of what the code has now, whatever it advised', () => {
    expect(refusal(full())).toBeNull()
    const advice = { reason: 'x', recommend: 'keep' as const, model: null, costUsd: null }
    expect(refusal(resultOf({ advice }))).toBeNull()
  })

  it('refuses a part, an unfinished run, a changed prompt and another model', () => {
    expect(refusal(resultOf({ kind: 'part' }))).toContain('只考了一部分')
    expect(refusal(resultOf({ ended: 'interrupted' }))).toContain('没有考完')
    expect(refusal(full(), { ...present, promptHash: 'newer' })).toContain('提示词又改了')
    expect(refusal(full(), { ...present, model: 'claude-sonnet-5-6' })).toContain('正式用的是 claude-sonnet-5-6')
  })

  it('refuses a run made beside another live.json, unless it was itself adopted before', () => {
    const other = { ...LIVE, run: '2027-01-08-0000' }
    expect(refusal(full(), present, other)).toContain('已经过时')
    expect(refusal(full(), present, null)).toContain('已经过时')
    expect(refusal(resultOf({ live: null }), present, LIVE)).toContain('已经过时')
    expect(refusal(full(), present, other, true)).toBeNull()
  })
})

describe('live.json beside the code', () => {
  const now = { promptHash: 'old', model: MODEL }
  it('matches a finished run of the same prompt and model, and otherwise names the command', () => {
    expect(liveMismatch(LIVE, liveResult(), now, 'layout')).toBeNull()
    for (const wrong of [
      liveMismatch(LIVE, null, now, 'layout'),
      liveMismatch(LIVE, liveResult({ ended: 'interrupted' }), now, 'layout'),
      liveMismatch(LIVE, liveResult(), { ...now, promptHash: 'new' }, 'layout'),
      liveMismatch(LIVE, liveResult(), { ...now, model: 'claude-sonnet-5-6' }, 'layout'),
    ]) {
      expect(wrong).toContain('pnpm evals layout --adopt')
    }
  })
})
