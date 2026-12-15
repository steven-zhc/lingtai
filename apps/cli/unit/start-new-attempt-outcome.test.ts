/** `lingtai start-new-attempt`'s verdicts: #n for a person, the command to run as the closing `next:` (0121 §5, #1785). */
import { ticketStream } from '@lingtai/domain'
import { aClaim } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { stripColour, under } from '../src/output.ts'
import { startNewAttemptVerdict } from '../src/start-new-attempt.ts'
import { renderVerdict, VERBS, verdictJson } from '../src/verdict.ts'

const saved = process.env['NO_COLOR']
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  if (saved === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = saved
})

const readProject = () => Effect.succeed({ owner: 'steven' } as never)
const conductorNote = () => Effect.succeed(null)
const base = { project: 'p', issue: 5, note: '', by: 'human:test' }

describe('start-new-attempt verdicts', () => {
  it('no such project: lingtai add is the closing next:', async () => {
    const answered = await Effect.runPromise(
      startNewAttemptVerdict({ ...base, project: 'x' }, () => {}, { readProject: () => Effect.succeed(null) }),
    )
    expect(answered.code).toBe(1)
    const text = renderVerdict(VERBS['start-new-attempt'].refused, answered.verdict).join('\n')
    expect(text).toBe(
      [
        '✗ new attempt not queued (no-project)',
        ...under(['no project named "x"']),
        'next: lingtai add <owner>/<repo>',
      ].join('\n'),
    )
    expect(text).toBe(stripColour(text))
  })

  it('--into-body on a ticket that is not blocked names #n, and --json keeps the stream id', async () => {
    const store = createMemoryEventStore()
    const ticketId = ticketStream('p', 5)
    await store.append(ticketId, 0, aClaim(makeStream(ticketId), 'pass-1'))
    const answered = await Effect.runPromise(
      startNewAttemptVerdict({ ...base, intoBody: 'x' }, () => {}, {
        store,
        readProject,
        client: {} as never,
        conductorNote,
      }),
    )
    expect(answered.code).toBe(1)
    const lines = renderVerdict(VERBS['start-new-attempt'].refused, answered.verdict)
    expect(lines[0]).toBe('✗ new attempt not queued (not-blocked) #5')
    expect(lines.slice(1)).toEqual(under(['#5 is claimed, not blocked — nothing was written']))
    expect(lines.join('\n')).not.toContain('ticket-')
    expect(lines.join('\n')).toBe(stripColour(lines.join('\n')))
    expect(verdictJson(answered.verdict).ticketId).toBe(ticketId)
  })

  it('a conductor refusal is rendered with #n', async () => {
    const answered = await Effect.runPromise(
      startNewAttemptVerdict({ ...base }, () => {}, {
        store: createMemoryEventStore(),
        readProject,
        conductorNote,
        requeue: () =>
          Effect.succeed({
            ok: false,
            ticketId: 'ticket-p-5',
            reason: 'not-blocked',
            detail: 'ticket-p-5 is running, not blocked',
          } as never),
      }),
    )
    const lines = renderVerdict(VERBS['start-new-attempt'].refused, answered.verdict)
    expect(lines[0]).toBe('✗ new attempt not queued (not-blocked) #5')
    expect(lines.slice(1)).toEqual(under(['#5 is running, not blocked']))
  })

  it('an accept: the verdict line ends in #n', async () => {
    const answered = await Effect.runPromise(
      startNewAttemptVerdict({ ...base }, () => {}, {
        store: createMemoryEventStore(),
        readProject,
        conductorNote,
        requeue: () => Effect.succeed({ ok: true, ticketId: 'ticket-p-5', detail: 'back in the queue' } as never),
      }),
    )
    expect(answered.code).toBe(0)
    const lines = renderVerdict(VERBS['start-new-attempt'].accepted, answered.verdict)
    expect(lines[0]).toBe('✓ new attempt queued #5')
    expect(lines.join('\n')).not.toContain('ticket-')
  })
})
