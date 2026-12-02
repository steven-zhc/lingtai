/**
 * An environment a script runs in (ADR 0132 §6, #1644): a fresh `{tmp}` and a free `{port}`, `setup`, `start`,
 * a wait for `ready`, and — when the scope closes, however it closes — a stop that kills the process group and
 * says what survived it.
 *
 * A separate export, like `./playwright`, because it spawns processes. It takes a plain `EnvironmentSpec` and
 * knows nothing of the recipe (0132 §5: the subsystem does not know Lingtai); the recipe's block is
 * structurally assignable to it.
 *
 * **Stopped on every exit.** Ordinary exits (green, red, a typed failure, a defect, an interruption) close the
 * scope, and the scope's finalizer stops the group. A hard `process.exit` does not close it, so a synchronous
 * `exit` listener also `SIGKILL`s the group. A `SIGKILL` of this process cannot be covered.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { Data, Effect, type Scope } from 'effect'

export class EnvironmentFailed extends Data.TaggedError('EnvironmentFailed')<{
  /** `port`, `setup`, `start` or `ready`. */
  readonly step: string
  readonly message: string
  /** The last lines of that step's output. */
  readonly tail: string
  readonly interrupted: boolean
}> {}

/** What an environment is made of. The recipe's `verify.environments.<name>` satisfies it. */
export interface EnvironmentSpec {
  env?: Record<string, string> | undefined
  setup?: string | undefined
  start: string
  ready: string
  seed?: string | undefined
  /** A duration like `120s`, `2m` or `500ms`. */
  timeout: string
}

export interface StartOptions {
  /** Where the commands run: the checkout's top level, joined with the environment's `workdir`. */
  cwd: string
  /** The checkout's top level, which `seed` is a path in. */
  root: string
  /** Keep `{tmp}` instead of removing it at stop. */
  keep?: boolean
  signal?: AbortSignal
  /** Called when `start`'s process ends after the environment was handed over: the application is gone. */
  onExit?: (failure: EnvironmentFailed) => void
  /** Every line of every step's output, as `[step] line`; and the stop's own notes. */
  log?: (line: string) => void
  /**
   * Called synchronously, the moment a step's detached process group exists, so that whoever hosts this can record
   * it somewhere a restart can read: a `SIGKILL` of this process runs no finalizer and no `exit` listener, and the
   * group outlives it. `command` is the group leader's command line as `ps` prints it; `tmp` is the `{tmp}` to remove
   * with it.
   */
  onGroup?: (group: { pgid: number; step: string; command: string; started: string | null; tmp: string }) => void
  /**
   * Called **before** a group is spawned, with the step and `{tmp}`. A `SIGKILL` between the spawn and the first
   * `onGroup` leaves a group no record names; this is the record that exists first, and a restart that finds it
   * with no group beside it does not release the claim. It may throw: the step then fails and nothing is spawned.
   */
  onSpawning?: (spawning: { step: string; tmp: string }) => void
  /** Called once `onGroup` has named the group the preceding `onSpawning` announced, or the spawn gave none. */
  onSpawned?: (step: string) => void
  /** Called once a group `onGroup` named is stopped, or its step has ended with nothing left in it. */
  onGroupGone?: (pgid: number) => void
  /** The names of the variables to carry from this process; the default is `PATH HOME TMPDIR LANG USER LOGNAME`. */
  carry?: readonly string[]
}

export interface RunningEnvironment {
  /** The origin of the expanded `ready` URL. */
  base: string
  /** The absolute path of the seed entry, or null. */
  seed: string | null
  tmp: string
  port: number
  /** The environment the commands ran with, for the seed. */
  processEnv: Record<string, string>
  cwd: string
}

const CARRY = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'LOGNAME'] as const

/** `{tmp}` and `{port}`; any other `{…}` is shell text and is left alone. */
export const expand = (text: string, vars: { tmp: string; port: number }): string =>
  text.replaceAll('{tmp}', vars.tmp).replaceAll('{port}', String(vars.port))

/** The origin of an expanded `ready` URL: the only URL an environment names. */
export const baseOf = (ready: string): string | null => {
  try {
    const url = new URL(ready)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

/** The last `n` non-empty lines of some output. */
export const tailOf = (text: string, n = 40): string =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-n)
    .join('\n')

/** A bounded buffer of one step's output, for the failure's tail. */
export class Tail {
  private text = ''
  push(chunk: string): void {
    this.text += chunk
    if (this.text.length > 65_536) this.text = this.text.slice(-65_536)
  }
  tail(n = 40): string {
    return tailOf(this.text, n)
  }
}

const durationMs = (text: string): number => {
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)$/.exec(text.trim())
  if (m === null) return 120_000
  return Number(m[1]) * { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 }[m[2] as 'ms' | 's' | 'm' | 'h']
}

const listenOn = (port: number): Effect.Effect<number, Error> =>
  Effect.callback<number, Error>((resume) => {
    const server = createServer()
    server.once('error', (e) => resume(Effect.fail(e)))
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      const bound = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resume(Effect.succeed(bound)))
    })
    return Effect.sync(() => {
      server.close()
    })
  })

const alive = (pgid: number): boolean => {
  try {
    process.kill(-pgid, 0)
    return true
  } catch {
    return false
  }
}

/** When a process started, as `ps -o lstart=` prints it: unchanged by an `exec`, unlike its command line. */
export const startedOf = (pid: number): string | null => {
  // A few asks: a `ps` that fails once is not a process that has no start time, and a group recorded without one
  // cannot be told from a stranger's by a restart, which then leaves it running.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C' },
      })
      const said = out.trim().replace(/\s+/g, ' ')
      if (said !== '') return said
    } catch {
      // asked again
    }
  }
  return null
}

const killGroup = (pgid: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(-pgid, signal)
  } catch {
    // already gone
  }
}

const survivorsOf = (pgid: number): string[] => {
  try {
    const out = execFileSync('ps', ['-ax', '-o', 'pid=,pgid=,command='], { encoding: 'utf8' })
    return out
      .split('\n')
      .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null && Number(m[2]) === pgid)
      .map((m) => `${m[1]} ${m[3]}`)
  } catch {
    return []
  }
}

const holderOf = (port: number): string => {
  try {
    const out = execFileSync('lsof', ['-ti', `:${port}`], { encoding: 'utf8' }).trim()
    return out === '' ? '' : ` (held by pid ${out.split('\n').join(', ')})`
  } catch {
    return ''
  }
}

/**
 * The stop: `SIGTERM` to the group, up to five seconds, `SIGKILL`; then name any member still alive and say
 * whether `{port}` can be bound again, which it cannot when something left the group (`setsid`).
 */
const stopGroup = (pgid: number, port: number, note: (line: string) => void): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (alive(pgid)) {
      killGroup(pgid, 'SIGTERM')
      for (let waited = 0; waited < 5_000 && alive(pgid); waited += 50) yield* Effect.sleep(50)
      if (alive(pgid)) killGroup(pgid, 'SIGKILL')
      for (let waited = 0; waited < 1_000 && alive(pgid); waited += 50) yield* Effect.sleep(50)
    }
    for (const member of survivorsOf(pgid)) note(`still alive after stop: ${member}`)
    const free = yield* listenOn(port).pipe(Effect.result)
    if (free._tag === 'Failure') note(`port ${port} still held after stop${holderOf(port)}`)
  })

/** Runs one command to its end in a group of its own; fails with the step and the tail of its output. */
const runStep = (
  step: string,
  command: string,
  where: { cwd: string; env: Record<string, string> },
  timeoutMs: number,
  options: StartOptions,
  tmp: string,
): Effect.Effect<void, EnvironmentFailed> =>
  Effect.callback<void, EnvironmentFailed>((resume) => {
    const tail = new Tail()
    try {
      options.onSpawning?.({ step, tmp })
    } catch (e) {
      resume(
        Effect.fail(
          new EnvironmentFailed({
            step,
            message: `${step} was not started: its process group could not be recorded first: ${e instanceof Error ? e.message : String(e)}`,
            tail: '',
            interrupted: false,
          }),
        ),
      )
      return Effect.void
    }
    const child = spawn('sh', ['-c', command], {
      cwd: where.cwd,
      env: where.env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const pgid = child.pid
    // Recorded before anything else is asked of the system: `startedOf` runs `ps`, and a `SIGKILL` of this process
    // during it must leave a record for a restart to find. The record has no start time yet, which a restart reads as
    // "left, named, claim not released" while the leader is there; the second call completes it.
    const group = { step, command: `sh -c ${command}`, tmp }
    if (pgid !== undefined) options.onGroup?.({ ...group, pgid, started: null })
    options.onSpawned?.(step)
    // A group whose start time cannot be read is one a restart could not safely stop, so it is stopped now and the
    // step fails: nothing is left running that the record could not name.
    const started = pgid === undefined ? null : startedOf(pgid)
    const unrecordable = pgid !== undefined && started === null
    if (pgid !== undefined && started !== null) options.onGroup?.({ ...group, pgid, started })
    if (unrecordable) killGroup(pgid, 'SIGKILL')
    // The group is only forgotten once nothing is left in it: a setup that backgrounds a worker still owns it.
    const forget = (): void => {
      if (pgid !== undefined && !alive(pgid)) options.onGroupGone?.(pgid)
    }
    let timedOut = false
    const feed = (chunk: Buffer): void => {
      const text = chunk.toString()
      tail.push(text)
      for (const line of text.split('\n')) if (line !== '') options.log?.(`[${step}] ${line}`)
    }
    child.stdout?.on('data', feed)
    child.stderr?.on('data', feed)
    const fail = (message: string): void =>
      resume(
        Effect.fail(
          new EnvironmentFailed({ step, message, tail: tail.tail(), interrupted: options.signal?.aborted === true }),
        ),
      )
    if (unrecordable)
      fail(`${step} was stopped: its start time could not be read, so a restart could not tell its group`)
    const timer = setTimeout(() => {
      timedOut = true
      if (pgid !== undefined) killGroup(pgid, 'SIGKILL')
    }, timeoutMs)
    const onAbort = (): void => {
      if (pgid !== undefined) killGroup(pgid, 'SIGKILL')
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })
    child.once('error', (e) => {
      clearTimeout(timer)
      fail(`${step} did not start: ${e.message}`)
    })
    // The step is over when the process exits, not when its stdio closes: a descendant that keeps stdout or
    // stderr open holds `close` back. The output gets a moment to drain after `exit`, then the step ends.
    let ended = false
    const end = (code: number | null): void => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      forget()
      if (code === 0) resume(Effect.void)
      else if (timedOut) fail(`${step} did not finish within ${timeoutMs / 1000}s`)
      else fail(`${step} exited ${code === null ? 'on a signal' : code}`)
    }
    child.once('exit', (code) => {
      setTimeout(() => end(code), 100)
    })
    child.once('close', end)
    return Effect.sync(() => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      if (pgid !== undefined) killGroup(pgid, 'SIGKILL')
      forget()
    })
  })

/**
 * Sets an environment up and keeps it up until the scope closes. Fails with `EnvironmentFailed` — never a red —
 * when `setup` fails, `start` exits, or `ready` does not answer in `timeout`.
 */
export const startEnvironment = (
  spec: EnvironmentSpec,
  options: StartOptions,
): Effect.Effect<RunningEnvironment, EnvironmentFailed, Scope.Scope> =>
  Effect.gen(function* () {
    const note = (line: string): void => options.log?.(line)
    const timeoutMs = durationMs(spec.timeout)

    const port = yield* listenOn(0).pipe(
      Effect.mapError(
        (e) =>
          new EnvironmentFailed({ step: 'port', message: `no free port: ${e.message}`, tail: '', interrupted: false }),
      ),
    )
    const tmp = yield* Effect.acquireRelease(
      Effect.sync(() => mkdtempSync(join(tmpdir(), 'lingtai-env-'))),
      (dir) =>
        Effect.sync(() => {
          if (options.keep === true) note(`kept ${dir}`)
          else rmSync(dir, { recursive: true, force: true })
        }),
    )
    const vars = { tmp, port }
    const env: Record<string, string> = {}
    for (const name of options.carry ?? CARRY) {
      const value = process.env[name]
      if (value) env[name] = value
    }
    for (const [key, value] of Object.entries(spec.env ?? {})) env[key] = expand(value, vars)
    const where = { cwd: options.cwd, env }

    if (spec.setup !== undefined) yield* runStep('setup', expand(spec.setup, vars), where, timeoutMs, options, tmp)

    const ready = expand(spec.ready, vars)
    const base = baseOf(ready)
    if (base === null) {
      return yield* Effect.fail(
        new EnvironmentFailed({
          step: 'ready',
          message: `ready is "${ready}", which is not an http(s) URL`,
          tail: '',
          interrupted: false,
        }),
      )
    }

    const startTail = new Tail()
    let exit: { code: number | null; error?: string } | null = null
    let handedOver = false
    const exitFailure = (ended: { code: number | null; error?: string }, where: string): EnvironmentFailed =>
      new EnvironmentFailed({
        step: 'start',
        message:
          ended.error !== undefined
            ? `start did not start: ${ended.error}`
            : `start exited ${ended.code === null ? 'on a signal' : ended.code} ${where}`,
        tail: startTail.tail(),
        interrupted: false,
      })
    yield* Effect.try({
      try: () => options.onSpawning?.({ step: 'start', tmp }),
      catch: (e) =>
        new EnvironmentFailed({
          step: 'start',
          message: `start was not started: its process group could not be recorded first: ${e instanceof Error ? e.message : String(e)}`,
          tail: '',
          interrupted: false,
        }),
    })
    const child: ChildProcess = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const c = spawn('sh', ['-c', expand(spec.start, vars)], {
          cwd: where.cwd,
          env,
          detached: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        const feed = (chunk: Buffer): void => {
          const text = chunk.toString()
          startTail.push(text)
          for (const line of text.split('\n')) if (line !== '') options.log?.(`[start] ${line}`)
        }
        c.stdout?.on('data', feed)
        c.stderr?.on('data', feed)
        if (c.pid === undefined) options.onSpawned?.('start')
        if (c.pid !== undefined) {
          // Recorded before `ps` is run, as in `runStep`: the record exists the moment the group does.
          const group = { pgid: c.pid, step: 'start', command: `sh -c ${expand(spec.start, vars)}`, tmp }
          options.onGroup?.({ ...group, started: null })
          options.onSpawned?.('start')
          const started = startedOf(c.pid)
          if (started === null) {
            // Not recordable, so not left running: a restart could not tell this group from a stranger's.
            killGroup(c.pid, 'SIGKILL')
            exit = { code: null, error: 'its start time could not be read, so a restart could not tell its group' }
          } else options.onGroup?.({ ...group, started })
        }
        // A spawn that fails (ENOENT for a missing workdir) emits `error` and `close` but never `exit`.
        c.once('error', (e) => {
          startTail.push(`${e.message}\n`)
          if (exit !== null) return
          exit = { code: null, error: e.message }
          if (handedOver) options.onExit?.(exitFailure(exit, 'while the run was using it'))
        })
        // `exit`, not `close`: a descendant holding stdout or stderr open delays `close` past the process's end.
        c.once('exit', (code) => {
          if (exit !== null) return
          exit = { code }
          if (handedOver) options.onExit?.(exitFailure(exit, 'while the run was using it'))
        })
        return c
      }),
      (c) => {
        const pgid = c.pid
        if (pgid === undefined) return Effect.void
        return stopGroup(pgid, port, note).pipe(Effect.ensuring(Effect.sync(() => options.onGroupGone?.(pgid))))
      },
    )
    // A hard `process.exit` does not close the scope: this listener is what kills the group then.
    const pgid = child.pid
    if (pgid !== undefined) {
      const onHardExit = (): void => killGroup(pgid, 'SIGKILL')
      process.on('exit', onHardExit)
      yield* Effect.addFinalizer(() => Effect.sync(() => process.off('exit', onHardExit)))
    }

    const deadline = Date.now() + timeoutMs
    for (;;) {
      if (options.signal?.aborted === true) {
        return yield* Effect.fail(
          new EnvironmentFailed({ step: 'ready', message: 'interrupted', tail: startTail.tail(), interrupted: true }),
        )
      }
      if (exit !== null)
        return yield* Effect.fail(exitFailure(exit as { code: number | null; error?: string }, 'before ready answered'))
      const answered = yield* Effect.tryPromise({
        try: () => fetch(ready, { signal: AbortSignal.timeout(2_000), redirect: 'manual' }),
        catch: (e) => e,
      }).pipe(
        Effect.map(() => true),
        Effect.catch(() => Effect.succeed(false)),
      )
      if (answered) {
        // An answer is only the application's if `start` is still running once it has had a moment to lose a
        // port race (EADDRINUSE): whoever answered may be another process, so exit during or just after the
        // request fails the start.
        yield* Effect.sleep(300)
        if (exit !== null)
          return yield* Effect.fail(exitFailure(exit as { code: number | null; error?: string }, 'as ready answered'))
        break
      }
      if (Date.now() >= deadline) {
        return yield* Effect.fail(
          new EnvironmentFailed({
            step: 'ready',
            message: `${ready} did not answer within ${timeoutMs / 1000}s`,
            tail: startTail.tail(),
            interrupted: false,
          }),
        )
      }
      yield* Effect.sleep(500)
    }

    handedOver = true
    return {
      base,
      seed: spec.seed === undefined ? null : resolve(options.root, spec.seed),
      tmp,
      port,
      processEnv: env,
      cwd: where.cwd,
    }
  })
