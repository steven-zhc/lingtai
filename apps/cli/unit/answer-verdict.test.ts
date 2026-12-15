/** `answer --pick`'s unscheduled refusal in a person's words: the command to run is the closing `next:` (0121 §5, #1780). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { toldAsIssue } from '../src/ask.ts'
import { stripColour } from '../src/output.ts'
import { refusal, renderVerdict, VERBS } from '../src/verdict.ts'

const saved = process.env['NO_COLOR']
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  if (saved === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = saved
})

describe('answer --pick, plain', () => {
  it('an unscheduled resolution repeats the picks in next, with no command in the prose', () => {
    const answered = toldAsIssue(
      { project: 'p', issue: 5 },
      refusal(1, 'unscheduled', 'the wait was resolved, but scheduling failed: boom', {
        ticketId: 'ticket-p-5',
        next: 'lingtai answer p --issue 5 --pick 1=a --pick 2=b',
        extra: { unscheduled: 'boom' },
      }),
    )
    const out = renderVerdict(VERBS.answer.refused, answered.verdict).map(stripColour)
    expect(answered.verdict.detail).not.toContain('run it again')
    expect(out.at(-1)).toBe('next: lingtai answer p --issue 5 --pick 1=a --pick 2=b')
  })
})
