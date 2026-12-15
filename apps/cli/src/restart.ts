/**
 * `lingtai restart [why]` — the drain, the wait, and the start, as one command.
 *
 * [0030](../../../doc/decisions-archive/0030-shutting-down-safely.md) made stopping
 * safe: `lingtai shutdown` appends, returns, and the daemon finishes the pass in
 * flight before it exits. **Starting again was still something you typed from
 * memory, at a moment nothing told you had arrived** — and the start is where a
 * process's code identity is decided, for the whole of its life, with nothing
 * checking it ([0042](../../../doc/decisions-archive/0042-the-restart-is-a-command.md)).
 *
 * On 2026-09-09 a daemon was restarted at 23:06 from `582a0f8`, a commit that
 * had not been pushed. A `git pull --rebase` twenty minutes later rewrote it to
 * `2926f2d`, so `lingtai doctor` reported the running commit as *5 commit(s)
 * behind origin/main* while that commit was not reachable from `origin/main` at
 * all. Nobody can say who restarted it either, because stopping is an event and
 * starting was only a beacon.
 *
 * ## The order is the design
 *
 *   1. **the checks, before anything stops.** A refusal after the drain is a
 *      system that is down and a person reading about why it may not come back
 *      up. Everything that can refuse runs while the old daemon still conducts.
 *   2. **the drain**, which is `lingtai shutdown`'s own append — not a second
 *      mechanism. The wait says what it is waiting for and Ctrl+C leaves the
 *      request standing.
 *   3. **the checks again**, on the commit and the worktree, because a drain can
 *      take an hour and those are what the start freezes. They must also still
 *      be what the first check read, because that is the code this process
 *      imported: a pull during the drain moves the disk and not the process. The
 *      daemon compares what it actually read against what was examined here, so
 *      the commit on `ConductorStarted` is one a refusal looked at and the one
 *      that is running.
 *   4. **no withdrawal.** A drain lasts until the next start (0126), so this
 *      command's own request is ended by the start it makes and nothing is
 *      lifted here. (The supervised path still lifts a request it adopts, until
 *      `service shutdown` adopts one itself.)
 *   5. **the start**, which is `lingtai daemon` in this process — or, where
 *      `lingtai service` keeps the daemon, `service start`, confirmed by the
 *      `ConductorStarted` it records and compared with the commit that was
 *      checked (0048). What makes it *never two* is the conductor lock (#93)
 *      and not any sequencing here: if anything got there first, this starts
 *      nothing and exits non-zero, since what won may leave no daemon (0042 §6).
 *
 * ## Two paths, one table
 *
 * Where a supervisor keeps the daemon the drain and the start are `lingtai
 * service`'s, and everything that refuses is still this file's — the same
 * functions, called from both. `RESTART_GUARDS` lists every refusal with the
 * place each path makes it, and a test fails on a row with one side (#167).
 *
 * ## One flag per refusal
 *
 * A dirty worktree can be overridden with `--dirty`, and a failed doctor with
 * `--despite-doctor`. **Nothing overrides a commit that is not on the remote**,
 * or one that could not be checked: that is the defect this command exists to
 * close, and a single `--anyway` covering it and an unrelated doctor failure
 * together is how the flag that disables it becomes a habit.
 *
 * ## What it does not do
 *
 * It does not fetch, and it does not restart anything by itself. `origin/main`
 * means the ref as your last fetch left it — the rule `lingtai doctor` and the
 * currency check already keep — and a daemon noticing its own code has gone
 * stale is a decision 0042 deliberately leaves open.
 */
import {
  STALE_AFTER_MS,
  codeIdentityEffect,
  conductorLockHolder,
  controlWatermarkEffect,
  describeInFlight,
  identityRefusals,
  inFlight,
  inFlightReadEffect,
  queueForDaemonLock,
  readControlEffect,
  readStatusEffect,
  requestShutdownUnlessStandingEffect,
  requestsBetween,
  startAfterEffect,
  type Asking,
  type CodeVersion,
  type ControlState,
  type DaemonStartPort,
  type Identity,
  type LockPlace,
  type RecordedStart,
  type ShutdownRequest,
} from '@lingtai/daemon'
import { paint } from '@lingtai/env/colour'
import { parseDuration } from '@lingtai/recipe'
import { Cause, Effect } from 'effect'

import { doctorReportEffect } from './doctor.ts'
import { lift } from './exit.ts'
import { heading, symbol, things, under, type Thing } from './output.ts'
import { SHUTDOWN_BOARD_ONLY, START_BOARD_ONLY, type LockQueue } from './service.ts'
import { noSteps, type Steps } from './steps.ts'
import { holdsAnAttempt, wallLimitNow } from './wall-limit.ts'

/** How often the lock is asked about while a drain is in flight. */
const POLL_MS = 2_000

/** How often the wait repeats itself, so that it never reads as hung. */
const SAY_EVERY_MS = 30_000

/**
 * After a `--timeout` trips, how long the old process is given to let go.
 *
 * The timeout is the daemon's, not this command's: when it trips the daemon
 * stops taking work and exits, which releases the lock. This is only the margin
 * for that exit, so that a `--timeout` cannot turn into an unbounded wait on a
 * process that is ignoring it.
 */
const RELEASE_GRACE_MS = 30_000

// ---------------------------------------------------------------- the line --

/** What the command line asked for, parsed against the flags this command has. */
export interface RestartArgs {
  reason: string
  timeoutMs: number | null
  /** Start from a worktree with uncommitted changes. Waives that and nothing else. */
  dirty: boolean
  /** Start in spite of failed `lingtai doctor` checks. Waives that and nothing else. */
  despiteDoctor: boolean
  noConduct: boolean
  noMerge: boolean
  /**
   * Stop without letting the pass in flight finish (`#159`).
   *
   * Safe is the default here as it is for `shutdown`: a restart that threw away
   * a run every time would be a command nobody reaches for while anything is
   * happening, which is exactly when a restart is wanted.
   */
  force: boolean
}

const BOOLEAN_FLAGS = ['dirty', 'despite-doctor', 'no-conduct', 'no-merge', 'force'] as const
const VALUE_FLAGS = ['timeout', 'reason'] as const

/**
 * The line, read against the flags this command actually has.
 *
 * Not a generic `--flag value` reader, whose rule is that a flag followed by a
 * word takes the word as its value: `lingtai restart --dirty picking up #88`
 * would record `dirty: "picking"` and a reason of `up #88`, or with the word
 * alone no reason at all — and the reason is what `ConductorStarted` carries. A
 * boolean here never consumes anything, and a flag this command does not have
 * is refused rather than silently kept.
 */
export function parseRestartArgs(
  argv: readonly string[],
): { ok: true; args: RestartArgs } | { ok: false; message: string } {
  const words: string[] = []
  const seen = new Set<string>()
  const values: Record<string, string> = {}

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (!a.startsWith('--')) {
      words.push(a)
      continue
    }
    const name = a.slice(2)
    if ((BOOLEAN_FLAGS as readonly string[]).includes(name)) {
      seen.add(name)
    } else if ((VALUE_FLAGS as readonly string[]).includes(name)) {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) return { ok: false, message: `--${name} takes a value` }
      values[name] = next
      i++
    } else if (name === 'anyway') {
      return {
        ok: false,
        message:
          '--anyway is gone: it waived everything at once. --dirty overrides a dirty worktree, ' +
          '--despite-doctor a failed doctor, and nothing overrides a commit that is not on the remote',
      }
    } else {
      return { ok: false, message: `lingtai restart has no --${name}` }
    }
  }

  let timeoutMs: number | null = null
  if (values['timeout'] !== undefined) {
    const text = values['timeout']
    try {
      timeoutMs = parseDuration(text)
    } catch {
      return { ok: false, message: `--timeout takes a duration like 30m or 90s, not "${text}"` }
    }
    if (timeoutMs <= 0) return { ok: false, message: '--timeout takes a positive duration' }
  }

  return {
    ok: true,
    args: {
      reason: (values['reason'] ?? words.join(' ')).trim() || 'no reason given',
      timeoutMs,
      dirty: seen.has('dirty'),
      despiteDoctor: seen.has('despite-doctor'),
      noConduct: seen.has('no-conduct'),
      noMerge: seen.has('no-merge'),
      force: seen.has('force'),
    },
  }
}

// --------------------------------------------------------------- the rules --

/** Everything the command had to go and find out before it could decide. */
export interface Before {
  /** Who is running this command — `human:$USER`, as `lingtai shutdown` records it. */
  by: string
  /** The commit a daemon started here would freeze. */
  identity: Identity
  /** How many `lingtai doctor` checks failed. A note is not a failure. */
  doctorFailed: number
  /** Who is conducting, from `pg_locks`, or null when nobody is. */
  conducting: string | null
  /** A beacon fresh enough to mean a daemon is up to receive a drain. */
  daemonUp: boolean
  /** A drain that already stands, whoever asked for it. */
  shutdown: ShutdownRequest | null
  /**
   * The commit and worktree this process imported its code from — the first
   * read, before anything else — or null when `identity` *is* that read.
   *
   * A process holds the code it imported, whatever the disk says later. After a
   * drain `identity` is the disk now, and a start that recorded it while
   * running `loaded` would name code that is not running.
   */
  loaded: Pick<CodeVersion, 'sha' | 'dirty'> | null
  /**
   * A `ConductorStarted` recorded since the drain was asked, or null — and
   * always null before the drain, when there is no since to ask about.
   *
   * After the wait this is a daemon somebody else started while the lock was
   * free, and a start here would be a second one. It also changes what a drain
   * somebody else asked for means: it may be aimed at that daemon, and `lingtai
   * start ends it (#167).
   *
   * `{ unread }` when the stream could not be asked. That is not null: a start
   * that could not be read is refused as one that might have happened, and the
   * `resume` advice is withheld for it as for a start that did.
   */
  startedSince: RecordedStart | null | { unread: string }
}

/** One reason not to start, and the one flag that overrides it — or null, for none. */
export interface Refusal {
  /** A short noun phrase for what was refused, drawn after `✗`. */
  name: string
  line: string
  waiver: '--dirty' | '--despite-doctor' | null
}

/**
 * What to do about it.
 *
 * Pure, and separated from the doing for the reason `reduceControl` is: the
 * rules are the part worth asserting, and asserting them must not need a
 * daemon, a database or a drain.
 */
export type Plan =
  | { go: 'refuse'; because: Refusal[] }
  | {
      go: 'drain' | 'wait' | 'start'
      /** Refusals a flag waved through. Said anyway — that is the whole of the flag. */
      overridden: string[]
      /**
       * A drain this same person already asked for, taken over rather than
       * refused. What makes the recovery the interrupt message prints true:
       * Ctrl+C leaves the request standing, and the next `lingtai restart` by
       * the same hand takes it over.
       */
      adopted: ShutdownRequest | null
    }

export interface Waivers {
  dirty: boolean
  despiteDoctor: boolean
}

/**
 * The rules, in one function — and one function for **both** paths (#167).
 *
 * Each refusal names the one flag that overrides it, and most have none: a
 * commit that is not on the remote, a commit that could not be checked, a drain
 * **somebody else** asked for — that is another person's decision about this
 * system, and the command that lifts it is theirs to have meant — and a daemon
 * somebody else started while this waited.
 */
export function planRestart(before: Before, waivers: Waivers): Plan {
  const refusals: Refusal[] = identityRefusals(before.identity).map((r) => ({
    name: r.what === 'dirty' ? 'worktree dirty' : r.what === 'unpushed' ? 'commit not pushed' : 'commit unestablished',
    line: r.line,
    waiver: r.what === 'dirty' ? '--dirty' : null,
  }))

  // No flag: `--dirty` waiving this would put a commit on `ConductorStarted`
  // that the process is not running, which is the defect and not a risk of it.
  const loaded = before.loaded
  if (loaded !== null && (loaded.sha !== before.identity.sha || loaded.dirty !== before.identity.dirty)) {
    refusals.unshift({
      name: 'checkout moved',
      line:
        `the checkout moved while this waited — this process loaded ${describeIdentity(loaded)} and the disk is now ` +
        `${describeIdentity(before.identity)}. Node holds the code it imported, so a daemon started here would run ` +
        `the first and record the second. Run lingtai restart again, which loads what is there now`,
      waiver: null,
    })
  }

  if (before.doctorFailed > 0) {
    refusals.push({
      name: 'doctor failing',
      line:
        `lingtai doctor reports ${before.doctorFailed} failed check(s) — a restart onto a system that ` +
        `cannot pass its own checks is how a stopped daemon becomes a stopped system`,
      waiver: '--despite-doctor',
    })
  }

  const started = before.startedSince
  if (started !== null && 'unread' in started) {
    refusals.unshift({
      name: 'start unreadable',
      line:
        `whether a daemon started while this waited could not be read — ${started.unread}. ` +
        `A start here could be a second conductor after one that holds the lock; lingtai doctor says what is up`,
      waiver: null,
    })
  } else if (started !== null) {
    refusals.unshift({
      name: 'daemon started',
      line:
        `a daemon started while this waited — ${started.by} started ${describeIdentity(started)} as ${started.worker}. ` +
        `A start here would be a second conductor after the one that holds the lock; lingtai doctor says what is up`,
      waiver: null,
    })
  }

  const standing = before.shutdown
  const adopted = standing !== null && standing.by === before.by ? standing : null
  if (standing !== null && adopted === null) {
    refusals.unshift({
      name: 'shutdown standing',
      line:
        `a shutdown asked by ${standing.by} — ${standing.reason} — is already standing. ` +
        `Somebody asked this system to stop, and restarting over that would be this command deciding for them. ` +
        // The one piece of advice that must not be given when a daemon started
        // since: that request may be aimed at it, and `resume` would cancel a
        // drain of the daemon that is running (#167). Nor when whether one
        // started could not be read, which is not the same as none.
        (started === null
          ? before.conducting === null
            ? `Starting a conductor (lingtai daemon) ends it, and then this will start`
            : `That daemon finishes its attempt and exits; the next start ends it, and then this will start`
          : 'unread' in started
            ? `It may be aimed at a daemon that started since — whether one did could not be read — so lifting it is theirs to decide, not this command's`
            : `It may be aimed at the daemon that started since, so lifting it is theirs to decide, not this command's`),
      waiver: null,
    })
  }

  const waived = (r: Refusal): boolean =>
    (r.waiver === '--dirty' && waivers.dirty) || (r.waiver === '--despite-doctor' && waivers.despiteDoctor)

  const blocking = refusals.filter((r) => !waived(r))
  if (blocking.length > 0) return { go: 'refuse', because: blocking }
  const overridden = refusals.filter(waived).map((r) => `${r.waiver}: ${r.line}`)

  // A fresh beacon says a daemon is up to receive a drain. The lock held with
  // no fresh beacon is a `lingtai run` in a terminal — or a daemon whose beacon
  // writes have been failing while it keeps its lock — and the two cannot be
  // told apart from here, so `wait` asks the drain too (`prepareRestart`): a
  // daemon reads it, and a `lingtai run` finishes its one pass regardless.
  if (before.daemonUp) return { go: 'drain', overridden, adopted }
  if (before.conducting !== null) return { go: 'wait', overridden, adopted }
  return { go: 'start', overridden, adopted }
}

/**
 * Why the daemon that has just started is not the start the checks examined.
 * Empty is a go.
 *
 * The last two refusals, and the only two that can only be asked once a process
 * exists: what it is running, and whether a drain landed between the checks and
 * the moment it read where the control stream was — which it will never read,
 * since a daemon obeys nothing appended before it started (#159). The terminal
 * path asks them in the daemon before it takes anything, and starts nothing on
 * a refusal. The supervised path can only ask them of the daemon's record, once
 * the supervisor has started it, so there they are said and exit non-zero with
 * the daemon running (`RESTART_GUARDS`).
 */
export function startRefusals(input: {
  examined: Pick<CodeVersion, 'sha' | 'dirty'>
  running: Pick<CodeVersion, 'sha' | 'dirty'>
  /** Who restarts: a request of theirs is the one this start ends, and is not refused. */
  by: string
  /** The shutdown standing now, off the whole stream. */
  standing: ShutdownRequest | null | { unread: string }
  /**
   * Requests the start has already ended, where it has run (`requestsBetween`):
   * the supervised path, which reads back after the daemon's record. `{ unread }`
   * when they could not be read, which is a refusal and not none.
   */
  ended?: readonly ShutdownRequest[] | { unread: string }
  /**
   * The newest version the daemon may never read: its watermark where that is
   * known, and its `ConductorStarted`'s own version where it is not.
   */
  unreadThrough: number
}): Refusal[] {
  const out: Refusal[] = []
  const { examined, running, standing, ended } = input
  if (examined.sha !== running.sha || examined.dirty !== running.dirty) {
    out.push({
      name: 'checkout moved',
      line:
        `the checkout moved between the checks and the start — ${describeIdentity(examined)} was checked and ` +
        `${describeIdentity(running)} is what the daemon runs`,
      waiver: null,
    })
  }
  // This person's own request is the one the start ends (0126), so it is
  // exempt by `by` and by nothing else: anybody else's is their decision.
  if (standing !== null && 'unread' in standing) {
    out.push({
      name: 'shutdown unreadable',
      line:
        `whether a shutdown is standing could not be read — ${standing.unread}. ` +
        `One somebody else asked for would be ended by this start; lingtai status says what stands`,
      waiver: null,
    })
  } else if (standing !== null && standing.by !== input.by && standing.version <= input.unreadThrough) {
    out.push({
      name: 'shutdown landed',
      line:
        `a shutdown asked by ${standing.by} — ${standing.reason} — landed between the checks and the start, and a ` +
        `daemon reads nothing appended before it started (#159), so this one would take work over that stop`,
      waiver: null,
    })
  }
  if (ended !== undefined && 'unread' in ended) {
    out.push({
      name: 'shutdown unreadable',
      line:
        `whether a shutdown landed between the checks and the start could not be read — ${ended.unread}. ` +
        `The start ends a drain, so one that landed may be gone; lingtai status says what stands`,
      waiver: null,
    })
  } else if (ended !== undefined) {
    for (const r of ended) {
      if (r.by === input.by) continue
      out.push({
        name: 'shutdown ended',
        line: `the start ended a shutdown asked by ${r.by} — ${r.reason} — that landed between the checks and the start`,
        waiver: null,
      })
    }
  }
  return out
}

/**
 * The terminal restart's start, when the lock was taken first: exit 1.
 *
 * The drain finished and something else won the race for the lock. This cannot
 * say what that something is going to do: a `lingtai run` in a terminal takes
 * the same lock and exits when its one pass ends, and a daemon that read the
 * drain before it was withdrawn drains straight back out. Saying "it is
 * running" would be a guess that tells the operator to do nothing — so it says
 * only what is known, and where the answer is. The supervised path's
 * counterpart is `service start` finding no `ConductorStarted` (0048).
 */
export function lostTheLock(holder: string | null, log: (line: string) => void): number {
  log(
    `${symbol.fail()} ` +
      (`the lock was taken first${holder ? ` (${holder})` : ''}, and this started nothing. Whether a daemon is conducting ` +
        `afterwards is not something this process can know — a lingtai run exits when its attempt ends, and a ` +
        `daemon that read the drain before this start exits too. lingtai doctor says whether one is up; ` +
        `if none is, lingtai restart again waits for the lock and starts one.`),
  )
  return 1
}

/**
 * `lingtai daemon`'s start, up to the beacon: the lock, the code this process
 * loaded, and — for a restart — the refusals only a started daemon can be asked.
 * On a refusal the daemon is stopped before anything is taken.
 *
 * Here and not in `daemonCommand` so that the terminal restart's side of
 * `RESTART_GUARDS` — `lostTheLock` and `startRefusals` — is the code the table
 * test plays, not a copy of it written beside the test (#167).
 */
export function openDaemon(
  /** Who asked for this start and the code their checks examined — when it is a restart. */
  restart: { examined: Pick<CodeVersion, 'sha' | 'dirty'>; by: string } | null,
  how: {
    start: () => Effect.Effect<DaemonStartPort>
    /** What this process loaded, read once the lock is held. */
    code: () => Effect.Effect<CodeVersion>
    /** The whole control stream, reduced. */
    control: () => Effect.Effect<Pick<ControlState, 'shutdown'>, unknown>
    log: (line: string) => void
  },
): Effect.Effect<
  { ok: false; code: number } | { ok: true; started: Extract<DaemonStartPort, { ok: true }>; code: CodeVersion }
> {
  return Effect.gen(function* () {
    const started = yield* how.start()
    if (!started.ok) {
      // Named, and never the quiet `already-running` line below: unlike that
      // one, this is not known to be fine either way, for a restart or for a
      // bare `lingtai daemon` — nothing is conducting, and the remedy is a reset
      // rather than a wait (#451).
      if (started.reason === 'log-predates-hold') {
        how.log(paint.fail(started.detail))
        return { ok: false, code: 1 } as const
      }
      if (restart) return { ok: false, code: lostTheLock(started.holder, how.log) } as const
      // A refusal, and deliberately the quietest line the daemon has. Nothing is
      // wrong — red here would be the error that teaches people to ignore errors
      // — and nothing happened, so dim is the honest weight for it.
      how.log(
        paint.muted(`another daemon holds the lock${started.holder ? ` (${started.holder})` : ''} — nothing to do`),
      )
      return { ok: false, code: 0 } as const
    }

    const code = yield* how.code()

    // What is on disk now is what `lingtai restart` examined, or nothing starts.
    // And what it examined is the commit this process *loaded*: its first read,
    // taken before the doctor and the drain, and required again after the wait
    // (`planRestart`'s `loaded`). Node imported the conductor, the gates and this
    // daemon when the command was typed, so a `git pull` during an hour's drain
    // changes the disk and not the process — and a `ConductorStarted` naming the
    // disk would be #98 again, with a record saying the opposite.
    //
    // And a drain somebody else asked for between the restart's checks and this
    // daemon's watermark is one it would never read (#159) — so it would take
    // work over that stop. Both are `startRefusals`, which the supervised restart
    // asks of the record its daemon leaves (#167).
    if (restart) {
      // A control read that fails is a defect (a store failure, 0101 §6): `recovering` maps it, an interruption passes.
      const standing = yield* recovering(how.control().pipe(Effect.map((c) => c?.shutdown ?? null)), (err) => ({
        unread: err instanceof Error ? err.message : String(err),
      }))
      const refused = startRefusals({
        examined: restart.examined,
        by: restart.by,
        running: code,
        standing,
        unreadThrough: started.since,
      })
      if (refused.length > 0) {
        for (const l of refusalLines('not starting', refused)) how.log(l)
        how.log('Nothing started, and no daemon is running: lingtai restart checks again.')
        yield* started.daemon.stop()
        yield* started.daemon.stopped()
        return { ok: false, code: 1 } as const
      }
    }
    return { ok: true, started, code } as const
  })
}

// ------------------------------------------------------------ the table ----

/**
 * One refusal, and what each path does about it.
 *
 * `terminal` is `lingtai restart` where nothing supervises the daemon — the
 * path a person can run and watch refuse. `supervised` is the same command
 * where launchd or systemd keeps it — the path that runs only when a supervisor
 * starts a process, which is not while anybody is watching, and where every one
 * of the six findings against two attempts at #159 lived.
 */
export interface Guard {
  id: string
  refusal: string
  /** Where the refusal is made on each path. Never empty: a row with one side is the defect. */
  terminal: string
  supervised: string
}

/**
 * **Every refusal the terminal path makes, the supervised path makes too** (#167).
 *
 * The invariant, as a table, because twice it was kept as an intention and
 * twice a reviewer found the supervised column empty. `integration/restart.test.ts`
 * holds one scenario per row per side, runs both, and fails on a row whose
 * either side is missing — so a refusal added to one path and not the other is
 * a failing test and not a finding.
 */
export const RESTART_GUARDS: readonly Guard[] = [
  {
    id: 'unpushed',
    refusal: 'HEAD is not reachable from the tracking remote (0042 §3) — no flag',
    terminal: 'planRestart, before anything stops',
    supervised: 'planRestart, before anything stops — the same call',
  },
  {
    id: 'unestablished',
    refusal: 'HEAD could not be checked against the remote — no flag',
    terminal: 'planRestart, before anything stops',
    supervised: 'planRestart, before anything stops — the same call',
  },
  {
    id: 'dirty',
    refusal: 'the worktree is dirty (0042 §3) — --dirty',
    terminal: 'planRestart, before anything stops',
    supervised: 'planRestart, before anything stops — the same call',
  },
  {
    id: 'doctor',
    refusal: 'lingtai doctor failed (0042 §4) — --despite-doctor',
    terminal: 'planRestart, before anything stops',
    supervised: 'planRestart, before anything stops — the same call',
  },
  {
    id: 'lock-unread',
    refusal: 'who holds the conductor lock could not be asked (0042 §6)',
    terminal: 'checkBeforeTheDrain, before anything stops',
    supervised: 'checkBeforeTheDrain, before anything stops — the same call',
  },
  {
    id: 'beacon-unread',
    refusal: 'whether a daemon is up could not be read (0042 §6)',
    terminal: 'checkBeforeTheDrain, before anything stops',
    supervised: 'checkBeforeTheDrain, before anything stops — the same call',
  },
  {
    id: 'foreign-drain',
    refusal: 'a shutdown somebody else asked for is standing (0042 §7) — no flag',
    terminal: 'planRestart, before anything stops',
    supervised: 'planRestart, before anything stops — the same call',
  },
  {
    id: 'drain-landed',
    refusal: 'a shutdown somebody else asked for landed while this was checking',
    terminal: "prepareRestart's ask: requestShutdownUnlessStanding found it, nothing is stopped",
    supervised: "service shutdown's drain: requestShutdownUnlessStanding found it, nothing is stopped",
  },
  {
    id: 'after-unpushed',
    refusal: 'after the wait, HEAD is no longer on the remote — a force-push during the drain',
    terminal: 'checkAfterTheWait → planRestart, before the start',
    supervised: 'checkAfterTheWait → planRestart, before service start — the same call',
  },
  {
    id: 'after-dirty',
    refusal: 'after the wait, the worktree has become dirty',
    terminal: 'checkAfterTheWait → planRestart, before the start',
    supervised: 'checkAfterTheWait → planRestart, before service start — the same call',
  },
  {
    id: 'moved',
    refusal: 'after the wait, the disk is not the commit this process loaded',
    terminal: 'checkAfterTheWait → planRestart, before the start',
    supervised: 'checkAfterTheWait → planRestart, before service start — the same call',
  },
  {
    id: 'after-foreign-drain',
    refusal:
      'after the wait, a shutdown somebody else asked for is standing — and no resume advice when a daemon started since',
    terminal: 'checkAfterTheWait → planRestart, before the start',
    supervised: 'checkAfterTheWait → planRestart, before service start — the same call',
  },
  {
    id: 'started-since',
    refusal: 'after the wait, a daemon somebody else started has recorded its start',
    terminal: 'checkAfterTheWait → planRestart, before the start',
    supervised: 'checkAfterTheWait → planRestart, before service start — the same call',
  },
  {
    id: 'started-unread',
    refusal: 'after the wait, whether a daemon started could not be read — and no resume advice over it',
    terminal: 'checkAfterTheWait → planRestart, before the start',
    supervised: 'checkAfterTheWait → planRestart, before service start — the same call',
  },
  {
    id: 'code-at-start',
    refusal: 'the daemon that started is not running the commit that was checked',
    terminal: 'startRefusals in openDaemon, which stops the daemon before it takes anything',
    supervised: "startRefusals on the daemon's ConductorStarted, said with exit 1 — the process is the supervisor's",
  },
  {
    id: 'drain-at-start',
    refusal: "a shutdown somebody else asked for landed between the checks and the daemon's watermark",
    terminal: 'startRefusals in openDaemon, which stops the daemon before it takes anything',
    supervised:
      'service start refuses a foreign one while it stands, and startRefusals names one the start ended (requestsBetween)',
  },
  {
    id: 'nothing-started',
    refusal: 'the start took no work — the lock was taken first, or the daemon recorded nothing',
    terminal: 'lostTheLock in openDaemon: startDaemon lost the lock, and the restart exits 1 and says so',
    supervised: 'service start waits for ConductorStarted and exits 1 when none is recorded',
  },
]

/**
 * Refusals only the supervised path makes, and why the terminal one has no row
 * for them: each is about the supervisor, which the terminal path does not have.
 */
export const SUPERVISED_ONLY: readonly { refusal: string; why: string }[] = [
  {
    refusal: 'the supervisor could not be asked whether it keeps the daemon',
    why: 'keeper(): the terminal path has no supervisor to ask',
  },
  {
    refusal: 'the unit runs a different checkout',
    why: "keeper(): a terminal daemon runs this process's checkout by construction",
  },
  { refusal: '--no-conduct and --no-merge', why: 'the unit decides how the supervisor starts the daemon' },
]

// --------------------------------------------------------------- the doing --

/** What `prepareRestart` and `restartSupervised` read, and the drain they ask. Replaceable, so a test needs no database. */
export interface RestartFacts {
  identity: () => Effect.Effect<Identity, unknown>
  doctor: () => Effect.Effect<
    { results: readonly { name: string; status: string; detail: string; restartAnswers?: boolean }[] },
    unknown
  >
  /** `conductorLockHolder`. Fails when the lock could not be asked about. */
  holder: () => Effect.Effect<string | null, unknown>
  /** Whether a beacon is fresh. Fails when it could not be read. */
  daemonUp: () => Effect.Effect<boolean, unknown>
  /** The whole control stream, reduced. */
  control: () => Effect.Effect<Pick<ControlState, 'shutdown'>, unknown>
  inFlight: () => Effect.Effect<string[], unknown>
  /** The wait sentence's limits, from the registered projects' recipes (`wallLimit`, #1542). Never fails. */
  limits: () => Effect.Effect<string>
  ask: (by: string, reason: string, timeoutMs: number | null, force: boolean) => Effect.Effect<Asking, unknown>
  /** `controlWatermark`: where `ctl-conductor` is now. */
  watermark: () => Effect.Effect<number, unknown>
  /** `startAfter`. */
  startAfter: (version: number) => Effect.Effect<RecordedStart | null, unknown>
  /** `requestsBetween`: shutdown requests after `from` and at or below `to`. Fails when unread. */
  requestsBetween: (from: number, to: number) => Effect.Effect<ShutdownRequest[], unknown>
  /** How often the lock is asked about while waiting. */
  pollMs?: number
}

export function liveFacts(): RestartFacts {
  return {
    identity: () => codeIdentityEffect(),
    doctor: () => doctorReportEffect(),
    holder: () => lift(() => conductorLockHolder()),
    // Not caught: a beacon that could not be read is not a daemon that is down.
    daemonUp: () =>
      Effect.gen(function* () {
        const status = yield* readStatusEffect()
        if (!status) return false
        return Date.now() - status.lastSeenAt.getTime() <= STALE_AFTER_MS
      }),
    control: () => readControlEffect(),
    // An unread list fails rather than answering `[]`: it is not *nothing in flight* (#1579).
    inFlight: () =>
      inFlightReadEffect().pipe(
        Effect.flatMap((items) =>
          items === null ? Effect.fail(new Error('task_view unread')) : Effect.succeed(items),
        ),
      ),
    limits: () => wallLimitNow(),
    ask: (by, reason, timeoutMs, force) => requestShutdownUnlessStandingEffect(by, reason, timeoutMs, undefined, force),
    watermark: () => controlWatermarkEffect(),
    startAfter: (version) => startAfterEffect(version),
    requestsBetween: (from, to) => requestsBetween(from, to),
  }
}

/**
 * A fact that failed, answered by `onFail`. A store failure is a defect (0101 §6),
 * which `Effect.catch` does not see, so this is `catchCause`; an interruption is
 * let through, as it was never a failure to recover from.
 */
const recovering = <A, B>(self: Effect.Effect<A, unknown>, onFail: (err: unknown) => B): Effect.Effect<A | B> =>
  self.pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause as Cause.Cause<never>)
        : Effect.succeed(onFail(Cause.squash(cause))),
    ),
  )

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** A fact as `{ value }` or `{ err }`, for the places that refuse by name when it failed. */
const settled = <A>(self: Effect.Effect<A, unknown>): Effect.Effect<{ value: A } | { err: unknown }> =>
  recovering(
    Effect.map(self, (value) => ({ value })),
    (err) => ({ err }),
  )

/** What the entry point needs to start a daemon, which is where a daemon is started. */
export type Prepared =
  | {
      ok: true
      by: string
      reason: string
      /**
       * The commit and worktree the last check examined. The daemon compares
       * what it actually reads against this and starts nothing on a difference.
       */
      examined: CodeVersion
    }
  | { ok: false; code: number }

type Checked =
  | { ok: false; code: number }
  | { ok: true; before: Before; plan: Extract<Plan, { go: 'drain' | 'wait' | 'start' }>; identity: Identity }

/**
 * Everything that can refuse before anything stops — for both paths.
 *
 * A refusal that arrives after the drain is a system somebody has to bring back
 * up by hand, which is the failure this command exists to remove.
 */
const checkBeforeTheDrain = (
  args: RestartArgs,
  by: string,
  facts: RestartFacts,
  log: (line: string) => void,
): Effect.Effect<Checked, unknown> =>
  Effect.gen(function* () {
    const identity = yield* facts.identity()
    log(paint.muted(`this would start ${describeIdentity(identity)}, checked against ${identity.base}`))

    // The gate the exit code at `doctor`'s call site was written for and never
    // had a caller. The same report the command prints, from the same function,
    // so the two cannot disagree about whether this system is well.
    const report = yield* facts.doctor()
    // Not `report.failed`. A failure whose own remedy is *restart the daemon* —
    // a pass refused by code older than this checkout (#148) — is the reason for
    // this command, and gating on it would make `--despite-doctor` the ordinary
    // way to take a fix: the habit that then hides a failure that is real.
    const gating = gatingFailures(report.results)
    log(formatFailures(report.results, gating))

    // A failed query is not an empty lock. Read as "nobody is conducting" it would
    // plan a start beside a daemon that is up, so it refuses — nothing has been
    // stopped yet, which is what makes refusing here free.
    const heldBy = yield* settled(facts.holder())
    if ('err' in heldBy) {
      const err = heldBy.err
      sayRefusal(
        'not restarting:',
        [
          {
            name: 'lock holder unreadable',
            line:
              `who is conducting could not be asked — ${(err as Error).message}. Nothing was asked to stop ` +
              `and nothing was stopped. lingtai restart asks again`,
            waiver: null,
          },
        ],
        log,
      )
      return { ok: false, code: 1 } as Checked
    }
    const conducting = heldBy.value

    // The same rule for the beacon. Read as "no daemon" it would plan a wait with
    // nothing asked to stop, on a process that never exits by itself.
    const beacon = yield* settled(facts.daemonUp())
    if ('err' in beacon) {
      const err = beacon.err
      sayRefusal(
        'not restarting:',
        [
          {
            name: 'daemon state unreadable',
            line:
              `whether a daemon is up could not be read — ${(err as Error).message}. Nothing was asked to stop ` +
              `and nothing was stopped. lingtai restart asks again`,
            waiver: null,
          },
        ],
        log,
      )
      return { ok: false, code: 1 } as Checked
    }
    const up = beacon.value

    const before: Before = {
      by,
      identity,
      doctorFailed: gating,
      conducting,
      daemonUp: up,
      shutdown: (yield* recovering(facts.control(), () => null))?.shutdown ?? null,
      // `identity` is the first thing this command read, so it is the loaded code.
      loaded: null,
      startedSince: null,
    }

    const plan = planRestart(before, { dirty: args.dirty, despiteDoctor: args.despiteDoctor })
    if (plan.go === 'refuse') {
      sayRefusal('not restarting:', plan.because, log)
      return { ok: false, code: 1 } as Checked
    }
    for (const line of plan.overridden) log(line)
    return { ok: true, before, plan, identity } as Checked
  })

/**
 * The same checks again, after the wait — for both paths.
 *
 * A drain can take an hour, and the commit and the worktree are what the start
 * is about to freeze. The doctor is not asked twice: it was about the system,
 * which a drain does not change, and a daemon being down is not a failure it has.
 */
const checkAfterTheWait = (
  checked: Extract<Checked, { ok: true }>,
  args: RestartArgs,
  /**
   * Where the stream was when a start since then is somebody else's: before the
   * drain on the terminal path, and after `service shutdown` on the supervised
   * one — whose drain holds the lock through the unload, so a copy that started
   * during it has been drained and unloaded, and is nobody's conductor now.
   */
  mark: number | null,
  facts: RestartFacts,
): Effect.Effect<{ plan: Plan; now: Identity }, unknown> =>
  Effect.gen(function* () {
    const now = yield* facts.identity()
    // Nothing withdraws this person's request any more, so this read is the only
    // one that sees a foreign drain landing during the wait: unread is not none.
    const control = yield* recovering(
      Effect.map(facts.control(), (c) => ({ shutdown: c?.shutdown ?? null })),
      (err) => ({ unread: messageOf(err) }),
    )
    const startedSince =
      mark === null
        ? { unread: 'where the control stream stood after the drain could not be read' }
        : yield* recovering(facts.startAfter(mark), (err) => ({ unread: (err as Error).message }))
    const plan = planRestart(
      {
        ...checked.before,
        identity: now,
        doctorFailed: 0,
        conducting: null,
        daemonUp: false,
        shutdown: 'unread' in control ? null : control.shutdown,
        loaded: { sha: checked.identity.sha, dirty: checked.identity.dirty },
        startedSince,
      },
      { dirty: args.dirty, despiteDoctor: args.despiteDoctor },
    )
    if ('unread' in control) {
      const line =
        `whether a shutdown landed while this waited could not be read — ${control.unread}. ` +
        `The start ends a drain, so one somebody else asked for may be gone; lingtai status says what stands`
      const because: Refusal[] = [{ name: 'shutdown unreadable', line, waiver: null }]
      return { plan: { go: 'refuse', because: plan.go === 'refuse' ? [...because, ...plan.because] : because }, now }
    }
    return { plan, now }
  })

/** What ends a drain somebody else asked for, where no start of this command's is in the way. */
const FOREIGN_REMEDY = 'The next start ends it — starting a conductor (lingtai daemon) does — and then this will start'

/**
 * `lingtai restart` where nothing supervises the daemon: everything up to the
 * start. The start itself is `lingtai daemon`, unchanged.
 *
 * Split there rather than calling the daemon from here because there must be
 * exactly one piece of code that starts a daemon: a second one would be a second
 * place for the beacon, the reconcile and the `ConductorStarted` append to drift
 * apart from.
 */
export const prepareRestart = (
  args: RestartArgs,
  log: (line: string) => void = console.log,
  facts: RestartFacts = liveFacts(),
  steps: Steps = noSteps,
): Effect.Effect<Prepared, unknown> =>
  Effect.gen(function* () {
    const by = `human:${process.env['USER'] ?? 'operator'}`
    steps.begin('checking')
    const checked = yield* checkBeforeTheDrain(args, by, facts, log)
    if (!checked.ok) return checked
    const { before, plan } = checked

    /** The version of the request this command is waiting on, when there is one. */
    let request: number | null = null
    /**
     * The timeout the daemon acts on, which is the standing request's — never this
     * invocation's flag when the request was not made by this invocation.
     */
    let drainTimeoutMs: number | null = plan.adopted ? plan.adopted.timeoutMs : args.timeoutMs
    const force = plan.adopted ? plan.adopted.force : args.force

    if (plan.adopted) {
      // Nothing is withdrawn: the start this command makes is what ends it (0126).
      // With a daemon holding the lock the ask below says the rest.
      if (plan.go === 'start') {
        log(
          paint.held(
            `a shutdown you asked for is still standing (${plan.adopted.reason}) and nothing is conducting — the start ends it.`,
          ),
        )
      }
      request = plan.adopted.version
    }

    // Before the drain is asked, so the drain's own request is not "since".
    const mark = yield* recovering(facts.watermark(), () => null)
    if (mark === null) {
      sayRefusal(
        'not restarting:',
        [
          {
            name: 'control stream unreadable',
            line: 'where the control stream is could not be read, so a start during the wait could not be told from this one. Nothing was stopped',
            waiver: null,
          },
        ],
        log,
      )
      return { ok: false, code: 1 } as Prepared
    }

    if (plan.go === 'drain' || plan.go === 'wait') {
      if (plan.go === 'wait') {
        // Not "is not a daemon": a stale beacon cannot say that. A daemon whose
        // beacon has stopped landing still holds its lock and never exits on its
        // own, so waiting on it without asking would be a wait with no end.
        log(
          paint.held(
            `${before.conducting} is conducting and no daemon's beacon is fresh — a lingtai run, or a daemon whose ` +
              `beacon is not landing. A drain is asked either way: a daemon reads it, and a lingtai run finishes its attempt regardless.`,
          ),
        )
      }
      // The decision and the append are one write: the plan read no standing
      // request, but one may have landed since, and the reducer keeps only the
      // newest — so appending over it would hide somebody else's drain behind
      // this one, and this restart's start would end it unnamed.
      const asked = yield* facts.ask(by, `restarting: ${args.reason}`, drainTimeoutMs, force)
      if (!asked.asked && asked.standing.by !== by) {
        sayRefusal(
          'not restarting:',
          [
            {
              name: 'shutdown landed',
              line:
                `a shutdown asked by ${asked.standing.by} — ${asked.standing.reason} — landed while this was checking. ` +
                `Nothing was asked to stop by this command and nothing was stopped. ${FOREIGN_REMEDY}`,
              waiver: null,
            },
          ],
          log,
        )
        return { ok: false, code: 1 } as Prepared
      }
      if (asked.asked) {
        request = asked.version
      } else {
        request = asked.standing.version
        drainTimeoutMs = asked.standing.timeoutMs
        log(
          paint.held(
            `a shutdown you asked for is already standing (${asked.standing.reason}) — waiting on that one as it stands rather than asking twice; the start ends it.`,
          ),
        )
      }
      if (args.timeoutMs !== null && drainTimeoutMs !== args.timeoutMs) {
        log(
          `--timeout is not applied: the standing request is the one the daemon acts on, and it asks for ` +
            `${drainTimeoutMs === null ? 'no timeout' : `${Math.round(drainTimeoutMs / 1000)}s`}. ` +
            `the standing request is the one acted on; a restart after the next start asks with yours.`,
        )
      }
      const held = yield* recovering(facts.inFlight(), () => null as string[] | null)
      const limits = yield* facts.limits()
      log(
        paint.held(
          `draining ${before.conducting ?? 'the daemon'} — ${held === null ? 'what is in flight could not be read' : describeInFlight(held)}.`,
        ),
      )
      // With nothing in flight there is no run to bound, so no limit is said (#1579); an unread list keeps it.
      if (drainTimeoutMs !== null || holdsAnAttempt(held)) {
        log(
          paint.muted(
            drainTimeoutMs === null
              ? `an attempt is the agents, the steps and the merge lane. What one may spend is ${limits}. It is waiting, not hung.`
              : `the daemon gives up after ${Math.round(drainTimeoutMs / 1000)}s and exits with its agent still running, which the next conductor kills.`,
          ),
        )
      }
    }

    if (plan.go !== 'start') {
      // A drain gives up when the daemon does, which is on the request's own
      // timeout. A `lingtai run` reads no request, and a request this command did
      // not make has the timeout it was asked with — so that one, either way.
      const giveUpMs = drainTimeoutMs
      steps.begin(plan.go === 'drain' ? 'draining' : 'waiting')
      const waited = yield* waitForTheLock(
        plan.go === 'drain' ? 'draining' : 'waiting',
        giveUpMs === null ? null : giveUpMs + RELEASE_GRACE_MS,
        // A line written while the spinner is live would be erased by its next redraw.
        (line) => {
          steps.end()
          log(line)
        },
        {
          ask: facts.holder(),
          held: facts.inFlight(),
          ...(facts.pollMs === undefined ? {} : { pollMs: facts.pollMs }),
          progress: (line) => steps.progress(line),
        },
      )
      steps.end()

      if (waited !== 'free') {
        const stopped = waited === 'interrupted' ? 'stopped waiting' : 'the lock is still held after the timeout'
        log(
          request !== null
            ? paint.held(
                `${stopped}. The shutdown asked by ${by} is still standing — the daemon finishes its attempt and exits, ` +
                  `and nothing was started. The next start ends it, and lingtai restart picks that request up again and starts.`,
              )
            : paint.held(`${stopped}. Nothing was asked to stop and nothing was started.`),
        )
        return { ok: false, code: waited === 'interrupted' ? 130 : 1 } as Prepared
      }
    }

    // Again, now — the same function the supervised path calls.
    steps.begin('checking again')
    const { plan: after, now } = yield* checkAfterTheWait(checked, args, mark, facts)
    if (after.go === 'refuse') {
      sayRefusal(
        `the wait is over and something that passed before it no longer does — not starting ${describeIdentity(now)}:`,
        after.because,
        log,
      )
      if (request !== null) {
        log(
          paint.muted(
            'your shutdown request is still standing, and nothing was started here. The next start ends it, and lingtai restart picks it up again.',
          ),
        )
      }
      return { ok: false, code: 1 } as Prepared
    }

    // No withdrawal: this person's request stands until the start that follows
    // records `ConductorStarted`, which ends it (0126).
    return { ok: true, by, reason: args.reason, examined: { sha: now.sha, dirty: now.dirty } } as Prepared
  })

/**
 * `lingtai restart` where launchd or systemd keeps the daemon (0042 §8, as
 * 0048 amends it): the same checks, `lingtai service shutdown`'s drain, the
 * same checks again, and `lingtai service start`.
 *
 * **There is no handoff.** 0042 §8 carried the checked commit and this person's
 * name to the supervisor's daemon in the withdrawal, for it to claim — and
 * since #159 that daemon reduces nothing appended before it started, so it never
 * read one. Two attempts to keep that machinery produced the same five
 * asymmetries with the terminal path (#167). What replaces it is nothing new:
 *
 * - **the drain is `service shutdown`'s** (#174), which holds the conductor
 *   lock through the unload, so the copy KeepAlive starts when the drained
 *   daemon exits takes no work on code nobody checked;
 * - **the checks after the wait are `checkAfterTheWait`**, the terminal path's
 *   own function, run with nothing supervised running;
 * - **the start is `service start`**, which waits for a `ConductorStarted` and
 *   exits non-zero without one; and the record it waited for is compared with
 *   the commit the checks examined, by `startRefusals`, the terminal daemon's
 *   own function.
 *
 * `RESTART_GUARDS` is the table of what each path refuses, and where.
 */
export const restartSupervised = (
  args: RestartArgs,
  how: {
    /**
     * `lingtai service <argv>`, with the drain asked as `drain` says — which is
     * this invocation's `--timeout` and `--force`, or those of the request it
     * took over, as the terminal path asks it.
     */
    service: (argv: string[], drain: { timeoutMs: number | null; force: boolean }) => Effect.Effect<number, unknown>
    facts?: RestartFacts
    log?: (line: string) => void
    /** The phases, shown by the entry (#622); none where a test passes none. */
    steps?: Steps
  },
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const log = how.log ?? console.log
    const facts = how.facts ?? liveFacts()
    const steps = how.steps ?? noSteps
    const by = `human:${process.env['USER'] ?? 'operator'}`
    steps.begin('checking')
    const checked = yield* checkBeforeTheDrain(args, by, facts, log)
    if (!checked.ok) return checked.code

    // This person's own standing request is adopted by `service shutdown` itself,
    // and the start that follows ends it (0126): nothing is lifted here.
    if (checked.plan.adopted) {
      log(
        paint.held(
          `a shutdown you asked for is already standing (${checked.plan.adopted.reason}) — taken over, and waited on by the drain below.`,
        ),
      )
    }
    // The request taken over is described as it was asked — its timeout and its
    // `--force` — never as this invocation's flags, which is `prepareRestart`'s rule.
    const drain = checked.plan.adopted
      ? { timeoutMs: checked.plan.adopted.timeoutMs, force: checked.plan.adopted.force }
      : { timeoutMs: args.timeoutMs, force: args.force }

    const mark = yield* recovering(facts.watermark(), () => null)
    if (mark === null) {
      sayRefusal(
        'not restarting:',
        [
          {
            name: 'control stream unreadable',
            line: 'where the control stream is could not be read, so a start during the wait could not be told from this one. Nothing was stopped',
            waiver: null,
          },
        ],
        log,
      )
      return 1
    }

    log(
      paint.held(
        "the supervisor keeps the daemon, so the drain is lingtai service shutdown's and the start is its start.",
      ),
    )
    steps.begin('draining')
    const drained = yield* how.service(['shutdown', `restarting: ${args.reason}`], drain)
    // `SHUTDOWN_BOARD_ONLY` is the conductor drained and unloaded with the board's
    // job left running — a `launchctl bootout` the job refused mid-start, say. The
    // restart is the conductor's, and abandoning it there would leave the daemon
    // down and unsupervised over a UI, under a sentence blaming the drain (#187).
    if (drained !== 0 && drained !== SHUTDOWN_BOARD_ONLY) {
      log(
        `${symbol.fail()} nothing was started: the drain above did not finish. lingtai service status says what the supervisor has.`,
      )
      return drained
    }
    if (drained === SHUTDOWN_BOARD_ONLY) {
      log(
        paint.held(
          "the conductor drained; the board's job did not stop, which is said above. The restart goes on — it is the conductor's.",
        ),
      )
    }

    // Where the stream is now, and not `mark`: `service shutdown` held the lock
    // through the unload, so a copy KeepAlive started while it waited — one that
    // took the lock when the drain's own connection dropped, and was drained again
    // — is unloaded and conducting nothing. Only a start after the drain is a
    // second conductor.
    const drainedAt = yield* recovering(facts.watermark(), () => null)
    steps.begin('checking again')
    const { plan: after, now } = yield* checkAfterTheWait(checked, args, drainedAt, facts)
    if (after.go === 'refuse') {
      sayRefusal(
        `the wait is over and something that passed before it no longer does — not starting ${describeIdentity(now)}:`,
        after.because,
        log,
      )
      log(
        paint.muted(
          'the drain above unloaded the service, and nothing supervised is running. Once this is answered, lingtai restart ' +
            'checks again — with the service unloaded it starts one in this terminal — and pnpm lingtai service start brings the supervised one back.',
        ),
      )
      return 1
    }

    const startMark = yield* recovering(facts.watermark(), () => null)
    steps.begin('starting')
    const started = yield* how.service(['start'], drain)
    // `START_BOARD_ONLY` is the daemon started and recorded it, and no board
    // answered — a port held by something that is not a Lingtai board, say. The
    // same two-legs-one-number mistake as the drain's, in the other direction:
    // stopping here would skip the record, `startRefusals` and the confirmation
    // for a daemon that started correctly, and send the operator back to drain a
    // healthy one over the UI (#187).
    if (started !== 0 && started !== START_BOARD_ONLY) return started
    if (started === START_BOARD_ONLY) {
      log(
        "the conductor started; the board did not come up, which is said above. The checks below are the conductor's.",
      )
    }

    // `service start` has seen a start recorded; this is which one, and whether it
    // is the one the checks examined.
    const record = startMark === null ? null : yield* recovering(facts.startAfter(startMark), () => null)
    if (record === null) {
      log(
        paint.fail(
          'the start could not be read back, so whether it runs the commit that was checked is not known. lingtai doctor says what is running.',
        ),
      )
      return 1
    }
    // The start has ended every request at or below its watermark, so the state
    // read now cannot show one that landed during it: the events between can.
    const ended = yield* recovering(facts.requestsBetween(startMark as number, record.version), (err) => ({
      unread: messageOf(err),
    }))
    const standing = yield* recovering(
      Effect.map(facts.control(), (c) => c?.shutdown ?? null),
      (err) => ({ unread: messageOf(err) }),
    )
    const refused = startRefusals({
      examined: { sha: now.sha, dirty: now.dirty },
      running: record,
      by,
      standing,
      ended,
      unreadThrough: record.version,
    })
    if (refused.length > 0) {
      sayRefusal(
        `a daemon started, and it is not the start that was checked — ${record.by} started ${describeIdentity(record)} as ${record.worker}:`,
        refused,
        log,
      )
      log(
        paint.muted(
          "it is the supervisor's and it is running. pnpm lingtai service shutdown drains it; lingtai restart then checks again.",
        ),
      )
      return 1
    }
    log(paint.pass(`restarted ${describeIdentity(record)} as ${record.worker} — the commit that was checked`))
    // Said after the confirmation and not instead of it, and the exit stays the
    // conductor's — the same answer the drain's leg gives. A non-zero here reads
    // as *the restart failed*, and what an operator does with that is run it
    // again: another full drain of a daemon that is up and taking work, an hour
    // of wall limit, and the same board still on the port at the end of it.
    if (started === START_BOARD_ONLY) {
      log(
        paint.fail(
          "the board did not come up, and the conductor is up and taking work — so this is the UI's to fix, not the restart's.",
        ),
      )
      log(
        paint.muted(
          'pnpm lingtai service start starts the board alone, over a daemon it leaves running; pnpm lingtai service status says what the supervisor has.',
        ),
      )
    }
    return 0
  })

function describeIdentity(id: Pick<Identity, 'sha' | 'dirty'>): string {
  return `${id.sha ? id.sha.slice(0, 7) : 'an unrecorded commit'}${id.dirty ? ' (worktree dirty)' : ''}`
}

/**
 * A heading and each refusal as a ✗ thing: the reason first, then the flag beside the one thing it overrides, so
 * reading it is reading what it costs. A refusal with no flag says so by having none.
 */
export function refusalLines(title: string, because: readonly Refusal[]): string[] {
  return [
    heading(title.replace(/:$/, '')),
    ...under(
      things(
        because.map((r): Thing => ({
          name: r.name,
          failed: true,
          facts: [
            ['reason', r.line],
            ...(r.waiver
              ? [['override', `${r.waiver} starts in spite of this one, when you have read it and mean it.`] as const]
              : []),
          ],
        })),
      ),
    ),
  ]
}

function sayRefusal(title: string, because: readonly Refusal[], log: (line: string) => void): void {
  for (const l of refusalLines(title, because)) log(l)
}

/**
 * Wait for whoever is conducting to let go, saying what is being waited for.
 *
 * The lock and not the beacon, for the reason #93 put `lingtai run` behind the
 * same lock: the question is *is anything conducting*, and a beacon only answers
 * it for one of the two kinds of conductor. It is also the thing the start has
 * to win, so waiting on anything else would be waiting on a proxy.
 */
export function waitForTheLock(
  /** What to call it in the repeated line: a drain was asked for, or it was not. */
  doing: 'draining' | 'waiting',
  giveUpAfterMs: number | null,
  log: (line: string) => void,
  /** How the lock is asked about, and how often. Replaceable so a test need not own a database. */
  how: {
    ask?: Effect.Effect<string | null, unknown>
    /** What is in flight, asked for the repeated line. Replaceable for the same reason. */
    held?: Effect.Effect<string[], unknown>
    pollMs?: number
    sayEveryMs?: number
    /** What Ctrl+C does, in the repeated line — the caller's to say, since it is the caller that acts on it. */
    ctrlC?: string
    /** Where the repeated "still …" line goes (#622): a spinner's message on a terminal. Left out, it is `log`. */
    progress?: (line: string) => void
  } = {},
): Effect.Effect<'free' | 'interrupted' | 'gave-up', unknown> {
  const ask = how.ask ?? lift(() => conductorLockHolder())
  const heldFacts = how.held ?? lift(() => inFlight())
  const pollMs = how.pollMs ?? POLL_MS
  const sayEveryMs = how.sayEveryMs ?? SAY_EVERY_MS
  const ctrlC = how.ctrlC ?? 'ctrl-c stops waiting and leaves whatever was asked for standing.'
  return Effect.scoped(
    Effect.gen(function* () {
      const began = Date.now()
      let said = began
      let interrupted = false
      /** Whether the last ask failed, so a run of failures is said once and not every poll. */
      let failing = false

      // Left standing on purpose. The request is in the log, so the drain it asked
      // for carries on without this process — what Ctrl+C ends is the waiting.
      // A Node listener and not an interruption: the scope takes it off on every
      // way out, so a second press reaches Node's default and ends the process.
      const onSignal = (): void => {
        interrupted = true
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => process.on('SIGINT', onSignal)),
        () => Effect.sync(() => process.off('SIGINT', onSignal)),
      )

      for (;;) {
        // Only an answer of "nobody" is free. A query that failed — a network
        // blip, a pooler restart — says nothing about the lock, and reading it as
        // empty would withdraw the drain while the old daemon is still in its
        // pass: it would read no request when the pass ends and carry on from the
        // stale commit, and the start here would lose the lock to it.
        const answer = yield* ask.pipe(
          Effect.map((holder) => ({ ok: true as const, holder })),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause)
              : Effect.succeed({ ok: false as const, message: messageOf(Cause.squash(cause)) }),
          ),
        )
        if (answer.ok) {
          failing = false
          if (answer.holder === null) return 'free' as const
        } else if (!failing) {
          failing = true
          log(`could not ask who holds the lock — ${answer.message}. Still ${doing}; it is asked again.`)
        }
        if (interrupted) return 'interrupted' as const
        if (giveUpAfterMs !== null && Date.now() - began > giveUpAfterMs) return 'gave-up' as const

        if (Date.now() - said >= sayEveryMs) {
          said = Date.now()
          const held = yield* heldFacts.pipe(
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : Effect.succeed([] as string[]),
            ),
          )
          ;(how.progress ?? log)(
            paint.muted(
              `still ${doing} after ${Math.round((Date.now() - began) / 1000)}s — ${describeInFlight(held)}. ` + ctrlC,
            ),
          )
        }

        yield* Effect.sleep(pollMs)
        if (interrupted) return 'interrupted' as const
      }
    }),
  )
}

/**
 * Wait to *hold* the lock, not for it to be free — `lingtai service shutdown`'s
 * wait (#174).
 *
 * Free is not enough under a supervisor: the moment the drained daemon lets go,
 * KeepAlive has started a copy, and that copy reads no request older than
 * itself (#159). So the place in the lock's queue is taken first, and the wait
 * is over when it has become the lock — which a copy then cannot take.
 *
 * Nobody holding the lock while this place is not yet granted is the instant
 * the place takes to ask again, and is still waiting. A place that was lost is
 * taken again rather than waited on for ever — granted or not, so a lost place
 * is checked before a grant is believed, and a grant is confirmed before it is
 * trusted (`LockPlace.confirm`).
 */
export function queueForTheLock(
  how: {
    place?: () => Promise<LockPlace>
    holder?: () => Promise<string | null>
    pollMs?: number
    sayEveryMs?: number
  } = {},
): Effect.Effect<LockQueue, unknown> {
  return Effect.gen(function* () {
    const take = how.place ?? (() => queueForDaemonLock({ name: 'lingtai-service-shutdown' }))
    const holder = how.holder ?? (() => conductorLockHolder())
    let place = yield* lift(take)
    const holds: Effect.Effect<boolean, unknown> = Effect.gen(function* () {
      return place.lost() === null && place.held() && (yield* lift(() => place.confirm()))
    })
    const leave: Effect.Effect<void, unknown> = Effect.suspend(() => lift(() => place.leave()))
    return {
      wait: (log, retaken, progress) =>
        waitForTheLock('draining', null, log, {
          ask: Effect.gen(function* () {
            if (yield* holds) return null
            const lost =
              place.lost() ?? (place.held() ? new Error('the lock is no longer held on its connection') : null)
            if (lost !== null) {
              yield* leave
              place = yield* lift(take)
              // Whoever took the lock in the gap may be a copy started after the
              // request, which never reads it — so the caller asks again, after
              // the new place, where whatever holds the lock does read it.
              const again = yield* (retaken ?? Effect.void).pipe(
                Effect.map(() => ''),
                Effect.catchCause((cause) =>
                  Cause.hasInterruptsOnly(cause)
                    ? Effect.failCause(cause)
                    : Effect.succeed(`, and asking for the drain again failed — ${messageOf(Cause.squash(cause))}`),
                ),
              )
              return yield* Effect.fail(
                new Error(`the place in the queue for the lock was lost (${lost.message}) and was taken again${again}`),
              )
            }
            return (yield* lift(holder)) ?? 'nobody, while the lock is handed to this command'
          }),
          ctrlC:
            'ctrl-c stops waiting and tells the supervisor nothing — the request stands, a daemon that already read it still exits after its attempt, and the next restart by the same person picks it up; the next start ends it.',
          ...(how.pollMs === undefined ? {} : { pollMs: how.pollMs }),
          ...(how.sayEveryMs === undefined ? {} : { sayEveryMs: how.sayEveryMs }),
          ...(progress === undefined ? {} : { progress }),
        }).pipe(Effect.map((waited) => (waited === 'free' ? ('held' as const) : waited))),
      holds,
      leave,
    }
  })
}

/** How many doctor failures refuse a restart: every one but those a restart is the remedy for. */
export function gatingFailures(results: readonly { status: string; restartAnswers?: boolean }[]): number {
  return results.filter((r) => r.status === 'fail' && !r.restartAnswers).length
}

/**
 * What failed, and nothing else.
 *
 * `lingtai doctor --verbose` prints every check, which is right there and
 * wrong in the middle of a restart: thirty green lines between the command and
 * the drain is how the two red ones get scrolled past.
 */
export function formatFailures(
  results: readonly { name: string; status: string; detail: string; restartAnswers?: boolean }[],
  failed: number,
): string {
  // Said, and not counted: this restart is what they ask for.
  const answered: Thing[] = results
    .filter((r) => r.status === 'fail' && r.restartAnswers)
    .map((r) => ({
      name: r.name,
      failed: true,
      facts: [
        ['reason', r.detail],
        ['refuses', 'no — a restart is its remedy'],
      ],
    }))
  if (failed === 0) {
    const verdict = `${symbol.pass()} ${
      answered.length === 0 ? 'doctor: nothing failed' : 'doctor: nothing failed that this restart does not answer'
    }`
    return [verdict, ...under(things(answered))].join('\n')
  }
  const gating: Thing[] = results
    .filter((r) => r.status === 'fail' && !r.restartAnswers)
    .map((r) => ({ name: r.name, failed: true, facts: [['reason', r.detail]] }))
  return [`${symbol.fail()} doctor: ${failed} check(s) FAILED`, ...under(things([...gating, ...answered]))].join('\n')
}

// ------------------------------------------------------------ whose start --

/** Whose start a daemon's `ConductorStarted` records. */
export type Attribution = { by: string; reason: string | null }

/**
 * Who a start is recorded as, from what the daemon can know about itself.
 *
 * Pure, for the reason `planRestart` is. It decides only *whose* start this is;
 * whether a start happens at all is `recordStart`'s to decide, in the same write
 * that records it (0126).
 *
 * - `lingtai restart` in this process knows who ran it.
 * - otherwise a start typed at a terminal is the typist's, and anything else is
 *   `daemon`, since stdin that is not a terminal is launchd, systemd, a script
 *   or `nohup`, and none of those is a person's hand.
 *
 * **A supervisor's start is `daemon`, including the one a supervised `lingtai
 * restart` asked for.** 0042 §8 gave that start the restart's name through a
 * handoff on the withdrawal, and since #159 the daemon never read it (0048).
 * The restart names itself instead, on its own drain and withdrawal, and says
 * which start answered it.
 */
export function attributeStart(input: {
  restart: { by: string; reason: string } | null
  tty: boolean
  user: string
}): Attribution {
  if (input.restart) return { by: input.restart.by, reason: input.restart.reason }
  return { by: input.tty ? `human:${input.user}` : 'daemon', reason: null }
}

/** What the daemon does after trying to record its start. */
export type StartDecision =
  | { take: true }
  | { take: false; standing: ShutdownRequest }
  | { take: false; failed: string }

/**
 * Record a start once, **as the first thing the daemon does with the control
 * stream**, before it obeys anything.
 *
 * `record` reads, decides and appends in one write (`recordStart`): a request
 * from before this daemon began is ended by the record, one asked of it is not
 * recorded over and is answered as `standing`, and a record that cannot be made
 * is `failed` — a start that cannot record itself takes no work. Never throws.
 *
 * Memoised on the promise: every caller awaits the one record, and a second
 * never starts.
 */
export function startRecorder(input: {
  restart: { by: string; reason: string } | null
  tty: boolean
  user: string
  record: (a: Attribution) => Promise<{ recorded: true } | { recorded: false; standing: ShutdownRequest }>
  log: (line: string) => void
}): () => Promise<StartDecision> {
  let decision: Promise<StartDecision> | null = null
  return () => {
    decision ??= input
      .record(attributeStart(input))
      .then((r): StartDecision => (r.recorded ? { take: true } : { take: false, standing: r.standing }))
      .catch((err: unknown): StartDecision => {
        const failed = (err as Error).message
        input.log(paint.fail(`the start could not be recorded: ${failed}`))
        return { take: false, failed }
      })
    return decision
  }
}
