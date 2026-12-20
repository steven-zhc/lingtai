import { describe, expect, it } from 'vitest'

import { type BlockedLine, blockedWords, seedOfStep } from '../src/blocked-line.ts'

const b = (over: Partial<BlockedLine> = {}): BlockedLine => ({
  line: 7,
  sentence: 's',
  useCase: 'u',
  caseKey: 'k',
  stepIndex: 0,
  environment: '',
  part: 'seed',
  quote: 'q',
  ticket: '12',
  url: null,
  lingtaiIssue: false,
  ...over,
})

describe('blockedWords (#1883)', () => {
  it('names the seed for a seed line', () => {
    expect(blockedWords(b({ seed: 'book' }))).toBe("line 7 blocked by the project's seed `book` — #12")
  })
  it("says a seed of the project's where no name was kept", () => {
    expect(blockedWords(b())).toBe("line 7 blocked by a seed of the project's — #12")
  })
  it('keeps the Lingtai issue and the other parts as they were', () => {
    expect(blockedWords(b({ lingtaiIssue: true, ticket: null }))).toBe('a Lingtai issue: seed, "q"')
    expect(blockedWords(b({ part: 'translation' }))).toBe('line 7 blocked by tooling — #12')
  })
  it('reads the seed of a given: step', () => {
    expect(seedOfStep('given: book a copy')).toBe('book')
    expect(seedOfStep('do: open /')).toBeNull()
  })
})
