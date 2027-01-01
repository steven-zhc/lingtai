import { describe, expect, it } from 'vitest'

import {
  type AdoptResult,
  type CaseLike,
  type LiveRead,
  RULES,
  type RunLike,
  type Was,
  adoptRefusal,
  caseRight,
  compare,
  decide,
  incomparable,
  listOf,
  liveMismatch,
  needsConfirming,
  needsHistory,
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

describe('what code says of a full run: the six rows of ADR 0133 §7 (#2016)', () => {
  const kase = (name: string, rights: boolean[], over: Partial<CaseLike> = {}): CaseLike => ({
    name,
    hash: `h-${name}`,
    heldOut: false,
    right: caseRight(rights),
    promptHash: 'p',
    runs: rights.map((right) => ({ right, costUsd: 0.01, seconds: 1, secondCall: null })),
    ...over,
  })
  const run = (cases: CaseLike[], over: Partial<RunLike> = {}): RunLike => ({
    run: '2027-01-05-0930',
    ended: 'finished',
    model: 'claude-haiku-5-5',
    productionModel: 'claude-haiku-5-5',
    live: { model: 'claude-haiku-5-5', run: '2027-01-01-0900' },
    grader: { kind: 'code', version: 1 },
    prompt: { hash: 'aaa' },
    cases,
    ...over,
  })
  const T = [true, true, true]
  const rowOf = (now: RunLike, was: Was) => decide(now, was, compare(now, was))
  const had = (result: RunLike): Was => ({ tag: 'run', result })
  /** `n` cases, each as `rights` says. */
  const many = (n: number, rights: boolean[], prefix = 'c') =>
    Array.from({ length: n }, (_, k) => kase(`${prefix}${k}`, rights))

  it('row 1: a run that did not finish, an unreadable or missing live.json, another grader', () => {
    const was = run([kase('a', T)])
    expect(rowOf(run([kase('a', T)], { ended: 'interrupted' }), had(was))).toMatchObject({
      row: 1,
      recommend: 'unknown',
    })
    expect(rowOf(run([kase('a', T)]), { tag: 'unreadable' })).toMatchObject({
      row: 1,
      recommend: 'unknown',
      rule: 'live.json 读不了',
    })
    expect(rowOf(run([kase('a', T)]), { tag: 'missing', run: 'x' })).toMatchObject({ row: 1, recommend: 'unknown' })
    expect(rowOf(run([kase('a', T)]), had({ ...was, grader: { kind: 'code', version: 2 } }))).toMatchObject({ row: 1 })
  })

  it('row 1: production on a model that is neither the one in live.json nor the one measured', () => {
    const was = run([kase('a', T)], { model: 'claude-sonnet-5-6' })
    const now = run([kase('a', T)], { productionModel: 'claude-opus-5-6' })
    expect(rowOf(now, had(was))).toMatchObject({ row: 1, recommend: 'unknown' })
    // One of the two is enough.
    expect(
      rowOf(
        run([kase('a', T)], {
          productionModel: 'claude-sonnet-5-6',
          model: 'claude-haiku-5-5',
          live: { model: 'claude-sonnet-5-6', run: 'r' },
        }),
        had(was),
      ).row,
    ).not.toBe(1)
  })

  it('row 1 on shared cases: exactly 80% of each passes, under it does not, on both sides', () => {
    const was = run([...many(8, T, 's'), ...many(2, T, 'w')])
    // 8 shared of 10 on each side: exactly 80%.
    const at = run([...many(8, T, 's'), ...many(2, T, 'n')])
    expect(rowOf(at, had(was)).row).toBe(6)
    // 7 shared of 10.
    const under = run([...many(7, T, 's'), ...many(3, T, 'n')])
    expect(rowOf(under, had(was))).toMatchObject({ row: 1, recommend: 'unknown' })
    // This run is small and the version in use is large: the other side counts too.
    const big = run([...many(8, T, 's'), ...many(12, T, 'w')])
    expect(rowOf(run(many(8, T, 's')), had(big)).row).toBe(1)
  })

  it('row 1 with no shared case at all still says to run the version in use again', () => {
    const was = run(many(3, T, 'w'))
    const got = rowOf(run(many(3, T, 'n')), had(was))
    expect(got).toMatchObject({ row: 1, recommend: 'unknown' })
    expect(got.rule).toContain('把在用的那一版再考一次')
  })

  it('row 2: nothing in use, and any case wrong; row 5: nothing in use, none wrong', () => {
    expect(rowOf(run([kase('a', T), kase('b', [false, false, true])], { live: null }), { tag: 'none' })).toMatchObject({
      row: 2,
      recommend: 'keep',
    })
    expect(rowOf(run([kase('a', T)], { live: null }), { tag: 'none' })).toMatchObject({ row: 5, recommend: null })
  })

  it('row 3: every shared case was right and one is wrong now', () => {
    const was = run([kase('a', T), kase('b', T)])
    expect(rowOf(run([kase('a', T), kase('b', [false, false, true])]), had(was))).toMatchObject({
      row: 3,
      recommend: 'keep',
    })
  })

  it('row 3 does not fire where the version in use had a wrong case too, and a new wrong one is beside it', () => {
    const was = run([kase('a', T), kase('b', [false, false, true])])
    const now = run([kase('a', [false, false, true]), kase('b', [false, false, true])])
    expect(rowOf(now, had(was)).row).not.toBe(3)
  })

  it('row 4: 5% fewer right runs and at least 3, on both sides of each number', () => {
    // 20 cases of 3 runs: 60 right runs in use. 3 fewer is exactly 5%.
    const was = run(many(20, T))
    const fewerBy = (k: number) =>
      run(many(20, T).map((c, i) => (i < k ? kase(c.name, [true, true, false, true, true, true]) : c)))
    expect(rowOf(fewerBy(3), had(was))).toMatchObject({ row: 4, recommend: 'keep' })
    expect(rowOf(fewerBy(2), had(was)).row).toBe(6)
  })

  it('row 4: 3 runs fewer but under 5%, and 5% but only 2 runs', () => {
    // 60 cases: 180 right runs; 3 fewer is 1.7%.
    const was = run(many(60, T))
    const now = run(many(60, T).map((c, i) => (i < 3 ? kase(c.name, [true, true, false, true, true, true]) : c)))
    expect(rowOf(now, had(was)).row).toBe(6)
    // 10 cases: 30 right runs; 2 fewer is 6.7%, but under 3 runs.
    const small = run(many(10, T))
    const two = run(many(10, T).map((c, i) => (i < 2 ? kase(c.name, [true, true, false, true, true, true]) : c)))
    expect(rowOf(two, had(small)).row).toBe(6)
  })

  it('row 4 counts right runs among the first three only: a second three changes nothing', () => {
    // In use: each case wrong once in the first three and right in the second three; one case wrong throughout.
    const wasCases = [...many(20, [true, false, true, true, true, true]), kase('z', [false, false, false])]
    const was = run(wasCases)
    // 40 right first runs in use. Three cases now have two wrong among the first three: 3 fewer of 40 is 7.5%.
    const now = run(wasCases.map((c, i) => (i < 3 ? kase(c.name, [true, false, false]) : c)))
    expect(rowOf(now, had(was)).row).toBe(4)
    const comparison = compare(now, had(was))
    expect(comparison.tag === 'compared' && comparison.comparison.was.right).toBe(40)
    // Had the second three been counted, in use would have 6 right of 6 in each: the row reads the first three.
    expect(comparison.tag === 'compared' && comparison.comparison.was.runs).toBe(63)
  })

  it('row 4: a case that got worse and none better, though fewer than 3 runs', () => {
    const was = run([kase('a', T), kase('z', [false, false, false]), ...many(10, T)])
    const now = run([kase('a', [true, false, false]), kase('z', [false, false, false]), ...many(10, T)])
    const got = rowOf(now, had(was))
    expect(got).toMatchObject({ row: 4, recommend: 'keep' })
    expect(got.rule).toContain('变差')
  })

  it('row 6: nothing found, and the agent decides', () => {
    const was = run(many(10, T))
    expect(rowOf(run(many(10, T)), had(was))).toMatchObject({ row: 6, recommend: null })
  })

  it('has its numbers in RULES', () => {
    expect(RULES).toMatchObject({ sharedAtLeast: 80, fewerRunsAtLeast: 3, fewerShareAtLeast: 5 })
  })
})

describe('what --adopt refuses, and what the live.json test says (#2017)', () => {
  const present = { promptHash: 'p1', model: 'm1' }
  const result = (over: Partial<AdoptResult> = {}): AdoptResult => ({
    run: '2027-01-05-0930',
    kind: 'full',
    ended: 'finished',
    model: 'm1',
    prompt: { hash: 'p1' },
    live: null,
    ...over,
  })
  const none: LiveRead = { tag: 'none' }
  const liveOf = (run: string): LiveRead => ({ tag: 'live', live: { commit: 'c1', model: 'm1', run } })

  it('adopts the first run, made beside no live.json', () => {
    expect(adoptRefusal(result(), present, none, false)).toBeNull()
  })

  it('refuses a part, an unfinished run, a changed prompt and another model', () => {
    expect(adoptRefusal(result({ kind: 'part' }), present, none, false)).toMatch(/part/)
    expect(adoptRefusal(result({ ended: 'interrupted' }), present, none, false)).toMatch(/did not finish/)
    expect(adoptRefusal(result({ prompt: { hash: 'p0' } }), present, none, false)).toMatch(/prompt/)
    expect(adoptRefusal(result({ model: 'm0' }), present, none, false)).toMatch(/change production first/)
  })

  it('refuses a run made beside none where there is a live.json, unless it was adopted before', () => {
    const today = liveOf('2027-01-01-0900')
    expect(adoptRefusal(result(), present, today, false)).toMatch(/another live.json/)
    expect(adoptRefusal(result(), present, today, true)).toBeNull()
  })

  it('takes a run made beside the same live.json', () => {
    const today = liveOf('2027-01-01-0900')
    expect(adoptRefusal(result({ live: today.tag === 'live' ? today.live : null }), present, today, false)).toBeNull()
    expect(needsHistory(result({ live: { commit: 'c2', model: 'm1', run: '2027-01-01-0900' } }), today)).toBe(true)
  })

  it('takes the run in use again without asking the history', () => {
    expect(needsHistory(result(), liveOf('2027-01-05-0930'))).toBe(false)
  })

  it('does not call a run made beside a live.json the same as none', () => {
    expect(adoptRefusal(result({ live: { commit: 'c1', model: 'm1', run: 'x' } }), present, none, false)).toMatch(
      /another live.json/,
    )
  })

  it('knows an unreadable file only by its hash, and never by a null one', () => {
    const today: LiveRead = { tag: 'unreadable', hash: 'h1' }
    expect(adoptRefusal(result({ live: { unreadable: 'h1' } }), present, today, false)).toBeNull()
    expect(adoptRefusal(result({ live: { unreadable: 'h2' } }), present, today, false)).toMatch(/cannot be read/)
    expect(adoptRefusal(result({ live: { unreadable: null } }), present, today, false)).toMatch(/cannot be read/)
    expect(adoptRefusal(result({ live: { unreadable: null } }), present, today, true)).toBeNull()
  })

  describe('liveMismatch', () => {
    const live = JSON.stringify({ commit: 'c1', model: 'm1', run: '2027-01-05-0930' })
    const good = JSON.stringify({ kind: 'full', ended: 'finished', model: 'm1', prompt: { hash: 'p1' } })
    const says = (msg: string | null) => {
      expect(msg).not.toBeNull()
      expect(msg).toContain('pnpm evals layout --adopt')
      expect(msg).toContain('pnpm evals layout --adopt none')
    }

    it('passes with no live.json, and where all agree', () => {
      expect(liveMismatch('layout', null, null, present)).toBeNull()
      expect(liveMismatch('layout', live, good, present)).toBeNull()
    })

    it('fails on a changed prompt or form (one hash), a changed model, a missing or unfinished result', () => {
      says(liveMismatch('layout', live, good, { ...present, promptHash: 'p2' }))
      says(liveMismatch('layout', live, good, { ...present, model: 'm2' }))
      says(liveMismatch('layout', live, null, present))
      says(liveMismatch('layout', live, '{', present))
      says(liveMismatch('layout', live, JSON.stringify({ ...JSON.parse(good), ended: 'interrupted' }), present))
      says(liveMismatch('layout', live, JSON.stringify({ ...JSON.parse(good), kind: 'part' }), present))
      says(liveMismatch('layout', live, JSON.stringify({ ...JSON.parse(good), model: 'm2' }), present))
      says(liveMismatch('layout', '{"run":1}', good, present))
    })
  })
})
