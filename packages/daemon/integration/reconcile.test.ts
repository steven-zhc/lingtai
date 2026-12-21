/**
 * Reconciliation, against the real store and a real directory.
 *
 * The property that matters is not "it deletes things" but **which** things: a
 * live run's worktree must survive, because deleting one is worse than leaving
 * a dead one. So the fixture has both, side by side, and the assertion is about
 * the pair.
 */
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { selectRunnable } from '@lingtai/conductor/queue'
import type { Envelope, ProjectState, ToAppend } from '@lingtai/domain'
import { aClaim, aWait } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { eventStore, type EventStore } from '@lingtai/event-store'
import { taskViewProjection } from '@lingtai/projector'
import { createProjectionRunner } from '@lingtai/projector/test/promise-runner'
import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'

import { existsEffect, findOrphanLogsEffect, findOrphansEffect, reconcileEffect } from '../src/index.ts'

const PROJECT = `esctest${crypto.randomUUID().slice(0, 6)}`
const created = new Set<string>()
let store: EventStore
let home: string

const wt = (runId: string) => join(home, 'worktrees', PROJECT, runId)
/** The worktree's shape, one directory over. That is the whole point of it. */
const rl = (runId: string) => join(home, 'runs', PROJECT, `${runId}.log`)

async function plantLog(runId: string): Promise<void> {
  await mkdir(join(home, 'runs', PROJECT), { recursive: true })
  await writeFile(rl(runId), '12:00:00  Read    src/x.ts\n', { mode: 0o600 })
}

async function plant(runId: string): Promise<void> {
  await mkdir(wt(runId), { recursive: true })
  await writeFile(join(wt(runId), 'file.txt'), 'work in progress')
}

/**
 * A claim, by a named conductor. `worker` is the whole of what recovery reads
 * now (0027), so every fixture here has to say who took it.
 */
const claim = (runId: string, worker: string, title: string | null = null) => ({
  type: 'TicketClaimed',
  actor: 'conductor',
  data: { runId, worker, title, kind: 'bug' },
})

/** This conductor, and the one it replaced. Two pids, one at a time. */
const ME = 'local:11111'
const DEAD = 'local:22222'

const toAppend = (e: Envelope): ToAppend => ({ type: e.type, actor: e.actor, data: e.data })

const started = (taskId: string) => ({
  type: 'RunStarted',
  actor: 'conductor',
  data: {
    ticketId: taskId,
    runtime: 'claude-code',
    model: 'm',
    promptVersion: 'p',
    baseSha: 'base000',
    configHash: 'c',
    worktree: '/tmp/wt',
    invocation: null,
  },
})

beforeAll(async () => {
  store = eventStore
  home = await mkdtemp(join(tmpdir(), 'lingtai-reconcile-'))
}, 120_000)

describe('reconciliation', () => {
  it('removes a worktree the log says is finished, and leaves a live one alone', async () => {
    const dead = `pass-${PROJECT}-dead`
    const live = `pass-${PROJECT}-live`
    const deadTask = `ticket-${PROJECT}-1`
    const liveTask = `ticket-${PROJECT}-2`
    for (const id of [dead, live, deadTask, liveTask]) created.add(id)

    // Landed: the run is over, the directory is not.
    await store.append(deadTask, 0, [
      claim(dead, ME),
      { type: 'TicketLanded', actor: 'conductor', data: { mergeCommit: 'abc1234', base: 'develop' } },
    ])
    await store.append(dead, 0, [started(deadTask)])

    // Still claimed, by this conductor. An agent between tool calls looks
    // exactly like this, and deleting its worktree would be the worst thing
    // this could do.
    await store.append(liveTask, 0, [claim(live, ME)])
    await store.append(live, 0, [started(liveTask)])

    await plant(dead)
    await plant(live)

    const found = await Effect.runPromise(reconcileEffect({ home, store, worker: ME }))

    expect(found.map((f) => f.stream)).toEqual([dead])
    expect(found[0]!.action).toBe('removed')
    expect(await Effect.runPromise(existsEffect(wt(dead)))).toBe(false)
    expect(await Effect.runPromise(existsEffect(wt(live)))).toBe(true)
  })

  /**
   * The claim that used to be recovered by waiting. Its lease has not lapsed —
   * there is no lease — and the worktree is orphaned anyway, because the
   * conductor named on the claim is not the one running this pass.
   */
  it('treats a claim by another conductor as finished', async () => {
    const stale = `pass-${PROJECT}-stale`
    const staleTask = `ticket-${PROJECT}-3`
    created.add(stale)
    created.add(staleTask)

    await store.append(staleTask, 0, [claim(stale, DEAD)])
    await store.append(stale, 0, [started(staleTask)])
    await plant(stale)

    // Nothing about the claim itself says it is dead — the claim check works
    // that out from the lock and hands the answer over.
    expect(
      (await Effect.runPromise(findOrphansEffect({ home, store, dryRun: true }))).map((f) => f.stream),
    ).not.toContain(stale)

    const found = await Effect.runPromise(
      findOrphansEffect({
        home,
        store,
        dryRun: true,
        abandoned: new Set([staleTask]),
      }),
    )
    expect(found.map((f) => f.stream)).toContain(stale)
    // Still there: dryRun reports, it does not act. A doctor that changed what
    // it was checking would describe a state that no longer exists.
    expect(await Effect.runPromise(existsEffect(wt(stale)))).toBe(true)
  })

  /**
   * A worktree whose run never said what it was for is a mystery, and deleting
   * mysteries is how you stop being able to explain them.
   */
  it('reports a worktree it cannot attribute, and does not remove it', async () => {
    const nameless = `pass-${PROJECT}-nameless`
    await plant(nameless)

    const found = await Effect.runPromise(reconcileEffect({ home, store, worker: ME }))
    const it_ = found.find((f) => f.stream === nameless)

    expect(it_?.action).toBe('reported')
    expect(await Effect.runPromise(existsEffect(wt(nameless)))).toBe(true)

    // A second start finds the same mystery and appends nothing for it.
    const reconciled = async () => (await store.readTypes('ctl-conductor', ['Reconciled'])).length
    const before = await reconciled()
    const again = await Effect.runPromise(reconcileEffect({ home, store, worker: ME }))
    expect(again.find((f) => f.stream === nameless)).toBeUndefined()
    expect(await reconciled()).toBe(before)
  })

  /**
   * **A log is kept until its ticket is done, and that is not the worktree's
   * rule.**
   *
   * A worktree belonging to a run that is over is always wrong — it holds a
   * branch checked out. A log belonging to a run that is over is the ordinary
   * case and the whole point: it exists to explain why an item is *not* done
   * ([0034](../../../doc/decisions-archive/0034-the-run-log.md) §5). So the three
   * fixtures here are the three answers, side by side, and the assertion is
   * about the set.
   */
  it("reaps a landed item's log, keeps an unfinished one's, and reports a mystery", async () => {
    const landed = `pass-${PROJECT}-log-landed`
    const waiting = `pass-${PROJECT}-log-waiting`
    const nameless = `pass-${PROJECT}-log-nameless`
    const landedTask = `ticket-${PROJECT}-10`
    const waitingTask = `ticket-${PROJECT}-11`
    for (const id of [landed, waiting, landedTask, waitingTask]) created.add(id)

    await store.append(landedTask, 0, [
      claim(landed, ME),
      { type: 'TicketLanded', actor: 'conductor', data: { mergeCommit: 'def5678', base: 'main' } },
    ])
    await store.append(landed, 0, [started(landedTask)])

    // Blocked on a person. The log is half of what they answer the question
    // with, so it must survive a reconcile that runs while they think.
    const waitingItem = makeStream(waitingTask)
    await store.append(
      waitingTask,
      0,
      [
        ...aClaim(waitingItem, waiting, ME),
        ...aWait(waitingItem, {
          _tag: 'SignoffRequired',
          run: { runId: waiting },
          step: 'merge',
          action: '--no-merge',
          question: 'merge it?',
        }),
      ].map(toAppend),
    )
    await store.append(waiting, 0, [started(waitingTask)])

    for (const id of [landed, waiting, nameless]) await plantLog(id)

    // Reported before anything is touched, so a `lingtai doctor` reading the
    // same function says what would happen without making it happen.
    const dry = await Effect.runPromise(findOrphanLogsEffect({ home, store, dryRun: true }))
    expect(dry.find((f) => f.stream === landed)?.action).toBe('reported')

    const found = await Effect.runPromise(reconcileEffect({ home, store, worker: ME }))

    expect(found.find((f) => f.stream === landed)?.action).toBe('removed')
    expect(await Effect.runPromise(existsEffect(rl(landed)))).toBe(false)

    // Not a finding at all: nothing has diverged, the file is doing its job.
    expect(found.map((f) => f.stream)).not.toContain(waiting)
    expect(await Effect.runPromise(existsEffect(rl(waiting)))).toBe(true)

    // Deleting mysteries is how you stop being able to explain them.
    expect(found.find((f) => f.stream === nameless)?.action).toBe('reported')
    expect(await Effect.runPromise(existsEffect(rl(nameless)))).toBe(true)
  })

  it('appends nothing when there is nothing to say', async () => {
    const quiet = await mkdtemp(join(tmpdir(), 'lingtai-quiet-'))
    const before = (await store.read('ctl-conductor')).length

    const found = await Effect.runPromise(reconcileEffect({ home: quiet, store, worker: ME }))

    expect(found).toEqual([])
    // An empty Reconciled on every startup would be noise in the one place
    // noise is expensive.
    expect((await store.read('ctl-conductor')).length).toBe(before)
  })
})

/**
 * #87, and the reason 0027 deleted the lease.
 *
 * The timeline in the ADR: a conductor was restarted, the agent it had spawned
 * died with it, and the startup reconcile that would have noticed ran *before*
 * the lease it was consulting expired. The restart was simultaneously the act
 * that orphaned the claim and the only check for orphaned claims, so the miss
 * was structural rather than unlucky, and the ticket left circulation for good.
 *
 * The property proved here is the one that makes that impossible: **nothing is
 * waited for.** The claim is written and recovered inside the same test, with
 * no clock injected and no window to sit out, because what decides it is who
 * holds `lingtai:daemon` and not how old the claim is.
 */
describe('a conductor that replaces a dead one', () => {
  /** Its own worktree root, so the claim check is the only thing under test. */
  let quiet: string
  beforeAll(async () => {
    quiet = await mkdtemp(join(tmpdir(), 'lingtai-inherit-'))
  })

  /** The projection has to exist before the queue can subtract from it. */
  async function build(): Promise<void> {
    const runner = createProjectionRunner({ projection: taskViewProjection, store })
    try {
      await runner.start()
    } finally {
      await runner.close()
    }
  }

  it('releases the claim it inherited, and the ticket is offered on the next pass', async () => {
    const project = `esctest${crypto.randomUUID().slice(0, 6)}`
    const projects: ProjectState[] = [
      {
        project,
        owner: 'steven-zhc',
        base: 'main',
        configHash: 'seeded',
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
      },
    ]
    const taskId = `ticket-${project}-87`
    const runId = `pass-${project}-orphan`
    created.add(taskId)
    created.add(runId)

    // The killed conductor took it and never came back. Nothing released it,
    // and nothing was ever going to. Its worktree is still on disk holding a
    // branch checked out, which is why both halves have to happen in one pass.
    await store.append(taskId, 0, [claim(runId, DEAD, 'three claims, the last orphaned')])
    await store.append(runId, 0, [started(taskId)])
    const orphanTree = join(quiet, 'worktrees', project, runId)
    await mkdir(orphanTree, { recursive: true })
    await writeFile(join(orphanTree, 'file.txt'), 'work in progress')
    await build()

    const offered = [{ ref: '87', title: 'three claims, the last orphaned', kind: 'bug' }]
    // Out of circulation: `task_view` reduces a claim as `running`, and the queue
    // offers nothing that is not `queued`. `backoffMs: 0` so the only thing
    // being tested is the claim — a blind retry is 0028's subject, not this one.
    expect(await selectRunnable({ project, offered, kinds: ['bug'], mode: 'solo', backoffMs: 0 })).toEqual([])

    // The new conductor starts. It holds the lock, so it is the only conductor,
    // so `local:22222` is dead — whatever any timestamp says.
    const found = await Effect.runPromise(reconcileEffect({ home: quiet, store, worker: ME, projects }))

    const release = found.find((f) => f.stream === taskId)
    expect(release?.action).toBe('released')
    // Cites the lock, not a clock.
    expect(release?.expected).toContain('lingtai:daemon')

    // And the directory went with it, in the same pass — a worktree left
    // holding `agent/87` would stop git updating that ref on the next attempt.
    expect(found.find((f) => f.stream === runId)?.action).toBe('removed')
    expect(await Effect.runPromise(existsEffect(orphanTree))).toBe(false)

    // An appended event, never a recomputation: `rebuild task_view` replays
    // this same row and reaches the same answer, which it could not do if
    // `queued` were a function of the current time.
    const types = (await store.read(taskId)).map((e) => e.type)
    expect(types).toEqual(['TicketClaimed', 'TicketReleased'])

    await build()
    expect(
      (await selectRunnable({ project, offered, kinds: ['bug'], mode: 'solo', backoffMs: 0 })).map((r) => r.issue),
    ).toEqual(['87'])
  })

  /** The other half of the proof: this conductor's own claims are not foreign. */
  it('leaves its own claim alone', async () => {
    const project = `esctest${crypto.randomUUID().slice(0, 6)}`
    const projects: ProjectState[] = [
      {
        project,
        owner: 'steven-zhc',
        base: 'main',
        configHash: 'seeded',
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
      },
    ]
    const taskId = `ticket-${project}-1`
    created.add(taskId)
    await store.append(taskId, 0, [claim(`pass-${project}-mine`, ME)])

    const found = await Effect.runPromise(reconcileEffect({ home: quiet, store, worker: ME, projects }))

    expect(found.find((f) => f.stream === taskId)).toBeUndefined()
    expect((await store.read(taskId)).map((e) => e.type)).toEqual(['TicketClaimed'])
  })
})
