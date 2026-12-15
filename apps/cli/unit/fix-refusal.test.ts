/** fix-refusal's verdict for a person: `#n`, and the command to run as `next:` (0121 §5, #1783). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { forAPerson } from '../src/fix-refusal.ts'
import { refusal, renderVerdict, VERBS, verdictJson } from '../src/verdict.ts'

const saved = process.env['NO_COLOR']
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  if (saved === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = saved
})

const lines = (a: ReturnType<typeof forAPerson>): string[] => renderVerdict(VERBS['fix-refusal'].refused, a.verdict)

describe('forAPerson', () => {
  it('shows #n wherever the conductor named the stream id', () => {
    const a = forAPerson(refusal(1, 'stale', 'ticket-p-5 moved; ticket-p-5 again', { ticketId: 'ticket-p-5' }), {
      project: 'p',
      issue: 5,
    })
    const out = lines(a)
    expect(out[0]).toBe('✗ refusal fix refused (stale) #5')
    expect(out.join('\n')).not.toContain('ticket-')
    expect(out.join('\n')).not.toContain('\x1b')
  })

  it('closes an unscheduled wait on the command to run, with --if-head only when given', () => {
    const base = refusal(1, 'unscheduled', 'the wait was resolved, but scheduling failed: x', {
      ticketId: 'ticket-p-5',
      extra: { unscheduled: 'x' },
    })
    expect(lines(forAPerson(base, { project: 'p', issue: 5 })).at(-1)).toBe('next: lingtai fix-refusal p --issue 5')
    const withHead = forAPerson(base, { project: 'p', issue: 5, ifHead: 'abc1234' })
    expect(lines(withHead).at(-1)).toBe('next: lingtai fix-refusal p --issue 5 --if-head abc1234')
    expect(lines(withHead).join('\n')).not.toContain('run it again')
  })

  it('keeps the --json fields', () => {
    const a = forAPerson(
      refusal(1, 'unscheduled', 'ticket-p-5 failed', { ticketId: 'ticket-p-5', extra: { unscheduled: 'x' } }),
      { project: 'p', issue: 5 },
    )
    expect(verdictJson(a.verdict)).toMatchObject({ ticketId: 'ticket-p-5', reason: 'unscheduled', unscheduled: 'x' })
  })
})
