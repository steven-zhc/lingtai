import { describe, expect, it } from 'vitest'

import { SEED_LOG_TAIL, seedPartOf } from '../src/seed-log.ts'

const log = [
  '=== given: login a user signs in',
  '=== chain: login',
  'params login: user=ann',
  '[login] $ curl /session',
  'HTTP 503',
  '',
  '=== given: cart a cart has items',
  'cart: took',
  'x'.repeat(SEED_LOG_TAIL * 2),
  '',
  '=== given: other a thing exists',
  'other: took',
].join('\n')

describe("a seed's part of the log (#1825)", () => {
  it("is the part headed by the seed the step names, and no later seed's output", () => {
    const part = seedPartOf(log, 'given: login a user signs in')!
    expect(part).toContain('params login: user=ann')
    expect(part).toContain('HTTP 503')
    expect(part).not.toContain('cart: took')
    expect(part).not.toContain('other: took')
  })

  it('is the last part for the seed and sentence where the seed was given more than once', () => {
    const twice = `${log}\n\n=== given: login a user signs in\nsecond try\n`
    expect(seedPartOf(twice, 'given: login a user signs in')).toContain('second try')
  })

  it('falls back to the last part of the seed where its sentence is not the one written', () => {
    expect(seedPartOf(log, 'given: login $USER signs in')).toContain('HTTP 503')
  })

  it('is nothing for a seed the log has no part for, and for a step that is not a given', () => {
    expect(seedPartOf(log, 'given: missing a thing')).toBeNull()
    expect(seedPartOf(log, 'check: the title')).toBeNull()
  })
})
