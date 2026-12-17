/**
 * **The tooling lines an attempt filed and blocked are the attempt's, read off its stream** (#1826, 0108 §25): the split-round
 * answer a visit carries is durable where the route's own append is best-effort, so a continuation after an account limit
 * has them, and `rerun-blocked` is the one rerun that spends no flaky run.
 */
import { describe, expect, it } from 'vitest'

import { type BlockedLine, blockedKey, isBlocked, mergeBlocked, reduceAttempt, spentAfter } from '../src/index.ts'
import { makeStream } from '../test/support.ts'

const filed = (n: number, over: Partial<BlockedLine> = {}): BlockedLine => ({
  line: n,
  sentence: `sentence ${n}`,
  useCase: 'uc',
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

  it('are laid over, never duplicated, by the same environment, use case, line and sentence', () => {
    const held = [filed(15), filed(16)]
    const merged = mergeBlocked(held, [filed(15, { ticket: '1831' })])
    expect(mergeBlocked([filed(15)], [filed(15, { line: 40, ticket: '1832' })])).toHaveLength(2)
    expect(merged.map((b) => [b.line, b.ticket])).toEqual([
      [16, '1830'],
      [15, '1831'],
    ])
    // the same words in another use case or environment are another line
    expect(blockedKey(filed(15))).not.toBe(blockedKey(filed(15, { useCase: 'other' })))
    expect(blockedKey(filed(15))).not.toBe(blockedKey(filed(15, { environment: 'ios' })))
    expect(mergeBlocked(held, [filed(15, { useCase: 'other' })])).toHaveLength(3)
  })
})

describe('what a blocked line matches (#1826)', () => {
  const scope = { environment: 'web', useCase: 'uc', line: 15 }
  it('is the same environment, use case and exact sentence', () => {
    expect(isBlocked('sentence 15', [filed(15)], scope)).toBeDefined()
    expect(isBlocked('given: users sentence 15', [filed(15)], scope)).toBeDefined()
    expect(isBlocked('sentence 15 and more', [filed(15)], scope)).toBeUndefined()
    expect(isBlocked('sentence 15', [filed(15)], { ...scope, useCase: 'b' })).toBeUndefined()
    expect(isBlocked('sentence 15', [filed(15)], { ...scope, environment: 'ios' })).toBeUndefined()
  })
  it('needs the line too, whether or not another use case shares the title', () => {
    expect(isBlocked('sentence 15', [filed(15)], scope)).toBeDefined()
    expect(isBlocked('sentence 15', [filed(15)], { ...scope, line: 40 })).toBeUndefined()
  })
  it('keeps two lines that share environment, title and sentence apart, each with its own ticket', () => {
    const a = filed(15, { ticket: '1830' })
    const b = filed(40, { ticket: '1831' })
    const held = mergeBlocked([a], [b])
    expect(held).toHaveLength(2)
    expect(isBlocked('sentence 15', held, { ...scope, line: 15 })?.ticket).toBe('1830')
    // the other line's own words, in a use case the same title: a product failure on a line nobody filed
    expect(isBlocked('sentence 15', held, { ...scope, line: 27 })).toBeUndefined()
  })
})

describe('rerun-blocked (#1826)', () => {
  const spent = { rounds: 0, newAttempts: 0, baseMerges: 0, conflictRounds: 0, stepRedos: 0, landingRetries: 0 }
  it('counts itself, and never the flaky run', () => {
    const next = { _tag: 'RerunStep', step: 'build', retry: 1, blocked: 1 } as const
    expect(spentAfter({ ...spent, casesReruns: 1 }, next)).toMatchObject({
      stepRedos: 1,
      casesReruns: 1,
      blockedReruns: 1,
    })
    expect(spentAfter(spent, next).casesReruns).toBeUndefined()
    expect(spentAfter(spent, { ...next, blocked: undefined })).toMatchObject({ casesReruns: 1 })
  })
})
