import { createSlots } from '@lingtai/conductor'
import { memoryTickets } from '@lingtai/conductor/memory-tickets'
import { type ControlState, type ProjectState, ticketStream } from '@lingtai/domain'
import { aClaim, aLanding, aResolution, anAttemptRef, aWait, aWaitId } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { resolveRecipe } from '@lingtai/recipe'
import { Deferred, Effect, Option } from 'effect'
import { describe, expect, it } from 'vitest'

import { conductProjects, conductWork, type ConductWorld, type TurnOutcome } from '../src/conduct.ts'

const runConduct = (o: Parameters<typeof conductProjects>[0]) => Effect.runPromise(conductProjects(o))

/**
 * `conductWork`'s own `continuing` dispatch (#465, 0120 §6).
 *
 * `ContinueRequested` has no "consumed" counterpart — `control.continuing`
 * only ever grows — so what has to be proven here is that a stale row
 * (already continued, or moved off `approved` some other way) does not match
 * forever and does not shadow a later, genuinely live row for the same
 * project.
 */

const PROJECT: ProjectState = {
  project: 'lingtai',
  owner: null,
  base: 'main',
  configHash: 'hash',
  fromSha: '0'.repeat(40),
  refused: null,
  paused: null,
  removed: null,
  recipe: null,
  sandboxObserved: null,
  highestPr: null,
  hosted: new Map(),
  version: 1,
  lastSeq: null,
}

const RECIPE_YAML = `
version: 2
branch:
  main: main
repo:
  remote: https://example.invalid/local.git
source:
  kinds: [bug]
  tickets: db
env:
  plantAt: .env.local
runtime:
  agent: claude-code
steps:
  implement:
    - name: write it
      agent: claude-code
      prompt: go
`

const SHA = 'a'.repeat(40)

function controlWith(continuing: ControlState['continuing']): ControlState {
  return {
    paused: false,
    by: null,
    reason: null,
    shutdown: null,
    requested: [],
    continuing,
    discussions: [],
    dayCeiling: { reached: null, raised: null },
  }
}

async function approvedTicket(store: ReturnType<typeof createMemoryEventStore>, issue: number, runId: string) {
  const ticketId = ticketStream('lingtai', issue)
  const item = makeStream(ticketId)
  const waitId = aWaitId()
  await store.append(ticketId, 0, [
    ...aClaim(item, runId),
    ...aWait(
      item,
      { _tag: 'SignoffRequired', run: anAttemptRef(runId), step: 'merge', action: 'human:land', question: 'land it?' },
      waitId,
    ),
    ...aResolution(item, waitId, { _tag: 'Approve', onSha: SHA }, 'human:steven'),
  ])
}

async function alreadyLandedTicket(store: ReturnType<typeof createMemoryEventStore>, issue: number, runId: string) {
  const ticketId = ticketStream('lingtai', issue)
  const item = makeStream(ticketId)
  const waitId = aWaitId()
  await store.append(ticketId, 0, [
    ...aClaim(item, runId),
    ...aWait(
      item,
      { _tag: 'SignoffRequired', run: anAttemptRef(runId), step: 'merge', action: 'human:land', question: 'land it?' },
      waitId,
    ),
    ...aResolution(item, waitId, { _tag: 'Approve', onSha: SHA }, 'human:steven'),
    // The continuation's own reclaim, then its landing — the ticket is no
    // longer `approved`, and this row is spent.
    ...aClaim(item, runId),
    ...aLanding(item, 'b'.repeat(40)),
  ])
}

async function worldFor(yaml: string = RECIPE_YAML) {
  const resolved = await resolveRecipe(async () => yaml, 'main')
  const tickets = memoryTickets()
  return { resolved, tickets }
}

describe('conductWork: a continuing row that has gone stale', () => {
  it('is skipped — the pass falls through to the queue rather than matching it forever', async () => {
    const store = createMemoryEventStore()
    await alreadyLandedTicket(store, 465, 'pass-465')

    const { resolved, tickets } = await worldFor()
    const runOnceCalls: unknown[] = []
    const runQueueCalls: string[] = []
    const world: ConductWorld = {
      createGitHubClient: () => {
        throw new Error('not reached — no owner')
      },
      currentRecipe: async () => resolved,
      ticketsFor: () => Effect.succeed(tickets),
      selectRunnable: async ({ offered }) =>
        offered.map((o) => ({ taskId: `t-${o.ref}`, issue: o.ref, title: o.title, kind: o.kind })),
      runOnce: () => {
        runOnceCalls.push(null)
        throw new Error('not reached — the row is stale')
      },
      runQueue: (options) => {
        runQueueCalls.push(options.project.project!)
        return Effect.succeed({ ran: [], stopped: 'empty', attempted: [] })
      },
    }

    const outcome: TurnOutcome = { projects: 0, ran: 0, refused: [] }
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith([{ project: 'lingtai', issue: '465', runId: 'pass-465', by: 'human:steven' }]),
        outcome,
        log: () => {},
        store,
      },
      world,
    )

    await runConduct({ projects: [PROJECT], codeSha: null, outcome, log: () => {}, work })

    expect(runOnceCalls).toEqual([])
    expect(runQueueCalls).toEqual(['lingtai'])
    expect(outcome.ran).toBe(0)
  })
})

describe('conductWork: a continuing row declined at claim', () => {
  it('falls through to the queue in the same pass, rather than ending it as if nothing were runnable', async () => {
    const store = createMemoryEventStore()
    await approvedTicket(store, 470, 'pass-470')

    const { resolved, tickets } = await worldFor()
    const runOnceCalls: { issue: number; continuing: unknown }[] = []
    const runQueueCalls: string[] = []
    const world: ConductWorld = {
      createGitHubClient: () => {
        throw new Error('not reached — no owner')
      },
      currentRecipe: async () => resolved,
      ticketsFor: () => Effect.succeed(tickets),
      selectRunnable: async ({ offered }) =>
        offered.map((o) => ({ taskId: `t-${o.ref}`, issue: o.ref, title: o.title, kind: o.kind })),
      runOnce: (options) => {
        runOnceCalls.push({ issue: options.issue, continuing: options.continuing })
        return Effect.succeed({
          ok: false,
          ticketId: 't-470',
          runId: 'pass-470',
          stage: 'claim',
          detail: 'passed over: excluded-label',
        })
      },
      runQueue: (options) => {
        runQueueCalls.push(options.project.project!)
        return Effect.succeed({ ran: [], stopped: 'empty', attempted: [] })
      },
    }

    const outcome: TurnOutcome = { projects: 0, ran: 0, refused: [] }
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith([{ project: 'lingtai', issue: '470', runId: 'pass-470', by: 'human:steven' }]),
        outcome,
        log: () => {},
        store,
      },
      world,
    )

    await runConduct({ projects: [PROJECT], codeSha: null, outcome, log: () => {}, work })

    expect(runQueueCalls).toEqual(['lingtai'])
    expect(outcome.ran).toBe(0)
    expect(runOnceCalls).toEqual([{ issue: 470, continuing: { runId: 'pass-470' } }])
  })
})

describe('conductWork: two continuing rows for the same project', () => {
  it('skips the stale first row and dispatches the live second one, rather than shadowing it forever', async () => {
    const store = createMemoryEventStore()
    await alreadyLandedTicket(store, 465, 'pass-465')
    await approvedTicket(store, 470, 'pass-470')

    const { resolved, tickets } = await worldFor()
    const runOnceCalls: { issue: number; continuing: unknown; merge: unknown }[] = []
    const world: ConductWorld = {
      createGitHubClient: () => {
        throw new Error('not reached — no owner')
      },
      currentRecipe: async () => resolved,
      ticketsFor: () => Effect.succeed(tickets),
      selectRunnable: async ({ offered }) =>
        offered.map((o) => ({ taskId: `t-${o.ref}`, issue: o.ref, title: o.title, kind: o.kind })),
      runOnce: (options) => {
        runOnceCalls.push({ issue: options.issue, continuing: options.continuing, merge: options.merge })
        return Effect.succeed({ ok: 'held', ticketId: 't-470', runId: 'pass-470', headSha: SHA, step: 'merge' })
      },
      runQueue: () => {
        throw new Error('not reached — a live continuing row was offered first')
      },
    }

    const outcome: TurnOutcome = { projects: 0, ran: 0, refused: [] }
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith([
          { project: 'lingtai', issue: '465', runId: 'pass-465', by: 'human:steven' },
          { project: 'lingtai', issue: '470', runId: 'pass-470', by: 'human:steven' },
        ]),
        outcome,
        log: () => {},
        store,
        // A pass started under `--no-merge` must still ask nothing of a
        // genuine continuation (0120 §6's own Watch out) — `runOnce` itself
        // is what decides that from `options.continuing`, not this call
        // site, so `merge` passes through unmodified either way.
        merge: false,
      },
      world,
    )

    await runConduct({ projects: [PROJECT], codeSha: null, outcome, log: () => {}, work })

    expect(runOnceCalls).toEqual([{ issue: 470, continuing: { runId: 'pass-470' }, merge: false }])
    expect(outcome.ran).toBe(1)
  })
})

/** A world whose `runOnce` is `run`, and whose queue is empty. */
function worldRunning(
  resolved: Awaited<ReturnType<typeof worldFor>>['resolved'],
  tickets: Awaited<ReturnType<typeof worldFor>>['tickets'],
  run: ConductWorld['runOnce'],
): ConductWorld {
  return {
    createGitHubClient: () => {
      throw new Error('not reached — no owner')
    },
    currentRecipe: async () => resolved,
    ticketsFor: () => Effect.succeed(tickets),
    selectRunnable: async () => [],
    runOnce: run,
    runQueue: () => Effect.succeed({ ran: [], stopped: 'empty', attempted: [] }),
  }
}

const HELD = { ok: 'held', ticketId: 't-470', runId: 'pass-470', headSha: SHA, step: 'merge' } as const
const ROW = { project: 'lingtai', issue: '470', runId: 'pass-470', by: 'human:steven' }
const HERE = { ref: null, looked: Effect.void }

describe('conductWork: a detached pass', () => {
  it('outlives the look, and nothing interrupts it', async () => {
    const store = createMemoryEventStore()
    await approvedTicket(store, 470, 'pass-470')
    const { resolved, tickets } = await worldFor()
    const gate = Deferred.makeUnsafe<void>()
    let interrupted = false
    let finished = false
    const world = worldRunning(resolved, tickets, () =>
      Deferred.await(gate).pipe(
        Effect.onInterrupt(() => Effect.sync(() => void (interrupted = true))),
        Effect.map(() => {
          finished = true
          return HELD
        }),
      ),
    )
    const handed: Promise<boolean | void>[] = []
    const outcome: TurnOutcome = { projects: 0, ran: 0, refused: [] }
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith([ROW]),
        outcome,
        log: () => {},
        store,
        slots: { set: createSlots(), started: (p) => handed.push(p), ceiling: 'set', anyMany: true },
      },
      world,
    )

    // The look returns while the pass is still waiting on the gate.
    expect(await Effect.runPromise(work(PROJECT, HERE))).toBe('looked')
    expect(handed).toHaveLength(1)
    expect(finished).toBe(false)

    await Effect.runPromise(Deferred.succeed(gate, undefined))
    expect(await handed[0]).toBe(true)
    expect(finished).toBe(true)
    expect(interrupted).toBe(false)
    expect(outcome.ran).toBe(1)
  })
})

describe('conductWork: runtime.concurrency holds without a daily ceiling', () => {
  const run = async (yaml: string, ceiling: 'set' | 'unset' | { unread: string }, rows: (typeof ROW)[]) => {
    const { resolved, tickets } = await worldFor(yaml)
    const store = createMemoryEventStore()
    for (const r of rows) await approvedTicket(store, Number(r.issue), r.runId)
    const told: string[] = []
    const handed: Promise<boolean | void>[] = []
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith(rows),
        outcome: { projects: 0, ran: 0, refused: [] },
        log: () => {},
        tell: (line: string) => told.push(line),
        store,
        slots: { set: createSlots(), started: (p) => handed.push(p), ceiling, anyMany: false },
      },
      worldRunning(resolved, tickets, () => Effect.succeed(HELD)),
    )
    await Effect.runPromise(work(PROJECT, HERE))
    await Promise.all(handed)
    return { told, handed }
  }
  const asking = (n: number) =>
    RECIPE_YAML.replace('  agent: claude-code\nsteps:', `  agent: claude-code\n  concurrency: ${n}\nsteps:`)

  it('says nothing is ignored, whatever the recipe asks', async () => {
    for (const yaml of [RECIPE_YAML, asking(3)]) {
      expect((await run(yaml, 'unset', [])).told.filter((l) => l.includes('is ignored'))).toEqual([])
    }
  })

  it('detaches a look with no ceiling, and with one that could not be read', async () => {
    expect((await run(asking(2), 'unset', [ROW])).handed).toHaveLength(1)
    expect((await run(asking(2), { unread: 'x' }, [ROW])).handed).toHaveLength(1)
  })
})

describe('conductWork: the turn’s span is the parent of the pass’s', () => {
  /** What the fake `runOnce` sees: the span it opens, and that span's parent. */
  const spans = () => {
    const seen: { parent: string | undefined }[] = []
    const run: ConductWorld['runOnce'] = () =>
      Effect.gen(function* () {
        const mine = yield* Effect.currentSpan
        seen.push({ parent: Option.getOrUndefined(mine.parent)?.spanId })
        return HELD
      }).pipe(Effect.orDie, Effect.withSpan('pass'))
    return { seen, run }
  }
  const underTurn = (look: Effect.Effect<unknown>) =>
    Effect.gen(function* () {
      const turn = yield* Effect.currentSpan
      yield* look
      return turn.spanId
    }).pipe(Effect.orDie, Effect.withSpan('turn'))

  it('for an awaited pass', async () => {
    const store = createMemoryEventStore()
    await approvedTicket(store, 470, 'pass-470')
    const { resolved, tickets } = await worldFor()
    const { seen, run } = spans()
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith([ROW]),
        outcome: { projects: 0, ran: 0, refused: [] },
        log: () => {},
        store,
      },
      worldRunning(resolved, tickets, run),
    )
    const turn = await Effect.runPromise(underTurn(work(PROJECT, HERE)))
    expect(seen).toHaveLength(1)
    expect(seen[0]!.parent).toBe(turn)
  })

  it('for a detached one', async () => {
    const store = createMemoryEventStore()
    await approvedTicket(store, 470, 'pass-470')
    const { resolved, tickets } = await worldFor()
    const { seen, run } = spans()
    const handed: Promise<boolean | void>[] = []
    const work = conductWork(
      {
        hookBinary: '/dev/null',
        prompt: 'go',
        control: controlWith([ROW]),
        outcome: { projects: 0, ran: 0, refused: [] },
        log: () => {},
        store,
        slots: { set: createSlots(), started: (p) => handed.push(p), ceiling: 'set', anyMany: true },
      },
      worldRunning(resolved, tickets, run),
    )
    const turn = await Effect.runPromise(underTurn(work(PROJECT, HERE)))
    await Promise.all(handed)
    expect(seen).toHaveLength(1)
    expect(seen[0]!.parent).toBe(turn)
  })
})
