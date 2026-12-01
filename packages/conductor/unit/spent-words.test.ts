import { describe, expect, it } from 'vitest'

import { spentWords } from '../src/conduct.ts'

describe('spentWords', () => {
  it('reads dollars to the cent', () => {
    expect(spentWords({ costUsd: 0.40050080000000005 })).toBe('$0.40')
  })
  it('keeps a reported zero as $0.00', () => {
    expect(spentWords({ costUsd: 0 })).toBe('$0.00')
  })
  it('names the tokens and the model of an unpriced run (0110 §7)', () => {
    const usage = [{ tokens: { fresh: 302_508, output: 3_401 } }]
    expect(spentWords({ costUsd: null, usage })).toBe('302k in · 3.4k out (model auto)')
  })
  it('says why there are no tokens, never 0 in · 0 out', () => {
    expect(spentWords({ costUsd: null, usage: [] })).toBe('unpriced (no usage reported)')
    expect(spentWords({ costUsd: null })).toBe('unpriced (no usage reported)')
  })
})
