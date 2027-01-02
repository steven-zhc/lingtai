/**
 * The recording model of `pnpm evals` (#2013): what one ask does when a call fails, on production's first ask and on
 * its second, and how the cap counts the calls that are out. No model is called: the inner one is a script.
 */
import type { Model, ModelAnswer } from '@lingtai/verify'
import { Deferred, Effect, Fiber } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  CAP_USD,
  FEEDBACK_ASIDE_USD,
  RESERVE_USD,
  STOPPED,
  SUMMARY_ASIDE_USD,
  newLedger,
  recorded,
  totalOf,
} from '../src/evals/ask.ts'

const ok = (answer: unknown = 'yes', costUsd: number | null = 0.01): ModelAnswer => ({ answer, costUsd, failure: null })
const bad = (failure: string, costUsd: number | null = 0.01): ModelAnswer => ({ answer: null, costUsd, failure })

interface Seen {
  callId: string
  model: string
}

function rig(replies: (ModelAnswer | Effect.Effect<ModelAnswer>)[], o: { model?: string; cancelled?: boolean } = {}) {
  const seen: Seen[] = []
  const files = new Map<string, string>()
  const ledger = newLedger()
  let aborted = 0
  const controller = new AbortController()
  if (o.cancelled === true) controller.abort()
  let at = 0
  const inner: Model = {
    ask: (q) => {
      seen.push({ callId: q.callId, model: q.model })
      const r = replies[Math.min(at++, replies.length - 1)]!
      return Effect.isEffect(r) ? r : Effect.succeed(r)
    },
  }
  const { model, state } = recorded(inner, {
    model: o.model,
    ledger,
    dir: '/r/align/a/1',
    caseName: 'align/a',
    write: (p, t) => Effect.sync(() => void files.set(p, t)),
    abort: () => void (aborted += 1),
  })
  const ask = (callId = 'x:s') =>
    Effect.runPromise(model.ask({ prompt: 'p', schema: {}, model: 'claude-a', signal: controller.signal, callId }))
  return { ask, seen, files, ledger, state, aborted: () => aborted, controller }
}

describe('a call that fails is tried once more, and only one', () => {
  it('gives production the second reply where the first timed out and the second answered', async () => {
    const r = rig([bad('timeout: 120s'), ok('yes', 0.02)])
    const got = await r.ask('x:s')
    expect(got).toMatchObject({ answer: 'yes', failure: null })
    // The second has its own call id and its own record, and the session's id comes from the id.
    expect(r.seen.map((s) => s.callId)).toEqual(['x:s', 'x:s:2'])
    expect([...r.files.keys()]).toEqual(['/r/align/a/1/call-1.json', '/r/align/a/1/call-2.json'])
    expect(r.state).toMatchObject({ asks: 1, calls: 2, firstFailed: false })
    expect(r.ledger.priced).toBeCloseTo(0.03)
    expect(r.ledger.halt).toBeNull()
  })

  it('tries an error once more, and a second answer is production’s', async () => {
    const r = rig([bad('crash: boom'), ok()])
    expect(await r.ask()).toMatchObject({ failure: null })
    expect(r.seen).toHaveLength(2)
  })

  it('gives production the second reply where both timed out, and marks the first ask failed', async () => {
    const r = rig([bad('timeout: a'), bad('timeout: b')])
    expect(await r.ask()).toMatchObject({ failure: 'timeout: b' })
    expect(r.state.firstFailed).toBe(true)
    expect(r.ledger.halt).toBeNull()
    expect(r.seen).toHaveLength(2)
  })

  it('does not mark the run failed where the failed ask is production’s second', async () => {
    const r = rig([ok(), bad('timeout: a'), bad('timeout: b')])
    await r.ask('x:s')
    expect(await r.ask('x:t')).toMatchObject({ failure: 'timeout: b' })
    expect(r.state.firstFailed).toBe(false)
    expect(r.state.asks).toBe(2)
    expect(r.files.has('/r/align/a/1/call-3.json')).toBe(true)
  })

  it.each([
    ['a timeout then an error', 'timeout: a', 'crash: b'],
    ['an error then a timeout', 'crash: a', 'timeout: b'],
    ['two errors', 'crash: a', 'error: b'],
  ])('interrupts the run on %s, and answers nothing after', async (_n, first, second) => {
    const r = rig([bad(first), bad(second), ok()])
    expect(await r.ask()).toMatchObject({ answer: null, failure: STOPPED })
    expect(r.ledger.halt).toMatchObject({ by: 'case', caseName: 'align/a', kind: 'service' })
    expect(r.aborted()).toBe(1)
    const before = r.seen.length
    // Production's second ask is not answered, and spends nothing.
    expect(await r.ask('x:t')).toMatchObject({ failure: STOPPED })
    expect(r.seen).toHaveLength(before)
  })

  it('interrupts at once, with no second call, on a call that reached its own limit', async () => {
    const r = rig([bad('out-of-usd: $0.50'), ok()])
    expect(await r.ask()).toMatchObject({ failure: STOPPED })
    expect(r.seen).toHaveLength(1)
    expect(r.ledger.halt).toMatchObject({ by: 'cap', kind: null })
    expect(r.ledger.priced).toBeCloseTo(0.01)
  })

  it('interrupts at once, with no second call, on a cancel', async () => {
    const r = rig([bad('crash: the turn was cancelled'), ok()], { cancelled: true })
    expect(await r.ask()).toMatchObject({ failure: STOPPED })
    expect(r.seen).toHaveLength(1)
    expect(r.ledger.halt).not.toBeNull()
  })

  it('does not try a misfit again: it is the model’s answer, and production may ask', async () => {
    const r = rig([{ answer: null, costUsd: 0.01, failure: 'no-structured-answer: x', misfit: true }, ok()])
    expect(await r.ask()).toMatchObject({ misfit: true })
    expect(r.seen).toHaveLength(1)
    expect(r.state.firstFailed).toBe(false)
  })

  it('does not ask after a stop, and does not let a later stop change the first', async () => {
    const r = rig([bad('crash: a'), bad('crash: b'), ok()])
    await r.ask()
    r.ledger.halt = { ...r.ledger.halt!, by: 'ctrl-c' }
    await r.ask('x:t')
    expect(r.seen).toHaveLength(2)
    expect(r.ledger.halt!.by).toBe('ctrl-c')
  })

  it('asks on --model where one is given', async () => {
    const r = rig([ok()], { model: 'claude-x-9' })
    await r.ask()
    expect(r.seen[0]!.model).toBe('claude-x-9')
  })
})

describe('the record of a call keeps the usage the runtime reported (#2022)', () => {
  const usage = { 'claude-a': { inputTokens: 10, outputTokens: 5 } }
  const read = (r: ReturnType<typeof rig>, n: number): Record<string, unknown> =>
    JSON.parse(r.files.get(`/r/align/a/1/call-${n}.json`)!)

  it('leaves exactly the value the runtime gave in call-1.json', async () => {
    const r = rig([{ ...ok(), usage }])
    await r.ask()
    expect(read(r, 1).usage).toEqual(usage)
  })

  it('leaves no usage key where the runtime gave none, and keeps a falsy value as it was', async () => {
    const r = rig([ok(), { ...ok(), usage: 0 }, { ...ok(), usage: null }])
    await r.ask('x:a')
    await r.ask('x:b')
    await r.ask('x:c')
    expect(read(r, 1)).not.toHaveProperty('usage')
    expect(read(r, 2).usage).toBe(0)
    expect(read(r, 3).usage).toBeNull()
  })

  it('gives each attempt of a failed call its own usage, and keeps the usage of a failed one', async () => {
    const first = { 'claude-a': { inputTokens: 1 } }
    const second = { 'claude-a': { inputTokens: 2 } }
    const r = rig([
      { ...bad('timeout: a'), usage: first },
      { ...ok(), usage: second },
    ])
    await r.ask()
    expect(read(r, 1).usage).toEqual(first)
    expect(read(r, 2).usage).toEqual(second)
  })
})

describe('the cap counts the calls that are out', () => {
  it('holds back the reserve for each call out: check and count are one step', async () => {
    const latches = [0, 1, 2, 3].map(() => Deferred.makeUnsafe<void>())
    let at = 0
    const ledger = newLedger()
    ledger.priced = 3.6
    const seen: string[] = []
    const inner: Model = {
      ask: (q) => {
        seen.push(q.callId)
        return Deferred.await(latches[at++]!).pipe(Effect.as(ok('yes', 0.5)))
      },
    }
    const made = Array.from({ length: 4 }, (_, k) => {
      const { model } = recorded(inner, {
        model: undefined,
        ledger,
        dir: `/r/${k}`,
        caseName: `c${k}`,
        write: () => Effect.void,
        abort: () => {},
      })
      return model
    })
    const ac = new AbortController()
    const all = Effect.runPromise(
      Effect.all(
        made.map((m, k) => m.ask({ prompt: 'p', schema: {}, model: 'm', signal: ac.signal, callId: `c${k}` })),
        { concurrency: 'unbounded' },
      ),
    )
    await new Promise((r) => setTimeout(r, 10))
    // 3.6 + 0.5, + 0.5 = 4.6 are allowed; a third out would be 5.1, past the $5.
    expect(seen).toEqual(['c0', 'c1'])
    expect(ledger.asking).toBe(2)
    expect(ledger.halt).toMatchObject({ by: 'cap' })
    for (const g of latches) Effect.runSync(Deferred.succeed(g, undefined))
    const got = await all
    expect(got.filter((g) => g.failure === STOPPED)).toHaveLength(2)
    // The two that were out came back, and were counted.
    expect(ledger.asking).toBe(0)
    expect(totalOf(ledger)).toBeCloseTo(4.6)
    expect(RESERVE_USD).toBe(0.5)
  })

  it('counts a retry too, and a call cut short as unpriced', async () => {
    const r = rig([bad('timeout: a', null), ok('yes', 0.5)])
    await r.ask()
    expect(r.ledger.unpriced).toBe(1)
    expect(r.ledger.priced).toBeCloseTo(0.5)
    expect(r.state.costUsd).toBeNull()

    const ledger = newLedger()
    const { model } = recorded(
      { ask: () => Effect.never },
      { model: undefined, ledger, dir: '/r', caseName: 'c', write: () => Effect.void, abort: () => {} },
    )
    const fiber = Effect.runFork(
      model.ask({ prompt: 'p', schema: {}, model: 'm', signal: new AbortController().signal, callId: 'c' }),
    )
    await new Promise((r2) => setTimeout(r2, 5))
    expect(ledger.asking).toBe(1)
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(ledger.asking).toBe(0)
    expect(ledger.unpriced).toBe(1)
  })
})

describe('a call cut short has its record, and a stop is published before any record is written', () => {
  it('writes the record of a call that is interrupted, counts it as unpriced, and adds up its time', async () => {
    const files = new Map<string, string>()
    const ledger = newLedger()
    const { model, state } = recorded(
      { ask: () => Effect.never },
      {
        model: undefined,
        ledger,
        dir: '/r/a/1',
        caseName: 'c',
        write: (p, t) => Effect.sync(() => void files.set(p, t)),
        abort: () => {},
      },
    )
    const fiber = Effect.runFork(
      model.ask({ prompt: 'p', schema: {}, model: 'm', signal: new AbortController().signal, callId: 'c:s' }),
    )
    await new Promise((r) => setTimeout(r, 15))
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(ledger.unpriced).toBe(1)
    expect(ledger.ms).toBeGreaterThanOrEqual(10)
    expect(state).toMatchObject({ calls: 1, costUsd: null })
    expect(JSON.parse(files.get('/r/a/1/call-1.json')!)).toMatchObject({
      answer: null,
      failure: 'interrupted',
      costUsd: null,
      unpriced: true,
      callId: 'c:s',
    })
    expect(JSON.parse(files.get('/r/a/1/call-1.json')!)).not.toHaveProperty('usage')
  })

  it('still writes the record of a call that came back when Ctrl+C lands during the write', async () => {
    const files = new Map<string, string>()
    const ledger = newLedger()
    const { model } = recorded(
      { ask: () => Effect.succeed({ answer: { ok: 1 }, costUsd: null, failure: null }) },
      {
        model: undefined,
        ledger,
        dir: '/r/a/1',
        caseName: 'c',
        write: (p, t) => Effect.sleep(20).pipe(Effect.andThen(Effect.sync(() => void files.set(p, t)))),
        abort: () => {},
      },
    )
    const fiber = Effect.runFork(
      model.ask({ prompt: 'p', schema: {}, model: 'm', signal: new AbortController().signal, callId: 'c:s' }),
    )
    await new Promise((r) => setTimeout(r, 5))
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(ledger.unpriced).toBe(1)
    expect(files.has('/r/a/1/call-1.json')).toBe(true)
  })

  const held = (replies: ModelAnswer[], cancelled = false) => {
    const controller = new AbortController()
    if (cancelled) controller.abort()
    const ledger = newLedger()
    const release = Deferred.makeUnsafe<void>()
    const halts: (string | null)[] = []
    let at = 0
    const { model } = recorded(
      { ask: () => Effect.succeed(replies[at++]!) },
      {
        model: undefined,
        ledger,
        dir: '/r',
        caseName: 'c',
        // The record's write waits: whatever the ledger says now is what another case would see.
        write: () =>
          Effect.sync(() => void halts.push(ledger.halt?.by ?? null)).pipe(Effect.andThen(Deferred.await(release))),
        abort: () => {},
      },
    )
    const ask = () =>
      Effect.runFork(model.ask({ prompt: 'p', schema: {}, model: 'm', signal: controller.signal, callId: 'c:s' }))
    return { ledger, release, halts, ask }
  }

  it('latches out-of-usd while the record is still being written', async () => {
    const h = held([bad('out-of-usd: $0.50', 0.5)])
    const fiber = h.ask()
    await new Promise((r) => setTimeout(r, 5))
    expect(h.halts).toEqual(['cap'])
    expect(h.ledger.halt).not.toBeNull()
    Effect.runSync(Deferred.succeed(h.release, undefined))
    expect(await Effect.runPromise(Fiber.join(fiber))).toMatchObject({ failure: STOPPED })
  })

  it('latches a cancel while the record is still being written', async () => {
    const h = held([bad('crash: the turn was cancelled', 0)], true)
    const fiber = h.ask()
    await new Promise((r) => setTimeout(r, 5))
    expect(h.halts).toEqual(['case'])
    Effect.runSync(Deferred.succeed(h.release, undefined))
    await Effect.runPromise(Fiber.join(fiber))
  })

  it('latches a second service failure while the second record is still being written', async () => {
    const h = held([bad('error: a'), bad('error: b')])
    const fiber = h.ask()
    await new Promise((r) => setTimeout(r, 5))
    // The first record's write is the first to wait; let it through.
    Effect.runSync(Deferred.succeed(h.release, undefined))
    await new Promise((r) => setTimeout(r, 5))
    expect(h.halts).toEqual([null, 'case'])
    expect(h.ledger.halt).toMatchObject({ kind: 'service' })
    await Effect.runPromise(Fiber.join(fiber))
  })
})

describe('a full run keeps $1 of the cap for its summary (#2016)', () => {
  it('stops the exam $1 sooner than a part would', async () => {
    const full = rig([ok('yes', 0.01)])
    full.ledger.capUsd = CAP_USD - SUMMARY_ASIDE_USD - FEEDBACK_ASIDE_USD
    full.ledger.keptFor = 'summary-and-feedback'
    full.ledger.priced = 3.6
    expect(await full.ask()).toMatchObject({ failure: 'stopped' })
    expect(full.ledger.halt?.by).toBe('cap')
    expect(full.ledger.halt?.why).toContain('$3.5')
    expect(full.ledger.halt?.why).toContain('$1 留给了最后的总结，$0.5 留给了反馈')
    const part = rig([ok('yes', 0.01)])
    part.ledger.capUsd = CAP_USD - FEEDBACK_ASIDE_USD
    part.ledger.priced = 3.6
    expect(await part.ask()).toMatchObject({ answer: 'yes', failure: null })
  })

  it('has a cap of $5 for a part and $4 for a full run', () => {
    expect(newLedger().capUsd).toBe(5)
    expect(newLedger(CAP_USD - SUMMARY_ASIDE_USD).capUsd).toBe(4)
    expect(SUMMARY_ASIDE_USD).toBe(1)
  })

  it('keeps $0.50 for the feedback of a part too, and says what the money is for (#2037)', async () => {
    const part = rig([ok('yes', 0.01)])
    part.ledger.capUsd = CAP_USD - FEEDBACK_ASIDE_USD
    part.ledger.priced = 4.2
    expect(await part.ask()).toMatchObject({ failure: 'stopped' })
    expect(part.ledger.halt?.why).toContain('$0.5 留给了最后的反馈')
    expect(part.ledger.halt?.why).not.toContain('总结')
    expect(FEEDBACK_ASIDE_USD).toBe(0.5)
  })
})
