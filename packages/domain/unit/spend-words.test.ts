import { describe, expect, it } from 'vitest'

import {
  addUsage,
  narrowTokens,
  tokenBreakdown,
  tokenLines,
  tokensIn,
  tokensOut,
  wideTokens,
  type Usage,
} from '../src/spend.ts'

const copilot: Usage = [{ tokens: { fresh: 71_596, cacheRead: 230_912, cacheWrite: 0, output: 3_401 } }]
const codex: Usage = [
  {
    model: 'gpt-6-sol',
    modelFrom: 'config',
    tokens: { fresh: 24_394, cacheRead: 261_888, output: 1_196, reasoning: 1_621 },
  },
]

describe('narrowTokens', () => {
  it('copilot reads 302k in · 3.4k out, truncated and never rounded up', () => {
    expect(tokensIn(copilot)).toBe(302_508)
    expect(narrowTokens(copilot)).toBe('302k in · 3.4k out')
  })
  it('codex counts reasoning as output', () => {
    expect(narrowTokens(codex)).toBe('286k in · 2.8k out')
  })
  it('drops a trailing .0 and uses M for millions', () => {
    expect(narrowTokens([{ tokens: { fresh: 306_000, output: 4_000 } }])).toBe('306k in · 4k out')
    expect(narrowTokens([{ tokens: { fresh: 1_250_000, output: 999 } }])).toBe('1.2M in · 999 out')
  })
  it('leaves out a side nobody reported, and says nothing for usage: []', () => {
    expect(narrowTokens([{ tokens: { output: 12 } }])).toBe('12 out')
    expect(tokensIn([{ tokens: { output: 12 } }])).toBeUndefined()
    expect(tokensOut([])).toBeUndefined()
    expect(narrowTokens([])).toBeUndefined()
    expect(narrowTokens([{ tokens: {} }])).toBeUndefined()
  })
  it('keeps a reported 0 as a number', () => {
    expect(narrowTokens([{ tokens: { fresh: 0, output: 0 } }])).toBe('0 in · 0 out')
  })
})

describe('the breakdown and the model', () => {
  it('shows a reported 0 and leaves out an absent class', () => {
    expect(tokenBreakdown(copilot[0]!.tokens)).toBe('fresh 71,596 · cache read 230,912 · cache write 0 · output 3,401')
    expect(tokenBreakdown({ fresh: 5 })).toBe('fresh 5')
    expect(tokenBreakdown({})).toBeUndefined()
  })
  it('names auto for copilot and the config model for codex', () => {
    expect(wideTokens(copilot)).toBe('fresh 71,596 · cache read 230,912 · cache write 0 · output 3,401 · model auto')
    expect(wideTokens(codex)).toContain('model gpt-6-sol')
    expect(tokenLines(copilot)[0]).toContain('model chosen by the agent; it does not say which')
    expect(tokenLines(codex, new Set(['gpt-6-sol']))[0]).toContain(
      'gpt-6-sol is not on the rate card, which refreshes daily',
    )
  })
  it('keeps one line per model in a mixed bill and sums the narrow form', () => {
    const both = addUsage(copilot, codex)
    expect(tokenLines(both)).toHaveLength(2)
    // Only the model unpricedReason named is said to be off the card; claude-sonnet-5 is on it.
    const mixed = addUsage([{ model: 'claude-sonnet-5', tokens: { fresh: 5 } }], codex)
    const lines = tokenLines(mixed, new Set(['gpt-6-sol']))
    expect(lines[0]).not.toContain('not on the rate card')
    expect(lines[1]).toContain('gpt-6-sol is not on the rate card')
    expect(narrowTokens(both)).toBe('588k in · 6.2k out')
    expect(wideTokens(both)).toContain('model auto, gpt-6-sol')
  })
})
