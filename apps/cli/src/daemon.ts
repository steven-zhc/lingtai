/**
 * The daemon's side of the CLI: `start`, `service`, `restart` and the operator's
 * controls (#622). No side effects at import — `lingtai.ts` runs `main` when it is
 * loaded, and `cli.ts` must reach these without running a second one.
 */
import { existsSync } from 'node:fs'

import { createSlots, describeFilters, makePrHandlers, type PrWalking, projectFiltersEffect } from '@lingtai/conductor'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { ratesSettled } from '@lingtai/conductor/rate-snapshot'
import {
  clientsForProjectsEffect,
  createStatusTableEffect,
  describeInFlight,
  inFlightEffect,
  inFlightReadEffect,
  makeWorkLoop,
  readCodeVersionEffect,
  readStatus,
  readStatusEffect,
  recordStartEffect,
  reconcileEffect,
  requestShutdownEffect,
  requestShutdownUnlessStandingEffect,
  controlWatermarkEffect,
  startAfterEffect,
  readControlEffect,
  HEARTBEAT_MS,
  startBeacon,
  startDaemonEffect,
  lockedEffect,
  makeGuard,
  notTakingWork,
  type Beacon,
  type CodeVersion,
  type ControlState,
  type DaemonPort,
  type ShutdownRequest,
  type WorkLoopPort,
} from '@lingtai/daemon'
import type { ProjectState } from '@lingtai/domain'
import { BOARD_PORT, boardOrigin } from '@lingtai/env'
import { paint } from '@lingtai/env/colour'
import { createFileLocker } from '@lingtai/env/lock'
import { eventStore } from '@lingtai/event-store'
import type { SnapshotWriter } from '@lingtai/event-store/snapshot-writer'
import { loadProjectsEffect } from '@lingtai/project'
import { parseDuration } from '@lingtai/recipe'
import type { Triage } from '@lingtai/recipe'
import { Cause, type Context, Effect } from 'effect'

import { boardAtEffect, boardEntry, boardLock, boardPortOrWhy, builtBoardDir } from './board.ts'
import { conductorTurn } from './conduct.ts'
import { ceilingPort } from './day-ceiling.ts'
import { answerOutstandingQueued, onDiscussionRequested } from './discuss.ts'
import { daemonLiveness } from './doctor.ts'
import { lift, recovering } from './exit.ts'
import { configPath } from './init.ts'
import { trackLiveSpend } from './live-spend.ts'
import { symbol } from './output.ts'
import { livePrPorts } from './pr-ports.ts'
import { pauseProjects, resumeProjects } from './project-pause.ts'
import { PROJECTIONS } from './projection.ts'
import { startRates } from './rates.ts'
import type { RestartArgs } from './restart.ts'
import { openDaemon, prepareRestart, queueForTheLock, startRecorder, restartSupervised } from './restart.ts'
import { releaseSandbox } from './sandbox.ts'
import { keeper, serviceCommand, type ServiceOptions } from './service.ts'
import { catchUpRegisteredSplits, interruptSplits } from './split-run.ts'
import type { Steps } from './steps.ts'
import { createSubjectResolver, createSubscriberSet } from './subscribers.ts'
import { flushTracing, startTracing } from './tracing.ts'
import {
  catchUpChangedTriage,
  catchUpRegisteredContinuations,
  catchUpRegisteredTriage,
  daemonSplitPorts,
  daemonTriagePorts,
  memoDaemonStartedAt,
  onWaitStarted,
} from './triage.ts'
import { renderVerdict } from './verdict.ts'
import { versionFacts } from './version.ts'
import { wallLimit, wallLimitNow } from './wall-limit.ts'

/** What `lingtai service` reads off the log, shared with the restart that starts through it. */
export function serviceOptions(): ServiceOptions {
  return {
    // The board's job, beside the daemon's (#187). `answering` is the board's
    // own word for being up, which a job the supervisor has loaded is not.
    board: boardOptions(),
    // A read that throws, so a beacon that could not be read says so.
    // Doctor reduces that into "no daemon has run", and here it would be the
    // one wrong answer this command exists to avoid. It is the only read:
    // a second one could fail where this succeeded.
    liveness: () => daemonLiveness(() => readStatusEffect()).pipe(Effect.map((live) => live.detail)),
    shutdown: () => readControlEffect().pipe(Effect.map((control) => control.shutdown)),
    // `lingtai shutdown`'s own append and a wait on the lock (#174): the
    // supervisor is told only once this command holds the conductor lock.
    drain: {
      ask: (by, reason) => requestShutdownUnlessStandingEffect(by, reason),
      // Not caught here: a read that failed is not "nothing is in flight", and
      // `service shutdown` says it could not be read.
      holding: () => inFlightEffect().pipe(Effect.map((items) => describeInFlight(items))),
      queue: () => queueForTheLock(),
    },
    // A supervisor's exit code says the job was asked for, not that a daemon
    // won the lock and took work — so a start is confirmed by the record the
    // daemon appends before its first pass (#167).
    started: {
      watermark: () => controlWatermarkEffect(),
      after: (version) => startAfterEffect(version),
    },
  }
}

/**
 * The board's leg of `ServiceOptions` (#187), and **the port is read here
 * rather than left to be read by every field**.
 *
 * `boardPort()` throws on a `board.port` that is not a port number, and this
 * object is built for every `lingtai service` verb and for `lingtai restart`.
 * Read where the fields were written — `boardUrl()` in the literal — a typo in
 * a UI setting took the conductor down with it: `service shutdown "moving the
 * database"` threw before `serviceCommand` was entered, so nothing was drained
 * and nothing unloaded, and the only thing said was about the board's port. So
 * the failure becomes the board's own `missing`, which no verb refuses over,
 * and the drain runs.
 */
export function boardOptions(): ServiceOptions['board'] {
  const asked = boardPortOrWhy()
  if ('why' in asked) {
    const why = asked.why
    return {
      // No port was read, so there is no address of this machine's. The
      // default's is where a board would answer once the file reads, and
      // `missing` says in the same breath that nothing is on it.
      url: `http://127.0.0.1:${BOARD_PORT}`,
      answering: () => Effect.succeed(null),
      missing: () => ({
        why,
        remedy: [`the board's port is set in ${configPath(process.env)}, and nothing else here reads it`],
      }),
      // Never reached: every verb asks `missing` first and starts no board.
      heldBy: () => Effect.fail(new Error(why)),
    }
  }
  const { port, reach } = asked
  return {
    url: boardOrigin(reach, port),
    answering: () => boardAtEffect(port, reach),
    missing: boardMissing,
    // The key `lingtai board start` takes, read without taking it — so a board
    // in a terminal is not a job the supervisor respawns every thirty seconds.
    heldBy: () => lift(() => createFileLocker().holder(boardLock(port))),
  }
}

/**
 * Why `lingtai board start` would serve nothing here, or null.
 *
 * The same question `board start` itself asks, asked before a job is written
 * to run it (#187): the supervisor's job runs this file from the source, and
 * from the source the board is whatever `pnpm build` left in `dist/`. Where
 * there is none, `lingtai service` writes no board job rather than one launchd
 * respawns every thirty seconds.
 */
export function boardMissing(): { why: string; remedy: readonly string[] } | null {
  const entry = boardEntry(builtBoardDir())
  return existsSync(entry)
    ? null
    : {
        why: `no built board at ${entry}`,
        remedy: [
          'pnpm build writes the board, and pnpm lingtai service install then adds the job',
          'from a checkout, pnpm --filter @lingtai/board dev serves the same port in a terminal',
        ],
      }
}

/** What the start line says: a binary names its release, a checkout its commit and where to learn how far behind it is. */
export function startLine(
  code: { sha: string | null; dirty: boolean },
  build: Pick<ReturnType<typeof versionFacts>, 'lingtai' | 'form'>,
): string {
  if (build.form === 'binary') return `running lingtai ${build.lingtai}`
  return (
    `running ${code.sha ? code.sha.slice(0, 7) : 'an unrecorded commit'}` +
    `${code.dirty ? ' (worktree dirty)' : ''} — lingtai doctor says how far behind that is`
  )
}

/**
 * The daemon's control reads of the default log, built once: the writer it holds
 * is passed here and nowhere else, and the store is always the default one, so a
 * read of a store passed in can never be handed this writer (0124 §5).
 */
export function daemonControlRead(
  writer: Pick<SnapshotWriter, 'offer'> | null,
  read: typeof readControlEffect = readControlEffect,
): () => Effect.Effect<ControlState, unknown> {
  return () => read(undefined, writer ? { writer } : {})
}

/** What `daemonStopping` needs of the process around it; all of it is replaceable in a test. */
export interface StoppingPorts {
  /** The beacon's two words; neither rejects. */
  beacon: Pick<Beacon, 'say' | 'stop'>
  daemon: DaemonPort
  /** The loop, once there is one: `drain` waits for it, with no timeout (0030 §6). */
  loop: () => { stop(): Effect.Effect<void> } | null
  inFlight: () => Effect.Effect<string[], unknown>
  /**
   * The PR walks the loop is serving, each with the step it is at (#1542). Only the daemon can see them: a PR is not a
   * task card, so `inFlight` never holds one. Absent, none is named.
   */
  prWalks?: () => Effect.Effect<readonly PrWalking[], unknown>
  /** The wait sentence's limits, built from the project filters the daemon read at start (`wallLimit`). */
  limits?: string
  /** Stops the `--no-conduct` listener, if any. */
  clearListening: () => void
  /** The services every fiber started from a callback carries (`Effect.context()`). */
  services: Context.Context<never>
  /** `process.exit`, because a pass in flight holds the event loop open. */
  exit?: (code: number) => void
  /** The clock, in ms; `Date.now` by default, so a test moves it (#1437). */
  now?: () => number
}

/** Names each PR a drain waits for: `PR 1 of comic-r3 at sync`. */
export function describeWalks(walks: readonly PrWalking[]): string[] {
  return walks.map((w) =>
    w.unread
      ? `PR ${w.n} of ${w.project} (its step could not be read)`
      : `PR ${w.n} of ${w.project}${w.step === null ? '' : ` at ${w.step}`}`,
  )
}

/**
 * What stopping now leaves behind, for what is held (#1542). An attempt's agent is left running and the next conductor
 * kills it; a PR step is cut off and done again from its start, and an agent it had started is left running with nothing
 * to stop it (a PR run holds no claim, so reconcile never kills it). Empty when nothing is held.
 */
export function whatStoppingLeaves(attempts: boolean, walks: boolean): string {
  const agent = 'its agent is left running, and the next conductor kills it'
  const step =
    'the PR step in flight is cut off and done again from its start, and if it had started an agent, that agent is left running and nothing stops it'
  if (attempts && walks) return `${agent}; ${step}`
  if (attempts) return agent
  if (walks) return step
  return ''
}

/** A signal this soon after the first is the same press (#1437). */
const SAME_PRESS_MS = 500

/**
 * Stopping: the first Ctrl+C drains, the second (or a `--timeout`, or `--force`) stops now.
 *
 * **Every drain and every stop is a root fiber** (`Effect.runForkWith(services)`), never a child of
 * whoever asked: `onShutdown` is called from inside the loop's own look, and a drain waits for
 * `loop.stop()`, which waits for that look. A child of it would wait on its parent or be interrupted
 * with it. **Nothing interrupts a drain**, and there is no timeout around its wait (0030 §6).
 *
 * The flags are plain `let`s read and set synchronously, at the call and not when the fiber runs.
 */
export function daemonStopping(ports: StoppingPorts) {
  const exit = ports.exit ?? ((code: number) => process.exit(code))
  const now = ports.now ?? Date.now
  const fork = Effect.runForkWith(ports.services)
  /** The request the loop read, when the log is what began this; and a start that could not record itself. */
  const state: { asked: ShutdownRequest | null; failedStart: string | null } = { asked: null, failedStart: null }
  let draining = false
  let stopping = false
  /** What the first press found held, read once so the second press and the timeout say it without a read. Null: not read yet. */
  let held: { attempts: boolean; walks: boolean } | null = null
  const leaves = (): string => {
    const h = held ?? { attempts: true, walks: true }
    return whatStoppingLeaves(h.attempts, h.walks)
  }

  /**
   * Stop now, without waiting.
   *
   * The second Ctrl+C and the `--timeout` that trips both come here, and both
   * knowingly leave the agent running: it is detached, so it survives this
   * process, and the next conductor's reconcile kills it before releasing its
   * claim (0030 §5). Ending with `process.exit` because the pass in flight is
   * holding the event loop open — returning would be a daemon that says it has
   * stopped and has not.
   */
  const stopNow = (why: string, code = 0): void => {
    if (stopping) return
    stopping = true
    console.log(paint.held(why))
    fork(
      Effect.gen(function* () {
        // The last word, and the timer off with it — `stop` does both, in that
        // order, so nothing lands after it.
        yield* ports.beacon.stop('stopping')
        // The projections are stopped and the lock is released by this; what it
        // does not do, and must not, is wait for the pass.
        yield* interruptSplits
        yield* ports.daemon.stop()
        yield* ports.daemon.stopped()
        yield* ratesSettled
        exit(code)
      }),
    )
  }

  /**
   * Finish the pass in flight, then stop — and say so before waiting.
   *
   * The first Ctrl+C prints what is draining and what a second one costs. Both
   * sentences are honest only because the agent is in its own process group
   * (§3): before that, the signal that began the shutdown killed the agent in
   * the same instant, and there was nothing left to finish.
   */
  const drain = (why: string, timeoutMs: number | null): Effect.Effect<void> => {
    if (draining) return Effect.void
    draining = true
    return Effect.gen(function* () {
      // `null` is a read that failed: an attempt may be in flight and which one is unknown, never *nothing*.
      const attempts: string[] | null = yield* ports
        .inFlight()
        .pipe(recovering(() => Effect.succeed(null as string[] | null)))
      // Likewise for the walks: a failed read is `null`, and an empty list is only what a read that succeeded found.
      const walks: readonly PrWalking[] | null =
        ports.prWalks === undefined
          ? []
          : yield* ports.prWalks().pipe(recovering(() => Effect.succeed(null as readonly PrWalking[] | null)))
      held = {
        attempts: attempts === null || attempts.length > 0,
        walks: walks === null || walks.length > 0,
      }
      const named = attempts ?? []
      const names = [
        ...(named.length === 0 ? [] : [describeInFlight(named).replace(/^finishing /, '')]),
        ...(walks === null ? [] : describeWalks(walks)),
      ]
      const unread = [
        ...(attempts === null ? ['an attempt is in flight; which one could not be read'] : []),
        ...(walks === null ? ['a PR walk is in flight; which one could not be read'] : []),
      ]
      const doing =
        unread.length > 0
          ? `${names.length === 0 ? '' : `finishing ${names.join(', ')}; `}${unread.join('; ')}`
          : names.length === 0
            ? describeInFlight([])
            : `finishing ${names.join(', ')}`
      // The held colour, which is the board's own answer for this exact fact:
      // `draining.tsx` wears `chip held` with the comment "Held rather than
      // warned: nothing is broken, and a red chip would send…". A shutdown is a
      // person's word, and a person's word is never the green one nor the red.
      console.log(paint.held(`draining — ${doing}, then stopping (${why}).`))
      console.log(paint.muted(`press ctrl-c again to stop now${leaves() === '' ? '' : ` — ${leaves()}`}.`))
      console.log(
        paint.muted(
          timeoutMs === null
            ? // **A pass is no longer one agent**, and this sentence has now been
              // wrong twice for the same reason. It first said one
              // `runtime.limits.run.wall`, which the fix loop made an understatement.
              // It was then rewritten as *each with its own <wall>, so several
              // times that* — a multiple, to avoid naming a number this line cannot
              // know. `#141` then made `WALL_LIMIT` a whole sentence rather than a
              // phrase, and the two collided into "each with its own the recipe's
              // runtime.limits — by default, up to 3 agent runs".
              //
              // It says the product now, because `attemptCeiling` computes one and
              // there is no longer anything to approximate: the multiple *is* the
              // number, and asking the reader to multiply was only ever the cost of
              // not having it.
              `an attempt is the agents, the steps and the merge lane. What one may spend is ${ports.limits ?? wallLimit([])}. It is waiting, not hung.`
            : `giving up after ${Math.round(timeoutMs / 1000)}s if it has not finished${leaves() === '' ? '' : `, which leaves things as the second ctrl-c would: ${leaves()}`}.`,
        ),
      )
      yield* ports.beacon.say('draining')

      let timer: ReturnType<typeof setTimeout> | undefined
      if (timeoutMs !== null) {
        timer = setTimeout(
          () => stopNow(`--timeout reached — stopping now${leaves() === '' ? '' : ` — ${leaves()}`}.`),
          timeoutMs,
        )
        timer.unref?.()
      }

      ports.clearListening()
      // The drain itself. No timeout around this one on purpose (§6).
      const loop = ports.loop()
      if (loop) yield* loop.stop()
      // A split writer is not a pass: interrupted here, so nothing is created after the store closes.
      yield* interruptSplits
      clearTimeout(timer)
      if (stopping) return
      stopping = true
      yield* ports.beacon.stop('stopping')
      yield* ports.daemon.stop()
    })
  }

  // The first signal drains and says so; the second stops now. `kill <pid>` is
  // the same two presses, because it used to be the worse of the two: it
  // reached the daemon alone, orphaned the agent, and took with it the code
  // that would have appended the outcome (#87).
  //
  // A signal within 500 ms of the first is the same press, and is not counted
  // (#1437): under `pnpm lingtai daemon` a group signal, which is what Ctrl+C
  // sends, reaches node directly and again through pnpm's forwarded copy, so
  // one press arrived twice and skipped the drain. The window starts at the
  // first signal and an ignored one does not extend it.
  let signals = 0
  let firstAt = 0
  const onSignal = (signal: string): void => {
    if (signals > 0 && now() - firstAt < SAME_PRESS_MS) return
    signals += 1
    if (signals === 1) {
      firstAt = now()
      fork(drain(signal === 'SIGINT' ? 'ctrl-c' : signal, null))
      return
    }
    stopNow(`stopping now${leaves() === '' ? '' : ` — ${leaves()}`}.`)
  }

  return {
    drain,
    stopNow,
    onSignal,
    /** A drain forked as a root fiber, for the callers inside a look. */
    drainInBackground: (why: string, timeoutMs: number | null): void => void fork(drain(why, timeoutMs)),
    state,
    get draining() {
      return draining
    },
    get stopping() {
      return stopping
    },
  }
}

/**
 * `lingtai daemon` — the process that holds the long-lived work.
 *
 * The follower used to live in this file, which meant nothing held it unless
 * somebody kept a terminal open. It is in `@lingtai/daemon` now, behind one
 * lock, so this is the command and not the mechanism.
 *
 * Losing the lock exits 0. Running this while the service's copy is up is a
 * reasonable thing to do, and answering it with an error would teach people to
 * ignore errors. `lingtai restart` is the one caller that wanted a daemon and
 * is entitled to be told it did not get one — it passes `restart`, and losing
 * the lock exits **non-zero**, because it is not known to be a success: the
 * holder may be a `lingtai run` that exits when its one pass ends, or a launchd
 * copy that read the drain before it was withdrawn and is draining back out.
 * Either leaves no daemon, so the line says what is known and where to look.
 *
 * **The one place a daemon is started**, and that is deliberate: the beacon, the
 * reconcile, the `ConductorStarted` append and the drain handlers are one
 * sequence, and a second way in would be a second place for them to drift apart.
 *
 * An Effect run on the CLI's main fiber, which nothing interrupts: the signal
 * handlers below are `process.on` callbacks outside any fiber, and each starts
 * its drain as a fiber of its own (`daemonStopping`).
 */
export function daemonCommand(
  flags: Record<string, string> = {},
  /** Who asked for this start, why, and the code their checks examined — when it is a restart. */
  restart: { by: string; reason: string; examined: CodeVersion } | null = null,
  /** Said once the lock is won and the checks passed, before the daemon's own lines (#622). */
  announce: (() => void) | null = null,
  /**
   * Whether the conductor's own trace reaches the terminal (#766). `lingtai daemon`
   * and `restart` keep it — it is what `lingtai service` logs — and only a plain
   * `lingtai start` goes quiet. Errors and what a person must act on are not trace.
   */
  verbose = true,
  /** The snapshot writer held for this daemon's lifetime; only the default log's control reads are given it. */
  writer: Pick<SnapshotWriter, 'offer'> | null = null,
): Effect.Effect<number> {
  return Effect.scoped(
    Effect.gen(function* () {
      // When this process began following the log, taken before the lock, the load and the reconciliation (#1016).
      const startedAt = new Date()
      const controlRead = daemonControlRead(writer)
      const trace = verbose ? (line: string) => console.log(line) : () => {}
      yield* startTracing()
      // The lock, the status table, the code this process loaded, and — for a
      // restart — the refusals only a started daemon can be asked. One function for
      // all of it, so the terminal restart's side of `RESTART_GUARDS` is the code
      // `integration/restart.test.ts` runs and not a copy of it (#167).
      const opened = yield* openDaemon(restart, {
        start: () =>
          startDaemonEffect({
            projections: PROJECTIONS,
            log: trace,
            tell: (line) => console.log(line),
            onRunner: trackLiveSpend,
          }),
        code: () =>
          Effect.gen(function* () {
            // The beacon. One timer in the whole system, and it decides nothing — it
            // says "still here", which is the difference between a board that is behind
            // and a board that is broken. Two work items merged for real while their
            // cards sat still and nothing reported it; this is what makes that a glance.
            yield* createStatusTableEffect()
            // Read once, here, and carried on every beat afterwards. Node caches a module
            // at import, so this process runs whatever `HEAD` pointed at now for as long
            // as it lives — a merge into `main` reaches the CLI, the gates and the board
            // and does not reach this. #88 landed thirty-nine minutes after a daemon
            // started and never executed once; nothing in the beacon could have said so.
            return yield* readCodeVersionEffect()
          }),
        control: () => readControlEffect(),
        log: (line) => console.log(line),
      })
      if (!opened.ok) return opened.code
      announce?.()
      const { started, code } = opened
      // The services every callback below starts its fiber with: taken once, now the lock is won.
      const services = yield* Effect.context<never>()
      // **Beating from here**, and not from after the reconcile below — which is
      // what `#144` was. The two lines that follow this one read a recipe per
      // project over the network, and the reconcile after them writes GitHub
      // labels; a startup with two divergences to fix crossed fifteen seconds, and
      // for the second half of it `lingtai doctor` said `not running` about a
      // daemon whose lock it printed on the next line. `startBeacon` keeps one
      // timer for the whole life of the process, so there is no stretch of it
      // during which nothing says "still here".
      const beacon = yield* startBeacon('starting', {
        code,
        stoppedProjections: () => started.daemon.stoppedProjections,
      })
      // This process's own start, dated by the store's clock and not this host's:
      // `TriageStarted` is dated by the store, and a database ahead of this host
      // would read an attempt a previous conductor cut off as `Running` (#576). The
      // row's first beat is `fresh` and the lock is held, so the row it leaves is
      // this process's; where it cannot be read, or is another pid's because the
      // beat failed, triage asks again rather than use this host's clock (#583).
      yield* beacon.say('starting')
      const daemonStartedAt = memoDaemonStartedAt(readStatus)
      console.log(startLine(code, versionFacts()))

      // And in the log, where the beacon cannot help: a beacon is one mutable row
      // that the next start overwrites, so it says a daemon is up and never said
      // that one *started*, from what code, or at whose hand. A restart at 23:06 on
      // 2026-09-09 is unattributable for exactly that reason (0042).
      //
      // **A start that cannot record itself takes no work** (0126): it says why and
      // exits non-zero, and a supervisor or a person starts it again. The record is
      // also what ends a drain from before this daemon, so a daemon that did not
      // make it would leave that drain standing for every other reader.
      //
      // **A person only where a person's hand is on it**, and whose hand is
      // `attributeStart`'s to decide: `lingtai restart` here, a terminal, or
      // nobody's — launchd's and systemd's starts included (0048).
      //
      // **Not made here, but first.** `recordStart` reads, decides and appends at
      // that read's head, so it is the first thing the loop's shutdown check or the
      // `--no-conduct` listener does with the control stream (`startRecorder`): a
      // request that landed while this daemon was starting is obeyed, never ended.
      const noteStart = startRecorder({
        restart,
        tty: Boolean(process.stdin.isTTY),
        user: process.env['USER'] ?? 'operator',
        record: (a) => Effect.runPromiseWith(services)(recordStartEffect(a.by, a.reason, code, started.since)),
        log: (line) => console.log(line),
      })
      const noted = Effect.promise(() => noteStart())

      // Before anything is taken. A worktree left by a killed daemon is holding a
      // branch checked out, which stops git updating that ref on the next attempt —
      // so the tidy-up has to happen before the next attempt, not after it fails.
      // All four checks, GitHub included (`#69`). The clients are built here and
      // injected rather than reached for inside `reconcile`, so a reconcile in a
      // test — or on a machine with no App — still does the other three.
      const registered = yield* loadProjectsEffect().pipe(recovering(() => Effect.succeed([] as ProjectState[])))

      // What this daemon will and will not take, per project, **before it takes
      // anything**. The same lines `lingtai status` prints, from the same function,
      // so the two cannot disagree about whether a queue is empty or unreadable.
      //
      // #76 is why this is at startup rather than only in a pass. A recipe on
      // `main` naming a label the core did not know stopped parsing, every issue in
      // the project left the queue, and the only place that said so was a `lingtai
      // status` nobody ran — `conduct.ts` put it in `outcome.refused` and the loop
      // logged one `pass failed:` line, but only once a pass had run, and one line
      // into scrollback. A daemon that cannot read a recipe now says so in the
      // block you are already reading while it starts.
      if (registered.length === 0) console.log('no project registered — run lingtai add <owner>/<repo>')
      const filters = yield* projectFiltersEffect(registered)
      for (const line of describeFilters(filters)) console.log(line)

      const { clients, unresolved } = yield* clientsForProjectsEffect(registered)
      // **Report, don't repair** (#389). A project whose client will not build —
      // a recipe that will not resolve, or (`#355`) a no-owner project's own
      // `ownerlessRefusal`, whose recipe resolves fine — is dropped from
      // `clients` rather than falling back to the raw client — see
      // `clientsForProjects`' own doc comment — and the consequence is said here,
      // once per project per daemon start, because `reconcile(` has one caller
      // and nothing on the work loop reaches this line again until the next
      // start. `doctor` reads the same filter live, which is the per-sweep half
      // of this report. `u.problem` already names the specific cause, so the
      // line around it says only that reconcile is skipped — never "its recipe
      // will not resolve", which is false for the ownerless case.
      for (const u of unresolved) {
        console.log(
          paint.fail(
            `reconcile skipped ${u.project}: ${u.problem}. ` +
              'Labels, closes and leftover arms are not converged while this stands.',
          ),
        )
      }
      const found = yield* reconcileEffect({
        log: (line) => console.log(line),
        // Told what world it is repairing: which projections should be current,
        // which projects' claims are ours, and how to reach GitHub. Each check
        // no-ops without its own input rather than guessing at a global scan.
        projections: PROJECTIONS.map((p) => p.name),
        projects: registered,
        github: { projects: registered, clients },
        writer: writer ?? undefined,
      }).pipe(
        // Reported, never fatal. Refusing to start because a directory could not be
        // removed would turn a mess into an outage. A store failure here is a
        // defect; an interruption is not a failure to report.
        recovering((err) =>
          Effect.sync(() => {
            console.error(`reconcile failed: ${err.message}`)
            return []
          }),
        ),
      )
      if (found.length > 0) console.log(paint.pass(`reconciled ${found.length} divergence(s)`))
      // The slow half is done. The timer has been running throughout it; this is
      // the word changing, not the beating starting.
      // Asked on this line, and not waited for: a later `draining` must queue behind it.
      yield* Effect.forkDetach(beacon.say('up'), { startImmediately: true })

      /**
       * How a daemon that takes no work hears a shutdown. Unset while it takes work,
       * because then the loop reads the control stream itself.
       *
       * The loop is what reads the control stream, so a `--no-conduct` daemon was
       * deaf to `lingtai shutdown` entirely — the request landed, nothing read it,
       * and the process stayed up. That was invisible while stopping was the whole
       * of the command; `lingtai restart` waits for the drain it asked for, and a
       * drain nothing will ever perform is a wait that never ends (0042).
       *
       * On the beacon's period, and deciding nothing about work — only when to stop.
       */
      let listening: ReturnType<typeof setInterval> | undefined

      // Taking work is the default now that there is a way to stop it (#45).
      // `--no-conduct` is for a daemon you want keeping the board current while
      // you work on something else.
      let loop: WorkLoopPort | null = null
      let prWalks: (() => Effect.Effect<readonly PrWalking[]>) | undefined

      // ------------------------------------------------------------ stopping ----
      //
      // Two ways in and one behaviour, from
      // [0030](../../../doc/decisions-archive/0030-shutting-down-safely.md): `lingtai
      // shutdown` reaches the loop through the log, a signal reaches this handler,
      // and both drain. **Draining is waiting for the pass**, which spans the
      // agent, the gates, the merge lane and the `end` point — not for the agent's
      // exit, which is only the first of those.
      const stopping = daemonStopping({
        beacon,
        daemon: started.daemon,
        loop: () => loop,
        inFlight: () =>
          inFlightReadEffect().pipe(
            Effect.flatMap((items) =>
              items === null ? Effect.fail(new Error('task_view unread')) : Effect.succeed(items),
            ),
          ),
        prWalks: () => (prWalks ? prWalks() : Effect.succeed([])),
        limits: wallLimit(filters),
        clearListening: () => clearInterval(listening),
        services,
      })
      const { state, stopNow, drain } = stopping

      // **Where the control stream was when this daemon started** (`#159`).
      // A shutdown is not scoped by it (0126): a request is ended by the next
      // `ConductorStarted`, and the watermark survives only as the line `recordStart`
      // decides by — at or below it, the request was asked of an earlier process and
      // the record ends it; above it, it is this daemon's to obey. **The one pause
      // left is the setup's, and it holds across starts** (`#405`): a restart loads
      // the same setup that could not provide the tier, so every read of it is the
      // whole stream's. `lingtai resume` is what lifts it.
      //
      // **Read by `startDaemon`, before the lock** (#174). It used to be read here,
      // after the lock and the projections, and a `service shutdown` appended in
      // that gap was below the watermark of the only daemon holding the lock — so
      // nothing ever obeyed it, and the command waiting for the lock waited for ever.
      const triageHashes = new Map<string, string>()
      // One `locked`, asked by every gate that starts an agent (0126 §5); it caches nothing.
      const guard = makeGuard({ store: eventStore, ceiling: ceilingPort(undefined, { startedAt }) })
      const locked = lockedEffect(guard)
      const scanTriage = (project: string, triage: Triage | null): Effect.Effect<void> =>
        catchUpChangedTriage(
          project,
          triage,
          triageHashes,
          daemonTriagePorts(daemonStartedAt, (line) => console.log(line), writer ?? undefined, locked),
        ).pipe(
          // Said and never fatal; an interruption passes.
          recovering((err) => Effect.sync(() => console.error(`triage catch-up ${project}: ${err.message}`))),
        )

      if (!('no-conduct' in flags)) {
        // Who is told what happened, straight off the recipes and named nowhere
        // here (`#123`). This block used to construct `macNotifier()` by name,
        // which is what 0037 §3 exists to remove: Lingtai's own desktop
        // notification is now a `run:` line in a `subscribers:` block, started by
        // exactly the code that will start somebody else's.
        //
        // Fire and forget, as it always was: a notification retried later, about a
        // decision already made, trains you to ignore the next one.
        //
        // A project whose recipe could not be read here is said to be unread, not
        // quiet, and asked again before each pass until it is.
        const declared = yield* createSubscriberSet({
          filters,
          reread: (projects) =>
            projectFiltersEffect(registered.filter((p) => projects.includes(p.project ?? '(unnamed)'))),
          subject: createSubjectResolver(undefined, { writer: writer ?? undefined }),
          // The daemon's own directory. There is no worktree for an event — it is
          // not about a diff — and a subscriber that wants one has to make it.
          cwd: process.cwd(),
          log: trace,
          tell: (line) => console.log(line),
        })
        // A recipe that could not be read is why nothing is told: not trace.
        const unreadNow = new Set(declared.problems())
        for (const line of declared.describe()) (unreadNow.has(line) ? console.log : trace)(line)

        // One hook for the loop and the pass, so the two cannot drift (#210). A
        // stopped task_view comes first and in memory: a person's Resume must not
        // lift it, and it appends nothing (#841).
        // The stop is read again after the asynchronous reads: a task_view that
        // stops while they are in flight must still stop this claim. An Effect, so
        // every ask reads afresh and never a value taken once at wiring time.
        const claiming: Effect.Effect<string | null> = Effect.suspend(() => {
          const before = notTakingWork(started.daemon.stoppedProjections)
          if (before !== null) return Effect.succeed(before)
          return pausedSentence({ control: () => controlRead() }).pipe(
            Effect.map((paused) => notTakingWork(started.daemon.stoppedProjections) ?? paused),
          )
        })

        // Held here and not inline, so the drain can read which PRs the loop is walking (#1542).
        const prHandlers = makePrHandlers({
          ...livePrPorts(eventStore, (line) => console.log(line), locked),
          // The loop's own flag, read when asked: `loop` is assigned after these are built.
          stopping: () => loop?.stopping ?? false,
        })
        prWalks = prHandlers.walking

        // The passes in flight, held across looks (0122 §1): a look that starts
        // several returns, and the next look must still know they are running.
        const slots = createSlots()
        loop = makeWorkLoop({
          log: trace,
          tell: (line) => console.log(line),
          subscribers: () => declared.subscribers(),
          // The third kind of agent, hosted here because the daemon is where money
          // is spent (0033 §3). Off the pass path: a question must not queue behind
          // a run, and it takes no claim and provisions nothing that would need to.
          discuss: (event) => onDiscussionRequested(event, (line) => console.log(line), lockedEffect(guard)),
          // A person's Submit is served here, and its walk is held by the loop so a restart's drain waits for it.
          pr: prHandlers,
          // A failure is a defect here, which `deliver` reports as it reports a rejection.
          triage: (event) =>
            onWaitStarted(
              event,
              daemonTriagePorts(daemonStartedAt, (line) => console.log(line), writer ?? undefined, locked),
            ).pipe(Effect.orDie),
          // Asked from the log every pass. A pause issued while a run is in flight
          // has to land at the next opportunity without anybody restarting this.
          paused: claiming,
          // And a shutdown in the same breath, from the same reduce (0030 §2). The
          // command appends and returns; this is where it lands. A read that fails
          // is a defect, which the loop tells as `loop failed:` and carries on.
          shutdown: Effect.gen(function* () {
            // The start is recorded first, off its own read, and decides whether this
            // daemon takes work at all (`startRecorder`): a request asked of it is
            // obeyed, one from before it is ended by the record, and a start that
            // cannot record itself takes nothing.
            const start = yield* noted
            if ('failed' in start) {
              state.failedStart = start.failed
              return `the start could not be recorded: ${start.failed}`
            }
            if (!start.take) {
              state.asked = start.standing
              return `asked by ${state.asked.by} — ${state.asked.reason}`
            }
            // Later reads are the whole stream's: this daemon's own record has ended
            // everything from before it. Reaching a request here means somebody
            // asked *this* daemon to stop, and they know they did.
            const control = yield* controlRead().pipe(Effect.orDie)
            state.asked = control.shutdown
            return state.asked ? `asked by ${state.asked.by} — ${state.asked.reason}` : null
          }),
          // The loop has stopped taking work. What it cannot do is exit the
          // process, so the host does — after the drain `stop()` performs. This is
          // called from inside the look, so the drain is a root fiber of its own.
          // `--force` takes the other exit. `stopNow` is not new: it is where
          // `--timeout` already went when it tripped, so forcing asks for a state
          // the system already knows how to be in rather than inventing one.
          onShutdown: (why) =>
            state.failedStart !== null
              ? // Nothing is in flight on the first check, so stopping now costs nothing.
                stopNow(why, 1)
              : state.asked?.force === true
                ? stopNow(
                    `${why} — forced, so the attempt is not finished. The agent is left running for the next conductor to kill.`,
                  )
                : stopping.drainInBackground(why, state.asked?.timeoutMs ?? null),

          pass: (reason, startedPass) =>
            Effect.gen(function* () {
              yield* declared.retry()
              const recipes = new Map<string, Triage | null>()
              const outcome = yield* conductorTurn({
                merge: !('no-merge' in flags),
                controlWriter: writer ?? undefined,
                // The commit read at startup, so a refusal on the log says which
                // process refused (#148).
                codeSha: code.sha,
                // Asked again inside the pass, before each project and ticket, with
                // the same scope as the loop's own (#159): a run that stands the
                // conductor down must stop the next claim in this pass, not the next
                // pass (#210).
                paused: claiming,
                // One project's pause (0126): asked of the guard, which is the only
                // reader of `prj-` — a gate never reads it itself.
                locked: lockedEffect(guard),
                log: trace,
                tell: (line) => console.log(line),
                many: registered.length > 1,
                ...(startedPass ? { slots: { set: slots, started: startedPass } } : {}),
                onRecipe: (project, recipe) => recipes.set(project, recipe.triage ?? null),
              })
              for (const [project, triage] of recipes) yield* scanTriage(project, triage)
              // A continuation a failed request left unasked-for is asked again here, only for the projects this
              // turn looked at; the `control.continuing` row is the guard beside a live one (#1282).
              // Asked again after the turn: a pause, a shutdown request or a SIGINT/SIGTERM drain while it ran must stop this append too.
              const stoppedAfterTurn = yield* claiming
              const shutdownAfterTurn = (yield* controlRead().pipe(Effect.orDie)).shutdown
              // A signal drains without a control-stream shutdown, so the daemon's own flags are asked too.
              if (stoppedAfterTurn === null && !shutdownAfterTurn && !stopping.draining && !stopping.stopping) {
                yield* catchUpRegisteredContinuations(
                  [...recipes.keys()].map((project) => ({ project })),
                  daemonTriagePorts(daemonStartedAt, (line) => console.log(line), writer ?? undefined, locked),
                  (line) => console.error(line),
                )
                yield* catchUpRegisteredSplits(
                  [...recipes.keys()].map((project) => ({ project })),
                  daemonSplitPorts(daemonStartedAt, (line) => console.log(line), locked),
                  (line) => console.error(line),
                )
              }
              // The run told GitHub as it went (0022), so there is nothing left
              // here to send and nothing to report about sending it.
              // A routine pass, in the accent — structure, not a verdict. What the
              // pass *decided* is coloured line by line above this; this one only
              // says the loop went round.
              const attemptLine = (refused: boolean): string =>
                paint.accent(
                  `turn (${reason}): ${outcome.projects} project(s), ${outcome.ran} run(s)` +
                    (refused && outcome.refused.length > 0 ? `, ${outcome.refused.length} refused` : ''),
                )
              if (verbose) console.log(attemptLine(true))
              // A refusal is not trace: a quiet start must still say why nothing was taken.
              else if (outcome.refused.length > 0) {
                console.log(
                  `${outcome.refused.length} project(s) refused this turn — lingtai start --verbose, or lingtai status`,
                )
              }
            }),
        })
        // The whole stream's, like the loop's: the one pause left is the setup's,
        // and it holds across starts, so a daemon that has just started announces
        // it and obeys it. `lingtai status` answers *what is standing* from the
        // same state.
        const control = yield* controlRead().pipe(Effect.orDie)
        // Held, for the same reason `paused.tsx` wears `chip held`: nothing is
        // broken and a person stopped it.
        if (control.paused) console.log(paint.held(`paused by ${control.by} — ${control.reason}`))
        // **The start is decided before anything that can spend money is switched
        // on** (0126). `loop.start()` opens the subscription that delivers
        // discussions and waits, so a start that is still recording would already be
        // taking work. Nothing is in flight until this resolves, so stopping on a
        // failed or declined record costs nothing and orphans nothing.
        const start = yield* noted
        if ('failed' in start) {
          stopNow(`the start could not be recorded: ${start.failed}`, 1)
        } else if (!start.take) {
          state.asked = start.standing
          // On the main fiber, which is not inside a look: the drain may be waited for here.
          yield* drain(`asked by ${state.asked.by} — ${state.asked.reason}`, state.asked.timeoutMs)
        } else {
          yield* loop.start()
          yield* startRates()
          // A daemon outlives a UTC day: look again hourly; `ratesDue` makes that one fetch a day.
          yield* Effect.forkScoped(Effect.forever(Effect.sleep('1 hour').pipe(Effect.andThen(startRates()))))
          // The subscription is live; a wait made during this scan is delivered by its live handler.
          const projects = yield* loadProjectsEffect()
          yield* catchUpRegisteredTriage(
            projects,
            (project) => Effect.map(currentRecipeEffect(project), (resolved) => resolved.recipe.triage ?? null),
            scanTriage,
            (line) => console.error(line),
          )
          // A resolution triage made whose continuation was never asked for (#1258); also run after every pass (#1282).
          yield* catchUpRegisteredContinuations(
            projects,
            daemonTriagePorts(daemonStartedAt, (line) => console.log(line), writer ?? undefined, locked),
            (line) => console.error(line),
          )
          // A split triage decided whose writer died with the last daemon, or failed partway (#1262).
          yield* catchUpRegisteredSplits(
            projects,
            daemonSplitPorts(daemonStartedAt, (line) => console.log(line), locked),
            (line) => console.error(line),
          )
          // A question asked while nothing was listening is waiting in the stream,
          // exactly as a pause is (0013). After `start`, so the subscription is
          // already up and a question that arrives during this one is not missed.
          const waiting = yield* answerOutstandingQueued({
            log: (line) => console.log(line),
            locked: lockedEffect(guard),
          })
          if (waiting.answered > 0) console.log(`answered ${waiting.answered} discussion(s) that were waiting`)
          if (waiting.heldBack > 0) {
            console.log(`${waiting.heldBack} held back by a lock — answered when the project is resumed`)
          }
        }
      } else {
        // Discussions go with the conductor, and that is what this flag says: they
        // spend money and 0033 §3 puts everything that spends money in the process
        // that takes work. A daemon told to take none answers none either.
        console.log(paint.muted('projections only — no work will be taken and no question answered'))

        // It still stops when it is told to. Nothing is in flight here — there is
        // no pass to finish — so this drain is over as soon as it begins, which is
        // the honest shape of "finish what you are holding" for a daemon holding
        // nothing.
        const hearShutdown: Effect.Effect<void> = Effect.gen(function* () {
          // The recovery is for the ticks only: it never stands in for the start's
          // decision, and a failed read is not taken as *nothing stands*.
          const control = yield* controlRead().pipe(recovering(() => Effect.succeed(null)))
          const standing = control?.shutdown ?? null
          if (standing) yield* drain(`asked by ${standing.by} — ${standing.reason}`, standing.timeoutMs)
        })
        // The start first, before the first tick: a drain asked of this daemon goes
        // straight back out, one from before it is ended by the record, and a start
        // that cannot record itself takes nothing.
        const start = yield* noted
        if ('failed' in start) {
          stopNow(`the start could not be recorded: ${start.failed}`, 1)
        } else if (!start.take) {
          yield* drain(`asked by ${start.standing.by} — ${start.standing.reason}`, start.standing.timeoutMs)
        }
        // Not once a drain or a stop has begun: it has already cleared the timers, and
        // an interval installed after it would hold the process open for ever.
        if (!stopping.draining && !stopping.stopping) {
          listening = setInterval(() => void Effect.runForkWith(services)(hearShutdown), HEARTBEAT_MS)
        }
      }

      process.on('SIGINT', () => stopping.onSignal('SIGINT'))
      process.on('SIGTERM', () => stopping.onSignal('SIGTERM'))

      yield* started.daemon.stopped()
      // After a drain and not on `stopNow`, which promised to stop now (#791).
      yield* flushTracing
      yield* releaseSandbox
      yield* ratesSettled
      console.log('stopped')
      return 0
    }),
  )
}

/**
 * `lingtai pause` / `lingtai resume` / `lingtai shutdown` / `lingtai now` — the
 * operator's controls.
 *
 * They append and return. The daemon is listening, so a pause takes effect at
 * its next opportunity; if it is down, the command is waiting when it comes
 * back rather than being a race somebody has to handle.
 *
 * `shutdown` is the same shape for the same reasons, and for one more that is
 * not an implementation detail: a signal cannot carry it
 * ([0030](../../../doc/decisions-archive/0030-shutting-down-safely.md)). Ctrl+C goes to
 * the whole foreground group, so before §3 detached the agent, the signal that
 * began the shutdown killed the run it claimed to be waiting for.
 *
 * **Holds no projector**, like every command but the lock holder (0100 §13):
 * the daemon it addresses is the only writer, and an emergency control must not
 * queue behind a reducer.
 */
export const controlCommand = (
  verb: 'pause' | 'resume' | 'shutdown',
  input: { reason?: string; timeout?: string; force?: boolean; project?: string },
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const by = `human:${process.env['USER'] ?? 'operator'}`

    // A pause and a resume lock and unlock projects (#992, 0126 §7). Neither
    // appends `ConductorPaused`; bare `resume` still lifts one that stands.
    if (verb === 'pause' || verb === 'resume') {
      const effect = verb === 'pause' ? pauseProjects(input.project, by) : resumeProjects(input.project, by)
      // A store failure is a defect, so `catchCause`; an interruption is not a failure to print.
      return yield* effect.pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause as Cause.Cause<never>)
            : Effect.sync(() => {
                const err = Cause.squash(cause)
                console.error(err instanceof Error ? err.message : String(err))
                return 1
              }),
        ),
      )
    }

    if (verb === 'shutdown') {
      // A reason is welcome and not required, unlike a pause's: a pause has to be
      // lifted by somebody who can tell whether the thing it was waiting for has
      // happened, and a shutdown is over when the process is.
      const reason = (input.reason ?? '').trim() || 'no reason given'

      let timeoutMs: number | null = null
      if (input.timeout !== undefined) {
        const text = input.timeout
        try {
          timeoutMs = parseDuration(text)
        } catch {
          console.error(`--timeout takes a duration like 30m or 90s, not "${text}"`)
          return 2
        }
        if (timeoutMs <= 0) {
          console.error('--timeout takes a positive duration')
          return 2
        }
      }

      // Safe is the default and `--force` is the loud one (`#159`). A command
      // whose ordinary form throws away a pass in flight is one people learn to
      // fear; this way the dangerous thing has to be asked for by name.
      const force = input.force === true
      if (force && input.timeout !== undefined) {
        console.error('--timeout is about waiting for the attempt, and --force does not wait. Use one.')
        return 2
      }

      yield* requestShutdownEffect(by, reason, timeoutMs, undefined, force)
      const asked = paint.held(`shutdown asked by ${by} — ${reason}`)

      // The verdict is only that the request was appended: the daemon finishes the
      // pass on its own (0030), so nothing here says it stopped.
      let detail: string
      if (force) {
        // What `--timeout` has always done when it tripped, and what a second
        // Ctrl+C does. The orphan is the point, and it already has an owner.
        detail = `${asked}\n--force: it stops without finishing the attempt. The agent is left running, and the next conductor kills it and releases the claim.`
      } else {
        // Said up front, because the alternative is a command that has returned
        // and a daemon that looks hung (0030 §6). What is being waited for is the
        // *pass* — the agent, then the gates, then the merge lane.
        const held = yield* inFlightEffect()
        const limits = yield* wallLimitNow()
        detail = `${asked}\n${
          timeoutMs === null
            ? // No "lingtai resume lifts it" any more (`#159`). It was true when the
              // request outlived the daemon it was aimed at; the next `lingtai start`
              // now needs nothing lifted, so saying otherwise would send a person to
              // a command that has nothing to do.
              `the daemon finishes the attempt in flight first — ${describeInFlight(held)} — which can take as long as ${limits}.`
            : `the daemon finishes the attempt in flight — ${describeInFlight(held)} — or gives up after ${Math.round(timeoutMs / 1000)}s and exits with the agent still running, for the next conductor to kill.`
        }`
      }
      for (const line of renderVerdict('shutdown asked', { outcome: 'accepted', detail })) console.log(line)
      return 0
    }

    // `controlCommand` has no other verb: `now` is `@effect/cli`'s since #621.
    return verb satisfies never
  })

/**
 * `lingtai restart`, after the line is parsed and the flags are known to be valid
 * (#622). The decisions are the ones `main` made before: a supervisor that could
 * not be read refuses, one that keeps the daemon takes the drain and the start,
 * and otherwise `prepareRestart` refuses, drains and waits and the start is
 * `lingtai start`'s own.
 */
export const restartCommand = (
  args: RestartArgs,
  steps: Steps,
  writer: Pick<SnapshotWriter, 'offer'> | null = null,
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    let started = false
    const code = yield* restartSteps(
      args,
      steps,
      (sha) => {
        started = true
        steps.end()
        console.log(`${symbol.pass()} restarted${sha === null ? '' : ` ${paint.muted(sha)}`}`)
      },
      writer,
    ).pipe(
      // A refusal or drain returns with a spinner still live, and a throw or an interruption must not leave it animating.
      Effect.ensuring(
        Effect.sync(() => {
          if (!started) steps.end()
        }),
      ),
    )
    // One closing line either way. After the start there is no second verdict: the daemon's own
    // lines follow, and a failure of the running daemon is not a restart that did not happen.
    if (!started && code !== 0) console.log(`${symbol.fail()} not restarted`)
    return code
  })

const restartSteps = (
  args: RestartArgs,
  steps: Steps,
  restarted: (sha: string | null) => void,
  writer: Pick<SnapshotWriter, 'offer'> | null,
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    // Asked before anything stops, like every other refusal. Under launchd or
    // systemd the start is the supervisor's: a daemon started here would be a
    // conductor in a terminal beside the one it keeps (0042 §8).
    const kept = keeper()
    if ('unread' in kept) {
      console.log(paint.fail(`not restarting: ${kept.unread}. Nothing was asked to stop and nothing was stopped.`))
      return 1
    }
    if (kept.kept && (args.noConduct || args.noMerge)) {
      console.error(
        `${kept.path} decides how the supervisor starts the daemon, so --no-conduct and --no-merge cannot reach it — ` +
          'pnpm lingtai service shutdown, then lingtai restart with them, runs one in this terminal instead',
      )
      return 2
    }
    // Where a supervisor keeps the daemon, the drain and the start are
    // `lingtai service`'s and every refusal is still the restart's — the same
    // functions as below, and `RESTART_GUARDS` is the table of both (#167).
    if (kept.kept) {
      const options = serviceOptions()
      const code = yield* restartSupervised(args, {
        steps,
        service: (argv, asked) =>
          serviceCommand(argv, {
            ...options,
            // The phases are `restartSupervised`'s own labels; the wait inside the drain still
            // reaches the spinner through `progress`, and `end` clears it.
            steps: { begin() {}, progress: (line) => steps.progress(line), end: () => steps.end() },
            drain: {
              ...options.drain,
              ask: (by: string, reason: string) =>
                requestShutdownUnlessStandingEffect(by, reason, asked.timeoutMs, undefined, asked.force),
            },
          }),
      })
      if (code === 0) restarted(null)
      return code
    }
    // Two halves of one command, and the seam is the only place a daemon is
    // started. `prepareRestart` refuses, drains and waits; everything after
    // this line is `lingtai start`.
    const prepared = yield* prepareRestart(args, console.log, undefined, steps)
    if (!prepared.ok) return prepared.code
    const flags: Record<string, string> = {
      ...(args.noConduct ? { 'no-conduct': '' } : {}),
      ...(args.noMerge ? { 'no-merge': '' } : {}),
    }
    steps.begin('starting')
    return yield* daemonCommand(
      flags,
      prepared,
      () => restarted(prepared.examined.sha?.slice(0, 7) ?? null),
      true,
      writer,
    )
  })

/**
 * What the daemon's `paused` callback answers: the control stream's pause, a
 * sentence either way. The day's ceiling is not asked here any more — it is a
 * lock, asked through the guard per project (#1004). The pause it reads is the
 * setup's, the only one the control reducer still makes (#1013).
 */
export function pausedSentence(ports: {
  control: () => Effect.Effect<{ paused: boolean; by?: string | null; reason?: string | null }, unknown>
}): Effect.Effect<string | null> {
  return ports.control().pipe(
    Effect.map((c) => (c.paused ? `paused by ${c.by} — ${c.reason}` : null)),
    // Not "not paused": a pause that could not be read is not consent. A store failure is a defect
    // (0101 §6), so this is `recovering`; an interruption is not a pause that could not be read.
    recovering((err) => Effect.succeed(`could not read whether the conductor is paused: ${err.message}`)),
  )
}
