import { reduceTicket, ticketStream } from '@lingtai/domain'
import { aClaim, anAttemptRef, aWait } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
/**
 * A ticket closed outside Lingtai while it waits on a person is closed on the log too (#1872).
 *
 * Against the memory store, with `closeHoldingEffect` standing in for the lock `closeEffect` takes.
 */
import { describe, expect, it, vi } from 'vitest'

import { closeHoldingEffect, type CloseOptions } from '../src/close.ts'
import { sweepClosedOutside } from '../src/closed-outside.ts'

const PROJECT = 'lingtai'

async function seed(issue: number, { blocked }: { blocked: boolean }) {
  const store = createMemoryEventStore()
  const id = ticketStream(PROJECT, issue)
  const item = makeStream(id)
  await store.append(id, 0, [
    ...aClaim(item, `pass-${issue}`),
    ...(blocked
      ? aWait(item, {
          _tag: 'AgentQuestion',
          run: anAttemptRef(`pass-${issue}`),
          step: 'implement',
          questions: [],
          said: 'which helper?',
        })
      : []),
  ])
  return { store, id }
}

const unlocked = (store: ReturnType<typeof createMemoryEventStore>) => (o: CloseOptions) =>
  closeHoldingEffect(o, store, ticketStream(o.project, o.issue))

const sweep = (
  store: ReturnType<typeof createMemoryEventStore>,
  over: Partial<Parameters<typeof sweepClosedOutside>[0]> & { issueState?: 'open' | 'closed' } = {},
) => {
  const getIssue = vi.fn(async () => ({ state: over.issueState ?? 'closed' }))
  const lines: string[] = []
  const run = () =>
    Effect.runPromise(
      sweepClosedOutside({
        project: PROJECT,
        listed: [],
        waiting: Effect.succeed([40]),
        source: { getIssue } as never,
        reason: 'closed on GitHub',
        store,
        close: unlocked(store),
        log: (l) => lines.push(l),
        ...over,
      }),
    )
  return { run, getIssue, lines }
}

const types = async (store: ReturnType<typeof createMemoryEventStore>, id: string) =>
  (await store.read(id)).map((e) => e.type)

describe('a ticket closed outside while it waits on a person', () => {
  it('is closed once, with the reason, and a second pass adds nothing', async () => {
    const { store, id } = await seed(40, { blocked: true })
    const s = sweep(store)

    expect(await s.run()).toEqual([40])
    expect(await types(store, id)).toEqual(['TicketClaimed', 'WaitStarted', 'WaitResolved', 'TicketClosed'])
    expect(reduceTicket(await store.read(id)).lifecycle).toMatchObject({
      status: 'closed',
      by: 'conductor',
      reason: 'closed on GitHub',
    })

    expect(await s.run()).toEqual([])
    expect(await types(store, id)).toHaveLength(4)
  })

  it('says the ticket table when the tickets are the table', async () => {
    const { store, id } = await seed(40, { blocked: true })
    await sweep(store, { reason: 'closed in the ticket table' }).run()
    expect(reduceTicket(await store.read(id)).lifecycle).toMatchObject({ reason: 'closed in the ticket table' })
  })

  it('is left alone while its attempt is running', async () => {
    const { store, id } = await seed(40, { blocked: false })
    expect(await sweep(store).run()).toEqual([])
    expect(await types(store, id)).toEqual(['TicketClaimed'])
  })

  it('is left alone when the stream moves between the read and the append', async () => {
    const { store, id } = await seed(40, { blocked: true })
    const racing = (o: CloseOptions) =>
      Effect.promise(async () => {
        const version = reduceTicket(await store.read(id)).version
        await store.append(id, version, aClaim(makeStream(id), 'pass-41'))
      }).pipe(Effect.flatMap(() => unlocked(store)(o)))
    const s = sweep(store, { close: racing })

    expect(await s.run()).toEqual([])
    expect(await types(store, id)).not.toContain('TicketClosed')
  })

  it('is not asked about while GitHub still lists it', async () => {
    const { store, id } = await seed(40, { blocked: true })
    const s = sweep(store, { listed: [40] })

    expect(await s.run()).toEqual([])
    expect(s.getIssue).not.toHaveBeenCalled()
    expect(await types(store, id)).not.toContain('TicketClosed')
  })

  it('is left open when the issue is still open', async () => {
    const { store, id } = await seed(40, { blocked: true })
    expect(await sweep(store, { issueState: 'open' }).run()).toEqual([])
    expect(await types(store, id)).not.toContain('TicketClosed')
  })

  it('closes nothing, and does not fail, when the issue cannot be read', async () => {
    const { store, id } = await seed(40, { blocked: true })
    const s = sweep(store, {
      source: {
        getIssue: async () => {
          throw new Error('404')
        },
      } as never,
    })

    expect(await s.run()).toEqual([])
    expect(await types(store, id)).not.toContain('TicketClosed')
    expect(s.lines.join('\n')).toContain('#40 left as it was')
  })

  it('closes nothing when the waiting list cannot be read', async () => {
    const { store } = await seed(40, { blocked: true })
    expect(await sweep(store, { waiting: Effect.fail(new Error('down')) }).run()).toEqual([])
  })

  it('logs and goes on to the next candidate when a stream read rejects (a defect, not a typed failure)', async () => {
    const { store, id } = await seed(41, { blocked: true })
    const real = store.read.bind(store)
    let reads = 0
    const flaky = {
      ...store,
      read: async (stream: string, ...rest: never[]) => {
        if (++reads === 1) throw new Error('connection reset')
        return real(stream, ...rest)
      },
    } as typeof store
    const s = sweep(flaky, { waiting: Effect.succeed([40, 41]), close: unlocked(store) })

    expect(await s.run()).toEqual([41])
    expect(s.lines.join('\n')).toContain('#40 left as it was — connection reset')
    expect(await types(store, id)).toContain('TicketClosed')
  })

  it('closes nothing, and does not fail, when the waiting list rejects', async () => {
    const { store } = await seed(40, { blocked: true })
    const s = sweep(store, { waiting: Effect.promise(() => Promise.reject(new Error('db down'))) })
    expect(await s.run()).toEqual([])
    expect(s.lines.join('\n')).toContain('could not read what is waiting — db down')
  })
})
