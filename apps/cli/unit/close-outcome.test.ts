/** `lingtai close`'s verdicts: #n for a person, the command to run as the closing `next:` (0121 §5, #1782). */
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { asIssue, closeVerdict, noProject } from '../src/close.ts'
import { stripColour, under } from '../src/output.ts'
import { fromOutcome, renderVerdict, VERBS, verdictJson } from '../src/verdict.ts'

const saved = process.env['NO_COLOR']
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  if (saved === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = saved
})

const TICKET = 'ticket-p-5'

describe('close, refused before any ticket is read', () => {
  it('a blank reason: the command to run is the closing next:', async () => {
    const answered = await Effect.runPromise(closeVerdict({ project: 'p', issue: 5, reason: '  ' }, () => {}))
    expect(answered.code).toBe(2)
    const text = renderVerdict(VERBS.close.refused, answered.verdict).join('\n')
    expect(text).toBe(
      [
        '✗ not closed (blank)',
        ...under(['nothing lifts a close, so say why']),
        'next: lingtai close p --issue 5 "<reason>"',
      ].join('\n'),
    )
    expect(text).toBe(stripColour(text))
  })

  it('no such project: lingtai add is the closing next:', () => {
    const answered = noProject('x')
    expect(answered.code).toBe(1)
    expect(renderVerdict(VERBS.close.refused, answered.verdict)).toEqual([
      '✗ not closed (no-project)',
      ...under(['no project named "x"']),
      'next: lingtai add <owner>/<repo>',
    ])
    expect(verdictJson(answered.verdict)).toMatchObject({
      outcome: 'refused',
      detail: 'no project named "x"',
      next: 'lingtai add <owner>/<repo>',
    })
  })
})

describe('asIssue', () => {
  it('an accepted close is #n, not the stream id', () => {
    const answered = asIssue(fromOutcome({ ok: true, ticketId: TICKET, detail: 'closed by human:x — gone' }), 5)
    expect(renderVerdict(VERBS.close.accepted, answered.verdict)[0]).toBe('✓ closed #5')
  })

  it('a refusal names #n in its sentence, and --json keeps the stream id', () => {
    const answered = asIssue(
      fromOutcome({ ok: false, reason: 'already-closed', ticketId: TICKET, detail: `${TICKET} is already closed` }),
      5,
    )
    expect(renderVerdict(VERBS.close.refused, answered.verdict)).toEqual([
      '✗ not closed (already-closed) #5',
      ...under(['#5 is already closed']),
    ])
    expect(verdictJson(answered.verdict).ticketId).toBe(TICKET)
  })
})
