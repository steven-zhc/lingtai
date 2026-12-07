import { describe, expect, it } from 'vitest'

import { scriptCheckOf, unquoteGitPath, withScriptCheck, type ImplementOutcome } from '../src/implement-outcome.ts'

const SCRIPT = 'e2e/cases/7.md'
const SEEDS = 'e2e/seeds'

describe('scriptCheckOf', () => {
  it('names the script when the list holds it, however it is spelled', () => {
    expect(scriptCheckOf(SCRIPT, SEEDS, ['src/a.ts', './e2e/cases/7.md\n'])).toEqual({ _tag: 'Touched', path: SCRIPT })
  })
  it('is untouched when the list does not hold it', () => {
    expect(scriptCheckOf(SCRIPT, SEEDS, ['src/a.ts', 'e2e/cases/70.md', ''])).toEqual({ _tag: 'Untouched' })
  })
})

describe('withScriptCheck', () => {
  const all: ImplementOutcome[] = [
    { _tag: 'Implemented' },
    { _tag: 'AgentFailed', why: 'earlier' },
    { _tag: 'Unclear', questions: [] } as never,
    { _tag: 'Disputed', findings: [{ index: 1, why: 'x' }] },
  ]
  it('leaves every outcome alone when untouched', () => {
    for (const o of all) expect(withScriptCheck(o, { _tag: 'Untouched' })).toBe(o)
  })
  it('makes every outcome AgentFailed, naming the file, when touched', () => {
    for (const o of all) {
      const r = withScriptCheck(o, { _tag: 'Touched', path: SCRIPT })
      expect(r).toMatchObject({ _tag: 'AgentFailed' })
      expect((r as { why: string }).why).toContain(SCRIPT)
    }
  })
  it('fails closed when the list was unreadable', () => {
    for (const o of all)
      expect(withScriptCheck(o, { _tag: 'Unreadable' })).toMatchObject({
        _tag: 'AgentFailed',
        why: expect.stringContaining('could not list the changed files'),
      })
  })
})

describe('git-quoted file names', () => {
  it('matches a script whose name Git printed quoted and octal-escaped', () => {
    const quoted = '"\\351\\252\\214\\346\\224\\266/7.md"'
    expect(scriptCheckOf('验收/7.md', SEEDS, ['src/a.ts', quoted])).toEqual({ _tag: 'Touched', path: '验收/7.md' })
    expect(unquoteGitPath('"a\\"b\\\\c\\n"')).toBe('a"b\\c\n')
    expect(unquoteGitPath('plain.md')).toBe('plain.md')
  })

  it('keeps literal supplementary characters and a leading U+FEFF', () => {
    expect(unquoteGitPath('"🧪\\"/7.md"')).toBe('🧪"/7.md')
    expect(scriptCheckOf('🧪"/7.md', SEEDS, ['"🧪\\"/7.md"'])).toEqual({ _tag: 'Touched', path: '🧪"/7.md' })
    expect(unquoteGitPath('"\\357\\273\\277a.md"')).toBe('\uFEFFa.md')
    expect(scriptCheckOf('\uFEFFa.md', SEEDS, ['"\\357\\273\\277a.md"'])).toEqual({
      _tag: 'Touched',
      path: '\uFEFFa.md',
    })
    expect(scriptCheckOf('\uFEFFa.md', SEEDS, ['\uFEFFa.md'])).toEqual({ _tag: 'Touched', path: '\uFEFFa.md' })
  })
})

describe('scriptCheckOf, the seeds directory (#1701)', () => {
  const seed = (...lines: string[]) => scriptCheckOf(SCRIPT, SEEDS, lines)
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
    expect(scriptCheckOf(SCRIPT, '种子', ['"\\347\\247\\215\\345\\255\\220/a.sql"'])).toEqual({
      _tag: 'SeedTouched',
      path: '种子/a.sql',
    })
  })
  it.each(['e2e/seeds-old/x', 'e2e/seedsx', 'src/e2e/seeds/x', ''])('does not refuse %j', (line) => {
    expect(seed(line)).toEqual({ _tag: 'Untouched' })
  })
  it.each(['.', './', ''])('treats a seeds root of %j as holding every path', (root) => {
    expect(scriptCheckOf(SCRIPT, root, ['account/accounts.sql'])).toEqual({
      _tag: 'SeedTouched',
      path: 'account/accounts.sql',
    })
    expect(scriptCheckOf(SCRIPT, root, ['', '\n'])).toEqual({ _tag: 'Untouched' })
  })
  it('lets the cases verdict win when both changed', () => {
    expect(seed('e2e/seeds/x', SCRIPT)).toEqual({ _tag: 'Touched', path: SCRIPT })
  })
  it('says the ticket sentence for a seed', () => {
    expect(withScriptCheck({ _tag: 'Implemented' }, { _tag: 'SeedTouched', path: 'e2e/seeds/x' })).toEqual({
      _tag: 'AgentFailed',
      why: "the commits change the seed e2e/seeds/x under verify.seeds, which is not the implementer's to edit; revert it. If the seed itself is wrong, declare Disputed naming the seed.",
    })
  })
})
