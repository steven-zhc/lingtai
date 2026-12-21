import type { Runtime } from '@lingtai/agent'
import { type ProjectState, ticketReducer } from '@lingtai/domain'
import { type EventStore, eventStore, log, readThroughSnapshot, type SnapshotStore } from '@lingtai/event-store'
/**
 * Taking the queue, rather than one issue somebody named.
 *
 * This is the difference between "it worked" and "it works", and it is what
 * Phase 2's exit criterion means by **consecutive**: the second item was picked
 * up by the conductor, not by a person typing another number. One run proves
 * the pipeline. Two in a row prove there is nothing in it that only works once
 * — a lock not released, a worktree not removed, a checkpoint not advanced.
 *
 * The loop is small on purpose. design.md §8 refuses a general workflow engine,
 * and this is a `while` over a projection: discover, take the top runnable
 * item, run it, repeat.
 *
 * ## The trap
 *
 * `runOnce` **releases** a work item when a run fails, and a released item goes
 * straight back into the queue — that is what `TicketReleased` is for, and it
 * is right, because a run that died should not leave the ticket claimed
 * forever.
 *
 * The consequence is that the obvious loop is an infinite one. Take the top
 * item, fail, release, take the same top item, fail, release — spending an
 * agent's worth of money every pass, forever, on the same broken ticket. The
 * old loop had a version of this: it re-ran #58 and #59 five times for roughly
 * $29 because nothing remembered that the previous attempt had just failed.
 *
 * So a pass remembers what it has attempted and will not attempt it twice.
 * Deliberately in memory and not in the log: "this scheduler has already tried
 * this today" is a fact about *this pass*, not about the work item, and writing
 * it to an append-only log would make a restart inherit a grudge. A new pass
 * starts fresh, which is what you want after a fix.
 */
import { parseDuration, type Recipe } from '@lingtai/recipe'
import { backoffOf, branchOf, kindsOf, queueOf, selectionOf } from '@lingtai/recipe/settings'
import type { TokenSource } from '@lingtai/repo'
import { Effect } from 'effect'

import { fetchedHead, lookAtBase, passOverBaseRed } from './base-red.ts'
import { sweepClosedOutside } from './closed-outside.ts'
import { type TurnClient, type RunOnceOptions, type RunOnceResult, runOnce } from './conduct.ts'
import { landedFor, linksOfClient, runnableNowEffect } from './discover.ts'
import type { PersonalBranchPort } from './personal-branch.ts'
import type { AgentHost, Repo } from './ports.ts'
import { selectRunnable, waitingOnAPersonEffect } from './queue.ts'
import type { Slots } from './slots.ts'

export interface ScheduleOptions {
  project: ProjectState
  client: TurnClient
  /**
   * What the queue listing before an attempt reads through (0126 §2: a look fails on a rate limit,
   * it never sleeps, or one project's wait would hold every later project's sweep). Absent, `client`.
   */
  discovery?: TurnClient
  runtime: Runtime
  hookBinary: string
  /** The process's one sandbox service (#1150); handed to every `runOnce`. */
  sandbox?: RunOnceOptions['sandbox']
  /** The host's verify machine (#1648); handed to every `runOnce`, or a `verify:` action has no lane. */
  verify?: RunOnceOptions['verify']
  /** Where a pass offers the snapshots of what it read (0124); the daemon's one writer. */
  snapshotWriter?: RunOnceOptions['snapshotWriter']
  /** False wires no hooks and skips the smoke test. See `RenderOptions.guard`. */
  guard?: boolean
  prompt: string
  promptVersion?: string
  /**
   * What the project will take, and in what order.
   *
   * The whole recipe rather than just its `kinds`, because the pass now asks
   * GitHub for the offer itself and needs the exclusions too. Asked rather than
   * stored: a project that reorders its kinds must not need a rebuild.
   */
  recipe: Recipe
  /**
   * Stop after this many items. Undefined runs until the queue has nothing
   * runnable left.
   *
   * Phase 2's exit criterion is `max: 2`.
   */
  max?: number
  /** False holds every item at the merge instead of landing it. */
  merge?: boolean
  token?: TokenSource
  home?: string
  store?: EventStore
  gitEnv?: NodeJS.ProcessEnv
  remote?: string
  /** Makes a team project's `branch.personal` when the remote has none (#1358). */
  personalBranch?: PersonalBranchPort
  /** Aborts between items. A run already in flight finishes. */
  signal?: AbortSignal
  /**
   * Asked before each item, and a sentence back stops the pass there — logged,
   * and the run in flight, if there was one, has already finished. Null takes
   * the next one.
   *
   * Asked every time round rather than once, which is the whole of it: a pass
   * that works the queue lives as long as the queue does, and a pause issued
   * while its first ticket runs has to stop it taking the second (#166).
   */
  paused?: Effect.Effect<string | null>
  /**
   * Whether *this project* is locked now, as a sentence, or null (0126). Asked
   * at the same two points as `paused`, after it; a sentence ends this
   * project's queue and no other. Never rejects.
   */
  locked?: (project: string) => Effect.Effect<string | null>
  /**
   * Fills this project's free slots and returns without waiting for the passes
   * (0122 §1). Absent, every item is awaited in turn, exactly as before.
   */
  slots?: {
    set: Slots
    /** The project's `runtime.concurrency`. */
    limit: number
    /** Handed each started pass, which the work loop's drain waits for. */
    started: (pass: Promise<boolean | void>) => void
  }
  log?: (line: string) => void
  /**
   * For a person rather than the trace (#766): told when a ticket is taken, when
   * its pass ends, and when its pass throws. `log` keeps every line it had; these
   * are beside it. A throw from `took` or `ended` is swallowed — a sink that
   * fails must not end the pass.
   */
  took?: (entry: { issue: string; taskId: string; title: string }) => void
  ended?: (result: RunOnceResult) => void
  failed?: (line: string) => void
}

export type StoppedBecause =
  /** Nothing runnable left. The good ending. */
  | 'empty'
  /** `max` reached. Also the good ending, for a bounded run. */
  | 'max'
  /** The caller asked. A run in flight was allowed to finish. */
  | 'aborted'
  /** `paused` said why before the next item was taken. */
  | 'paused'
  /**
   * Everything still in the queue has already been attempted in this pass.
   * Distinct from `empty` because the queue is *not* empty and saying so
   * matters: it means the passes after this one have work, and a caller that
   * treats it as "all done" would stop too early.
   */
  | 'exhausted'
  /**
   * A name the recipe requires has no value, so nothing in this project can
   * run ([ADR 0020](../../../doc/decisions-archive/0020-the-agent-environment-in-layers.md)).
   *
   * The whole pass rather than the item, because the environment is a fact
   * about the *project*: the same refusal applies to every ticket in the queue,
   * and going round the loop to say so once per ticket would print nine
   * identical failures and resolve the recipe nine times to do it.
   */
  | 'env'

export interface ScheduleResult {
  ran: RunOnceResult[]
  stopped: StoppedBecause
  /** Work items attempted in this pass, in order. */
  attempted: string[]
  /** Passes started and not waited for; set only when `slots` was given. */
  started?: number
}

/**
 * A pass, as an `Effect`.
 *
 * It takes the same world `runOnce` does and for the same reason: this is a
 * loop over that function, so it needs whatever that function needs and adds
 * nothing of its own ([0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md)).
 * A host provides `Repo` and `AgentHost` once, around the pass.
 */
export function runQueue(options: ScheduleOptions): Effect.Effect<ScheduleResult, never, Repo | AgentHost> {
  const queue: Effect.Effect<ScheduleResult, never, Repo | AgentHost> = Effect.gen(function* () {
    const log = options.log ?? (() => {})
    const ran: RunOnceResult[] = []
    const attempted = new Set<string>()
    /** Detached only: passes started, and tickets that must wait for one in flight. */
    let started = 0
    let envRefused = false
    // The caller's whole context, run with `Effect.runPromiseWith`: a pass started
    // detached runs in a root fiber of its own, and it must carry the caller's
    // tracer into it — without it every concurrent `conductor.run` went to the
    // default tracer and never exported (#791, 0101 §6). On Effect 4 the tracer is
    // a `Context.Reference`, so `Effect.context` holds it; on Effect 3 only a
    // `Runtime` did.
    const runtime = options.slots ? yield* Effect.context<Repo | AgentHost>() : undefined
    /** Whether this pass has already reported a GitHub that reports no dependencies. */
    let saidDependenciesUnread = false

    const finish = (stopped: StoppedBecause): ScheduleResult => {
      log(`stopped: ${stopped} — ${ran.length} run(s)`)
      return { ran, stopped, attempted: [...attempted], ...(options.slots ? { started } : {}) }
    }

    // Null for a project registered before the name was recorded. Refusing here
    // is better than reading an empty queue and reporting "nothing to do".
    //
    // A defect rather than a typed failure: every caller checks the name before
    // it gets here, so reaching this line means a caller is broken and not that
    // a project is misconfigured.
    const name = options.project.project
    if (!name) {
      return yield* Effect.die(new Error('this project has no name recorded — re-run lingtai add'))
    }

    // Asked twice a turn (#861): the answer is a fact about the moment it is
    // asked, and the queue read in between can take long enough to change it.
    const stopIfPaused = function* () {
      if (!options.paused && !options.locked) return undefined
      const asked = options.paused
      const askedLock = options.locked
      let why = asked ? yield* asked : null
      if (why === null && askedLock) why = yield* askedLock(name)
      if (why === null) return undefined
      log(why)
      told(() => options.failed?.(why))
      return finish('paused')
    }

    for (;;) {
      if (options.signal?.aborted) return finish('aborted')
      const stoppedFirst = yield* stopIfPaused()
      if (stoppedFirst) return stoppedFirst
      if (options.max !== undefined && ran.length >= options.max) return finish('max')

      // Asked, every time round the loop. GitHub says what it is offering and
      // the log says what is already claimed; the difference is the queue, minus
      // anything inside the backoff window. The backoff is the part that survives
      // a restart, which the in-memory set below does not.
      //
      // Once a pass, not once: an issue closed by hand or relabelled while the
      // pass is running changes the answer, and the old cached queue would have
      // taken it anyway.
      // `orDie`: a listing that failed ends the pass as it always did (a defect), never as an empty queue.
      const listed = yield* runnableNowEffect({
        client: options.discovery ?? options.client,
        queue: queueOf(options.recipe),
        selection: selectionOf(options.recipe),
        landed: landedFor({
          recipe: options.recipe,
          links: linksOfClient(options.discovery ?? options.client),
          store: options.store ?? eventStore,
          project: name,
        }),
      }).pipe(Effect.orDie)
      // A ticket closed outside Lingtai while it waits on a person is closed on the log too (#1872). Every round,
      // the empty queue included, and never in `runnableNowEffect`, which `status` and the board read.
      if (listed.listed !== undefined) {
        yield* sweepClosedOutside({
          project: name,
          listed: listed.listed,
          waiting: waitingOnAPersonEffect(name),
          source: options.discovery ?? options.client,
          reason: selectionOf(options.recipe).tickets === 'db' ? 'closed in the ticket table' : 'closed on GitHub',
          state: options.project,
          // A look, not a wait (0126 §2): a rate limit here fails the close's label sync and the sweep moves on,
          // where `client` would sleep and hold every later project's schedule.
          client: options.discovery ?? options.client,
          ...(options.store === undefined ? {} : { store: options.store }),
          log,
        })
      }
      // **A red base is the project's** (#1208, 0108 §13): while its head is the commit the red was recorded
      // on, every ticket is passed over as `base-red`. The mirror is read only for a base that is red, and a
      // log or a mirror that cannot be read passes the tickets over too — unknown is not green.
      const looked =
        listed.runnable.length === 0
          ? ({ clear: true } as const)
          : yield* lookAtBase(
              {
                store: options.store ?? eventStore,
                project: name,
                base: branchOf(options.recipe),
                recipe: options.recipe,
              },
              fetchedHead({
                project: name,
                base: branchOf(options.recipe),
                owner: options.client.owner ?? '',
                repo: options.client.repo,
                ...(options.token === undefined ? {} : { token: options.token }),
                ...(options.remote === undefined ? {} : { remote: options.remote }),
                ...(options.home === undefined ? {} : { home: options.home }),
                ...(options.gitEnv === undefined ? {} : { gitEnv: options.gitEnv }),
              }),
            )
      const { offered, line: baseRedLine } = passOverBaseRed(looked, listed)
      if (baseRedLine !== null) log(baseRedLine)
      // Once, not once round the loop. It is a fact about the repository and
      // the same sentence would be true of every ticket in the queue — the
      // reason the `env` refusal above is reported per project rather than per
      // item. Said at all because silence here is indistinguishable from a
      // repository with no chains in it (#131).
      if (offered.dependenciesUnread !== null && !saidDependenciesUnread) {
        saidDependenciesUnread = true
        log(offered.dependenciesUnread)
      }
      const queue = yield* Effect.promise(() =>
        selectRunnable({
          project: name,
          offered: offered.runnable,
          kinds: kindsOf(options.recipe),
          mode: selectionOf(options.recipe).mode,
          // The recipe's, not a constant's (0028). Read here rather than held
          // on `ScheduleOptions`, beside the `kinds` it belongs with — both are
          // the same recipe answering the same question about the same pass.
          backoffMs: parseDuration(backoffOf(options.recipe)),
        }),
      )
      if (queue.length === 0) return finish('empty')

      // Asked again after the read, not before the claim: `take`'s `runnableNow`
      // reads GitHub only, and the read a stopped `task_view` makes stale is
      // `selectRunnable`'s `readTasks`. A stop landing after this line is out of
      // reach and fine — the rows were read while the projection still followed.
      const stoppedSecond = yield* stopIfPaused()
      if (stoppedSecond) return stoppedSecond

      if (options.slots) {
        if (envRefused) return finish('env')
        const { set, limit, started: handOver } = options.slots
        const flying = set.of(name)
        if (flying.length >= limit) return finish('max')
        // The projection lags a claim, so what is in flight is subtracted first.
        const open = queue.filter((e) => !flying.some((f) => f.issue === e.issue))
        if (open.length === 0) return finish('empty')
        const candidates = open.filter((e) => !attempted.has(e.taskId))
        let launched = false
        for (const entry of candidates) {
          const issue = Number(entry.issue)
          if (!Number.isInteger(issue)) {
            attempted.add(entry.taskId)
            log(`skipping ${entry.taskId}: "${entry.issue}" is not an issue number`)
            continue
          }
          // Asked before every start in the loop, not once before it: a pause
          // recorded while an earlier start was under way must stop this one.
          const stoppedThird = yield* stopIfPaused()
          if (stoppedThird) return stoppedThird
          attempted.add(entry.taskId)
          log(`taking ${entry.taskId} — ${entry.title}`)
          told(() => options.took?.(entry))
          const leave = set.enter({ project: name, issue: entry.issue })
          started += 1
          const pass = Effect.runPromiseWith(runtime!)(
            runOnce({
              project: options.project,
              client: options.client,
              runtime: options.runtime,
              issue,
              hookBinary: options.hookBinary,
              ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
              ...(options.verify === undefined ? {} : { verify: options.verify }),
              ...(options.snapshotWriter === undefined ? {} : { snapshotWriter: options.snapshotWriter }),
              ...(options.guard === undefined ? {} : { guard: options.guard }),
              prompt: options.prompt,
              ...(options.promptVersion === undefined ? {} : { promptVersion: options.promptVersion }),
              ...(options.merge === undefined ? {} : { merge: options.merge }),
              ...(options.token === undefined ? {} : { token: options.token }),
              ...(options.home === undefined ? {} : { home: options.home }),
              ...(options.store === undefined ? {} : { store: options.store }),
              ...(options.gitEnv === undefined ? {} : { gitEnv: options.gitEnv }),
              ...(options.remote === undefined ? {} : { remote: options.remote }),
              ...(options.personalBranch === undefined ? {} : { personalBranch: options.personalBranch }),
              log: options.log,
            }),
          ).then(
            (result) => {
              ran.push(result)
              reportEnding(log, result)
              told(() => options.ended?.(result))
              if (result.ok === false && result.stage === 'env') envRefused = true
              return !declinedBeforeWork(result)
            },
            (err: unknown) => {
              const line = `${entry.taskId}: turn failed — ${err instanceof Error ? err.message : String(err)}`
              log(line)
              told(() => options.failed?.(line))
              return false
            },
          )
          handOver(pass.finally(leave))
          launched = true
          break
        }
        if (!launched) return finish(candidates.length === 0 ? 'empty' : 'exhausted')
        continue
      }

      const next = queue.find((entry) => !attempted.has(entry.taskId))
      if (!next) {
        // The queue has items and every one of them has already been through this
        // pass. Retrying now would be the $29 loop.
        return finish('exhausted')
      }

      const issue = Number(next.issue)
      if (!Number.isInteger(issue)) {
        // A work item whose reference is not a number cannot be run by a path
        // that nominates issues by number. Marked attempted so the loop moves on
        // rather than seeing it at the top of the queue forever.
        attempted.add(next.taskId)
        log(`skipping ${next.taskId}: "${next.issue}" is not an issue number`)
        continue
      }

      attempted.add(next.taskId)
      log(`taking ${next.taskId} — ${next.title}`)
      told(() => options.took?.(next))

      const result = yield* runOnce({
        project: options.project,
        client: options.client,
        runtime: options.runtime,
        issue,
        hookBinary: options.hookBinary,
        ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
        ...(options.verify === undefined ? {} : { verify: options.verify }),
        ...(options.snapshotWriter === undefined ? {} : { snapshotWriter: options.snapshotWriter }),
        ...(options.guard === undefined ? {} : { guard: options.guard }),
        // Raw. `runOnce` has the ticket and does the substitution.
        prompt: options.prompt,
        ...(options.promptVersion === undefined ? {} : { promptVersion: options.promptVersion }),
        ...(options.merge === undefined ? {} : { merge: options.merge }),
        ...(options.token === undefined ? {} : { token: options.token }),
        ...(options.home === undefined ? {} : { home: options.home }),
        ...(options.store === undefined ? {} : { store: options.store }),
        ...(options.gitEnv === undefined ? {} : { gitEnv: options.gitEnv }),
        ...(options.remote === undefined ? {} : { remote: options.remote }),
        ...(options.personalBranch === undefined ? {} : { personalBranch: options.personalBranch }),
        log: options.log,
      })

      ran.push(result)

      // Every ending is reported, including the ones that are nobody's fault.
      // A scheduler that only logs successes is the old loop.
      reportEnding(log, result)
      told(() => options.ended?.(result))

      // The environment is the project's, not the item's. `runOnce` refused
      // before claiming anything, and the next ticket would be refused for the
      // same reason — so the pass ends here rather than saying it nine times.
      if (result.ok === false && result.stage === 'env') return finish('env')
    }
  })
  return queue.pipe(Effect.withSpan('conductor.queue', {}, { captureStackTrace: false }))
}

/**
 * A pass that ended before it did any work: refused at the recipe, the environment
 * or the claim. It appended nothing a look would wake on and freed nothing worth
 * a look, so settling it must not call for one — that is a loop with no backoff.
 */
export function declinedBeforeWork(result: RunOnceResult): boolean {
  return result.ok === false && (result.stage === 'claim' || result.stage === 'env' || result.stage === 'recipe')
}

function told(sink: () => void): void {
  try {
    sink()
  } catch {
    // a sink that throws must not end the pass
  }
}

function reportEnding(log: (line: string) => void, result: RunOnceResult): void {
  if (result.ok === true)
    log(`${result.satisfied === true ? 'satisfied on' : 'landed'} ${result.mergeCommit.slice(0, 7)}`)
  else if (result.ok === 'held') log(`held at ${result.step}`)
  else log(`stopped at ${result.stage}: ${result.detail}`)
}

/**
 * What the items a pass touched are now, rather than what the process did to
 * them.
 *
 * The difference is not pedantry. On 2026-09-03 a whole-queue pass printed
 * `9 run(s): 0 landed, 8 held, 1 stopped` and exited 1, while #154 — held at
 * the merge gate, approved on the board *during* the pass, and merged by the
 * integrate lane a few seconds later — had landed. Nothing was wrong with the
 * log: `IntegrationSucceeded` and `TicketLanded` are both in it. The summary
 * counted merges this process performed, and that is a smaller thing than the
 * state of the work.
 *
 * So the counts are read back from the work item's own stream, where the
 * lifecycle already is:
 *
 *   landed   `TicketLanded` — by this run or by anyone else, since
 *   held     `blocked` — a question a person now holds
 *   stopped  neither: released back into the queue, or never claimed at all
 *
 * A run that held at a gate and a run that a merge conflict blocked both end
 * `blocked` and both count as held, which is what the board says about them
 * too. "Stopped" is left meaning what it should: it ended, nothing landed, and
 * nobody was asked anything.
 */
export interface TurnTally {
  landed: number
  held: number
  stopped: number
}

/** `tallyTurn` as an Effect. It never fails: a stream that cannot be read falls back to what this process saw. */
export function tallyTurnEffect(
  ran: readonly RunOnceResult[],
  store?: EventStore,
  snapshots?: SnapshotStore,
): Effect.Effect<TurnTally> {
  return Effect.gen(function* () {
    const reader = store ?? eventStore
    const snaps = snapshots ?? (store === undefined ? log.snapshots : undefined)
    const tally: TurnTally = { landed: 0, held: 0, stopped: 0 }

    for (const result of ran) {
      // A refusal before anything was claimed — an unreadable recipe — has no
      // stream to read. It stopped, and there is nowhere else to check.
      const ticket = result.ticketId
        ? yield* readThroughSnapshot(reader, ticketReducer, result.ticketId, 'all', { snapshots: snaps }).pipe(
            Effect.catch(() => Effect.succeed(null)),
          )
        : null
      if (ticket === null) {
        // Either no work item, or the log could not be read. Fall back to what
        // this process saw rather than lose the summary to a failing read.
        if (result.ok === true) tally.landed += 1
        else if (result.ok === 'held') tally.held += 1
        else tally.stopped += 1
        continue
      }

      const status = ticket.lifecycle.status
      if (status === 'landed') tally.landed += 1
      else if (status === 'blocked') tally.held += 1
      else tally.stopped += 1
    }

    return tally
  })
}
