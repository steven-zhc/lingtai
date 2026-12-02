import { describe, expect, it } from 'vitest'

import { scriptCheckOf, withScriptCheck, type ImplementOutcome } from '../src/implement-outcome.ts'

const SCRIPT = 'e2e/tickets/7.md'

describe('scriptCheckOf', () => {
  it('names the script when the list holds it, however it is spelled', () => {
    expect(scriptCheckOf(SCRIPT, ['src/a.ts', './e2e/tickets/7.md\n'])).toEqual({ _tag: 'Touched', path: SCRIPT })
  })
  it('is untouched when the list does not hold it', () => {
    expect(scriptCheckOf(SCRIPT, ['src/a.ts', 'e2e/tickets/70.md', ''])).toEqual({ _tag: 'Untouched' })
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
