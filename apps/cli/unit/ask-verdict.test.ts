/** `ask` and `answer`'s verdicts: #n for the ticket, the command to run as the closing `next:` (0121 §5, #1781). */
import { answerHoldingEffect } from '@lingtai/conductor/ask'
import { ticketStream } from '@lingtai/domain'
import { aClaim, anAttemptRef, aWait } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { blankRefusal, noProjectRefusal, toldAsIssue, type AskCommandOptions } from '../src/ask.ts'
import { stripColour } from '../src/output.ts'
import { fromOutcome, renderVerdict, VERBS, verdictJson } from '../src/verdict.ts'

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

const options: AskCommandOptions = { project: 'lingtai', issue: 122, text: 'x' }
const STREAM = ticketStream('lingtai', 122)

describe('ask / answer verdicts, plain', () => {
  it('a blank question: the sentence, then the command to run flush left', () => {
    const told = toldAsIssue(options, blankRefusal('ask', { ...options, text: ' ' }))
    expect(renderVerdict(VERBS.ask.refused, told.verdict)).toEqual([
      '✗ not asked (blank)',
      '  the question is the whole of the hold',
      'next: lingtai ask lingtai --issue 122 "<question>"',
    ])
  })

  it('a blank answer: the command to run is next, with the real project and issue', () => {
    const told = toldAsIssue(options, blankRefusal('answer', { ...options, text: ' ' }))
    expect(renderVerdict(VERBS.answer.refused, told.verdict)).toEqual([
      '✗ not answered (blank)',
      '  the answer is what every attempt is told',
      'next: lingtai answer lingtai --issue 122 "<choice>"',
    ])
  })

  it('no project: the name, then `lingtai add` as next', () => {
    const v = toldAsIssue({ ...options, project: 'nope' }, noProjectRefusal({ ...options, project: 'nope' })).verdict
    expect(renderVerdict(VERBS.ask.refused, v)).toEqual([
      '✗ not asked (no-project)',
      '  no project named "nope"',
      'next: lingtai add <owner>/<repo>',
    ])
  })

  it('the stream id is shown as #n in the head and the detail', () => {
    const told = toldAsIssue(
      options,
      fromOutcome({ ok: false, ticketId: STREAM, reason: 'not-asking', detail: `${STREAM} is not asking anything` }),
    )
    const lines = renderVerdict(VERBS.answer.refused, told.verdict)
    expect(lines).toEqual(['✗ not answered (not-asking) #122', '  #122 is not asking anything'])
    expect(lines.join('\n')).not.toContain(STREAM)
  })

  it('not-a-question, from the conductor as it is today: the command moves out of the prose into next', async () => {
    const store = createMemoryEventStore()
    const item = makeStream(STREAM)
    await store.append(STREAM, 0, [
      ...aClaim(item, 'pass-122'),
      ...aWait(item, {
        _tag: 'AgentQuestion',
        run: anAttemptRef('pass-122'),
        step: 'implement',
        questions: [],
        said: 'which helper?',
      }),
    ])
    const outcome = await Effect.runPromise(
      answerHoldingEffect({ project: 'lingtai', issue: 122, answer: 'yes', by: 'human:steven', store }, store, STREAM),
    )
    const told = toldAsIssue(options, fromOutcome(outcome))
    const lines = renderVerdict(VERBS.answer.refused, told.verdict)
    expect(lines).toEqual([
      '✗ not answered (not-a-question) #122',
      '  #122 is held by pass-122, not asking before a run',
      'next: lingtai start-new-attempt lingtai --issue 122 --into-body "<answer>"',
    ])
    expect(lines.join('\n')).not.toContain(STREAM)
  })

  it('a not-a-question sentence without the cut is left whole, with no next', () => {
    const told = toldAsIssue(
      options,
      fromOutcome({ ok: false, ticketId: STREAM, reason: 'not-a-question', detail: `${STREAM} is held somewhere` }),
    )
    expect(told.verdict.detail).toBe('#122 is held somewhere')
    expect(told.verdict.next).toBeUndefined()
  })

  it('--json keeps ticketId and has no subject or note', () => {
    const told = toldAsIssue(
      options,
      fromOutcome({ ok: false, ticketId: STREAM, reason: 'not-asking', detail: `${STREAM} is not asking anything` }),
    )
    const json = verdictJson({ ...told.verdict, note: 'n' })
    expect(json['ticketId']).toBe(STREAM)
    expect(json).not.toHaveProperty('subject')
    expect(json).not.toHaveProperty('note')
  })
})

describe('ask / answer verdicts, coloured', () => {
  it('strips to the same lines as plain', () => {
    const told = toldAsIssue(
      options,
      fromOutcome({
        ok: false,
        ticketId: STREAM,
        reason: 'not-a-question',
        detail: `${STREAM} is held by pass-1, not asking — use lingtai x`,
      }),
    )
    const plain = renderVerdict(VERBS.answer.refused, told.verdict)
    delete process.env['NO_COLOR']
    process.env['FORCE_COLOR'] = '1'
    process.env['TERM'] = 'xterm-256color'
    const coloured = renderVerdict(VERBS.answer.refused, told.verdict)
    expect(coloured.map(stripColour)).toEqual(plain)
    expect(coloured.join('')).toContain('\u001b[')
  })
})
