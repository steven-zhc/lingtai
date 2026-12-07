import { describe, expect, it } from 'vitest'

import { AcceptanceNotPassed } from '../src/action.ts'
import { AcceptanceLooked } from '../src/events.ts'
import { prDescription } from '../src/pr-description.ts'

/**
 * Rows written before #1715 called the acceptance file a script. They are read as they are and never translated, so
 * the one thing held here is that they still decode and a reader does not take them for something else.
 */
describe('rows written before the acceptance file was called the cases (#1715)', () => {
  it('an AcceptanceLooked row with `script` and no `cases` decodes', () => {
    const row = {
      script: 'e2e/tickets/1649.md',
      useCase: 'A closed PR sits in the last column',
      line: 12,
      step: 'look: the pill is muted',
      verdict: 'NO',
      reason: 'the pill is red',
      screenshot: null,
      model: null,
      mode: 'observe',
      action: 'verify',
      round: 0,
      attempt: 1,
    }
    expect(AcceptanceLooked.safeParse(row).success).toBe(true)
  })

  it('an AcceptanceNotPassed with `no-script` and `scriptPath` decodes', () => {
    const row = {
      environment: 'web',
      why: 'no-script',
      scriptPath: 'e2e/tickets/1.md',
      reason: 'a copy change',
      useCases: [],
    }
    expect(AcceptanceNotPassed.safeParse(row).success).toBe(true)
  })

  it('the PR body still says a retired `no-script` row had no acceptance cases, not that acceptance did not pass', () => {
    const old = AcceptanceNotPassed.parse({
      environment: 'web',
      why: 'no-script',
      reason: 'a copy change',
      useCases: [],
    })
    const { body } = prDescription({
      title: null,
      summary: 'A summary the agent wrote.',
      tickets: [{ ticket: '5', title: 'Five', open: true, acceptance: [old] }],
      ticketsAreIssues: true,
    })
    expect(body).toContain('#5 — no acceptance cases: a copy change')
    expect(body).not.toContain('— acceptance not passed')
  })
})
