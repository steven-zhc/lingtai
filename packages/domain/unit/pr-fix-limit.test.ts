/** Lingtai opens at most two pr-fixes for a PR's red CI (0131 §6 item 4): the count is the reducer's `prFixes` entries. */
import { describe, expect, it } from 'vitest'

import type { Envelope } from '../src/envelope.ts'
import { PR_FIX_LIMIT, prFixLimitReached, prFixLimitSentence, spentPrFixes } from '../src/pr-fix.ts'
import { emptyPr, prFixOpeningTransition, reducePrEvent, type PrState } from '../src/pr.ts'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)

let version = 0
const event = (type: string, data: unknown): Envelope =>
  ({
    type,
    data,
    streamId: 'pr-p-1',
    version: ++version,
    seq: BigInt(version),
    at: new Date(version * 1000),
  }) as unknown as Envelope

const opening = (head: string) => event('PrFixOpening', { headSha: head, marker: `m-${head}` })
const opened = (head: string, issue: number) => event('PrFixOpened', { headSha: head, issue })
const fold = (events: Envelope[], from: PrState = following(C)): PrState => events.reduce(reducePrEvent, from)
const following = (head: string): PrState => ({ ...emptyPr, status: 'in-progress', n: 1, following: head })

describe('the pr-fixes Lingtai has spent on a PR', () => {
  it('no events count zero, and the limit is two', () => {
    expect(PR_FIX_LIMIT).toBe(2)
    expect(spentPrFixes(following(C))).toEqual([])
    expect(prFixLimitReached(following(C), C)).toBe(false)
  })

  it('two PrFixOpened count two', () => {
    const s = fold([opening(A), opened(A, 41), opening(B), opened(B, 42)])
    expect(spentPrFixes(s)).toEqual([
      { headSha: A, issue: 41 },
      { headSha: B, issue: 42 },
    ])
    expect(prFixLimitReached(s, C)).toBe(true)
  })

  it('one PrFixOpening without its PrFixOpened plus one PrFixOpened count two', () => {
    const s = fold([opening(A), opened(A, 41), opening(B)])
    expect(spentPrFixes(s)).toEqual([
      { headSha: A, issue: 41 },
      { headSha: B, issue: null },
    ])
    expect(prFixLimitReached(s, C)).toBe(true)
    expect(prFixLimitSentence(s)).toContain('#41')
    expect(prFixLimitSentence(s)).toContain('bbbbbbb whose number was not recorded')
  })

  it('a head that holds an entry is never refused: it is finishing its own create', () => {
    const s = fold([opening(A), opened(A, 41), opening(C)])
    expect(prFixLimitReached(s, C)).toBe(false)
    expect(prFixOpeningTransition(s, { headSha: C, marker: 'x' })).toBeNull()
  })

  it('the transition appends a second pr-fix and refuses a third', () => {
    const one = fold([opening(A), opened(A, 41)], following(B))
    expect(prFixOpeningTransition(one, { headSha: B, marker: 'm' })).toMatchObject({ type: 'PrFixOpening' })
    const two = fold([opening(A), opened(A, 41), opening(B), opened(B, 42)])
    expect(prFixOpeningTransition(two, { headSha: C, marker: 'm' })).toBeNull()
  })
})
