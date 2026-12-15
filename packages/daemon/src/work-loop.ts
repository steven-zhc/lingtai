/**
 * What makes the conductor run without anyone asking it to.
 *
 * A completion event — landed, released, blocked, refused — means a task just
 * stopped occupying the conductor, so there may be something else to pick up.
 * Postgres already notifies on append, so this is a subscription and not a
 * timer, the same as everything else in the system.
 *
 * ## Three holes, and they are the whole of this file
 *
 * **Cold start.** With nothing in flight there is no completion event, so an
 * event-driven loop never begins. It runs once at startup.
 *
 * **A new issue appends nothing.** The queue comes from GitHub now (0012), so
 * somebody opening an issue produces no event and nothing here hears about it.
 *
 * This is the one place a timer is right, and it is worth being precise about
 * why. Everywhere else a timer would be substituting for a signal that exists —
 * Postgres notifies on append, so polling the log would be choosing to be slow.
 * There is no such signal for "somebody opened an issue on GitHub". A webhook
 * can supply one, and #28 does, but a webhook needs a public address and this
 * runs on a laptop: it is an optimisation, and an optimisation must not be the
 * only path. So the loop also sweeps on a long interval, and the interval is
 * long because the sweep is a fallback and not the mechanism.
 *
 * **The failure loop.** A failed run *releases* its task, a release is a
 * completion event, and a completion event triggers the next pass — where the
 * top of the queue is the ticket that just failed. That is an infinite loop at
 * agent prices, and it is not hypothetical: the old harness re-ran two tickets
 * five times for roughly $29 because nothing remembered the last attempt. The
 * guard is `last_attempt_at` on `task_view`, applied by `selectRunnable`, and it
 * lives in the table rather than in memory precisely so that a daemon crashing
 * on a bad ticket does not come back and spend the money again.
 *
 * ## Looks are serial; passes may not be
 *
 * A look takes the queue and events arrive during it, so an event during a look
 * sets a flag and the loop goes round again when it finishes — which also
 * collapses a burst of events into one extra look rather than one each. Serial
 * looks are what keep the claim race closed, and the claim's expected-version
 * append is the backstop ([0122](../../../doc/decisions/0122-several-passes-share-one-conductor.md) §1).
 *
 * By default a look awaits its pass, as it always did. When `runtime.concurrency`
 * asks for more, the look fills free slots, hands each pass it started to
 * `started` and returns; **a pass settling is what calls for the next look**,
 * because a pass that ends at the claim appends nothing that would wake one —
 * unless it resolved `false`, which says it declined before doing any work and a
 * look would only find the same refusal.
 *
 * ## Stopping is waiting for every pass in flight
 *
 * **The boundary is the pass, not the agent**
 * ([0030](../../../doc/decisions-archive/0030-shutting-down-safely.md) §1). A ticket is
 * not finished when its agent exits: the gates run, the merge lane runs, the
 * `end` point runs, and one pass spans all of it. So `stop()` waits for every
 * pass in flight, and `kick` retains the look's promise (and any pass a look
 * hands to `started`) for it to wait on — which is the only
 * thing that was missing. `running`, `again` and the `if (stopped) break` were
 * all already here, so from outside the loop looked as though it drained.
 *
 * ## The subscriber boundary
 *
 * Every subscriber invocation goes through `deliver`, and that is a boundary
 * rather than a convenience. The one subscriber there was — the notifier the
 * daemon built by name — used to be called as a bare `void`, so a rejected
 * promise from it was an unhandled rejection **in the process that follows the
 * log** — which is the one process that must survive anything a subscriber
 * does, because it is also the projection follower and the board's only source
 * of current. It did not bite: that notifier caught everything itself. But that
 * is a guarantee held by the callee, and a guarantee held by the callee is one
 * every future subscriber has to re-honour
 * ([0015](../../../doc/decisions-archive/0015-five-gates-and-two-extensions.md) puts
 * third-party code in this path on purpose). `discuss`, two lines below it,
 * already had the `.catch`.
 *
 * That future arrived with `#123`: a subscriber is another process now, started
 * from a `run:` line in somebody's recipe, and the only thing this file knows
 * about one is its name and whether its promise settled. The `.catch` is no
 * longer what stands between a bad notifier and the log's follower — the
 * process boundary is — and this is what holds until it answers.
 *
 * So the boundary holds three failures and not one: a throw before the promise
 * exists, a rejection after it, and a subscriber that never settles at all.
 * Each of them appends `PluginFailed`, because the other half of the defect was
 * that a failed subscriber left a console line and nothing else — and a
 * notifier that has silently stopped notifying is the one failure a notifier
 * must not have. `lingtai doctor` reads them back.
 */
import { type Envelope, WAIT_EVENTS } from '@lingtai/domain'
import {
  type EventStore,
  fromPromiseStore,
  fromPromiseWaker,
  type Log,
  processEvents,
  processWaker,
} from '@lingtai/event-store'
import type { FollowCell } from '@lingtai/event-store/subscribe'
import { follow } from '@lingtai/event-store/subscribe'
import { Cause, Context, Effect, Exit, Scope } from 'effect'

import { withDaemonStore } from './choose.ts'
import { makeFailureRecorder } from './failure-recorder.ts'
import { createInFlight } from './in-flight.ts'
import type { DaemonStore } from './store.ts'

/**
 * The events a discussion is answered on (#996): a question asked, and a
 * resume that lifts what held one back. One list, read by the loop's delivery
 * and by the handler's own guard, so the next unlock event is added once.
 */
export const DISCUSSION_EVENTS = ['DiscussionRequested', 'ProjectResumed', 'DayCeilingLifted'] as const

/**
 * The events a PR is served on (0130 §5): a person's Submit, and what ends a landing the freeze was waiting on
 * (`TicketLanded`, `TicketReleased`, `TicketClosed`), which serves that project's waiting PRs again. Delivered to `pr`, whose walk the loop tracks so a
 * drain waits for it — which `deliver` does not do, and arms a timer a walk of minutes would trip.
 */
export const PR_EVENTS = [
  'PrSubmitRequested',
  'PrRoundsGranted',
  'PrRetryRequested',
  'PrBackRequested',
  'PrSummaryEdited',
  'PrFixLanded',
  'PrMainConflicted',
  'PrMerged',
  'TicketLanded',
  'TicketReleased',
  'TicketClosed',
] as const

/**
 * The events triage is handed (#997): a new wait, and a resume that lifts what
 * held one back. One list, read by the loop's delivery and by the handler's own
 * guard, so the next unlock event is added once.
 */
export const TRIAGE_EVENTS = ['WaitStarted', 'SplitStarted', 'ProjectResumed', 'DayCeilingLifted'] as const

/**
 * The events that mean the conductor is free to look again.
 *
 * A list rather than "anything": a run appends steadily — touched files, guard
 * trips, gate verdicts — and waking on all of them would start a pass while the
 * previous one is mid-agent, dozens of times per run.
 */
export const COMPLETION_EVENTS = [
  'TicketLanded',
  'TicketReleased',
  ...WAIT_EVENTS,
  'IntegrationSucceeded',
  'IntegrationRefused',
  // Control, for the same reason: resuming has to start work without anybody
  // restarting the daemon, and asking for a specific ticket has to be answered
  // now rather than at the next completion.
  'ConductorResumed',
  // A project's own resume, for the same reason (0126): what it held back is served now.
  'ProjectResumed',
  // A person's lift of a runtime's usage limit, for the same reason (0126 §4).
  'AccountLimitLifted',
  // The day's ceiling lifted — by a person's raise or by the guard (a new day,
  // a raised or removed figure): what it held back is served now (0126 §4).
  // `DayCeilingReached` is not here: it stops work.
  'DayCeilingLifted',
  'RunRequested',
  'ContinueRequested',
  // And a shutdown, most of all. An idle daemon appends nothing, so without
  // this a `lingtai shutdown` would sit unread until the next sweep — five
  // minutes of a command that has already returned looking ignored (0030 §2).
  'ConductorShutdownRequested',
  // A webhook said GitHub changed. The sweep would find it eventually; this
  // is what makes "eventually" mean seconds when a webhook can reach us.
  'QueueChanged',
] as const

export type TurnReason = 'startup' | 'completion' | 'sweep'

/**
 * How often to look at GitHub without being told to.
 *
 * Five minutes rather than seconds: this is the fallback for a webhook that
 * did not arrive, not the way work is normally found. Every completion still
 * triggers a pass immediately, so the only thing this bounds is how long a
 * brand-new issue can sit unnoticed on a machine with no webhook.
 */
export const SWEEP_MS = 5 * 60_000

/**
 * How long a subscriber may take before the boundary calls it failed.
 *
 * Generous on purpose: `discuss` buys an agent, and an agent answering a
 * question takes minutes. The number is not a deadline anything is held to — a
 * subscriber is already off the pass path, so nothing is waiting for it. It is
 * the point at which *never returned* stops being indistinguishable from *still
 * working*, which is the only thing a hang can otherwise be mistaken for.
 */
export const SUBSCRIBER_TIMEOUT_MS = 10 * 60_000

/**
 * One thing that is told what happened and is never waited for.
 *
 * Structural rather than nominal on purpose: this package builds none of these
 * and knows nothing about how one is delivered. `@lingtai/actions` makes them
 * out of a recipe's `subscribers:` block, the CLI hands them over, and what
 * arrives here is a name and a promise — which is exactly as much as a boundary
 * needs in order to hold something it does not trust.
 */
export interface EventSubscriber {
  /** As the recipe named it. It is what `PluginFailed` records. */
  readonly name: string
  /**
   * The project whose recipe declared it, and what `PluginFailed.project` says
   * when it fails.
   *
   * Carried rather than read off the event, because the event cannot say: of
   * the four types Lingtai's own recipe declares, three are on a `pass-<uuid>`
   * stream or an `int-{project}-{base}` lane, and cutting either at its last
   * dash names a project that does not exist. The subscriber already knows.
   */
  readonly project?: string
  /**
   * An Effect, so a host's subscriber (`makeSubscriber`'s port) satisfies it structurally.
   * A failure or a defect is a failed delivery, and `deliver` below records it.
   */
  deliver(event: Envelope): Effect.Effect<void, unknown>
}

export interface WorkLoopOptions {
  /**
   * One pass: refresh the queue, take what is runnable, run it.
   *
   * Kept as a callback so this package needs no GitHub client and no runtime —
   * the daemon hosts the loop, and the CLI knows how to build the world it runs
   * against.
   */
  pass: (reason: TurnReason, started?: (pass: Promise<boolean | void>) => void) => Effect.Effect<void>
  /**
   * Whether the conductor is currently allowed to take work.
   *
   * A callback rather than a flag, because the answer lives in the log and can
   * change while a run is in flight — the point of a pause is that it lands
   * without a restart.
   */
  paused?: Effect.Effect<boolean | string | null>
  /**
   * Whether somebody has asked the conductor to stop, and why.
   *
   * Asked in the same place as `paused` and for the same reason (0030 §2): the
   * answer lives in the log, so a request made while a run is in flight lands
   * at the next opportunity without anybody restarting anything.
   *
   * A shutdown is a pause that does not end. The loop stops itself when it
   * reads one — `stopped` is set here rather than waited for from outside, so
   * the `if (stopped) break` at the top of the loop retires the pending `again`
   * on its own.
   */
  shutdown?: Effect.Effect<string | null>
  /**
   * Called once, when the loop has read a shutdown request and stopped taking
   * work. The host is what exits; the loop only stops looping.
   */
  onShutdown?: (why: string) => void
  /**
   * Everything declared under `subscribers:` in a project's recipe, already
   * built. Each is told about every appended event — it decides.
   *
   * A list rather than the single `notify` callback it replaced, and the plural
   * is the whole of `#123`: there was one implementation, chosen by name in the
   * daemon's startup, and no way to declare a second
   * ([0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §3). The
   * daemon now builds whatever the recipes declared and names none of them.
   *
   * **Each carries its own name**, because `PluginFailed` records it and
   * `lingtai doctor` reads it back: with one subscriber "notify" was enough to
   * identify it, and with two a failure that does not say which is a failure
   * nobody can act on.
   *
   * On the loop's existing subscription rather than one each: a subscriber with
   * its own connection would be another session-mode connection held open for
   * the life of the daemon, for events it is being handed anyway.
   *
   * A function when the set can change while the daemon runs — a project whose
   * recipe could not be read at startup is built on a later pass — and asked
   * again on every event, so a subscriber built after `start` is told too.
   *
   * Their failures are held by `deliver`, not by them. See the note on the
   * subscriber boundary at the top of this file.
   */
  subscribers?: readonly EventSubscriber[] | (() => readonly EventSubscriber[])
  /**
   * Somebody asked the discussion assistant a question. Answer it.
   *
   * **Off the pass path, deliberately.** A pass is minutes long and can be the
   * whole of an agent, its gates and a merge lane; a discussion is attended,
   * and queueing one behind a run would make the person who asked watch a
   * spinner for as long as the run takes. Nothing about it needs the pass's
   * single-flight either — it takes no claim, provisions nothing and appends
   * only to its own stream (0033 §1).
   *
   * It is on this subscription rather than a second one for the reason
   * `subscribers` are: the daemon already reads every append, and a second
   * session-mode connection for events it is being handed anyway is a
   * connection held open for nothing.
   *
   * Anything that escaped here would reach the subscription's handler and stop
   * the loop over a question — which is why nothing does: `deliver` holds it,
   * and holds it identically to a declared subscriber's.
   */
  discuss?: (event: Envelope) => Effect.Effect<void>
  /** A new wait or a resume (`TRIAGE_EVENTS`), handed to the daemon's triage queue off the pass path. */
  triage?: (event: Envelope) => Effect.Effect<void>
  /**
   * Serves a PR (`PR_EVENTS`). **Not through `deliver`**: the loop starts `serve` and returns, and holds the walk in
   * its in-flight set, so `stop()` waits for the step in flight (a walk stops at the next step boundary, #1542) as it waits for a pass, and a walk longer than
   * `SUBSCRIBER_TIMEOUT_MS` is never recorded as a failed plugin. `resume` serves every PR a request or a restart
   * left unfinished, once, at the end of `start()`.
   */
  pr?: {
    serve: (event: Envelope) => Effect.Effect<void>
    resume: () => Effect.Effect<void>
    /**
     * What a PR came to (#1317): run at the end of `start()` beside `resume`,
     * and on the sweep timer, **whether or not the conductor is paused** — it records a fact and takes no work, so
     * it never goes through `drain` and never asks `paused` or `shutdown`. Not waited for by `stop()`, which interrupts it; a tick
     * that finds the last one still running starts nothing.
     */
    sweep?: () => Effect.Effect<void>
  }
  /**
   * How often to sweep for work nothing announced. `0` disables it, which is
   * what a test wants and what a machine with a reachable webhook can afford.
   */
  sweepMs?: number
  /** Defaults to `COMPLETION_EVENTS`. */
  triggers?: readonly string[]
  /**
   * A Postgres connection for the head read, **refining the choice and never
   * replacing it** (#179): used where this machine wrote Postgres, ignored
   * where it wrote a file. Nothing in production passes one.
   *
   * It no longer reaches the subscription. The log hands out its own waker
   * and the log is the one this machine chose (#221), so a session-mode
   * connection named here would have been a second answer to a question the
   * store already settles.
   */
  url?: string
  /**
   * The log the daemon follows: what to read **and what says it moved**.
   *
   * One object because the pair is what #221 found broken — every subscriber
   * named `createPostgresWaker` itself, so a daemon on a machine with no
   * Postgres had no waker at all and died where #178's poll was sitting unused.
   * A log hands out its own, so choosing the store chooses the waking.
   *
   * Defaults to the process-wide log — whichever store this machine wrote
   * down, waking the way that store wakes: `LISTEN`/`NOTIFY` from Postgres, a
   * poll from a file (#179). Named `eventLog` because `log` here is the line
   * printer.
   */
  eventLog?: Log
  /**
   * Where the log's head is read from. Defaults to the store this machine wrote
   * down, at `url` where Postgres is what it wrote (#179).
   */
  daemonStore?: DaemonStore
  /**
   * How long a subscriber may take before the boundary calls it failed.
   *
   * Defaults to `SUBSCRIBER_TIMEOUT_MS`. A test sets it low; nothing else has a
   * reason to. It does not cancel anything — see `deliver`.
   */
  subscriberTimeoutMs?: number
  /**
   * Where `PluginFailed` is appended. Defaults to the process-wide store.
   *
   * An option only so a test can hand in the store it is already cleaning up
   * after. The daemon uses the default.
   */
  store?: EventStore
  log?: (line: string) => void
  /** Failures and the pause and shutdown sentences, which a person needs; absent, `log` (#766). */
  tell?: (line: string) => void
}

export interface WorkLoop {
  /** Runs the first pass and then follows the log. */
  start(): Promise<void>
  /**
   * Takes no more work, and waits for every pass in flight.
   *
   * **The drain**, and the whole of 0030 §1: a pass spans the agent, the
   * gates, the merge lane and the `end` point, so waiting for the pass is the
   * only wait that means "finished". `running` used to be a flag nothing read;
   * the promises it stands for are retained now, and this is what awaits them.
   * A look that starts passes without waiting for them hands each to `started`,
   * and the drain waits for those as well as for the look.
   */
  stop(): Promise<void>
  /** Passes run so far. */
  readonly passes: number
  /** True while a look is running or any pass it started is still in flight. What a drain is waiting for. */
  readonly busy: boolean
}

/** The loop as Effects (#1070); `createWorkLoop` lists two promise faces over it. */
export interface WorkLoopPort {
  /** Runs the first look and then follows the log. */
  start(): Effect.Effect<void>
  /** Takes no more work, and waits for every look and every pass in flight (0030, no timeout). */
  stop(): Effect.Effect<void>
  readonly passes: number
  readonly busy: boolean
  /** `stop()` has been called (#1542): a PR walk reads it between its steps. */
  readonly stopping: boolean
}

export function makeWorkLoop(options: WorkLoopOptions): WorkLoopPort {
  const log = options.log ?? (() => {})
  const tell = options.tell ?? log
  const triggers = new Set<string>(options.triggers ?? COMPLETION_EVENTS)

  /** What following the log and the sweep run in. A look or a pass is never in it. */
  let followScope: Scope.Closeable | null = null
  /** The services `start` ran with, which a look is started with: set before anything can kick. */
  let services: Context.Context<never> = Context.empty()
  let running = false
  let again = false
  let stopped = false
  let passes = 0
  /**
   * The look in flight, retained, so a pump that finds one running can hand it
   * back and a drain can wait for it (0030).
   */
  let lookInFlight: Promise<void> | null = null
  const passesInFlight = createInFlight()
  /**
   * A pass a look started without waiting for. Tracked for the drain, and when it
   * settles the slot it held is free, so the loop looks again. After `stop()` the
   * look lapses on `if (stopped) break`.
   */
  const started = (pass: Promise<boolean | void>): void => {
    passesInFlight.track(pass)
    void pass
      .then(
        (worked) => worked !== false,
        () => false,
      )
      .then((worked) => {
        if (worked && !stopped) void kick('completion')
      })
  }

  /**
   * A PR's walk, handed to the in-flight set for the drain. A failure is recorded as any subscriber's is, with no
   * timer: a walk that takes ten minutes is working, not failed.
   */
  function trackWalk(event: Envelope, walk: Effect.Effect<void>): void {
    const run = Effect.runPromiseWith(services)(walk)
    passesInFlight.track(run)
    void run.catch((err: unknown) => {
      const reason = String(err instanceof Error ? err.message : err)
      tell(`pr failed on ${event.type}: ${reason}`)
      void Effect.runPromiseWith(services)(recorder.record('pr', event, reason, undefined))
    })
  }

  let sweepingPrs = false
  let walkingPrs = false
  const sweepAbort = new AbortController()
  /** The walks a request or a restart left unfinished, tracked so `stop()` waits for the step in flight; one at a time. */
  function resumePrs(): void {
    const handlers = options.pr
    if (handlers === undefined || walkingPrs || stopped) return
    walkingPrs = true
    const run = Effect.runPromiseWith(services)(handlers.resume())
    passesInFlight.track(run)
    void run.then(
      () => void (walkingPrs = false),
      (err: unknown) => {
        walkingPrs = false
        tell(`pr resume failed: ${String(err instanceof Error ? err.message : err)}`)
      },
    )
  }
  /**
   * One read of what each open PR came to, and the walks still owed. The read is **not** tracked: `stop()` never waits
   * on it, since its requests (the host, a fetch) have no bound; it is interrupted instead. A tick that finds the last
   * one still running starts none.
   */
  function sweepPrs(withWalks: boolean): void {
    // The owed walks are tracked, so the drain waits for a push in flight; their reads are bounded by the handlers,
    // so a read that stalls cannot hold it. A tick resumes them too: a step that answered `again` is retried here.
    if (withWalks) resumePrs()
    const handlers = options.pr
    if (handlers?.sweep === undefined || sweepingPrs || stopped) return
    sweepingPrs = true
    const run = Effect.runPromiseWith(services)(handlers.sweep(), { signal: sweepAbort.signal })
    void run.then(
      () => void (sweepingPrs = false),
      (err: unknown) => {
        sweepingPrs = false
        if (!stopped) tell(`pr sweep failed: ${String(err instanceof Error ? err.message : err)}`)
      },
    )
  }

  // ------------------------------------------------ the subscriber boundary --

  const subscribers = (): readonly EventSubscriber[] =>
    typeof options.subscribers === 'function' ? options.subscribers() : (options.subscribers ?? [])
  const subscriberTimeoutMs = options.subscriberTimeoutMs ?? SUBSCRIBER_TIMEOUT_MS

  const recorder = makeFailureRecorder({ store: options.store, tell })

  /**
   * Hands one event to one subscriber, and holds everything it does back.
   *
   * Three failures, not one. A subscriber that throws before returning a
   * promise never gets as far as `.catch`, so the call is inside the `try`; one
   * that rejects afterwards is caught there; and one that never settles is
   * reported by the timer, because *never returned* and *still working* are
   * otherwise the same observation.
   *
   * **The timeout does not cancel anything**, and cannot: there is no way to
   * stop a promise. Nothing is waiting for the subscriber either — it is off
   * the pass path by construction — so what the timer buys is the record.
   * `settled` is why a subscriber that rejects an hour after timing out does
   * not append a second `PluginFailed` for the same event.
   */
  function deliver(name: string, event: Envelope, run: (e: Envelope) => Promise<void>, project?: string): void {
    let settled = false
    const failed = (reason: string): void => {
      if (settled) return
      settled = true
      tell(`${name} failed on ${event.type}: ${reason}`)
      void Effect.runPromiseWith(services)(recorder.record(name, event, reason, project))
    }

    const timer = setTimeout(
      () => failed(`did not return within ${Math.round(subscriberTimeoutMs / 1000)}s`),
      subscriberTimeoutMs,
    )
    // Never a reason for the process to stay alive. A daemon whose last
    // obligation is a timer waiting on a hung notifier cannot exit.
    timer.unref?.()

    try {
      void run(event).then(
        () => {
          settled = true
          clearTimeout(timer)
        },
        (err: unknown) => {
          clearTimeout(timer)
          failed(String(err instanceof Error ? err.message : err))
        },
      )
    } catch (err) {
      clearTimeout(timer)
      failed(String(err instanceof Error ? err.message : err))
    }
  }

  /**
   * Starts a look on a fiber of its own, synchronously. Not a child of whoever
   * called: a look is never interrupted, and closing the following scope must
   * not reach it (0030 §1).
   */
  function kick(reason: TurnReason): Promise<void> {
    if (running) {
      // A pass is in flight. Remember to go round again rather than starting a
      // second one into the same queue.
      again = true
      return lookInFlight ?? Promise.resolve()
    }
    running = true
    const look = Effect.runPromiseWith(services)(drain(reason)).finally(() => {
      running = false
      lookInFlight = null
    })
    lookInFlight = look
    passesInFlight.track(look)
    return look
  }

  const pump = (reason: TurnReason): Effect.Effect<void> => Effect.promise(() => kick(reason))

  function drain(reason: TurnReason): Effect.Effect<void> {
    return Effect.gen(function* () {
      do {
        again = false
        if (stopped) break
        // Asked before every pass, not cached: a pause issued mid-run has to
        // take effect at the next opportunity, and the next opportunity is
        // here.
        //
        // A shutdown is asked first, because it is the stronger answer: a
        // conductor that has been told to stop does not need to know whether
        // it was also paused.
        const why = options.shutdown ? yield* Effect.suspend(() => options.shutdown!) : undefined
        if (why) {
          // Set here, not by the caller. The pending `again` from events that
          // arrived during the pass lapses on the `if (stopped) break` above,
          // which is the whole reason that line was already worth having.
          stopped = true
          tell(`shutting down — ${why}`)
          options.onShutdown?.(why)
          break
        }
        const paused = options.paused ? yield* Effect.suspend(() => options.paused!) : undefined
        if (paused) {
          // Nothing is left pending by a pause any more: a run tells GitHub
          // as it goes, so a paused conductor has nothing owed (0022). What
          // used to sit here was a drain for the outbox's queue.
          tell(typeof paused === 'string' ? paused : 'paused — taking no work')
          break
        }
        passes += 1
        // A pass that throws must not take the loop with it: the next
        // completion event is exactly when you want it to try again.
        // `catchCause`, as the promise it replaces was a catch of everything: a defect in the
        // pass (a store failure is one, 0101 §6) is told, not the end of the loop. An interruption passes.
        yield* Effect.suspend(() => options.pass(reason, started)).pipe(
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause)
              : Effect.sync(() => tell(`turn failed: ${(Cause.squash(cause) as Error).message}`)),
          ),
        )
        reason = 'completion'
      } while (again)
    }).pipe(
      // Reaching here means the loop's own bookkeeping threw, not the pass —
      // the pass has its own catch. It must still not escape into a caller
      // that is only draining.
      // `catchCause`: the ports are Effects with no error channel, so a failed read arrives as a
      // defect (0101 §6), and the loop must tell it and take the next kick. An interruption passes.
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.sync(() => tell(`loop failed: ${(Cause.squash(cause) as Error).message}`)),
      ),
    )
  }

  const onEvent = (event: Envelope): void => {
    // Before the trigger check: the events worth interrupting somebody
    // for are mostly *not* the ones that wake the conductor. A task being
    // blocked is both; a run asking a question is only the first.
    //
    // Through `deliver`, every one of them, and never called directly.
    // That is the boundary this file's header is about: what a subscriber
    // does with an event is its own business, and what it does *to the
    // process following the log* is not its business at all.
    for (const s of subscribers()) {
      deliver(s.name, event, (e) => Effect.runPromiseWith(services)(Effect.suspend(() => s.deliver(e))), s.project)
    }
    // Before the trigger check too, and never through `pump`. See
    // `discuss` above: a question must not wait for a run.
    if ((DISCUSSION_EVENTS as readonly string[]).includes(event.type) && options.discuss) {
      const discuss = options.discuss
      deliver('discuss', event, (e) => Effect.runPromiseWith(services)(Effect.suspend(() => discuss(e))))
    }
    if ((TRIAGE_EVENTS as readonly string[]).includes(event.type) && options.triage) {
      const triage = options.triage
      deliver('triage', event, (e) => Effect.runPromiseWith(services)(Effect.suspend(() => triage(e))))
    }
    if ((PR_EVENTS as readonly string[]).includes(event.type) && options.pr) {
      const pr = options.pr
      trackWalk(
        event,
        Effect.suspend(() => pr.serve(event)),
      )
    }
    if (!triggers.has(event.type)) return
    void kick('completion')
  }

  return {
    get passes() {
      return passes
    },

    get busy() {
      return running || passesInFlight.size > 0
    },

    /** Whether `stop()` has been called: a PR walk reads it between its steps and returns (#1542). */
    get stopping() {
      return stopped
    },

    start: () =>
      Effect.gen(function* () {
        services = yield* Effect.context<never>()
        // From the head, not from zero. Replaying history would fire a pass for
        // every task that has ever landed.
        const from = yield* headSeq(options)
        // A stop that arrived while the head was read: a scope made now would
        // never be closed.
        if (stopped) return

        // The log, not `options.store`: that one is where failures are recorded,
        // and a test's store is not the log that wakes. The process-wide one is
        // the store this machine chose and the waker that goes with it.
        const events = options.eventLog ? Effect.succeed(fromPromiseStore(options.eventLog.store)) : processEvents
        const waker = options.eventLog
          ? fromPromiseWaker(options.eventLog.waker('lingtai-daemon'))
          : processWaker('lingtai-daemon')
        const cell: FollowCell = { lastSeq: from, stopped: false, caughtUp: { resolve() {}, reject() {} } }
        const scope = Scope.makeUnsafe()
        followScope = scope
        yield* Effect.forkIn(
          follow(
            {
              fromSeq: from,
              events: yield* events,
              waker,
              onEvent: (event) => Effect.sync(() => onEvent(event)),
              onError: (error, phase) => tell(`subscription ${phase}: ${String(error)}`),
            },
            cell,
          ),
          scope,
        )

        // The cold start. Nothing is in flight, so nothing will tell us to begin.
        yield* pump('startup')

        // A request made while the daemon was down is waiting in the stream rather than lost, and a walk a restart
        // cut off is resumed at its first unrecorded step. Tracked, so the drain that follows waits for it.
        if (options.pr) {
          sweepPrs(true)
        }

        // A stop during the startup look: no sweep, and no timer to outlive it.
        if (stopped) return
        const every = options.sweepMs ?? SWEEP_MS
        if (every > 0) {
          yield* Effect.forkIn(
            Effect.forever(
              Effect.sleep(every).pipe(
                Effect.andThen(
                  Effect.sync(() => {
                    void kick('sweep')
                    sweepPrs(true)
                  }),
                ),
              ),
            ),
            scope,
          )
        }
      }),

    stop: () =>
      Effect.gen(function* () {
        stopped = true
        sweepAbort.abort()
        // The subscription is closed first so nothing new arrives to set
        // `again` while this waits — though it would lapse on
        // `if (stopped) break` if it did.
        if (followScope) yield* Scope.close(followScope, Exit.void)
        followScope = null
        // And then the drain. There is no timeout here on purpose (0030 §6). A
        // pass may take as long as `runtime.limits.run.wall`, and a wait that gave
        // up after some minutes would recreate the orphan this exists to
        // prevent, silently, at the moment it matters most.
        yield* passesInFlight.settled()
      }),
  }
}

/**
 * The log's current end, so the subscription starts there rather than replaying.
 *
 * Through the store since #220: the query was a `pg.Client` built here, which
 * is one of the four places the choice of implementation could not reach
 * (0055 §1).
 */
function headSeq(options: WorkLoopOptions): Effect.Effect<bigint> {
  return withDaemonStore(options.daemonStore, options.url === undefined ? {} : { url: options.url }, (store) =>
    store.head(),
  )
}
