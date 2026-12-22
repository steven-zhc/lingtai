/**
 * #1927: a version-17 ticket snapshot written before a triage answer's `target` was `null` by default holds the
 * answers without the key, which today's decode refuses. Its own file because `sayOnce` is process-global: in
 * `snapshot-read.test.ts` the undecodable case has already said `ticket:decode`.
 */
import { reduceAll, ticketReducer } from '@lingtai/domain'
import { lateHistories } from '@lingtai/domain/test/histories'
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'

import { readThroughSnapshot } from '../src/snapshot-read.ts'
import { createMemoryEventStore, createMemorySnapshotStore } from '../test/memory.ts'

const history = lateHistories.ticket.triagedTwice.map((e) =>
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
)

/** What a process that started before the default wrote: the state, with every answer's `target` gone. */
const stale = (state: unknown): string =>
  JSON.stringify(JSON.parse(ticketReducer.encode(state as never)), (k, v: unknown) => (k === 'target' ? undefined : v))

describe('a ticket snapshot whose triage answers predate `target`', () => {
  it('is void at version 18; the read writes a good one and the next read serves it, saying nothing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createMemoryEventStore()
    const streamId = history[0]!.streamId
    await store.append(
      streamId,
      0,
      history.map((e) => ({ type: e.type, actor: e.actor, data: e.data }) as never),
    )
    const stored = await store.read(streamId)
    const snapshots = createMemorySnapshotStore(store)
    const at = stored[stored.length - 2]!
    const old = stale(reduceAll(ticketReducer, stored.slice(0, stored.length - 1)))
    expect(old).not.toContain('"target"')
    snapshots.plant({
      streamId,
      reducer: ticketReducer.name,
      reducerVersion: 17,
      streamVersion: at.version,
      lastSeq: at.seq,
      lastAt: at.at,
      state: old,
    })

    const offered: Parameters<typeof snapshots.put>[0][] = []
    const served: boolean[] = []
    const read = () =>
      Effect.runPromise(
        readThroughSnapshot(store, ticketReducer, streamId, 'all', {
          snapshots,
          writer: { offer: (s) => offered.push(s) },
          observe: {
            served: (b: boolean) => served.push(b),
            read: (_n: string, run: () => Promise<unknown>) => run(),
            reduce: <A>(run: () => A) => run(),
          } as never,
        }),
      )
    const first = await read()
    expect(served).toEqual([false])
    expect(first).toEqual(reduceAll(ticketReducer, stored))
    expect(offered).toHaveLength(1)

    await snapshots.put(offered[0]!)
    expect(await read()).toEqual(first)
    expect(served).toEqual([false, true])
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })
})
