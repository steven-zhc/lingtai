import { describe, expect, it } from 'vitest'

import {
  type CaseLike,
  RULES,
  type RunLike,
  type Was,
  caseRight,
  compare,
  incomparable,
  listOf,
  needsConfirming,
} from '../adopt.ts'

describe('the rule of three runs and three more (ADR 0133 §7)', () => {
  it('has the numbers in one place', () => {
    expect(RULES).toMatchObject({ runsPerCase: 3, confirmRuns: 3 })
  })

  it.each([
    [[true, true, true], false, true],
    [[true, false, true], true, false],
    [[false, true, true], true, false],
    [[false, false, true], false, false],
    [[false, true, false], false, false],
    [[false, false, false], false, false],
  ])('first three %j: confirm %s, right %s before any more', (runs, confirm, right) => {
    expect(needsConfirming(runs)).toBe(confirm)
    expect(caseRight(runs)).toBe(right)
  })

  it('is right where one of three is wrong and the three more are all right', () => {
    expect(caseRight([true, false, true, true, true, true])).toBe(true)
  })

  it.each([
    [[true, false, true, true, true, false]],
    [[true, false, true, false, false, false]],
    [[false, false, true, true, true, true]],
    [[false, false, false, true, true, true]],
  ])('is wrong on %j', (runs) => {
    expect(caseRight(runs)).toBe(false)
  })

  it('asks for no more once the three more are there', () => {
    expect(needsConfirming([true, false, true, true, true, true])).toBe(false)
  })
})

describe('comparing two runs (ADR 0133 §7, #2015)', () => {
  const runOf = (...rights: boolean[]) =>
    rights.map((right) => ({ right, costUsd: 0.01, seconds: 1, secondCall: null }))
  const kase = (name: string, rights: boolean[], over: Partial<CaseLike> = {}): CaseLike => ({
    name,
    hash: `h-${name}`,
    heldOut: false,
    right: caseRight(rights),
    promptHash: 'p',
    runs: runOf(...rights),
    ...over,
  })
  const run = (cases: CaseLike[], over: Partial<RunLike> = {}): RunLike => ({
    run: '2027-01-05-0930',
    ended: 'finished',
    model: 'claude-haiku-5-5',
    grader: { kind: 'code', version: 1 },
    prompt: { hash: 'aaa' },
    cases,
    ...over,
  })
  const listed = (was: CaseLike, now: CaseLike) => listOf(was, now)

  it('sorts by a difference of two, one and none among the first three runs', () => {
    expect(listed(kase('a', [false, false, true, false, false, false]), kase('a', [true, true, true]))).toBe('better')
    expect(listed(kase('a', [true, true, true]), kase('a', [false, true, false]))).toBe('worse')
    // One more right run, and the case was right and is right: only a wavering.
    expect(listed(kase('a', [true, true, true]), kase('a', [true, true, true]))).toBeNull()
    expect(listed(kase('a', [true, false, true, true, true, true]), kase('a', [true, true, true]))).toBe('wavered')
    expect(listed(kase('a', [false, false, false]), kase('a', [false, false, false]))).toBe('bothWrong')
  })

  it('puts 3 of 3 and then 2 of 3 with a second three that fails in newly wrong, and not in wavered', () => {
    const was = kase('a', [true, true, true])
    const now = kase('a', [true, false, true, true, false, true])
    expect(now.right).toBe(false)
    expect(listOf(was, now)).toBe('newlyWrong')
  })

  it('catches a newly wrong case with no difference at all', () => {
    const was = kase('a', [true, false, true, true, true, true])
    const now = kase('a', [true, false, true, true, false, true])
    expect(listOf(was, now)).toBe('newlyWrong')
  })

  it('does the same the other way for newly right', () => {
    const was = kase('a', [true, false, true, true, false, true])
    const now = kase('a', [true, true, true])
    expect(listOf(was, now)).toBe('newlyRight')
    expect(
      listOf(kase('a', [true, false, true, true, false, true]), kase('a', [true, false, true, true, true, true])),
    ).toBe('newlyRight')
  })

  it('says the whole run is better, worse, mixed or unchanged from better and worse alone', () => {
    const was = run([kase('a', [false, false, true]), kase('b', [true, true, true]), kase('c', [true, true, true])])
    const word = (now: CaseLike[]) => {
      const c = compare(run(now), { tag: 'run', result: was })
      return c.tag === 'compared' ? c.comparison.overall : c.tag
    }
    expect(word([kase('a', [true, true, true]), kase('b', [true, true, true]), kase('c', [true, true, true])])).toBe(
      'better',
    )
    expect(
      word([kase('a', [false, false, true]), kase('b', [true, false, false]), kase('c', [true, true, true])]),
    ).toBe('worse')
    expect(word([kase('a', [true, true, true]), kase('b', [false, false, true]), kase('c', [true, true, true])])).toBe(
      'mixed',
    )
    // A newly wrong case does not make the run worse by itself (§7).
    expect(
      word([
        kase('a', [false, false, true]),
        kase('b', [true, false, true, true, false, true]),
        kase('c', [true, true, true]),
      ]),
    ).toBe('unchanged')
  })

  it('compares the cases both have by hash, and lists the wrong ones it has no case for apart', () => {
    const was = run([kase('a', [true, true, true])])
    const now = run([
      kase('a', [true, true, true]),
      kase('x', [false, false, false]),
      kase('y', [true, true, true]),
      kase('h', [false, false, false], { heldOut: true }),
    ])
    const c = compare(now, { tag: 'run', result: was })
    if (c.tag !== 'compared') throw new Error('not compared')
    expect(c.comparison.shared.map((s) => s.name)).toEqual(['a'])
    expect(c.comparison.notShared).toEqual([
      { name: 'x', heldOut: false },
      { name: 'h', heldOut: true },
    ])
  })

  it('counts a case held out since the other run as held out', () => {
    const c = compare(run([kase('a', [true, true, true], { heldOut: true })]), {
      tag: 'run',
      result: run([kase('a', [true, true, true])]),
    })
    if (c.tag !== 'compared') throw new Error('not compared')
    expect(c.comparison.shared[0]!.heldOut).toBe(true)
  })

  it('counts a case held out since the other run as held out on both sides of the summary', () => {
    const c = compare(run([kase('a', [true, true, true], { heldOut: true })]), {
      tag: 'run',
      result: run([kase('a', [true, true, true])]),
    })
    if (c.tag !== 'compared') throw new Error('not compared')
    expect(c.comparison.was.heldOut).toBe(1)
    expect(c.comparison.now.heldOut).toBe(1)
  })

  it('does not say the form changed where the other result is format 1, whose prompt hash is unknown', () => {
    const c = compare(run([kase('a', [true, true, true], { promptHash: 'q' })]), {
      tag: 'run',
      result: run([kase('a', [true, true, true], { promptHash: null })]),
    })
    if (c.tag !== 'compared') throw new Error('not compared')
    expect(c.comparison.shared[0]!.formChanged).toBe(false)
  })

  it('does not compare a cost where a call has no price, and a different model is no reason', () => {
    const priceless = kase('a', [true, true, true], {
      runs: [{ right: true, costUsd: null, seconds: 1, secondCall: null }, ...runOf(true, true)],
    })
    const c = compare(run([priceless], { model: 'claude-other-1' }), {
      tag: 'run',
      result: run([kase('a', [true, true, true])]),
    })
    if (c.tag !== 'compared') throw new Error('not compared')
    expect(c.comparison.costComparable).toBe(false)
    expect(c.comparison.now.costUsd).toBeNull()
    expect(c.comparison.model).toBe('claude-other-1')
    expect(c.comparison.againstModel).toBe('claude-haiku-5-5')
  })

  it('says the prompt was sent in another form where the hash is the same and the sent hash is not', () => {
    const c = compare(run([kase('a', [true, true, true], { promptHash: 'q' })]), {
      tag: 'run',
      result: run([kase('a', [true, true, true])]),
    })
    if (c.tag !== 'compared') throw new Error('not compared')
    expect(c.comparison.shared[0]!.formChanged).toBe(true)
  })

  describe('what makes two runs incomparable', () => {
    const base = run([kase('a', [true, true, true])])
    it.each([
      [
        'this run did not finish',
        run([kase('a', [true])], { ended: 'interrupted' }),
        { tag: 'run', result: base } as Was,
        '这次没有考完',
      ],
      ['live.json cannot be read', base, { tag: 'unreadable' } as Was, 'live.json 读不了'],
      ['the named run is not there', base, { tag: 'missing', run: '2027-01-01-0000' } as Was, '2027-01-01-0000'],
      [
        'the named run did not finish',
        base,
        { tag: 'run', result: run([kase('a', [true])], { ended: 'interrupted' }) } as Was,
        '没有考完',
      ],
      [
        'another grader version',
        base,
        { tag: 'run', result: run([kase('a', [true])], { grader: { kind: 'code', version: 2 } }) } as Was,
        '评分不一样',
      ],
      ['no case is shared', base, { tag: 'run', result: run([kase('z', [true, true, true])]) } as Was, '没有一道题'],
    ])('%s', (_, now, was, says) => {
      const reason = incomparable(now, was)
      expect(reason).toContain(says)
      const c = compare(now, was)
      expect(c.tag).toBe('cannot')
    })

    it('has none where nothing is named at all: there is nothing to compare', () => {
      expect(compare(base, { tag: 'none' })).toEqual({ tag: 'none' })
    })
  })
})
