import { describe, expect, it } from 'vitest'

import { casesCheckOf, unquoteGitPath, withCasesCheck, type ImplementOutcome } from '../src/implement-outcome.ts'

const CASES = 'tickets/7/cases.md'
const SEEDS = 'e2e/seeds'

describe('casesCheckOf', () => {
  it('names the cases when the list holds it, however it is spelled', () => {
    expect(casesCheckOf(CASES, SEEDS, ['src/a.ts', './tickets/7/cases.md\n'])).toEqual({ _tag: 'Touched', path: CASES })
  })
  it('is untouched when the list does not hold it', () => {
    expect(casesCheckOf(CASES, SEEDS, ['src/a.ts', 'tickets/70/cases.md', ''])).toEqual({ _tag: 'Untouched' })
  })
})

describe('withCasesCheck', () => {
  const all: ImplementOutcome[] = [
    { _tag: 'Implemented' },
    { _tag: 'AgentFailed', why: 'earlier' },
    { _tag: 'Unclear', questions: [] } as never,
    { _tag: 'Disputed', findings: [{ index: 1, why: 'x' }] },
  ]
  it('leaves every outcome alone when untouched', () => {
    for (const o of all) expect(withCasesCheck(o, { _tag: 'Untouched' })).toBe(o)
  })
  it('makes every outcome AgentFailed, naming the file, when touched', () => {
    for (const o of all) {
      const r = withCasesCheck(o, { _tag: 'Touched', path: CASES })
      expect(r).toMatchObject({ _tag: 'AgentFailed' })
      expect((r as { why: string }).why).toContain(CASES)
    }
  })
  it('fails closed when the list was unreadable', () => {
    for (const o of all)
      expect(withCasesCheck(o, { _tag: 'Unreadable' })).toMatchObject({
        _tag: 'AgentFailed',
        why: expect.stringContaining('could not list the changed files'),
      })
  })
})

describe('git-quoted file names', () => {
  it('matches cases whose name Git printed quoted and octal-escaped', () => {
    const quoted = '"\\351\\252\\214\\346\\224\\266/7.md"'
    expect(casesCheckOf('验收/7.md', SEEDS, ['src/a.ts', quoted])).toEqual({ _tag: 'Touched', path: '验收/7.md' })
    expect(unquoteGitPath('"a\\"b\\\\c\\n"')).toBe('a"b\\c\n')
    expect(unquoteGitPath('plain.md')).toBe('plain.md')
  })

  it('keeps literal supplementary characters and a leading U+FEFF', () => {
    expect(unquoteGitPath('"🧪\\"/7.md"')).toBe('🧪"/7.md')
    expect(casesCheckOf('🧪"/7.md', SEEDS, ['"🧪\\"/7.md"'])).toEqual({ _tag: 'Touched', path: '🧪"/7.md' })
    expect(unquoteGitPath('"\\357\\273\\277a.md"')).toBe('\uFEFFa.md')
    expect(casesCheckOf('\uFEFFa.md', SEEDS, ['"\\357\\273\\277a.md"'])).toEqual({
      _tag: 'Touched',
      path: '\uFEFFa.md',
    })
    expect(casesCheckOf('\uFEFFa.md', SEEDS, ['\uFEFFa.md'])).toEqual({ _tag: 'Touched', path: '\uFEFFa.md' })
  })
})

describe('casesCheckOf, the seeds directory (#1701)', () => {
  const seed = (...lines: string[]) => casesCheckOf(CASES, SEEDS, lines)
  it.each(['e2e/seeds/x', 'e2e/seeds/a/b', './e2e/seeds/a/b\n', 'e2e/seeds'])('refuses %j', (line) => {
    expect(seed('src/a.ts', line)).toMatchObject({ _tag: 'SeedTouched' })
  })
  it('names the changed file, not the directory', () => {
    expect(seed('e2e/seeds/account/accounts.sql')).toEqual({
      _tag: 'SeedTouched',
      path: 'e2e/seeds/account/accounts.sql',
    })
  })
  it('judges both sides of a rename, each its own line', () => {
    expect(seed('docs/a.sql', 'e2e/seeds/a.sql')).toMatchObject({ _tag: 'SeedTouched' })
    expect(seed('e2e/seeds/a.sql', 'docs/a.sql')).toMatchObject({ _tag: 'SeedTouched' })
  })
  it('reads a quoted non-ASCII seed path', () => {
    expect(casesCheckOf(CASES, '种子', ['"\\347\\247\\215\\345\\255\\220/a.sql"'])).toEqual({
      _tag: 'SeedTouched',
      path: '种子/a.sql',
    })
  })
  it.each(['e2e/seeds-old/x', 'e2e/seedsx', 'src/e2e/seeds/x', ''])('does not refuse %j', (line) => {
    expect(seed(line)).toEqual({ _tag: 'Untouched' })
  })
  it.each(['.', './', ''])('treats a seeds root of %j as holding every path', (root) => {
    expect(casesCheckOf(CASES, root, ['account/accounts.sql'])).toEqual({
      _tag: 'SeedTouched',
      path: 'account/accounts.sql',
    })
    expect(casesCheckOf(CASES, root, ['', '\n'])).toEqual({ _tag: 'Untouched' })
  })
  it('lets the cases verdict win when both changed', () => {
    expect(seed('e2e/seeds/x', CASES)).toEqual({ _tag: 'Touched', path: CASES })
  })
  it('says the ticket sentence for a seed', () => {
    expect(withCasesCheck({ _tag: 'Implemented' }, { _tag: 'SeedTouched', path: 'e2e/seeds/x' })).toEqual({
      _tag: 'AgentFailed',
      why: "the commits change the seed e2e/seeds/x under verify.seeds, which is not the implementer's to edit; revert it. If the seed itself is wrong, declare Disputed naming the seed.",
    })
  })
})

describe('casesCheckOf, the translation beside the cases (#1820)', () => {
  it('a change to cases.steps.json is as much the cases as cases.md is', () => {
    expect(casesCheckOf(CASES, SEEDS, ['src/a.ts', 'tickets/7/cases.steps.json'])).toEqual({
      _tag: 'Touched',
      path: 'tickets/7/cases.steps.json',
    })
  })
  it('another ticket’s translation is not this one’s', () => {
    expect(casesCheckOf(CASES, SEEDS, ['tickets/70/cases.steps.json'])).toEqual({ _tag: 'Untouched' })
  })
})
