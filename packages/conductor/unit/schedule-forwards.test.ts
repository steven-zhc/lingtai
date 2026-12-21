/**
 * `runQueue` rebuilds `runOnce`'s options key by key, so a key it does not name
 * is dropped without a type error (#1708). `verify` and `snapshotWriter` are the
 * two the host's `common` carries that it once did not.
 */
import type { Runtime } from '@lingtai/agent'
import type { ProjectState } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { Recipe } from '@lingtai/recipe'
import { Effect, Layer } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentHost, Repo } from '../src/ports.ts'
import { runQueue } from '../src/schedule.ts'
import { createSlots } from '../src/slots.ts'

const seen = vi.hoisted(() => ({ opts: [] as Record<string, unknown>[] }))

vi.mock('../src/queue.ts', () => ({
  waitingOnAPersonEffect: () => Effect.succeed([]),
  selectRunnable: async () => [{ taskId: 'ticket-p-7', issue: '7', title: 't', kind: 'bug' }],
}))
vi.mock('../src/conduct.ts', async () => {
  const { Effect } = await import('effect')
  return {
    runOnce: (opts: Record<string, unknown>) => {
      seen.opts.push(opts)
      return Effect.succeed({ ok: false, stage: 'env', detail: 'stop here' })
    },
  }
})
vi.mock('@lingtai/recipe/settings', () => ({
  branchOf: () => 'main',
  selectionOf: () => ({ mode: 'solo', tickets: 'github' }),
  effectiveTakeOf: () => 'all',
  queueOf: () => ({ kinds: ['bug'], exclude: [], backoff: '1h', assignee: { take: 'all' } }),
  kindsOf: () => ['bug'],
  backoffOf: () => '1h',
}))

const queue = (extra: Record<string, unknown>) => {
  const client = {
    getIssue: async () => ({ body: '' }),
    listOpenIssues: async () => [
      {
        number: 7,
        title: 't',
        state: 'open' as const,
        labels: [{ name: 'bug', color: null }],
        assignees: [],
        dependencies: { blockedBy: 0 },
        parent: null,
        subIssues: null,
      },
    ],
  }
  return Effect.runPromise(
    runQueue({
      project: { project: 'p' } as ProjectState,
      client: client as never,
      runtime: {} as Runtime,
      hookBinary: '/nonexistent',
      store: createMemoryEventStore(),
      prompt: 'p',
      recipe: {} as Recipe,
      max: 1,
      log: () => {},
      ...extra,
    }).pipe(Effect.provide(Layer.merge(Layer.succeed(Repo, {} as never), Layer.succeed(AgentHost, {} as never)))),
  )
}

const verify = (() => {}) as never
const snapshotWriter = { offer: () => {} } as never

const paths = {
  'one at a time': () => ({}),
  detached: () => ({ slots: { set: createSlots(), limit: 1, started: () => {} } }),
}

describe.each(Object.entries(paths))('runQueue, %s', (_, extra) => {
  beforeEach(() => {
    seen.opts = []
  })

  it('hands runOnce the same verify machine and snapshot writer it was given', async () => {
    await queue({ ...extra(), verify, snapshotWriter })
    // The detached pass is not awaited by `runQueue`; let it settle.
    await vi.waitFor(() => expect(seen.opts).toHaveLength(1))
    expect(seen.opts[0]!.verify).toBe(verify)
    expect(seen.opts[0]!.snapshotWriter).toBe(snapshotWriter)
  })

  it('leaves both keys absent when it was given neither', async () => {
    await queue(extra())
    await vi.waitFor(() => expect(seen.opts).toHaveLength(1))
    expect('verify' in seen.opts[0]!).toBe(false)
    expect('snapshotWriter' in seen.opts[0]!).toBe(false)
  })
})
