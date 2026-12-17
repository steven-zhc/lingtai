/**
 * **The tooling lines an attempt filed and blocked are the attempt's, read off its stream** (#1826, 0108 §25): the split-round
 * answer a visit carries is durable where the route's own append is best-effort, so a continuation after an account limit
 * has them, and `rerun-blocked` is the one rerun that spends no flaky run.
 */
import { describe, expect, it } from 'vitest'

import {
  type BlockedLine,
  blockedKey,
  caseKeyOf,
  caseKeysOf,
  isBlocked,
  mergeBlocked,
  reduceAttempt,
  spentAfter,
} from '../src/index.ts'
import { makeStream } from '../test/support.ts'

const filed = (n: number, over: Partial<BlockedLine> = {}): BlockedLine => ({
  line: n,
  sentence: `sentence ${n}`,
  useCase: 'uc',
  caseKey: 'k15',
  stepIndex: 0,
  environment: 'web',
  part: 'seed',
  quote: 'refused',
  ticket: '1830',
  url: null,
  lingtaiIssue: false,
  ...over,
})

describe('blockedLines on the attempt (#1826)', () => {
  it("are read off the split round's own visit, with no route on the log", () => {
    const e = makeStream('pass-01JX')
    const state = reduceAttempt([
      e('StepStarted', {
        runId: 'pass-01JX',
        step: 'implement',
        round: 1,
        lineRound: {
          role: 'code',
          lines: [
            { line: 12, cause: 'code', why: 'x' },
            { line: 15, cause: 'tooling', why: 'y', blocked: filed(15) },
          ],
        },
      }),
    ])
    expect(state.blockedLines).toEqual([filed(15)])
  })

  it('are laid over, never duplicated, by the same environment, use case, case and sentence', () => {
    const held = [filed(15), filed(16, { caseKey: 'k16' })]
    const merged = mergeBlocked(held, [filed(15, { ticket: '1831' })])
    // a line filed again from another place in the file is still the same line
    expect(mergeBlocked([filed(15)], [filed(15, { line: 40, ticket: '1832' })])).toEqual([
      filed(15, { line: 40, ticket: '1832' }),
    ])
    expect(merged.map((b) => [b.sentence, b.ticket])).toEqual([
      ['sentence 16', '1830'],
      ['sentence 15', '1831'],
    ])
    // the same words in another use case, environment or case are another line
    expect(blockedKey(filed(15))).not.toBe(blockedKey(filed(15, { useCase: 'other' })))
    expect(blockedKey(filed(15))).not.toBe(blockedKey(filed(15, { environment: 'ios' })))
    expect(blockedKey(filed(15))).not.toBe(blockedKey(filed(15, { caseKey: 'other' })))
    expect(mergeBlocked(held, [filed(15, { useCase: 'other' })])).toHaveLength(3)
    // and the same sentence at another step of the same case
    expect(blockedKey(filed(15))).not.toBe(blockedKey(filed(15, { stepIndex: 3 })))
  })
})

describe('what a blocked line matches (#1826)', () => {
  const scope = { environment: 'web', useCase: 'uc', caseKey: 'k15', stepIndex: 0 }
  it('is the same environment, use case and exact sentence', () => {
    expect(isBlocked('sentence 15', [filed(15)], scope)).toBeDefined()
    expect(isBlocked('given: users sentence 15', [filed(15)], scope)).toBeDefined()
    expect(isBlocked('sentence 15 and more', [filed(15)], scope)).toBeUndefined()
    expect(isBlocked('sentence 15', [filed(15)], { ...scope, useCase: 'b' })).toBeUndefined()
    expect(isBlocked('sentence 15', [filed(15)], { ...scope, environment: 'ios' })).toBeUndefined()
  })
  it('needs the case itself, never where it stands: a same-titled case slid onto its line is not it', () => {
    expect(isBlocked('sentence 15', [filed(15)], scope)).toBeDefined()
    expect(isBlocked('sentence 15', [filed(15)], { ...scope, caseKey: 'another case, same title' })).toBeUndefined()
    // an old record that never said its case matches nothing
    expect(isBlocked('sentence 15', [filed(15, { caseKey: '' })], { ...scope, caseKey: '' })).toBeUndefined()
  })
  it('keeps two same-titled cases that share a sentence apart, each with its own ticket', () => {
    const a = filed(15, { ticket: '1830', caseKey: 'a' })
    const b = filed(40, { ticket: '1831', caseKey: 'b', sentence: 'sentence 15' })
    const held = mergeBlocked([a], [b])
    expect(held).toHaveLength(2)
    expect(isBlocked('sentence 15', held, { ...scope, caseKey: 'a' })?.ticket).toBe('1830')
    expect(isBlocked('sentence 15', held, { ...scope, caseKey: 'b' })?.ticket).toBe('1831')
    // a third, same-titled case nobody filed: a product failure
    expect(isBlocked('sentence 15', held, { ...scope, caseKey: 'c' })).toBeUndefined()
  })
  it('takes two cases that agree in every word for one case, and the same sentence twice in one case for two steps', () => {
    const words = { name: 'uc', steps: [{ name: 'sentence 15' }, { name: 'edit' }, { name: 'sentence 15' }] }
    // the keys are the ones production makes: cases of the same words have the same key, wherever they stand
    expect(
      caseKeysOf([
        { ...words, line: 3 },
        { ...words, line: 9 },
      ]),
    ).toEqual([caseKeyOf(words), caseKeyOf(words)])
    const caseKey = caseKeyOf(words)
    const a = filed(15, { ticket: '1830', caseKey, stepIndex: 0 })
    expect(isBlocked('sentence 15', [a], { ...scope, caseKey })?.ticket).toBe('1830')
    // a case of other words is not it
    expect(isBlocked('sentence 15', [a], { ...scope, caseKey: caseKeyOf({ ...words, name: 'other' }) })).toBeUndefined()
    // the first "sentence 15" blocked is not the second
    expect(isBlocked('sentence 15', [a], { ...scope, caseKey, stepIndex: 2 })).toBeUndefined()
    // a record that never said its step matches nothing
    expect(isBlocked('sentence 15', [filed(15, { stepIndex: -1 })], { ...scope, stepIndex: -1 })).toBeUndefined()
  })
})

describe('a blocked rerun is held by its own durable row (#1826)', () => {
  it('restores the lines it was bought by with its ordinal, with no route on the log', () => {
    const e = makeStream('pass-01JX')
    const state = reduceAttempt([
      e('StepRedone', {
        runId: 'pass-01JX',
        step: 'build',
        rerun: 1,
        said: 'red',
        waitMs: 0,
        cause: 'acceptance-blocked',
        blocked: 1,
        blockedLines: [filed(15)],
      }),
    ])
    expect(state.blockedReruns).toBe(1)
    expect(state.blockedLines).toEqual([filed(15)])
  })
})

describe('a flaky rerun beside a filed line keeps the line on its own durable row (#1826)', () => {
  it('restores the lines and spends the flaky run, with no route on the log', () => {
    const e = makeStream('pass-01JX')
    const state = reduceAttempt([
      e('StepRedone', {
        runId: 'pass-01JX',
        step: 'build',
        rerun: 1,
        said: 'red',
        waitMs: 0,
        cause: 'acceptance-flaky',
        blockedLines: [filed(15)],
      }),
    ])
    expect(state).toMatchObject({ casesReruns: 1, stepRedos: 1, blockedLines: [filed(15)] })
  })
})

describe('rerun-blocked (#1826)', () => {
  const spent = { rounds: 0, newAttempts: 0, baseMerges: 0, conflictRounds: 0, stepRedos: 0, landingRetries: 0 }
  it('counts itself, and never the flaky run', () => {
    const next = { _tag: 'RerunStep', step: 'build', retry: 1, blocked: 1 } as const
    expect(spentAfter({ ...spent, casesReruns: 1 }, next)).toMatchObject({ casesReruns: 1, blockedReruns: 1 })
    expect(spentAfter(spent, next).casesReruns).toBeUndefined()
    // and never a step redo: three blocked reruns leave the flaky run offered (#1826)
    expect(spentAfter({ ...spent, stepRedos: 1 }, next).stepRedos).toBe(1)
    expect(spentAfter(spent, { ...next, blocked: undefined })).toMatchObject({ casesReruns: 1 })
  })
})
