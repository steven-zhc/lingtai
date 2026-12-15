import { emptyPr } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { stripColour } from '../src/output.ts'
import { ciView } from '../src/pr.ts'

describe('ciView', () => {
  it('reads the recorded verdict, not the current recipe', () => {
    const checks = [
      { name: 'test', state: 'success' as const, url: 'u1' },
      { name: 'preview', state: 'failure' as const, url: 'u2' },
    ]
    const pr = { ...emptyPr, checks: { headSha: 'a', verdict: 'red' as const, checks } }
    const view = ciView(pr)
    expect(stripColour(view?.value ?? '')).toContain('✗ preview')
    expect(JSON.stringify(view)).not.toContain('green despite')
  })

  it('does not name an excluded running check beside the failing one', () => {
    const checks = [
      { name: 'test', state: 'failure' as const, url: 'u1', failing: true },
      { name: 'preview', state: 'running' as const, url: 'u2' },
    ]
    const view = ciView({ ...emptyPr, checks: { headSha: 'a', verdict: 'red' as const, checks } })
    const value = stripColour(view?.value ?? '')
    expect(value).toContain('✗ test ·')
    expect(value).toContain('0 of 2 green')
    expect(JSON.stringify(view)).not.toContain('preview')
  })
})
