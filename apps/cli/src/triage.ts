/**
 * `waitTriage`: one held wait, triaged — the `apps/cli` half of `#428`.
 *
 * `packages/conductor/src/triage.ts` is pure (its own header: *"no runtime, no
 * mirror, no store, no clock"*) and stops at `triageBrief`/`parseTriage`. This
 * is the caller that module asks for: it reads the ticket's stream, appends
 * `TriageStarted`, gathers the evidence, dispatches the agent under
 * Discussion's containment, and appends one `WaitTriaged`.
 *
 * **Every port, injected** — the store, the runtime, the mirror reads, the
 * issue fetch, the base branch, the containment and the clock — so the unit
 * test needs none of the real ones. `daemonTriagePorts` wires the production
 * ports for the daemon in this file.
 */
import { homedir } from 'node:os'

import { createRuntime, runtimeVersionOfEffect, type RunSandbox, type Runtime, type RunOutcome } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { decidePassSandbox, diffBaseShaOf, runtimesOf } from '@lingtai/conductor'
import type { TicketListing } from '@lingtai/conductor/discover'
import { readingFor } from '@lingtai/conductor/discuss'
import { githubClientForEffect, projectClientEffect } from '@lingtai/conductor/filter'
import { ownerlessClientEffect } from '@lingtai/conductor/ownerless'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { readProjectTicketEffect } from '@lingtai/conductor/read-ticket'
import { requestContinuation } from '@lingtai/conductor/resolve-wait'
import { splitTicketEffect } from '@lingtai/conductor/split-ticket'
import { finishTriage, recordTriageRun, startTriage } from '@lingtai/conductor/ticket'
import {
  MAX_READ_ROUNDS,
  parseTriage,
  splitChildKind,
  triageBrief,
  type ReadableRef,
  type TriageEvidence,
} from '@lingtai/conductor/triage'
import { writeSectionEffect, type WriteSectionResult } from '@lingtai/conductor/write-section'
import { TRIAGE_EVENTS } from '@lingtai/daemon'
import {
  BOUNDS,
  actionFor,
  causeOriginOf,
  parseTicketStream,
  attemptReducer,
  personAsksFromState,
  personFixRoundsOf,
  rerunHeadOf,
  savedHeadOf,
  triageSpentOf,
  type ActContext,
  type TicketState,
  reduceTicket,
  ticketStream,
  triageFactsOf,
  triageFactsFromState,
  ticketReducer,
  controlReducer,
  CONTROL_FOLD_TYPES,
  CONTROL_STREAM,
  MERGE_HUNKS_ONE_BY_ONE,
  ANY_SPLIT_MARKER,
  cut,
  type Envelope,
  type PayloadOf,
  type WaitId,
  type StoredRoute,
} from '@lingtai/domain'
import {
  TRIAGE_ANSWER_JSON_SCHEMA,
  triageStatus,
  unwrapTriageEnvelope,
  type TriageResult,
  type WaitReason,
} from '@lingtai/domain/wait'
import { hasGitHubAuth, stateDir } from '@lingtai/env'
import {
  eventStore,
  log as processLog,
  readThroughSnapshot,
  type EventStore,
  type SnapshotReadOptions,
} from '@lingtai/event-store'
import { loadProjectsEffect, readProjectEffect } from '@lingtai/project'
import { readTasksEffect, type TaskCard } from '@lingtai/projector'
import { triageCallFor, type DiscussAgent, type Triage } from '@lingtai/recipe'
import { parseDuration } from '@lingtai/recipe/duration'
import { backoffOf, ceilingOf, kindsOf, ticketSourceOf } from '@lingtai/recipe/settings'
import {
  conflictedPathsAtEffect,
  diffStatAtEffect,
  listAtEffect,
  readAtEffect,
  refShaEffect,
  refShaStrictEffect,
  type ConflictedPath,
} from '@lingtai/repo'
import { Cause, Clock, Deferred, Duration, Effect, Exit, Fiber, Semaphore } from 'effect'

import { prepare } from './discuss.ts'
import { lift } from './exit.ts'
import { runSandboxOf } from './run-sandbox.ts'
import { processSandbox } from './sandbox.ts'
import { catchUpSplits, onSplitStarted, type SplitPorts } from './split-run.ts'
import { prepareTriageCheckout, type Checkout } from './triage-checkout.ts'

/** One queue for this daemon process; the key stays present until its worker settles. */
const queued = new Map<string, { done: Deferred.Deferred<unknown, unknown>; settled: Deferred.Deferred<void> }>()
/** One agent at a time, across every key. */
const permit = Semaphore.makeUnsafe(1)
/** What a worker answers when a lock held it back: a scan that joined it must ask again. */
const HELD = Symbol('held')

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Queue `work` behind the one permit. A new key forks a detached worker, which keeps the
 * caller's context and outlives it; a key already queued hands back the same Deferreds.
 */
export function enqueueTriage(
  key: { ticketId: string; waitId: WaitId },
  work: Effect.Effect<unknown, unknown>,
  log: (line: string) => void = console.error,
): Effect.Effect<{
  added: boolean
  done: Deferred.Deferred<unknown, unknown>
  settled: Deferred.Deferred<void>
}> {
  return Effect.suspend(
    (): Effect.Effect<{
      added: boolean
      done: Deferred.Deferred<unknown, unknown>
      settled: Deferred.Deferred<void>
    }> => {
      const id = JSON.stringify([key.ticketId, key.waitId])
      const existing = queued.get(id)
      if (existing) return Effect.succeed({ added: false, ...existing })
      const done = Deferred.makeUnsafe<unknown, unknown>()
      const settled = Deferred.makeUnsafe<void>()
      queued.set(id, { done, settled })
      const worker = permit
        .withPermits(1)(work)
        .pipe(
          Effect.exit,
          Effect.flatMap((exit) =>
            Effect.gen(function* () {
              yield* Deferred.done(done, exit)
              if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
                log(`triage ${key.waitId}: ${messageOf(Cause.squash(exit.cause))}`)
              }
            }),
          ),
          // A worker that dies or is interrupted still frees its key: a later scan must get a new one.
          Effect.ensuring(
            Effect.suspend(() => {
              queued.delete(id)
              return Deferred.succeed(settled, undefined)
            }),
          ),
        )
      return Effect.as(Effect.forkDetach(worker), { added: true, done, settled })
    },
  )
}

export interface TriageTriggerPorts {
  store: Pick<EventStore, 'read'>
  /** Every registered project, for a lift that names none (`DayCeilingLifted`); absent means none. */
  projects?: () => Effect.Effect<readonly string[], unknown>
  triageFor(project: string): Effect.Effect<Triage | null, unknown>
  /** Fails while the start time is unread: nothing is decided from a substituted one (#583). */
  daemonStartedAt: () => Effect.Effect<Date, unknown>
  run(request: WaitTriageRequest): Effect.Effect<TriageRunOutcome | void, unknown>
  log?: (line: string) => void
  /** A sentence while the project is locked (0126 §5); absent means no lock. */
  locked?: (project: string) => Effect.Effect<string | null, unknown>
  /** The writer of the split triage decided (#1262); absent, a `SplitStarted` is left to the next start's catch-up. */
  splits?: SplitPorts
}

/** What one `run` answers: whether an attempt started, which, and how it ended (#1258 asks again after a failure). */
export type TriageRunOutcome = { started?: boolean; attempt?: number; result?: TriageResult }

export interface CatchUpTriagePorts extends SnapshotReadOptions {
  store: Pick<EventStore, 'read' | 'readTypes' | 'append'>
  readTasks(project: string): Effect.Effect<Pick<TaskCard, 'issue' | 'state'>[], unknown>
  baseSha(project: string): Effect.Effect<string | null, unknown>
  /** Fails while the start time is unread: nothing is decided from a substituted one (#583). */
  daemonStartedAt: () => Effect.Effect<Date, unknown>
  run(request: WaitTriageRequest): Effect.Effect<TriageRunOutcome | void, unknown>
  log?: (line: string) => void
  /** A sentence while the project is locked (0126 §5); absent means no lock. */
  locked?: (project: string) => Effect.Effect<string | null, unknown>
}

const notLocked = () => Effect.succeed(null)

/** The events that lift a hold on every project at once; they name none. */
const LIFTS_OF_A_DAY = ['DayCeilingLifted'] as const

/** `catchCause` that lets an interruption through; the squashed failure is what `onError` reads. */
const recoverWith =
  <B, E2 = never>(onError: (err: unknown) => Effect.Effect<B, E2>) =>
  <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A | B, E2, R> =>
    self.pipe(
      Effect.catchCause((cause): Effect.Effect<B, E2> =>
        Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause as Cause.Cause<never>) : onError(Cause.squash(cause)),
      ),
    )

/**
 * **One triage, and once more when it failed** (0118 §3, #1258): an answer that failed, was stale or could not be acted
 * on is asked again while the attempt that failed is at most `BOUNDS.triageRetries`, and the wait is a person's after
 * that. A failure that is not the answer's (the wait moved on, a person's abort, a hold by a lock) is not asked again
 * here: the next daemon start's catch-up finds a still-current wait whose latest attempt failed.
 */
const runTriage = (
  request: WaitTriageRequest,
  deps: {
    run(request: WaitTriageRequest): Effect.Effect<TriageRunOutcome | void, unknown>
    store: Pick<EventStore, 'read'>
    locked?: (project: string) => Effect.Effect<string | null, unknown>
    log?: (line: string) => void
  },
): Effect.Effect<TriageRunOutcome | void, unknown> =>
  Effect.gen(function* () {
    let outcome = yield* deps.run(request)
    for (;;) {
      if (!outcome || outcome.started === false || outcome.result?._tag !== 'TriageFailed') return outcome
      if (outcome.result.why === 'aborted') return outcome
      if (outcome.attempt === undefined || outcome.attempt > BOUNDS.triageRetries) return outcome
      const latest = reduceTicket(yield* lift(() => deps.store.read(request.ticketId)))
      if (latest.lifecycle.status !== 'blocked' || latest.lifecycle.waitId !== request.waitId) return outcome
      const why = yield* (deps.locked ?? notLocked)(parseTicketStream(request.ticketId)?.project ?? '').pipe(
        recoverWith((err) => Effect.succeed(messageOf(err))),
      )
      if (why !== null) {
        deps.log?.(`triage ${request.waitId} on ${request.ticketId}: not asked again — ${why}`)
        return outcome
      }
      deps.log?.(
        `triage ${request.waitId}: attempt ${outcome.attempt} failed (${outcome.result.why}) — asking once more`,
      )
      outcome = yield* deps.run(request)
    }
  })

/** A failed attempt that is still owed its one more (the wait's latest attempt, at most `triageRetries`). */
const owedARetry = (facts: ReturnType<typeof triageFactsFromState>): boolean =>
  facts.result?._tag === 'TriageFailed' && facts.started !== null && facts.started.attempt <= BOUNDS.triageRetries

/** Scan the board's waiting candidates, but let each ticket stream decide whether its wait is current. */
export const catchUpTriage = (project: string, triage: Triage | null, deps: CatchUpTriagePorts) =>
  Effect.gen(function* () {
    if (triage === null) return
    // Before any scan, so a start time that cannot be read fails the scan and the
    // recipe hash stays unpinned: the next pass asks again (#583).
    const startedAt = yield* deps.daemonStartedAt()
    for (const card of yield* deps.readTasks(project)) {
      if (card.state !== 'waiting') continue
      // The stream name comes from the domain helper, not the board's row key.
      const stream = ticketStream(project, card.issue)
      yield* catchUpWait(stream, triage, deps, startedAt)
    }
  })

const catchUpWait = (ticketId: string, triage: Triage, deps: CatchUpTriagePorts, startedAt: Date) =>
  Effect.gen(function* () {
    const state = yield* readThroughSnapshot(deps.store, ticketReducer, ticketId, 'all', deps)
    const lifecycle = state.lifecycle
    if (lifecycle.status !== 'blocked') return
    const { waitId, reason } = lifecycle
    const status = triageStatus(reason, triageFactsFromState(state, waitId), {
      declared: true,
      daemonStartedAt: startedAt,
    })
    const owed = status._tag === 'Done' && owedARetry(triageFactsFromState(state, waitId))
    if (status._tag !== 'Queued' && status._tag !== 'Interrupted' && !owed) return
    const start = () =>
      enqueueTriage(
        { ticketId, waitId },
        Effect.gen(function* () {
          // A person or the live subscriber may have answered this while it waited in the queue.
          const latest = yield* readThroughSnapshot(deps.store, ticketReducer, ticketId, 'all', deps)
          const current = latest.lifecycle
          if (current.status !== 'blocked' || current.waitId !== waitId) return
          const facts = triageFactsFromState(latest, waitId)
          const next = triageStatus(current.reason, facts, { declared: true, daemonStartedAt: startedAt })
          if (
            next._tag === 'Queued' ||
            (next._tag === 'Interrupted' && (facts.started?.attempt ?? 0) <= BOUNDS.triageRetries) ||
            (next._tag === 'Done' && owedARetry(facts))
          ) {
            // Held back means nothing is appended: the wait stays `Queued` (or
            // `Interrupted`) until a resume scan or a restart finds it again.
            const why = yield* (deps.locked ?? notLocked)(parseTicketStream(ticketId)?.project ?? '').pipe(
              recoverWith((err) => Effect.succeed(messageOf(err))),
            )
            if (why !== null) {
              deps.log?.(`triage ${waitId} on ${ticketId}: not started — ${why}`)
              return HELD
            }
            const outcome = yield* runTriage({ ticketId, waitId, reason: current.reason, triage }, deps)
            if (outcome && outcome.started === false)
              return yield* Effect.fail(new Error(`could not start triage ${waitId}`))
          } else if (next._tag === 'Interrupted') {
            yield* finishInterrupted(ticketId, waitId, deps, startedAt)
          }
        }),
        deps.log ?? console.error,
      )
    const first = yield* start()
    const result = yield* Deferred.await(first.done)
    // This scan joined a worker whose lock read may predate a resume: once that
    // worker has settled, ask again rather than let the resume be consumed.
    if (!first.added && result === HELD) {
      yield* Deferred.await(first.settled)
      const again = yield* start()
      yield* Deferred.await(again.done)
    }
  })

/** Finish the second interrupted attempt only while it is still the latest unfinished attempt. */
const finishInterrupted = (ticketId: string, waitId: WaitId, deps: CatchUpTriagePorts, startedAt: Date) =>
  Effect.gen(function* () {
    for (let tries = 0; tries < 5; tries += 1) {
      const reduced = yield* readThroughSnapshot(deps.store, ticketReducer, ticketId, 'all', deps)
      const lifecycle = reduced.lifecycle
      if (lifecycle.status !== 'blocked' || lifecycle.waitId !== waitId) return
      const facts = triageFactsFromState(reduced, waitId)
      if (
        facts.started === null ||
        facts.started.attempt <= BOUNDS.triageRetries ||
        triageStatus(lifecycle.reason, facts, { declared: true, daemonStartedAt: startedAt })._tag !== 'Interrupted'
      )
        return
      const started = reduced.waits.findLast((w) => w.waitId === waitId)!.triage.started!
      const runId = 'run' in lifecycle.reason ? lifecycle.reason.run.runId : null
      const headSha =
        runId === null ? null : (yield* readThroughSnapshot(deps.store, attemptReducer, runId, 'all', deps)).headSha
      const baseSha = headSha === null ? yield* deps.baseSha(parseTicketStream(ticketId)!.project) : null
      const attempt = facts.started.attempt
      const finished = yield* finishTriage(ticketId, {
        ...deps,
        store: deps.store,
        waitId,
        attempt,
        headSha: headSha ?? baseSha ?? '',
        result: { _tag: 'TriageFailed', why: 'interrupted' },
        by: started.by,
        // Decided on this read: a stream that moved since goes round again.
        ifVersion: reduced.version,
      })
      if (finished.ok || 'refusal' in finished) return
    }
    return yield* Effect.fail(new Error(`could not finish interrupted triage ${waitId} after version conflicts`))
  })

/**
 * **A resolution triage made whose continuation was never asked for** (#1258): `WaitResolved{by: 'triage'}` and
 * `ContinueRequested` are two appends, and a conductor that stopped between them leaves a ticket `approved` that nothing
 * will look at — a person recovers that by clicking again, and nobody clicks for triage. Run at the daemon's start and
 * after every ordinary pass (#1282). A continuation already claimed or running has left `approved`, so it is not seen;
 * one asked for and not yet claimed has a `control.continuing` row on this run, and that row is the guard — without it a
 * ticket GitHub declines to continue would gain a row every pass. A request twice is still safe, because the pass
 * re-reads the ticket and refuses a request that is stale (`continueTicket`).
 */
export const catchUpTriageContinuations = (project: string, deps: CatchUpTriagePorts) =>
  Effect.gen(function* () {
    const cards = (yield* deps.readTasks(project)).filter((card) => card.state === 'approved')
    if (cards.length === 0) return
    // Read fresh, and a failed read fails the scan: an empty list would mean "request it".
    const control = yield* readThroughSnapshot(deps.store, controlReducer, CONTROL_STREAM, CONTROL_FOLD_TYPES, deps)
    for (const card of cards) {
      const ticketId = ticketStream(project, card.issue)
      const state = yield* readThroughSnapshot(deps.store, ticketReducer, ticketId, 'all', deps)
      const life = state.lifecycle
      if (life.status !== 'approved') continue
      const wait = state.waits.findLast((w) => w.waitId === life.waitId)
      if (wait?.resolution?.by !== 'triage') continue
      const tag = wait.resolution.resolution._tag
      if (tag !== 'FixRefusal' && tag !== 'RedoStep') continue
      const asked = control.continuing.some(
        (row) => row.project === project && Number(row.issue) === Number(card.issue) && row.runId === life.runId,
      )
      if (asked) continue
      const unscheduled = yield* requestContinuation(
        deps.store as EventStore,
        'conductor',
        project,
        card.issue,
        life.runId,
      )
      if (unscheduled !== null) deps.log?.(`triage ${life.waitId}: continuation not requested — ${unscheduled}`)
    }
  })

/** `catchUpTriageContinuations` over every registered project that is not locked; one failed project never stops the rest. */
export const catchUpRegisteredContinuations = (
  projects: readonly { project: string | null }[],
  ports: CatchUpTriagePorts,
  log: (line: string) => void,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    for (const registered of projects) {
      if (registered.project === null) continue
      const name = registered.project
      yield* Effect.gen(function* () {
        const lock = yield* (ports.locked ?? notLocked)(name)
        if (lock !== null) return
        yield* catchUpTriageContinuations(name, ports)
      }).pipe(
        recoverWith((err) => Effect.sync(() => log(`triage continuation catch-up ${name}: ${(err as Error).message}`))),
      )
    }
  })

/** A successful scan pins the resolved triage section until a later pass sees a different one. */
export const catchUpChangedTriage = (
  project: string,
  triage: Triage | null,
  hashes: Map<string, string>,
  deps: CatchUpTriagePorts,
) =>
  Effect.gen(function* () {
    const hash = JSON.stringify(triage)
    if (hashes.get(project) === hash) return
    yield* catchUpTriage(project, triage, deps)
    hashes.set(project, hash)
  })

/** An unreadable recipe supplies no triage declaration; try it again on a later pass. */
export const catchUpRegisteredTriage = <T extends { project: string | null }>(
  projects: readonly T[],
  resolve: (project: T) => Effect.Effect<Triage | null, unknown>,
  scan: (project: string, triage: Triage | null) => Effect.Effect<void, unknown>,
  log: (line: string) => void,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    for (const project of projects) {
      if (project.project === null) continue
      const name = project.project
      yield* Effect.gen(function* () {
        yield* scan(name, yield* resolve(project))
      }).pipe(recoverWith((err) => Effect.sync(() => log(`triage catch-up ${name}: ${(err as Error).message}`))))
    }
  })

function currentWait(events: readonly Envelope[], waitId: WaitId): boolean {
  const lifecycle = reduceTicket(events).lifecycle
  return lifecycle.status === 'blocked' && lifecycle.waitId === waitId
}

/** Hand over only a current, queued wait. The effect never waits for its worker. */
export const onWaitStarted = (
  event: Envelope,
  deps: TriageTriggerPorts & CatchUpTriagePorts,
): Effect.Effect<void, unknown> =>
  Effect.gen(function* () {
    if (!(TRIAGE_EVENTS as readonly string[]).includes(event.type)) return
    if (event.type === 'SplitStarted') {
      if (deps.splits !== undefined) yield* onSplitStarted(event, deps.splits)
      return
    }
    if (event.type === 'ProjectResumed') {
      // Forked and never awaited: a worker runs an agent, and a handler that has not
      // settled in SUBSCRIBER_TIMEOUT_MS is reported as a failure.
      const { project } = event.data as PayloadOf<'ProjectResumed'>
      yield* Effect.forkDetach(
        catchUpProject(project, deps).pipe(
          recoverWith((err) => Effect.sync(() => deps.log?.(`triage catch-up ${project}: ${messageOf(err)}`))),
        ),
      )
      return
    }
    if ((LIFTS_OF_A_DAY as readonly string[]).includes(event.type)) {
      // A lifted day names no project, so every registered one is caught up. Forked, as above.
      yield* Effect.forkDetach(
        Effect.gen(function* () {
          const names = deps.projects ? yield* deps.projects() : []
          // One fiber per project: a read that stalls for one must not hold back the others.
          for (const project of names) {
            yield* Effect.forkDetach(
              catchUpProject(project, deps).pipe(
                recoverWith((err) => Effect.sync(() => deps.log?.(`triage catch-up ${project}: ${messageOf(err)}`))),
              ),
            )
          }
        }).pipe(recoverWith((err) => Effect.sync(() => deps.log?.(`triage catch-up: ${messageOf(err)}`)))),
      )
      return
    }
    const parsed = parseTicketStream(event.streamId)
    if (parsed === null) return
    const triage = yield* deps.triageFor(parsed.project).pipe(recoverWith(() => Effect.succeed(null)))
    const events = yield* lift(() => deps.store.read(event.streamId))
    const { waitId, reason } = event.data as PayloadOf<'WaitStarted'>
    if (!currentWait(events, waitId)) return
    // A first beat that failed dates `started_at` after attempts this daemon
    // starts, so with no start time read nothing is queued here: the catch-up
    // finds the wait `Queued` on a later pass (#583).
    const daemonStartedAt = yield* deps.daemonStartedAt().pipe(
      recoverWith((err) =>
        Effect.sync(() => {
          deps.log?.(`triage ${waitId}: daemon start time unread, left to catch-up: ${messageOf(err)}`)
          return null
        }),
      ),
    )
    if (daemonStartedAt === null) return
    const context = { declared: triage !== null, daemonStartedAt }
    // The reduced wait's reason decides, not the event's: the sixth ask is the `AskLimit` wait and triage never queues it (#1254).
    const standing = (ev: readonly Envelope[]) =>
      reduceTicket(ev).waits.findLast((w) => w.waitId === waitId)?.reason ?? reason
    if (triageStatus(standing(events), triageFactsOf(events, waitId), context)._tag !== 'Queued' || triage === null)
      return
    yield* enqueueTriage(
      { ticketId: event.streamId, waitId },
      Effect.gen(function* () {
        const latest = yield* lift(() => deps.store.read(event.streamId))
        if (!currentWait(latest, waitId)) return
        if (triageStatus(standing(latest), triageFactsOf(latest, waitId), context)._tag !== 'Queued') return
        const why = yield* (deps.locked ?? notLocked)(parsed.project).pipe(
          recoverWith((err) => Effect.succeed(messageOf(err))),
        )
        if (why !== null) {
          deps.log?.(`triage ${waitId} on ${event.streamId}: not started — ${why}`)
          return HELD
        }
        const outcome = yield* runTriage({ ticketId: event.streamId, waitId, reason, triage }, deps)
        if (outcome && outcome.started === false)
          return yield* Effect.fail(new Error(`could not start triage ${waitId}`))
      }),
      deps.log ?? console.error,
    )
  })

const catchUpProject = (project: string, deps: TriageTriggerPorts & CatchUpTriagePorts) =>
  Effect.flatMap(deps.triageFor(project), (triage) => catchUpTriage(project, triage, deps)).pipe(
    Effect.andThen(deps.splits === undefined ? Effect.void : Effect.asVoid(catchUpSplits(project, deps.splits))),
  )

/**
 * This process's start, as the store's clock dates it: `TriageStarted` is dated
 * by the store, and a database ahead of this host would read an attempt a
 * previous conductor cut off as `Running` (#576). The first success is kept;
 * a failed read, or a row that is another pid's because the first beat failed,
 * fails and is read again on the next ask — the host's clock is never put in
 * its place (#583).
 */
export function memoDaemonStartedAt(
  read: () => Promise<{ pid: number; startedAt: Date } | null>,
  pid: number = process.pid,
): () => Effect.Effect<Date, unknown> {
  let resolved: Date | null = null
  return () =>
    Effect.suspend(() => {
      if (resolved !== null) return Effect.succeed(resolved)
      return lift(read).pipe(
        Effect.flatMap((row) => {
          if (row === null || row.pid !== pid)
            return Effect.fail(new Error('the daemon start time has not been recorded yet'))
          resolved = row.startedAt
          return Effect.succeed(row.startedAt)
        }),
      )
    })
}

/**
 * The triage `issue` port: one ticket through the one reader, so a `db`
 * project's brief carries its title and body (#731). A failure is thrown
 * unchanged, and the brief says *"The ticket could not be read"* with it.
 */
export function triageIssue(
  read: typeof readProjectTicketEffect = readProjectTicketEffect,
  load: typeof readProjectEffect = readProjectEffect,
): (
  ticketId: string,
  signal?: AbortSignal,
) => Effect.Effect<{ ref: string; title: string; body: string; labels: TicketListing['labels'] }, Error> {
  return (ticketId, signal) =>
    Effect.gen(function* () {
      const parsed = parseTicketStream(ticketId)
      if (parsed === null) return yield* Effect.fail(new Error(`invalid ticket stream: ${ticketId}`))
      const state = yield* load(parsed.project)
      if (state === null) return yield* Effect.fail(new Error(`${parsed.project} is not registered`))
      const answer = yield* read(state, Number(parsed.issue), { signal })
      if (!answer.ok) return yield* Effect.fail(answer.error as Error)
      return {
        ref: String(answer.ticket.number),
        title: answer.ticket.title,
        body: answer.ticket.body,
        labels: answer.ticket.labels,
      }
    })
}

/** The project's base branch, `main` when it names none. */
const baseOf = (ticketId: string): Effect.Effect<string> =>
  Effect.gen(function* () {
    const project = parseTicketStream(ticketId)?.project ?? ''
    return (yield* readProjectEffect(project))?.base ?? 'main'
  })

/** A branch's head read from the remote itself, as the person's own paths read it (`redo-step.ts`). No auth is a failed read. */
const remoteRefSha = (input: { project: string; ref: string }): Effect.Effect<string, unknown> =>
  Effect.gen(function* () {
    const project = yield* readProjectEffect(input.project)
    if (project === null) return yield* Effect.fail(new Error(`no project named "${input.project}"`))
    let client: { refSha(ref: string): Promise<string | null> }
    if (project.owner === null) {
      client = (yield* ownerlessClientEffect(project, (yield* currentRecipeEffect(project)).recipe)).client
    } else {
      if (!hasGitHubAuth()) return yield* Effect.fail(new Error('no GitHub App configured'))
      client = (yield* projectClientEffect(project)).client
    }
    const sha = yield* Effect.tryPromise({
      try: () => client.refSha(`heads/${input.ref}`),
      catch: (error) => new Error(`could not read ${input.ref} on the remote: ${messageOf(error)}`),
    })
    if (sha === null) return yield* Effect.fail(new Error(`${input.ref} is not on the remote`))
    return sha
  })

/** The waits a split writer is running for in this process, shared by every `daemonTriagePorts` call. */
const SPLITS_RUNNING = new Set<string>()

/** This daemon's start id: what `SplitStarted` records as its writer, and what a later reader tells a gone writer by. */
export const daemonInstance = (daemonStartedAt: () => Effect.Effect<Date, unknown>) =>
  Effect.map(daemonStartedAt(), (at) => `daemon:${process.pid}@${at.toISOString()}`)

/** The split writer's real ports (#1262): the frozen plan is on the log, the project's GitHub client is read here. */
export function daemonSplitPorts(
  daemonStartedAt: () => Effect.Effect<Date, unknown>,
  log: (line: string) => void,
  locked?: (project: string) => Effect.Effect<string | null, unknown>,
): SplitPorts {
  return {
    store: eventStore,
    readTasks: (project) => readTasksEffect({ project }),
    instance: () => daemonInstance(daemonStartedAt),
    running: SPLITS_RUNNING,
    log,
    locked,
    backoffMs: (project) =>
      Effect.gen(function* () {
        const state = yield* readProjectEffect(project)
        if (state === null) return yield* Effect.fail(new Error(`${project} is not registered`))
        return parseDuration(backoffOf((yield* currentRecipeEffect(state)).recipe))
      }),
    write: (request) =>
      Effect.gen(function* () {
        const state = yield* readProjectEffect(request.project)
        if (state === null) return yield* Effect.fail(new Error(`${request.project} is not registered`))
        const { recipe } = yield* currentRecipeEffect(state)
        // A `db` project's split is a person's; a daemon that finds one started leaves it where it is.
        if (ticketSourceOf(recipe) === 'db') return
        const github = yield* githubClientForEffect(state)
        const result = yield* splitTicketEffect({
          project: request.project,
          issue: request.issue,
          waitId: request.waitId,
          kinds: kindsOf(recipe),
          repository: `${state.owner}/${state.project}`,
          by: 'conductor',
          instance: request.instance,
          github,
        })
        if (!result.ok) log(`split ${request.waitId} on ${request.ticketId}: ${result.detail}`)
      }),
  }
}

/** The daemon's real ports. A recipe that cannot resolve leaves triage undeclared. */
export function daemonTriagePorts(
  daemonStartedAt: () => Effect.Effect<Date, unknown>,
  log: (line: string) => void,
  writer?: SnapshotReadOptions['writer'],
  locked?: (project: string) => Effect.Effect<string | null, unknown>,
): TriageTriggerPorts & CatchUpTriagePorts {
  return {
    locked,
    projects: () =>
      Effect.map(loadProjectsEffect(), (all) =>
        all.flatMap((p: { project: string | null }) => (p.project === null ? [] : [p.project])),
      ),
    store: eventStore,
    snapshots: processLog.snapshots,
    writer,
    daemonStartedAt,
    log,
    readTasks: (project) => readTasksEffect({ project }),
    splits: daemonSplitPorts(daemonStartedAt, log, locked),
    baseSha: (project) =>
      Effect.gen(function* () {
        const state = yield* readProjectEffect(project)
        if (state === null) return null
        return yield* refShaEffect({ project, ref: state.base ?? 'main' })
      }),
    triageFor: (project) =>
      Effect.gen(function* () {
        const state = yield* readProjectEffect(project)
        return state === null ? null : ((yield* currentRecipeEffect(state)).recipe.triage ?? null)
      }),
    run: (request) =>
      waitTriage(
        {
          store: eventStore,
          snapshots: processLog.snapshots,
          writer,
          runtime: createRuntime,
          sandboxFor: (project, runtime, cwd, runId) =>
            Effect.gen(function* () {
              const state = yield* readProjectEffect(project)
              if (state === null) return yield* Effect.fail(new Error(`${project} has no registered project`))
              const { recipe } = yield* currentRecipeEffect(state)
              const pass = yield* decidePassSandbox(recipe.sandbox, processSandbox)
              return runSandboxOf(pass, {
                project,
                runtime,
                codexNamed: runtimesOf(recipe).includes('codex'),
                worktree: cwd,
                runId,
                home: stateDir(),
                hostHome: homedir(),
              })
            }).pipe(Effect.mapError((e) => (e instanceof Error ? e : new Error(String(e))))),
          remote: { refSha: remoteRefSha },
          mirror: {
            refSha: refShaStrictEffect,
            listAt: listAtEffect,
            readAt: readAtEffect,
            diffStatAt: diffStatAtEffect,
            conflictedPathsAt: conflictedPathsAtEffect,
          },
          issue: triageIssue(),
          kinds: (ticketId) =>
            Effect.gen(function* () {
              const parsed = parseTicketStream(ticketId)
              const state = parsed === null ? null : yield* readProjectEffect(parsed.project)
              if (state === null) return yield* Effect.fail(new Error(`${ticketId} has no registered project`))
              return kindsOf((yield* currentRecipeEffect(state)).recipe)
            }),
          base: baseOf,
          split: (ticketId) =>
            Effect.gen(function* () {
              const parsed = parseTicketStream(ticketId)
              const state = parsed === null ? null : yield* readProjectEffect(parsed.project)
              if (state === null) return yield* Effect.fail(new Error(`${ticketId} has no registered project`))
              const { recipe } = yield* currentRecipeEffect(state)
              return {
                instance: yield* daemonInstance(daemonStartedAt),
                kinds: kindsOf(recipe),
                onGithub: ticketSourceOf(recipe) !== 'db',
              }
            }),
          limits: (ticketId) =>
            Effect.gen(function* () {
              const parsed = parseTicketStream(ticketId)
              const state = parsed === null ? null : yield* readProjectEffect(parsed.project)
              if (state === null) return null
              const limits = ceilingOf((yield* currentRecipeEffect(state)).recipe)
              return {
                refusalFixes: limits.attempt.refusalFixes,
                conflictResolutions: limits.attempt.conflictResolutions,
                newAttempts: limits.ticket.newAttempts,
              }
            }),
          writeSpentOn: (ticketId, text) =>
            Effect.gen(function* () {
              const parsed = parseTicketStream(ticketId)
              const state = parsed === null ? null : yield* readProjectEffect(parsed.project)
              if (state === null) return { written: false, detail: `${ticketId} has no registered project` } as const
              const github = yield* githubClientForEffect(state)
              // One key for the ticket, so a second cut-off run replaces the first's note; verified, because the
              // redo must not start on a body that only might carry it.
              return yield* writeSectionEffect({
                store: eventStore,
                github,
                ticketId,
                key: `${ticketId}/spent-on`,
                text,
                verified: true,
              })
            }).pipe(
              Effect.catch((e) =>
                Effect.succeed({ written: false, detail: e instanceof Error ? e.message : String(e) } as const),
              ),
            ),
          prepare,
          prepareCheckout: (project, sha, signal) => prepareTriageCheckout(project, sha, undefined, signal),
          log,
        },
        request,
      ),
  }
}

/** Discussion's own bound (`packages/conductor/src/discuss.ts:116`) — a caller is putting this in a prompt. */
const FILE_BYTES = 24_000

/** `triage-<waitId>`, with anything outside `[A-Za-z0-9_-]` replaced so a `/` in a `waitId` cannot leave `chats/`. */
function containmentId(waitId: WaitId): string {
  return `triage-${waitId.replace(/[^A-Za-z0-9_-]/g, '_')}`
}

/** A `why` clipped to `TriageFailed.why`'s own bound — never the append that was meant to record the failure. */
const clip = (text: string): string => cut(text)

export interface TriagePorts extends SnapshotReadOptions {
  store: EventStore
  runtime(agent: DiscussAgent, options: { tools: 'none' | 'full' }): Runtime
  /**
   * The recipe's own sandbox decision for one round's run (0127), as the PR summary's is: `undefined` only where the
   * recipe turned the sandbox off or the runtime cannot be wrapped. **Required, and never answering `undefined` for a
   * failure** — an unregistered project or an unreadable recipe fails, because `undefined` here is an unsandboxed run.
   * `cwd` is the chat directory or the checkout, `runId` that round's run id.
   */
  sandboxFor(
    project: string,
    runtime: DiscussAgent,
    cwd: string,
    runId: string,
  ): Effect.Effect<RunSandbox | undefined, unknown>
  /** The remote itself, read when an answer is acted on: a failed read fails the act, and is never "unchanged". */
  remote: { refSha(input: { project: string; ref: string }): Effect.Effect<string, unknown> }
  mirror: {
    refSha(input: { project: string; ref: string; signal?: AbortSignal }): Effect.Effect<string | null, unknown>
    listAt(input: {
      project: string
      ref: string
      signal?: AbortSignal
    }): Effect.Effect<{ paths: string[]; truncated: boolean }, unknown>
    readAt(input: {
      project: string
      ref: string
      path: string
      limitBytes?: number
      signal?: AbortSignal
    }): Effect.Effect<string | null, unknown>
    diffStatAt(input: {
      project: string
      base: string
      head: string
      signal?: AbortSignal
    }): Effect.Effect<string | null, unknown>
    conflictedPathsAt(input: {
      project: string
      baseSha: string
      headSha: string
      signal?: AbortSignal
    }): Effect.Effect<ConflictedPath[], unknown>
  }
  /** The ticket, as GitHub has it now. Fails to say why it could not be read. */
  issue(
    ticketId: string,
    signal?: AbortSignal,
  ): Effect.Effect<{ ref: string; title: string; body: string; labels: TicketListing['labels'] }, unknown>
  /** The recipe's `source.kinds`, which a split's children take one from (#1271). */
  kinds(ticketId: string): Effect.Effect<readonly string[], unknown>
  /** The project's base branch. */
  base(ticketId: string): Effect.Effect<string, unknown>
  /**
   * What the system's own split is decided against (0118 §12, #1262): this daemon's start id (what `SplitStarted`
   * records as the writer), the recipe's `source.kinds`, and whether the project's tickets are on GitHub — a `db`
   * project's split is a person's. **Absent, a split is advice only**, as before.
   */
  split?(ticketId: string): Effect.Effect<{ instance: string; kinds: readonly string[]; onGithub: boolean }, unknown>
  /**
   * The recipe's limits an answer is acted on against (#1258): `null` when the recipe cannot be read, and the answer is
   * then advice only. **Absent, triage acts on nothing** — it records its answer for a person, as before.
   */
  limits?(
    ticketId: string,
  ): Effect.Effect<{ refusalFixes: number; conflictResolutions: number; newAttempts: number } | null, unknown>
  /**
   * Writes the ticket's one `spent-on` section before a `RedoStep` is recorded (#1260). **Absent, a redo that owes a
   * section is advice only**: the wait stays a person's.
   */
  writeSpentOn?(ticketId: string, text: string): Effect.Effect<WriteSectionResult>
  /** `apps/cli/src/discuss.ts`'s `prepare` in production — an empty directory and a settings file that denies every tool. */
  prepare(id: string): Effect.Effect<{ cwd: string; settingsPath: string }, unknown>
  /**
   * A private checkout. Its `cleanup` is the caller's to run, because only the caller knows whether a
   * tool may still be running in it: a port that registered its own release would delete the directory
   * under a live tool.
   */
  prepareCheckout?(project: string, sha: string, signal?: AbortSignal): Effect.Effect<Checkout, unknown>
  log?(line: string): void
}

export interface WaitTriageRequest {
  ticketId: string
  waitId: WaitId
  reason: WaitReason
  triage: Triage
  signal?: AbortSignal
}

/** Rejects with this when the wall fires while a read is outstanding. */
class WallReached extends Error {
  constructor() {
    super('timeout')
  }
}

/**
 * Races `work` against the wall. The work runs on a fiber of its own, so the race ends the moment the
 * wall fires even when the work cannot be interrupted (a checkout's acquire is uninterruptible) — a
 * stuck read must not hold the queue's one permit. The abandoned fiber is told to stop, in the
 * background, and whatever it still produces is dropped.
 */
type Guard = <A, E>(work: Effect.Effect<A, E>) => Effect.Effect<A, E | WallReached>

const guardedBy =
  (signal: AbortSignal): Guard =>
  <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E | WallReached> =>
    Effect.suspend(() => {
      if (signal.aborted) return Effect.fail(new WallReached())
      return Effect.gen(function* () {
        const fiber = yield* Effect.forkDetach(work)
        const walled = Effect.callback<never, WallReached>((resume) => {
          const onAbort = (): void => resume(Effect.fail(new WallReached()))
          signal.addEventListener('abort', onAbort, { once: true })
          return Effect.sync(() => signal.removeEventListener('abort', onAbort))
        })
        return yield* Effect.raceFirst(Fiber.join(fiber), walled).pipe(
          Effect.onExit(() => Effect.forkDetach(Fiber.interrupt(fiber))),
        )
      })
    })

/** The `try`/`catch` of a promise: the value, or what was thrown. An interruption is neither. */
const settle = <A>(
  work: Effect.Effect<A, unknown>,
): Effect.Effect<{ ok: true; value: A } | { ok: false; error: unknown }> =>
  work.pipe(
    Effect.map((value) => ({ ok: true as const, value })),
    recoverWith((error) => Effect.succeed({ ok: false as const, error })),
  )

/**
 * The evidence `triageBrief` is handed, gathered through the ports alone —
 * never `@lingtai/conductor/discuss`'s `gatherEvidence`, which reads the
 * global event store and returns the wrong shape (the design note's own
 * reason). A mirror or GitHub failure becomes `null`/`ticketProblem` here,
 * never an exception.
 */
const gatherEvidence = (
  deps: TriagePorts,
  request: WaitTriageRequest,
  before: readonly Envelope[],
  guard: Guard,
  signal: AbortSignal,
): Effect.Effect<
  {
    evidence: TriageEvidence
    baseSha: string | null
    headSha: string | null
    recordedHead: string | null
    splitKind: string | null
  },
  unknown
> =>
  Effect.gen(function* () {
    const project = parseTicketStream(request.ticketId)?.project ?? ''
    const orElse = <B>(fallback: B) => recoverWith(() => Effect.succeed(fallback))

    let ticket: TriageEvidence['ticket'] = null
    let ticketProblem: string | null = null
    const issued = yield* settle(guard(deps.issue(request.ticketId, signal)))
    if (issued.ok) ticket = { ref: issued.value.ref, title: issued.value.title, body: issued.value.body }
    else ticketProblem = (issued.error as Error).message

    const kindsRead = yield* settle(guard(deps.kinds(request.ticketId)))
    const splitKind = kindsRead.ok ? splitChildKind(issued.ok ? issued.value.labels : null, kindsRead.value) : null

    const base = yield* guard(deps.base(request.ticketId)).pipe(orElse('main'))

    // `'run' in reason` is `wait.ts`'s own test (`allowedResolutions`) —
    // `OwnQuestion` is the one `WaitReason` with no run, and this is not the
    // place to refuse it: whether to triage is `triageStatus`'s call (#444).
    const runId = 'run' in request.reason ? request.reason.run.runId : null

    // 1-based, in the ticket's own claim order (`item.runs`) — the same
    // numbering the detail page and Discussion's `attempt-<n>` ref use. Falls
    // back to 1 rather than null when the run is not found there, so a mirror
    // read never gets suppressed over a numbering gap.
    const runIndex = runId === null ? -1 : reduceTicket(before).runs.indexOf(runId)
    const runAttempt = runId === null ? null : runIndex >= 0 ? runIndex + 1 : 1

    let routed: StoredRoute | null = null
    let published: PayloadOf<'RunRefsPublished'> | null = null
    let head: string | null = null
    if (runId !== null) {
      // An unreadable run stream is not evidence that the attempt has no head.
      const run = yield* readThroughSnapshot(deps.store, attemptReducer, runId, 'all', deps)
      routed = run.route
      published = run.published
      head = run.headSha
    }

    const noPaths = { paths: [] as string[], truncated: false }
    const baseSha = yield* guard(
      deps.mirror
        .refSha({ project, ref: base, signal })
        .pipe(Effect.mapError((error) => new Error(`could not read ${base} in the mirror: ${messageOf(error)}`))),
    )
    const refs: ReadableRef[] = []
    if (baseSha !== null) {
      const listed = yield* guard(deps.mirror.listAt({ project, ref: base, signal })).pipe(orElse(noPaths))
      refs.push({ ref: base, sha: baseSha, paths: listed.paths, truncated: listed.truncated })
    }
    let headSha: string | null = null
    if (head !== null) {
      headSha = yield* guard(
        deps.mirror
          .refSha({ project, ref: head, signal })
          .pipe(Effect.mapError((error) => new Error(`could not read ${head} in the mirror: ${messageOf(error)}`))),
      )
      if (headSha !== null) {
        const listed = yield* guard(deps.mirror.listAt({ project, ref: headSha, signal })).pipe(orElse(noPaths))
        refs.push({
          ref: `attempt-${runAttempt ?? 1}`,
          sha: headSha,
          paths: listed.paths,
          truncated: listed.truncated,
        })
      }
    }

    const diffStat =
      baseSha !== null && headSha !== null
        ? yield* guard(deps.mirror.diffStatAt({ project, base: baseSha, head: headSha, signal })).pipe(
            orElse<string | null>(null),
          )
        : null

    return {
      evidence: {
        ticketId: request.ticketId,
        ticket,
        ticketProblem,
        reason: request.reason,
        routed,
        published,
        diffStat,
        // `head`, the log's own claim (`AttemptState.headSha`) —
        // never `headSha`, the mirror's resolution of it. A mirror that cannot
        // resolve a head the attempt did produce (a pruned worktree, a re-cloned
        // mirror) must not read as "the attempt committed nothing": the log is
        // what settles whether the attempt produced a commit, the mirror only
        // whether a file can be served for it. `discuss.ts:226`'s own
        // `gatherEvidence` follows the same rule.
        reading: readingFor({ base, baseSha, attempt: runAttempt, head }),
        refs,
      },
      baseSha,
      headSha,
      recordedHead: head,
      splitKind,
    }
  })

/**
 * **What the answer is acted on against, read when it is appended** (#1258): the attempt's own counters beside what triage
 * has itself spent (`triageSpentOf`, the larger of the two and never the sum), the head the attempt is at now, and the
 * saved head a fix or a rerun would continue — checked against the remote's own ref (`deps.remote`), never the mirror. A
 * read that fails fails this, and the answer is recorded `TriageFailed`: it is never taken as unchanged.
 *
 * The action is named once here only to know which head to look for; `actOnTriageTransition` names it again from the same
 * counters and is the one that decides.
 */
export const readActContext = (
  deps: TriagePorts,
  request: WaitTriageRequest,
  state: TicketState,
  answer: TriageResult,
  boundHead: string | null,
  limitsOf: NonNullable<TriagePorts['limits']>,
): Effect.Effect<ActContext, unknown> =>
  Effect.gen(function* () {
    const project = parseTicketStream(request.ticketId)?.project ?? ''
    // No limits readable: nothing is offered, so the answer stays advice (the port's contract), stepRedos included.
    const read = yield* limitsOf(request.ticketId)
    const limits = read ?? { refusalFixes: 0, conflictResolutions: 0, newAttempts: 0 }
    const runId = state.lifecycle.status === 'blocked' ? state.lifecycle.runId : null
    const run = runId === null ? null : yield* readThroughSnapshot(deps.store, attemptReducer, runId, 'all', deps)
    const runEvents = runId === null ? [] : yield* lift(() => deps.store.read(runId))
    // A split is read before the counters, because `ticketSplits` is what `actionFor` answers it from (0118 §12.2).
    const planned =
      answer._tag === 'TriageAnswered' && answer.cause._tag === 'TicketTooBig' && answer.cause.plan !== null
    const splitFacts = planned && deps.split !== undefined ? yield* deps.split(request.ticketId) : null
    let splitsUsed = 0
    if (splitFacts !== null) {
      // Counted from the decision (`SplitStarted`), never the finished write; and a child is never split.
      if (state.splitStarts.length > 0) splitsUsed = 1
      else if (ANY_SPLIT_MARKER.test((yield* deps.issue(request.ticketId)).body)) splitsUsed = 1
    }
    const spent =
      runId === null ? { refusalFixes: 0, conflictResolutions: 0, stepRedos: 0 } : triageSpentOf(state, runId)
    const counters = {
      // A conflict resolution is its own budget (`conflictResolutions`, from the ticket stream's triage spend): its
      // continuation does not raise `implementRound`, and a mechanically routed conflict never did, so nothing is subtracted.
      refusalFixes: {
        used: Math.max(
          (run?.implementRound ?? 0) - (runId === null ? 0 : personFixRoundsOf(state, runId, runEvents)),
          spent.refusalFixes,
          0,
        ),
        allowed: limits.refusalFixes,
      },
      newAttempts: { used: state.newAttempts.length, allowed: limits.newAttempts },
      conflictResolutions: {
        used: Math.max(run?.conflictRounds ?? 0, spent.conflictResolutions),
        allowed: limits.conflictResolutions,
      },
      stepRedos: {
        used: Math.max(run?.stepRedos ?? 0, spent.stepRedos),
        allowed: read === null ? 0 : BOUNDS.stepRedos,
      },
      ticketSplits: {
        used: splitsUsed,
        allowed: splitFacts !== null && !splitFacts.onGithub ? 0 : BOUNDS.ticketSplits,
      },
      personAsks: { used: personAsksFromState(state), allowed: BOUNDS.personAsks },
    } as const
    const origin = causeOriginOf(request.reason)
    const refIs = (ref: string, sha: string): Effect.Effect<boolean, unknown> =>
      deps.remote.refSha({ project, ref }).pipe(Effect.map((found) => found === sha))
    const action = answer._tag === 'TriageAnswered' ? actionFor(answer.cause, origin, counters) : null
    let fix: ActContext['fix'] = null
    let redo: ActContext['redo'] = null
    if (run !== null && (action?._tag === 'fixRefusal' || action?._tag === 'resolveConflict')) {
      const saved = savedHeadOf(run)
      if (saved._tag === 'Saved' && (yield* refIs(saved.ref, saved.head))) fix = { onSha: saved.head, ref: saved.ref }
    }
    if (
      run !== null &&
      runId !== null &&
      (action?._tag === 'redoStep' || action?._tag === 'writeSpentOnThenRedoStep')
    ) {
      const head = rerunHeadOf(run)
      // Only a head read from the remote just now is one a rerun continues on; the recorded base is not offered.
      if ('at' in head && head.atRef !== null && (yield* refIs(head.atRef, head.at)))
        redo = { onSha: head.at, ref: head.atRef }
      // A run that committed nothing has no ref to check: it continues on the base commit it was cut from.
      if ('atBase' in head) {
        const base = diffBaseShaOf(runEvents)
        if (base !== null) redo = { onSha: base, ref: null }
      }
    }
    const split =
      action?._tag === 'splitTicket' && splitFacts !== null
        ? { instance: splitFacts.instance, kinds: splitFacts.kinds }
        : null
    return { origin, counters, boundHead, headNow: run?.headSha ?? null, fix, redo, split }
  })

/**
 * One wait, triaged. Appends `TriageStarted`, dispatches the agent under
 * Discussion's containment, and ends with exactly one `WaitTriaged` carrying
 * the same `attempt`. Every failure up to and including the agent's own run
 * is caught and turned into a `TriageFailed` `WaitTriaged` rather than
 * failed — except the `WaitTriaged` append itself, which fails if it still
 * cannot be made to land after retrying, rather than reporting a result that
 * was never recorded.
 */
export const waitTriage = (
  deps: TriagePorts,
  request: WaitTriageRequest,
): Effect.Effect<{ attempt: number; result: TriageResult; started?: boolean }, unknown> =>
  Effect.gen(function* () {
    // The recipe's wall starts here, before the first read, and bounds the whole
    // attempt — reads included. It sleeps on Effect's clock, so a test drives it
    // with `TestClock`, and the child fiber is interrupted when the attempt ends,
    // so a finished attempt leaves nothing keeping the event loop alive.
    const wallMs = triageCallFor(request.triage).wallMs
    const wall = new AbortController()
    yield* Effect.forkChild(Effect.sleep(Duration.millis(wallMs)).pipe(Effect.andThen(Effect.sync(() => wall.abort()))))
    const startedAt = yield* Clock.currentTimeMillis
    return yield* waitTriageWithin(deps, request, wall.signal, startedAt + wallMs)
  })

type Waited = { attempt: number; result: TriageResult; started?: boolean }

const waitTriageWithin = (
  deps: TriagePorts,
  request: WaitTriageRequest,
  wallSignal: AbortSignal,
  wallDeadline: number,
): Effect.Effect<Waited, unknown> =>
  Effect.gen(function* () {
    const log = deps.log ?? (() => {})
    const callerSignal = request.signal
    const signal = callerSignal === undefined ? wallSignal : AbortSignal.any([wallSignal, callerSignal])
    // A read that ignores its signal never settles; racing it is what makes the
    // wall a bound rather than a request. A port that did settle late is dropped.
    const guard = guardedBy(signal)
    const abortedWhy = (): string => (callerSignal?.aborted ? 'aborted' : 'timeout')
    const stream = request.ticketId
    const project = parseTicketStream(request.ticketId)?.project ?? ''

    let before: Envelope[]
    const readBefore = yield* settle(lift(() => deps.store.read(stream)))
    if (!readBefore.ok) {
      log(`triage ${request.waitId}: could not read ${stream} — ${(readBefore.error as Error).message}`)
      return {
        // 0, not 1 — no `TriageStarted` was ever appended, so there is no
        // attempt for this result to share a number with.
        attempt: 0,
        result: {
          _tag: 'TriageFailed',
          why: clip(`could not read the ticket: ${(readBefore.error as Error).message}`),
        },
        started: false,
      } satisfies Waited
    }
    before = readBefore.value
    const waitIsCurrent = (events: readonly Envelope[]): boolean =>
      !reduceTicket(events).waits.some((w) => w.waitId === request.waitId) || currentWait(events, request.waitId)
    if (!waitIsCurrent(before)) {
      return {
        attempt: 0,
        result: { _tag: 'TriageFailed', why: 'wait no longer current' },
        started: false,
      } satisfies Waited
    }
    const attempt =
      (reduceTicket(before).waits.findLast((w) => w.waitId === request.waitId)?.triage.started?.attempt ?? 0) + 1

    const proposal = request.reason._tag === 'ProposedEscalated' ? request.reason.proposal : null
    const conflict = proposal?._tag === 'MergeConflict' && proposal.baseSha !== null && proposal.headSha !== null
    let conflictPaths: ConflictedPath[] | null = null
    let mechanical: TriageResult | null = null
    if (conflict) {
      const found = yield* settle(
        guard(
          deps.mirror.conflictedPathsAt({
            project,
            baseSha: proposal.baseSha!,
            headSha: proposal.headSha!,
            signal,
          }),
        ),
      )
      if (found.ok) {
        conflictPaths = found.value
        const total = conflictPaths.reduce((sum, path) => sum + path.hunks, 0)
        if (total > MERGE_HUNKS_ONE_BY_ONE) {
          mechanical = {
            _tag: 'TriageAnswered',
            cause: { _tag: 'ConflictingHunks', hunks: [], total },
            summary: `${total} merge hunks need a fresh attempt from the new base`,
            want: null,
          }
        }
      } else {
        mechanical = {
          _tag: 'TriageFailed',
          why: found.error instanceof WallReached ? abortedWhy() : clip((found.error as Error).message),
        }
      }
    }
    const by =
      mechanical === null
        ? { _tag: 'Agent' as const, runtime: request.triage.agent, model: request.triage.model ?? '' }
        : { _tag: 'Mechanical' as const }

    // A version conflict can be a person's WaitResolved or another triage.
    // Re-read the lifecycle before retrying the paid attempt's append.
    let started = false
    let boundVersion = 0
    let startedErr: unknown = null
    for (let i = 0; i < 5 && !started; i += 1) {
      const appended = yield* settle(
        startTriage(stream, { ...deps, store: deps.store, waitId: request.waitId, attempt, by }),
      )
      if (appended.ok) {
        const decided = appended.value
        if (decided.ok) {
          started = true
          boundVersion = decided.version
          break
        }
        if ('refusal' in decided) {
          if (decided.refusal.reason === 'wait-not-current') {
            return {
              attempt,
              result: { _tag: 'TriageFailed', why: 'wait no longer current' },
              started: false,
            } satisfies Waited
          }
          log(`triage ${request.waitId}: lost the race to start attempt ${attempt} — nothing dispatched`)
          return {
            attempt,
            result: { _tag: 'TriageFailed', why: clip('another attempt was already starting') },
            started: false,
          } satisfies Waited
        }
        // Lost the version: read again for the evidence, and try again as a fresh transition.
        startedErr = new Error(`version conflict on ${stream}`)
        before = yield* lift(() => deps.store.read(stream))
        continue
      }
      const err = appended.error
      log(`triage ${request.waitId}: TriageStarted append failed — ${(err as Error).message}`)
      return {
        attempt,
        result: { _tag: 'TriageFailed', why: clip(`could not start: ${(err as Error).message}`) },
        started: false,
      } satisfies Waited
    }
    if (!started) {
      const message = startedErr instanceof Error ? startedErr.message : String(startedErr)
      log(`triage ${request.waitId}: TriageStarted append failed — ${message}`)
      return {
        attempt,
        result: { _tag: 'TriageFailed', why: clip(`could not start: ${message}`) },
        started: false,
      } satisfies Waited
    }

    // **The answer is bound to the version `TriageStarted` left the ticket at and to the head the log gives the attempt
    // now** (#1258) — read here, on both paths, so the mechanical merge-conflict one is bound as the agent's is. A read
    // that fails binds nothing, and an answer is then never acted on.
    const heldRunId = 'run' in request.reason ? request.reason.run.runId : null
    let boundHead: { head: string | null } | null = null
    if (deps.limits !== undefined) {
      if (heldRunId === null) boundHead = { head: null }
      else {
        // Under the wall like every other read: one that ignores its signal must not hold the attempt.
        const read = yield* settle(guard(readThroughSnapshot(deps.store, attemptReducer, heldRunId, 'all', deps)))
        boundHead = read.ok ? { head: read.value.headSha } : null
      }
    }

    let baseSha: string | null = null
    let headSha: string | null = mechanical === null || proposal?._tag !== 'MergeConflict' ? null : proposal.headSha
    let final: TriageResult = { _tag: 'TriageFailed', why: 'triage did not run' }

    if (mechanical !== null) {
      final = mechanical
    } else {
      // A run whose process scan did not finish may have a tool still alive in
      // the checkout; leaving the directory is safer than deleting it underneath.
      let toolsMayRemain = false
      // Set by the checkout's release when the cleanup fails, and read once the scope has closed.
      let cleanupFailed: TriageResult | null = null
      let splitKind: string | null = null

      const attemptWithin = Effect.gen(function* () {
        const gathered = yield* gatherEvidence(deps, request, before, guard, signal)
        if (signal.aborted) return yield* Effect.fail(new WallReached())
        const evidence = gathered.evidence
        evidence.conflicts = conflictPaths
        baseSha = gathered.baseSha
        headSha = gathered.headSha
        splitKind = gathered.splitKind

        const chatId = containmentId(request.waitId)
        const full = request.triage.agent === 'codex' && request.triage.tools === 'full'
        if (request.triage.tools === 'full' && !full)
          return yield* Effect.fail(new Error('full triage tools require codex'))
        const selectedSha = gathered.recordedHead === null ? baseSha : headSha
        if (full && selectedSha === null) {
          return yield* Effect.fail(
            new Error(gathered.recordedHead === null ? 'base commit unavailable' : 'recorded attempt head unavailable'),
          )
        }

        /** The agent's part, in the checkout when there is one. */
        const withCheckout = (checkout: Checkout | null) =>
          Effect.gen(function* () {
            const { cwd, settingsPath } = checkout ?? (yield* guard(deps.prepare(chatId)))
            const runtime = deps.runtime(request.triage.agent, { tools: full ? 'full' : 'none' })
            const call = triageCallFor(request.triage)
            const usdBudget = call.usd ?? 0.5
            const deadline = wallDeadline

            const shas = new Map(evidence.refs.map((r) => [r.ref, r.sha]))
            const serve = (ref: string, path: string): Effect.Effect<string | null> => {
              const sha = shas.get(ref)
              if (sha === undefined) return Effect.succeed(null)
              return guard(deps.mirror.readAt({ project, ref: sha, path, limitBytes: FILE_BYTES, signal })).pipe(
                recoverWith(() => Effect.succeed(null)),
              )
            }

            // `RunSpent`, retried on any error up to five attempts — the same bound
            // and reasoning `resolve-wait.ts`'s `requestContinuation` uses: a dropped
            // connection is as transient as a lost version race, and the version read
            // above the append is re-taken on every attempt so a concurrent writer
            // (another appender on the same ticket) is not mistaken for one. **A
            // retry is not always "nothing was written" though** — a dropped
            // connection can reject the promise after the transaction already
            // committed, and a blind retry would then append a second, identical
            // `RunSpent` for the one call. So before every attempt (including the
            // first retry), check whether the stream already carries one matching
            // this exact outcome since this `spend()` call started, and treat that as
            // landed rather than writing it again. `null` once it has landed, one way
            // or the other; otherwise the last error's message, which ends the
            // triage rather than leaving a paid call unrecorded. **A loop and not
            // `Effect.retry`**: the read before each write is what keeps a second row
            // from being written.
            const spend = (outcome: RunOutcome): Effect.Effect<string | null> =>
              recordTriageRun(stream, {
                store: deps.store,
                waitId: request.waitId,
                log,
                record: { _tag: 'Spent', runtime: request.triage.agent, outcome },
              })

            const served: { at: string; text: string | null }[] = []
            let costSpent = 0
            let turnsSpent = 0
            let result: TriageResult | null = null

            for (let round = 0; round <= (full ? 0 : MAX_READ_ROUNDS); round += 1) {
              // An abort during `serve`, between rounds, must not buy another one.
              if (signal.aborted) {
                result = { _tag: 'TriageFailed', why: abortedWhy() }
                break
              }

              const wallLeft = deadline - (yield* Clock.currentTimeMillis)
              if (wallLeft <= 0) {
                result = { _tag: 'TriageFailed', why: 'timeout' }
                break
              }

              const usdLeft = usdBudget - costSpent
              if (usdLeft <= 0) {
                result = { _tag: 'TriageFailed', why: 'out of usd' }
                break
              }

              // `call.turns` bounds the whole triage, not one call — `holdDiscussion`
              // hands every round the full budget, but a triage can run
              // `MAX_READ_ROUNDS + 1` rounds, and the recipe's `limits` is documented
              // as what one triage run may spend in total.
              const turnsLeft = call.turns - turnsSpent
              if (turnsLeft <= 0) {
                result = { _tag: 'TriageFailed', why: 'out of turns' }
                break
              }

              const prompt =
                triageBrief({
                  evidence,
                  served,
                  roundsLeft: full ? 0 : MAX_READ_ROUNDS - round,
                  ...(request.triage.prompt === undefined ? {} : { prompt: request.triage.prompt }),
                }) +
                (full
                  ? '\n\nInspect the checked-out files directly with your CLI tools before answering. This checkout is disposable; give one final triage answer without requesting mirror-served files.'
                  : '')

              const runId = `${containmentId(request.waitId)}:${attempt}:${round}`
              // Decided before the `Prompted` record, so a failing port leaves no prompt without a `RunSpent`. A failure
              // here ends the triage `crashed`; it is never answered as "unsandboxed".
              const sandbox = yield* guard(deps.sandboxFor(project, request.triage.agent, cwd, runId))

              // Before the call, so a crash or a kill still leaves the prompt on the log
              // (#923). Tagged as the round's `RunSpent` is.
              const triageEnv = checkout?.env ?? runnableEnv({})
              const runtimeVersion = yield* runtimeVersionOfEffect(runtime, triageEnv, cwd)
              yield* recordTriageRun(stream, {
                store: deps.store,
                waitId: request.waitId,
                log,
                record: { _tag: 'Prompted', promptVersion: `triage@${prompt.length}`, runtimeVersion, prompt },
              })
              let threw = false
              // While the run is in flight a tool may be alive in the checkout. An interruption
              // leaves this fiber before the outcome is seen, so the safe answer is the default
              // and only an outcome that came back without the marker lowers it again.
              const toolsMayRemainBefore = toolsMayRemain
              toolsMayRemain = true
              // The wall reaches the runtime as `request.signal` (#1065), not as an interruption.
              const outcome = yield* runtime
                .run({
                  ...(sandbox === undefined ? {} : { sandbox }),
                  runId,
                  cwd,
                  prompt,
                  ...(call.model === undefined ? {} : { model: call.model }),
                  settingsPath,
                  env: triageEnv,
                  limits: { turns: turnsLeft, wallMs: wallLeft, usd: usdLeft },
                  // The runtime enforces the bounds before it answers; `parseTriage`
                  // below stays the last check, and the route that cannot carry a
                  // schema keeps the brief's own sentence (#582).
                  ...(runtime.capabilities.acceptsOutputSchema === true
                    ? // A schema sent to a runtime is held by `ANSWER_SCHEMAS` (domain `answer-schemas.ts`); add new ones there.
                      { outputSchema: TRIAGE_ANSWER_JSON_SCHEMA }
                    : {}),
                  signal,
                })
                .pipe(
                  recoverWith((err): Effect.Effect<RunOutcome> =>
                    Effect.sync(() => {
                      threw = true
                      return {
                        exitCode: null,
                        turns: 0,
                        durationMs: 0,
                        costUsd: null,
                        failure: { kind: 'crash', detail: (err as Error).message },
                        text: null,
                        sessionId: '',
                      }
                    }),
                  ),
                )

              toolsMayRemain =
                toolsMayRemainBefore || (outcome.failure?.detail.includes('process cleanup incomplete') ?? false)

              if (!threw) {
                // A call that was billed and cannot be recorded ends the triage —
                // never silently continues to spend more against an under-reporting
                // ledger (`/spend`, 0110 §2).
                const spendProblem = yield* spend(outcome)
                if (spendProblem !== null) {
                  result = { _tag: 'TriageFailed', why: clip(`could not record spend: ${spendProblem}`) }
                  break
                }
                // The Responses route reports tokens but no dollars. Reserve its
                // conservative preflight bound before a later read round can run.
                if (outcome.spendBoundUsd !== undefined) costSpent += outcome.spendBoundUsd
                else if (outcome.costUsd !== null) costSpent += outcome.costUsd
                turnsSpent += outcome.turns
              }

              if (outcome.failure) {
                const kind = outcome.failure.kind
                // The runtimes call any incoming signal's abort `aborted`; only the
                // caller's own abort is that, and the recipe's wall is a `timeout`.
                const why =
                  kind === 'timeout' || kind === 'aborted'
                    ? kind === 'aborted' && !callerSignal?.aborted
                      ? 'timeout'
                      : kind
                    : `${kind}: ${outcome.failure.detail}`
                result = { _tag: 'TriageFailed', why: clip(why) }
                break
              }

              const reply = parseTriage(
                outcome.structured === undefined
                  ? outcome.text
                  : JSON.stringify(unwrapTriageEnvelope(outcome.structured)),
                { kind: splitKind },
              )

              if (reply.kind === 'read' && !full && round < MAX_READ_ROUNDS) {
                for (const at of reply.paths) {
                  const cut = at.indexOf(':')
                  const ref = at.slice(0, cut)
                  const path = at.slice(cut + 1)
                  served.push({ at, text: yield* serve(ref, path) })
                }
                log(`triage ${request.waitId}: served ${reply.paths.length} file(s)`)
                continue
              }

              if (reply.kind === 'answered') {
                if (conflictPaths !== null) {
                  const cause = reply.result.cause
                  const counted = new Set(
                    conflictPaths.flatMap((path) => path.hunkLines.map((line) => JSON.stringify([path.path, line]))),
                  )
                  const classified = new Set<string>()
                  if (cause._tag === 'ConflictingHunks') {
                    for (const hunk of cause.hunks) {
                      classified.add(JSON.stringify([hunk.path, hunk.line]))
                    }
                  }
                  const complete =
                    cause._tag === 'ConflictingHunks' &&
                    cause.total === conflictPaths.reduce((sum, path) => sum + path.hunks, 0) &&
                    classified.size === cause.hunks.length &&
                    classified.size === counted.size &&
                    [...counted].every((identity) => classified.has(identity))
                  result = complete
                    ? reply.result
                    : { _tag: 'TriageFailed', why: 'agent advice did not classify every counted merge hunk' }
                } else {
                  result = reply.result
                }
                break
              }

              // `refused`, or a `read` past the last round — both end the triage.
              result = {
                _tag: 'TriageFailed',
                why: clip(
                  reply.kind === 'refused'
                    ? reply.why
                    : `the agent asked for files after ${MAX_READ_ROUNDS} rounds of reading`,
                ),
              }
              break
            }

            // Unreachable: the loop above always sets `result` before it exits.
            return result ?? ({ _tag: 'TriageFailed', why: 'triage did not run' } satisfies TriageResult)
          })

        if (!full) return yield* withCheckout(null)

        const prepareCheckout =
          deps.prepareCheckout ??
          ((p: string, sha: string, sig?: AbortSignal) => prepareTriageCheckout(p, sha, undefined, sig))
        // The clone is uninterruptible so that a checkout which lands after the wall is still seen
        // by the `tap` and cleaned up; the guard has by then stopped waiting for it.
        const acquire = guard(
          Effect.uninterruptible(
            prepareCheckout(project, selectedSha!, signal).pipe(
              Effect.tap((c) => (signal.aborted ? Effect.ignore(c.cleanup) : Effect.void)),
            ),
          ),
        )
        const release = (c: Checkout): Effect.Effect<void> =>
          toolsMayRemain
            ? Effect.sync(() =>
                log(`triage ${request.waitId}: checkout kept — a tool process may still be running in it`),
              )
            : c.cleanup.pipe(
                recoverWith((error) =>
                  Effect.sync(() => {
                    log(`triage ${request.waitId}: cleanup failed — ${(error as Error).message}`)
                    cleanupFailed = { _tag: 'TriageFailed', why: clip(`cleanup failed: ${(error as Error).message}`) }
                  }),
                ),
              )
        return yield* Effect.acquireUseRelease(
          acquire,
          (c) => withCheckout(c),
          (c) => release(c),
        )
      })

      final = yield* attemptWithin.pipe(
        recoverWith((err): Effect.Effect<TriageResult> => {
          if (err instanceof WallReached) return Effect.succeed({ _tag: 'TriageFailed', why: abortedWhy() })
          log(`triage ${request.waitId}: attempt ${attempt} crashed — ${(err as Error).message}`)
          return Effect.succeed({ _tag: 'TriageFailed', why: clip(`crashed: ${(err as Error).message}`) })
        }),
      )
      // The release ran when the checkout's scope closed, and a cleanup that failed outranks the answer.
      final = (cleanupFailed as TriageResult | null) ?? final
    }

    // The one append this function's contract is about, so unlike `TriageStarted`
    // above it is neither swallowed nor left to a single attempt. Retried on any
    // error up to five attempts, the version re-read each time, the same bound
    // `spend` and `resolve-wait.ts`'s `requestContinuation` use — a `WaitTriaged`
    // for this `attempt` landing twice is harmless (a reader takes the latest
    // attempt's result, and a retry sends the same one), so unlike `spend` this
    // needs no check for whether an earlier attempt already landed. If it still
    // will not land after five attempts, this fails rather than returning
    // `final` as though it had: `holdDiscussion`'s own terminal append
    // (`discuss.ts:500-508`) is never wrapped, for the same reason —
    // a caller told this succeeded when the log carries no `WaitTriaged` would
    // let `triageStatus` read `Interrupted` and buy a second triage of a wait
    // this one already answered. The caller is a daemon subscriber, which logs
    // and drops a failure (0015) rather than acting on a false success.
    if (final._tag === 'TriageAnswered' && deps.limits !== undefined && boundHead === null) {
      final = { _tag: 'TriageFailed', why: 'unreadable' }
    }
    let lastError: unknown = null
    for (let i = 0; i < 5; i += 1) {
      const landed = yield* settle(
        Effect.gen(function* () {
          const finished = yield* finishTriage(stream, {
            ...deps,
            store: deps.store,
            waitId: request.waitId,
            attempt,
            // `AttemptState.headSha ?? baseSha ?? ''` — the empty string is for a mirror
            // with no base either, where `reading` already says no file can be
            // read.
            headSha: headSha ?? baseSha ?? '',
            result: () => {
              if (callerSignal?.aborted) final = { _tag: 'TriageFailed', why: 'aborted' }
              return final
            },
            by,
            // Bound to the version `TriageStarted` left: only this triage's own run facts may sit after it.
            ifVersion: boundVersion,
            ...(deps.writeSpentOn === undefined
              ? {}
              : { writeSection: (text: string) => deps.writeSpentOn!(request.ticketId, text) }),
            ...(deps.limits === undefined || boundHead === null
              ? {}
              : {
                  // Under the wall, and the wall is checked again once it answers: an attempt that has expired
                  // records a failure and never resolves the wait (it may have been asked once more already).
                  act: (state: TicketState) =>
                    guard(readActContext(deps, request, state, final, boundHead!.head, deps.limits!)).pipe(
                      Effect.flatMap((context) =>
                        signal.aborted ? Effect.fail(new WallReached()) : Effect.succeed(context),
                      ),
                    ),
                }),
          })
          if (!finished.ok && 'refusal' in finished) {
            // Recorded as `TriageFailed{why: <the refusal>}`; asked once more by the caller while the bound allows.
            return {
              attempt,
              result: {
                _tag: 'TriageFailed',
                why: finished.refusal === 'wait-not-current' ? 'wait no longer current' : finished.refusal,
              },
            } satisfies Waited
          }
          // Lost the version: the next try reads again, as a failed append always did.
          if (!finished.ok) return yield* Effect.fail(new Error(`version conflict on ${stream}`))
          // The wait is resolved already, in the one append. What carries it out is the continuation, which the next
          // pass is told to look at; a new attempt released the claim and needs none.
          if (finished.resolved !== null && finished.resolved.runId !== null) {
            const { resolution, runId } = finished.resolved
            if (resolution._tag === 'FixRefusal' || resolution._tag === 'RedoStep') {
              const parsed = parseTicketStream(stream)
              if (parsed !== null) {
                const unscheduled = yield* requestContinuation(
                  deps.store,
                  'conductor',
                  parsed.project,
                  parsed.issue,
                  runId,
                )
                if (unscheduled !== null) log(`triage ${request.waitId}: continuation not requested — ${unscheduled}`)
              }
            }
          }
          return { attempt, result: final } satisfies Waited
        }),
      )
      if (landed.ok) return landed.value
      lastError = landed.error
    }
    const message = lastError instanceof Error ? lastError.message : String(lastError)
    log(`triage ${request.waitId}: WaitTriaged append failed — ${message}`)
    return yield* Effect.fail(lastError)
  })
