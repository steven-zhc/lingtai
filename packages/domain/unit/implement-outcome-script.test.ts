import { describe, expect, it } from 'vitest'

import { scriptCheckOf, unquoteGitPath, withScriptCheck, type ImplementOutcome } from '../src/implement-outcome.ts'

const SCRIPT = 'e2e/cases/7.md'

describe('scriptCheckOf', () => {
  it('names whichever of several paths changed', () => {
    expect(scriptCheckOf(['e2e/cases/7.md', 'e2e/tickets/7.md'], ['e2e/tickets/7.md'])).toEqual({
      _tag: 'Touched',
      path: 'e2e/tickets/7.md',
    })
    expect(scriptCheckOf(['e2e/cases/7.md', 'e2e/tickets/7.md'], ['src/a.ts'])).toEqual({ _tag: 'Untouched' })
  })

  it('names the script when the list holds it, however it is spelled', () => {
    expect(scriptCheckOf(SCRIPT, ['src/a.ts', './e2e/cases/7.md\n'])).toEqual({ _tag: 'Touched', path: SCRIPT })
  })
  it('is untouched when the list does not hold it', () => {
    expect(scriptCheckOf(SCRIPT, ['src/a.ts', 'e2e/cases/70.md', ''])).toEqual({ _tag: 'Untouched' })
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
    expect(scriptCheckOf('验收/7.md', ['src/a.ts', quoted])).toEqual({ _tag: 'Touched', path: '验收/7.md' })
    expect(unquoteGitPath('"a\\"b\\\\c\\n"')).toBe('a"b\\c\n')
    expect(unquoteGitPath('plain.md')).toBe('plain.md')
  })

  it('keeps literal supplementary characters and a leading U+FEFF', () => {
    expect(unquoteGitPath('"🧪\\"/7.md"')).toBe('🧪"/7.md')
    expect(scriptCheckOf('🧪"/7.md', ['"🧪\\"/7.md"'])).toEqual({ _tag: 'Touched', path: '🧪"/7.md' })
    expect(unquoteGitPath('"\\357\\273\\277a.md"')).toBe('\uFEFFa.md')
    expect(scriptCheckOf('\uFEFFa.md', ['"\\357\\273\\277a.md"'])).toEqual({
      _tag: 'Touched',
      path: '\uFEFFa.md',
    })
    expect(scriptCheckOf('\uFEFFa.md', ['\uFEFFa.md'])).toEqual({ _tag: 'Touched', path: '\uFEFFa.md' })
  })
})
