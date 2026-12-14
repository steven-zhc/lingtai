/** `answer`'s verdicts in a person's words: `#n`, and the command to run as the closing `next:` (0121 §5, #1780). */
import { answerHoldingEffect } from '@lingtai/conductor/ask'
import { ticketStream } from '@lingtai/domain'
import { aClaim, anAttemptRef, aWait } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { forPerson, noProject } from '../src/ask.ts'
import { stripColour } from '../src/output.ts'
import { fromOutcome, refusal, renderVerdict, VERBS, verdictJson } from '../src/verdict.ts'

const saved = process.env['NO_COLOR']
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  if (saved === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = saved
})

const lines = (v: Parameters<typeof renderVerdict>[1]) => renderVerdict(VERBS.answer.refused, v).map(stripColour)

describe('answer, plain', () => {
  it('a missing project names lingtai add as next, the same on both paths', () => {
    expect(lines(noProject('p').verdict)).toEqual([
      '✗ not answered (no-project)',
      '  no project named "p"',
      'next: lingtai add <owner>/<repo>',
    ])
  })

  it('a blank answer closes on the command with the real values', () => {
    const blank = refusal(2, 'blank', 'the answer is what every attempt is told', {
      next: 'lingtai answer p --issue 5 "<choice>"',
    })
    expect(lines(blank.verdict)).toEqual([
      '✗ not answered (blank)',
      '  the answer is what every attempt is told',
      'next: lingtai answer p --issue 5 "<choice>"',
    ])
  })

  it('shows #n and never the stream id, while --json keeps the stream id', () => {
    const answered = forPerson(
      {
        code: 1,
        verdict: {
          outcome: 'refused',
          reason: 'not-offered',
          ticketId: 'ticket-p-5',
          detail: 'ticket-p-5 asked no questions to answer — nothing was resolved',
        },
      },
      { project: 'p', issue: 5 },
    )
    const out = lines(answered.verdict).join('\n')
    expect(out).toContain('#5')
    expect(out).not.toContain('ticket-p-5')
    expect(verdictJson(answered.verdict)['ticketId']).toBe('ticket-p-5')
  })

  it("moves the conductor's command out of a not-a-question refusal's prose", async () => {
    const store = createMemoryEventStore()
    const ticketId = ticketStream('p', 7)
    const item = makeStream(ticketId)
    await store.append(ticketId, 0, [
      ...aClaim(item, 'pass-7'),
      ...aWait(item, {
        _tag: 'AgentQuestion',
        run: anAttemptRef('pass-7'),
        step: 'implement',
        questions: [],
        said: 'which helper?',
      }),
    ])
    const outcome = await Effect.runPromise(
      answerHoldingEffect({ project: 'p', issue: 7, answer: 'yes', by: 'human:x', store }, store, ticketId),
    )
    const answered = forPerson(fromOutcome(outcome), { project: 'p', issue: 7 })

    expect(answered.verdict.detail).not.toContain('lingtai')
    expect(answered.verdict.detail).not.toContain(ticketId)
    expect(answered.verdict.next).toBe('lingtai start-new-attempt p --issue 7 --into-body "<text>"')
  })

  it('an unscheduled resolution repeats the picks in next, with no command in the prose', () => {
    const answered = forPerson(
      refusal(1, 'unscheduled', 'the wait was resolved, but scheduling failed: boom', {
        ticketId: 'ticket-p-5',
        next: 'lingtai answer p --issue 5 --pick 1=a --pick 2=b',
        extra: { unscheduled: 'boom' },
      }),
      { project: 'p', issue: 5 },
    )
    expect(answered.verdict.detail).not.toContain('run it again')
    expect(lines(answered.verdict).at(-1)).toBe('next: lingtai answer p --issue 5 --pick 1=a --pick 2=b')
  })
})
