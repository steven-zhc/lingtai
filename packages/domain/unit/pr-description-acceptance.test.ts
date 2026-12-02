import { describe, expect, it } from 'vitest'

import { type DescribedPr, prDescription } from '../src/pr-description.ts'

const pr = (tickets: DescribedPr['tickets']): DescribedPr => ({
  title: null,
  summary: 'A summary the agent wrote.',
  tickets,
  ticketsAreIssues: true,
})

describe('a PR body lists acceptance not passed (#1658)', () => {
  it('a clean PR has no section', () => {
    const { body } = prDescription(pr([{ ticket: '5', title: 'Five', open: true, acceptance: null }]))
    expect(body).not.toContain('Acceptance not passed')
  })

  it('a flagged ticket is listed with its use cases and screenshot', () => {
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: {
            why: 'red',
            scriptPath: 'e2e/tickets/5.md',
            reason: null,
            useCases: [{ name: 'A card opens', line: 3, status: 'failed', screenshot: '/runs/x/shot.png' }],
          },
        },
        { ticket: '6', title: 'Six', open: true, acceptance: null },
      ]),
    )
    expect(body).toContain('#5 — acceptance not passed')
    expect(body).toContain('A card opens (line 3): failed — screenshot: `/runs/x/shot.png`')
    expect(body).not.toContain('#6 —')
    // The agent's summary stays first and the list of tickets stays below it.
    expect(body.indexOf('A summary')).toBeLessThan(body.indexOf('Acceptance not passed'))
    expect(body.indexOf('Acceptance not passed')).toBeLessThan(body.indexOf('Closes #5'))
  })

  it('no script is listed with its reason, or says none was given', () => {
    const flagged = (reason: string | null) =>
      prDescription(
        pr([
          {
            ticket: '5',
            title: 'Five',
            open: true,
            acceptance: { why: 'no-script', scriptPath: 'e2e/tickets/5.md', reason, useCases: [] },
          },
        ]),
      ).body
    expect(flagged('a copy change')).toContain('#5 — no acceptance script: a copy change')
    expect(flagged(null)).toContain('no acceptance script: the acceptance agent gave no reason')
  })

  it('an unread record is listed as unread, never taken as a pass', () => {
    const { body } = prDescription(pr([{ ticket: '5', title: 'Five', open: true, acceptance: 'unread' }]))
    expect(body).toContain('#5 — acceptance could not be read')
  })
})
