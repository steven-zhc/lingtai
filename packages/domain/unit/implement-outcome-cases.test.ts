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
      named: [],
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
      named: [],
    })
  })
  it.each(['e2e/seeds-old/x', 'e2e/seedsx', 'src/e2e/seeds/x', ''])('does not refuse %j', (line) => {
    expect(seed(line)).toEqual({ _tag: 'Untouched' })
  })
  it.each(['.', './', ''])('treats a seeds root of %j as holding every path', (root) => {
    expect(casesCheckOf(CASES, root, ['account/accounts.sql'])).toEqual({
      _tag: 'SeedTouched',
      path: 'account/accounts.sql',
      named: [],
    })
    expect(casesCheckOf(CASES, root, ['', '\n'])).toEqual({ _tag: 'Untouched' })
  })
  it('lets the cases verdict win when both changed', () => {
    expect(seed('e2e/seeds/x', CASES)).toEqual({ _tag: 'Touched', path: CASES })
  })
  it('says the ticket sentence for a seed', () => {
    expect(withCasesCheck({ _tag: 'Implemented' }, { _tag: 'SeedTouched', path: 'e2e/seeds/x', named: [] })).toEqual({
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

describe('casesCheckOf, the seeds the design named (#1828)', () => {
  const named = (list: readonly string[], ...lines: string[]) => casesCheckOf(CASES, SEEDS, lines, list)
  it('passes a path inside a listed seed directory, at any depth', () => {
    expect(named(['ticket'], 'e2e/seeds/ticket/a.sql', 'e2e/seeds/ticket/b/c.sql')).toEqual({ _tag: 'Untouched' })
  })
  it('refuses a path in an unlisted seed and names the list', () => {
    expect(named(['ticket'], 'e2e/seeds/ticket/a.sql', 'e2e/seeds/other/a.sql')).toEqual({
      _tag: 'SeedTouched',
      path: 'e2e/seeds/other/a.sql',
      named: ['ticket'],
    })
  })
  it('compares whole segments: a -old sibling is not the listed seed', () => {
    expect(named(['ticket'], 'e2e/seeds/ticket-old/x')).toMatchObject({ _tag: 'SeedTouched' })
    expect(named(['ticket'], 'e2e/seeds/tickets')).toMatchObject({ _tag: 'SeedTouched' })
  })
  it('refuses a file directly under the seeds root', () => {
    expect(named(['ticket'], 'e2e/seeds/lib.sql')).toMatchObject({ _tag: 'SeedTouched' })
    expect(named(['lib'], 'e2e/seeds/lib/x.ts')).toEqual({ _tag: 'Untouched' })
  })
  it('never passes the cases or their translation, whatever the list says', () => {
    expect(named(['ticket'], CASES)).toEqual({ _tag: 'Touched', path: CASES })
    expect(named(['ticket'], 'tickets/7/cases.steps.json')).toEqual({
      _tag: 'Touched',
      path: 'tickets/7/cases.steps.json',
    })
    // The cases sit inside a listed directory and are still the cases.
    expect(casesCheckOf('e2e/seeds/ticket/cases.md', SEEDS, ['e2e/seeds/ticket/cases.md'], ['ticket'])).toEqual({
      _tag: 'Touched',
      path: 'e2e/seeds/ticket/cases.md',
    })
  })
  it.each(['.', '..', 'a/b', 'a\\b', ''])('a name of %j matches nothing', (name) => {
    expect(named([name], 'e2e/seeds/a/b', 'e2e/seeds/x')).toMatchObject({ _tag: 'SeedTouched' })
  })
  it('judges a seeds root of . by the first segment', () => {
    expect(casesCheckOf(CASES, '.', ['ticket/a.sql', 'ticket/b/c'], ['ticket'])).toEqual({ _tag: 'Untouched' })
    expect(casesCheckOf(CASES, '.', ['other/a.sql'], ['ticket'])).toMatchObject({ _tag: 'SeedTouched' })
    expect(casesCheckOf(CASES, '.', ['a.sql'], ['.'])).toMatchObject({ _tag: 'SeedTouched' })
  })
  it('names the list in the sentence, and keeps today’s sentence for an empty one', () => {
    expect(
      withCasesCheck({ _tag: 'Implemented' }, { _tag: 'SeedTouched', path: 'e2e/seeds/x/a', named: ['a', 'b'] }),
    ).toEqual({
      _tag: 'AgentFailed',
      why: "the commits change the seed e2e/seeds/x/a under verify.seeds, which is not the implementer's to edit; the seeds this ticket's design names are `a`, `b`, and any other is not the implementer's to edit; revert it. If the seed itself is wrong, declare Disputed naming the seed.",
    })
  })
})
