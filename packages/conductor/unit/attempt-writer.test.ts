/**
 * The attempt's stream has one writer (#1752). Two actions at `implement` — the hook server appending at the version
 * it cached, and `emit` reading the head and then appending — used to refuse each other (#1722) or lose a row without
 * a word. The memory store is held to the real store's contract (`event-store/test/contract.ts`), so what it refuses
 * here is what the real one does; the two-client race on Postgres is `pnpm test:integration`'s.
 */
import { parsePayload, type ToAppend } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { appendOnce } from '../src/append-once.ts'
import { makeAttemptWriter } from '../src/attempt-writer.ts'

const event = (type: 'RunPrompted' | 'RunTouchedFile', n: number): ToAppend =>
  type === 'RunTouchedFile'
    ? { type, actor: 'conductor', data: parsePayload(type, { path: `f${n}.ts`, op: 'edit' }) }
    : {
        type,
        actor: 'conductor',
        data: parsePayload(type, { promptVersion: `v${n}`, bytes: n, prompt: `p${n}`, runtimeVersion: null }),
      }

describe('the attempt writer (#1752)', () => {
  it('a hook-server append at a cached version and an `emit` at the same moment both land', async () => {
    const store = createMemoryEventStore()
    await store.append('pass-run', 0, [event('RunPrompted', 0)])
    const cached = 1
    const services = await Effect.runPromise(Effect.context<never>())
    const writer = makeAttemptWriter(store, services)

    const emitted = Effect.runPromise(
      writer.oneAtATime(appendOnce(store, 'pass-run', new WeakMap(), {}, event('RunPrompted', 1))),
    )
    // The hook server's append, at the version it cached before `emit` moved the head.
    const hooked = writer.store.append('pass-run', cached, [event('RunTouchedFile', 2)])
    await Promise.all([emitted, hooked])

    const stream = await store.read('pass-run')
    expect(stream.map((e) => e.version)).toEqual([1, 2, 3])
    expect(stream.map((e) => e.type).sort()).toEqual(['RunPrompted', 'RunPrompted', 'RunTouchedFile'])
  })

  it('refuses the same pair without the writer, which is what it closes', async () => {
    const store = createMemoryEventStore()
    await store.append('pass-run', 0, [event('RunPrompted', 0)])
    const emitted = Effect.runPromise(appendOnce(store, 'pass-run', new WeakMap(), {}, event('RunPrompted', 1)))
    const hooked = store.append('pass-run', 1, [event('RunTouchedFile', 2)])
    const settled = await Promise.allSettled([emitted, hooked])
    expect(settled.map((s) => s.status)).toContain('rejected')
  })

  it('many writers at once all land, in some order, and none is refused', async () => {
    const store = createMemoryEventStore()
    const services = await Effect.runPromise(Effect.context<never>())
    const writer = makeAttemptWriter(store, services)
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        i % 2 === 0
          ? writer.store.append('pass-run', 0, [event('RunTouchedFile', i)])
          : Effect.runPromise(
              writer.oneAtATime(appendOnce(store, 'pass-run', new WeakMap(), {}, event('RunPrompted', i))),
            ),
      ),
    )
    expect((await store.read('pass-run')).map((e) => e.version)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
  })
})
