/** `lingtai redo-step`'s verdicts: #n for a person, the command to run as the closing `next:` (0121 §5, #1784). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { stripColour, under } from '../src/output.ts'
import { asRedoIssue } from '../src/redo-step.ts'
import { fromOutcome, refusal, renderVerdict, VERBS, verdictJson } from '../src/verdict.ts'

const saved = {
  NO_COLOR: process.env['NO_COLOR'],
  FORCE_COLOR: process.env['FORCE_COLOR'],
  TERM: process.env['TERM'],
}
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
  delete process.env['FORCE_COLOR']
  process.env['TERM'] = 'xterm-256color'
})
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

const TICKET = 'ticket-p-5'
const options = { project: 'p', issue: 5 }

const refused = (a: ReturnType<typeof asRedoIssue>) => renderVerdict(VERBS['redo-step'].refused, a.verdict)

describe('asRedoIssue', () => {
  it('not-waiting names #n, and --json keeps the stream id', () => {
    const answered = asRedoIssue(
      options,
      refusal(1, 'not-waiting', `${TICKET} is not waiting on a step to redo`, { ticketId: TICKET }),
    )
    const lines = refused(answered)
    expect(lines).toEqual(['✗ step not queued (not-waiting) #5', ...under(['#5 is not waiting on a step to redo'])])
    expect(lines.join('\n')).toBe(stripColour(lines.join('\n')))
    expect(verdictJson(answered.verdict)).toMatchObject({ ticketId: TICKET, reason: 'not-waiting' })
  })

  it('busy names #n', () => {
    const answered = asRedoIssue(
      options,
      fromOutcome({
        ok: false,
        reason: 'busy',
        ticketId: TICKET,
        detail: `${TICKET} is being decided by someone else right now. Nothing was resolved — reload and read it again.`,
      }),
    )
    expect(refused(answered)).toEqual([
      '✗ step not queued (busy) #5',
      ...under(['#5 is being decided by someone else right now. Nothing was resolved — reload and read it again.']),
    ])
  })

  it('unscheduled: running it again is the closing next:', () => {
    const answered = refusal(
      1,
      'unscheduled',
      'the wait was resolved, but scheduling failed: boom; run it again to schedule it',
      { ticketId: TICKET, extra: { unscheduled: 'boom' } },
    )
    const told = asRedoIssue(options, answered)
    expect(refused(told)).toEqual([
      '✗ step not queued (unscheduled) #5',
      ...under(['the wait was resolved, but scheduling failed: boom']),
      'next: lingtai redo-step p --issue 5',
    ])
    expect(verdictJson(told.verdict)).toMatchObject({ extra: { unscheduled: 'boom' } })
    expect(asRedoIssue({ ...options, ifHead: 'abc123' }, answered).verdict.next).toBe(
      'lingtai redo-step p --issue 5 --if-head abc123',
    )
  })

  it('no-rerun-head: the retired requeue is start-new-attempt in next:', () => {
    const answered = asRedoIssue(
      options,
      fromOutcome({
        ok: false,
        reason: 'no-rerun-head',
        ticketId: TICKET,
        detail: 'Run r1 recorded no base commit to rerun on. Requeue for a fresh attempt.',
      }),
    )
    expect(refused(answered)).toEqual([
      '✗ step not queued (no-rerun-head) #5',
      ...under(['Run r1 recorded no base commit to rerun on.']),
      'next: lingtai start-new-attempt p --issue 5',
    ])
  })

  it('a stale ref: the sentence ends with a full stop and next: names the command', () => {
    const answered = asRedoIssue(
      options,
      fromOutcome({
        ok: false,
        reason: 'stale',
        ticketId: TICKET,
        detail: 'b is abc, not the saved def. Restore that ref to the saved head or requeue for a fresh attempt.',
      }),
    )
    expect(refused(answered)).toEqual([
      '✗ step not queued (stale) #5',
      ...under(['b is abc, not the saved def. Restore that ref to the saved head.']),
      'next: lingtai start-new-attempt p --issue 5',
    ])
  })

  it('a sentence with an unknown suffix is left as it is', () => {
    const answered = asRedoIssue(
      options,
      fromOutcome({ ok: false, reason: 'no-rerun-head', ticketId: TICKET, detail: 'Run r1 is odd. Do something.' }),
    )
    expect(answered.verdict.detail).toBe('Run r1 is odd. Do something.')
    expect(answered.verdict.next).toBeUndefined()
  })

  it('accepted: #n after the verb', () => {
    const answered = asRedoIssue(options, {
      code: 0,
      verdict: { outcome: 'accepted', ticketId: TICKET, detail: 'the step runs again on the saved work' },
    })
    expect(renderVerdict(VERBS['redo-step'].accepted, answered.verdict)).toEqual([
      '✓ step queued to run again #5',
      ...under(['the step runs again on the saved work']),
    ])
  })
})
