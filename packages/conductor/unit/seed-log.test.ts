import { describe, expect, it } from 'vitest'

import { SEED_LOG_TAIL, invocationIn, seedPartOf } from '../src/seed-log.ts'

const log = [
  '=== given: login a user signs in',
  'seed invocation: aaaa-1',
  '=== chain: login',
  'params login: user=ann',
  '[login] $ curl /session',
  'HTTP 503',
  '',
  '=== given: cart a cart has items',
  'seed invocation: aaaa-2',
  'cart: took',
  'x'.repeat(SEED_LOG_TAIL * 2),
  '',
  '=== given: login a user signs in',
  'seed invocation: aaaa-3',
  'params login: user=bob',
  'HTTP 200',
  '',
].join('\n')

describe("a given's part of the log (#1825)", () => {
  it('is the part the failure names, and no later call of the same seed and sentence', () => {
    const first = seedPartOf(log, 'aaaa-1')!
    expect(first).toContain('HTTP 503')
    expect(first).not.toContain('HTTP 200')
    expect(first).not.toContain('cart: took')
    const third = seedPartOf(log, 'aaaa-3')!
    expect(third).toContain('HTTP 200')
    expect(third).not.toContain('HTTP 503')
  })

  it("is told from a recreated port's part that restarted its count at 1", () => {
    const twice = [
      '=== given: s x',
      'seed invocation: aaaa-1',
      'HTTP 200',
      '',
      '=== given: s x',
      'seed invocation: bbbb-1',
      'exhausted',
      '',
    ].join('\n')
    expect(seedPartOf(twice, 'bbbb-1')).toContain('exhausted')
    expect(seedPartOf(twice, 'bbbb-1')).not.toContain('HTTP 200')
  })

  it('is nothing for a number the log has no part for', () => {
    expect(seedPartOf(log, 'aaaa-9')).toBeNull()
  })

  it('is read off the message that names it, and nothing where the message names none', () => {
    expect(invocationIn('the seed did not take: x\nseeds.log: /r/seeds.log\nseed invocation: bbbb-12')).toBe('bbbb-12')
    expect(invocationIn('the seed did not take: x\nseeds.log: /r/seeds.log')).toBeNull()
  })
})
