/**
 * The host number's record (ADR 0131 §10): `ProjectPrHosted` rides in `PrDraftOpened`'s batch, and `prByAddress` finds
 * the PR a person's id names.
 */
import { prStream, projectStream, reduceProject } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { prByAddress, readPr, recordPrDraftOpened } from '../src/pr.ts'
import { recordPrNumber } from '../test/pr-numbers.ts'

const run = <A>(e: Effect.Effect<A, Error>) => Effect.runPromise(e)
const opened = (number: number) => ({
  number,
  nodeId: `N${number}`,
  url: `https://x/${number}`,
  found: 'opened' as const,
})

/** PR `n` In progress, with nothing opened and nothing recorded on the project. */
async function inProgress(store: EventStore, n: number) {
  await store.append(prStream('lingtai', n), 0, [
    { type: 'PrSubmitRequested', actor: 'human:steven', data: { by: 'human:steven' } },
  ])
  await store.append(prStream('lingtai', n), 1, [
    {
      type: 'PrInProgress',
      actor: 'conductor',
      data: {
        because: 'submit',
        branch: 'p',
        main: 'main',
        frozenSha: 'a'.repeat(40),
        prBranch: `p-pr-${n}`,
        tickets: [],
      },
    },
  ])
}

const hosted = async (store: EventStore) => reduceProject(await store.read(projectStream('lingtai'))).hosted

describe('PrDraftOpened and the host record are one batch', () => {
  it('appends both, and `hosted` reads the host number back', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    expect(await run(recordPrDraftOpened('lingtai', 1, opened(5), store))).toBe(true)
    expect((await run(readPr('lingtai', 1, store)))?.host?.number).toBe(5)
    expect([...(await hosted(store))]).toEqual([[5, 1]])
  })

  it('writes nothing when the PR is already opened: the host number is recorded once', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    await run(recordPrDraftOpened('lingtai', 1, opened(5), store))
    const heads = [await store.head(prStream('lingtai', 1)), await store.head(projectStream('lingtai'))]
    expect(await run(recordPrDraftOpened('lingtai', 1, opened(5), store))).toBe(false)
    expect([await store.head(prStream('lingtai', 1)), await store.head(projectStream('lingtai'))]).toEqual(heads)
  })

  it('an unrelated project event between the read and the write still ends with both recorded', async () => {
    const inner = createMemoryEventStore()
    await inProgress(inner, 1)
    let raced = false
    const store: EventStore = {
      ...inner,
      appendAll: async (batches) => {
        if (!raced) {
          raced = true
          const version = await inner.head(projectStream('lingtai'))
          await inner.append(projectStream('lingtai'), version, [
            { type: 'ProjectPaused', actor: 'human:steven', data: { project: 'lingtai', by: 'human:steven' } },
          ])
        }
        return inner.appendAll(batches)
      },
    }
    expect(await run(recordPrDraftOpened('lingtai', 1, opened(5), store))).toBe(true)
    expect(raced).toBe(true)
    expect([...(await hosted(inner))]).toEqual([[5, 1]])
    expect((await run(readPr('lingtai', 1, inner)))?.host?.number).toBe(5)
  })

  it('a second record for the same host number replaces the first', async () => {
    const store = createMemoryEventStore()
    for (const n of [3, 4]) {
      const version = await store.head(projectStream('lingtai'))
      await store.append(projectStream('lingtai'), version, [
        { type: 'ProjectPrHosted', actor: 'conductor', data: { n, number: 9 } },
      ])
    }
    expect([...(await hosted(store))]).toEqual([[9, 4]])
  })
})

describe('prByAddress', () => {
  it('finds a host number in the record', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    await inProgress(store, 2)
    await run(recordPrDraftOpened('lingtai', 2, opened(5), store))
    expect(await run(prByAddress('lingtai', '5', store))).toEqual({ kind: 'pr', n: 2, by: 'host' })
  })

  it('finds the host number of a PR opened before the record by reading the PR streams 1..highest', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    await store.append(prStream('lingtai', 1), 2, [{ type: 'PrDraftOpened', actor: 'conductor', data: opened(7) }])
    await recordPrNumber(store, 'lingtai', 1)
    expect(await run(prByAddress('lingtai', '7', store))).toEqual({ kind: 'pr', n: 1, by: 'host' })
  })

  it('an unrecorded project reads nothing: no highest, no probing', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    expect(await run(prByAddress('lingtai', '1', store))).toEqual({ kind: 'none' })
  })

  it('answers by n alone when no host number matches', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    await recordPrNumber(store, 'lingtai', 1)
    expect(await run(prByAddress('lingtai', '1', store))).toEqual({ kind: 'pr', n: 1, by: 'n' })
  })

  it('when both match the host wins and alsoN names the PR the number used to mean', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    await inProgress(store, 2)
    await run(recordPrDraftOpened('lingtai', 2, opened(1), store))
    await recordPrNumber(store, 'lingtai', 2)
    expect(await run(prByAddress('lingtai', '1', store))).toEqual({ kind: 'pr', n: 2, by: 'host', alsoN: 1 })
  })

  it('answers next for `next`, and none for neither or for what is not an id, reading nothing', async () => {
    const store = createMemoryEventStore()
    await inProgress(store, 1)
    await recordPrNumber(store, 'lingtai', 1)
    expect(await run(prByAddress('lingtai', 'next', store))).toEqual({ kind: 'next' })
    expect(await run(prByAddress('lingtai', '9', store))).toEqual({ kind: 'none' })
    for (const id of ['0', '-1', '1.5', 'abc', '', '01']) {
      expect(await run(prByAddress('lingtai', id, store))).toEqual({ kind: 'none' })
    }
  })

  it('a failed read is a failure, never none', async () => {
    const inner = createMemoryEventStore()
    const store: EventStore = { ...inner, read: async () => Promise.reject(new Error('disk gone')) }
    await expect(run(prByAddress('lingtai', '5', store))).rejects.toThrow('disk gone')
  })
})
