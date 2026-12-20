/**
 * A triage answer logged before `target` existed (#1812) reaches the reduce without the key, and the codec keeps
 * absent and `null` apart (#1927): the reduced state must hold what its own decode yields, or the snapshot built
 * from it is refused and every read reduces from version 1.
 *
 * The envelopes are built by hand and handed to the reducer directly: any store parses a payload on its way in and
 * out and fills `target`, so a test through one passes without the fix.
 */
import { describe, expect, it } from 'vitest'

import type { Envelope } from '../src/index.ts'
import { reduceAll, ticketReducer } from '../src/index.ts'
import { lateHistories } from '../test/histories.ts'

/** What `63b2c68e8` stored: an `UndecidedQuestion` whose answers have no `target` key. */
export const withoutTarget = (events: readonly Envelope[]): Envelope[] =>
  events.map((e) =>
    e.type === 'WaitTriaged'
      ? {
          ...e,
          data: {
            ...(e.data as object),
            result: {
              _tag: 'TriageAnswered',
              cause: {
                _tag: 'UndecidedQuestion',
                questions: [
                  {
                    id: 'q1',
                    text: 'which?',
                    answers: [
                      { id: 'a', text: 'A' },
                      { id: 'b', text: 'B' },
                    ],
                    recommended: 'a',
                  },
                ],
              },
              summary: 's',
              want: null,
            },
          },
        }
      : e,
  ) as Envelope[]

describe('a triage answer with no target key', () => {
  const events = withoutTarget(lateHistories.ticket.triagedTwice)

  it('reduces to `target: null`, and the state survives encode then decode', () => {
    const state = reduceAll(ticketReducer, events)
    const result = state.waits[0]!.triage.result as unknown as {
      cause: { questions: { answers: { target: unknown }[] }[] }
    }
    expect(result.cause.questions[0]!.answers.map((a) => a.target)).toEqual([null, null])
    expect(ticketReducer.decode(ticketReducer.encode(state))).toEqual(state)
  })
})
