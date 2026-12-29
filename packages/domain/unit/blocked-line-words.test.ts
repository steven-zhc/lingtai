import { describe, expect, it } from 'vitest'

import { type BlockedLine, blockedOf, blockedWords, seedAtFault, seedOfStep } from '../src/blocked-line.ts'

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

describe('blockedWords (#1989)', () => {
  it('names the seed for a seed line', () => {
    expect(blockedWords(b({ seed: 'book', ticket: undefined }))).toBe(
      'line 7 was not checked: the project\'s seed `book` failed: "q"',
    )
  })
  it("says a seed of the project's where no name was kept", () => {
    expect(blockedWords(b({ ticket: undefined }))).toBe('line 7 was not checked: a seed of the project\'s failed: "q"')
  })
  it('says a fault in Lingtai for the translation and the runner, whatever the old record said', () => {
    const lingtai = 'line 7 was not checked. This is a fault in Lingtai, not in your code: "q"'
    expect(blockedWords(b({ part: 'translation', ticket: undefined }))).toBe(lingtai)
    expect(blockedWords(b({ part: 'runner', ticket: null, lingtaiIssue: true }))).toBe(lingtai)
  })
  it('still shows the number of an old line that has a ticket', () => {
    expect(blockedWords(b({ part: 'translation' }))).toBe(
      'line 7 was not checked. This is a fault in Lingtai, not in your code: "q" — #12',
    )
  })
  it('collapses whitespace and cuts a long quote', () => {
    const words = blockedWords(b({ ticket: undefined, quote: `a\n b ${'x'.repeat(300)}` }))
    expect(words).not.toContain('\n')
    expect(words).toContain('"a b xxx')
    expect(words.endsWith('…"')).toBe(true)
  })
  it('seedAtFault names the seed whose call the quote stands under', () => {
    expect(seedAtFault('[a run] $ x\n[b run] $ y\nboom', 'boom')).toBe('b')
    expect(seedAtFault('nothing', 'boom')).toBeNull()
  })
  it('blockedOf makes the record from the answer and the shown line, with no ticket', () => {
    const made = blockedOf(
      { part: 'seed', quote: 'boom' },
      { line: 3, step: 'given: loan x', useCase: 'u', caseKey: 'k', stepIndex: 1, seedLog: null },
      'web',
    )
    expect(made).toMatchObject({ line: 3, sentence: 'given: loan x', seed: 'loan', environment: 'web', part: 'seed' })
    expect('ticket' in made).toBe(false)
  })
  it('reads the seed of a given: step', () => {
    expect(seedOfStep('given: book a copy')).toBe('book')
    expect(seedOfStep('do: open /')).toBeNull()
  })
})
