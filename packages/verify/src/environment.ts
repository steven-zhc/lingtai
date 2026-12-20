/**
 * An environment cases run in (ADR 0132 §6, #1644, #1695): a fresh `{run:dir}` and a port for each name in
 * `ports`, `setup`, `start`, a wait for every `ready`, and — when the scope closes, however it closes — a stop that kills the process group and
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
import { lookup } from 'node:dns/promises'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, isIPv6 } from 'node:net'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'

import { Data, Effect, type Scope } from 'effect'

import { type PortWant, expand, parsePortValue } from './placeholders.ts'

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
  /** Run before every case but the first: returns the data to what `setup` left, without restarting `start`. */
  reset?: string | undefined
  /** Run once when the environment stops, after `start` is stopped and on a failure too; a failure of it is only logged. */
  clean?: string | undefined
  /** Each name's port: `free`, a number, or either marked `/tcp` (`./placeholders.ts`). */
  ports?: Record<string, number | string> | undefined
  start: string
  /** A URL or a list of them: the run starts once every one has answered. */
  ready: string | readonly string[]
  /** Where the browser starts. When absent, the origin of the first `ready`. */
  open?: string | undefined
  /** A duration like `120s`, `2m` or `500ms`. */
  timeout: string
}

export interface StartOptions {
  /** Where the commands run: the checkout's top level, joined with the environment's `workdir`. */
  cwd: string
  /** The checkout's top level. */
  root: string
  /** Keep `{run:dir}` instead of removing it at stop. */
  keep?: boolean
  signal?: AbortSignal
  /** Called when `start`'s process ends after the environment was handed over: the application is gone. */
  onExit?: (failure: EnvironmentFailed) => void
  /** Every line of every step's output, as `[step] line`; and the stop's own notes. */
  log?: (line: string) => void
  /**
   * Called synchronously, the moment a step's detached process group exists, so that whoever hosts this can record
   * it somewhere a restart can read: a `SIGKILL` of this process runs no finalizer and no `exit` listener, and the
   * group outlives it. `command` is the group leader's command line as `ps` prints it; `tmp` is the `{run:dir}` to
   * remove with it. The key keeps its old name: the records on disk were written under it, and a restart reads them.
   */
  onGroup?: (group: { pgid: number; step: string; command: string; started: string | null; tmp: string }) => void
  /**
   * Called **before** a group is spawned, with the step and `{run:dir}` (as `tmp`). A `SIGKILL` between the spawn and the first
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
  /**
   * `open` when given, else the origin of the first expanded `ready` URL. It is the address a case's `open` path
   * resolves against: `/x` is on its origin, `x` relative to it.
   */
  base: string
  /** `{run:dir}`. */
  dir: string
  /** The port each name got, and whether it is not HTTP. */
  ports: Record<string, { port: number; tcp: boolean }>
  /** The environment the commands ran with. */
  processEnv: Record<string, string>
  cwd: string
  /** The spec's `reset` as a step, or null when it declares none. It is recorded like `setup` is. */
  reset: Effect.Effect<void, EnvironmentFailed> | null
}

/**
 * Where a run's directory is made. The sandbox runtime makes `/tmp/claude` and `/private/tmp/claude` writable for every
 * run and the seed shell denies them, so a run directory inside either could not be left writable alone: a `TMPDIR`
 * that is one of them (or under one) gets `/tmp` for the run directory and keeps its other use.
 */
export const runDirParent = (tmp: string): string =>
  ['/tmp/claude', '/private/tmp/claude'].some((d) => tmp === d || tmp.startsWith(`${d}${sep}`)) ? '/tmp' : tmp

/** The names carried from this process into every command of an environment, `setup`, `start` and a seed's shell alike. */
export const CARRY = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'LOGNAME'] as const

/**
 * The variables the environment's commands get: the carried names that are set, and the environment's own `env`
 * expanded. Nothing else of `source` reaches them — no `LINGTAI_*` name and no runtime credential, whatever the
 * conductor's process holds.
 */
export const variablesOf = (
  declared: Readonly<Record<string, string>> | undefined,
  vars: { dir: string; ports: Readonly<Record<string, number>> },
  carry: readonly string[] = CARRY,
  source: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> => {
  const env: Record<string, string> = {}
  for (const name of carry) {
    const value = source[name]
    if (value) env[name] = value
  }
  for (const [key, value] of Object.entries(declared ?? {})) env[key] = expand(value, vars)
  return env
}

/** The origin of an expanded `ready` URL. */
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

/** A duration like `120s`, `2m` or `500ms` in milliseconds; two minutes when it is none of those. */
export const durationMs = (text: string): number => {
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)$/.exec(text.trim())
  if (m === null) return 120_000
  return Number(m[1]) * { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 }[m[2] as 'ms' | 's' | 'm' | 'h']
}

/** A port bound on 127.0.0.1 and held until `close`. */
export interface Probe {
  port: number
  close: () => Promise<void>
}

/** Binds `port` (0 for any) and keeps listening, so that nothing else — including the next probe — gets it. */
const bindOn = (port: number): Effect.Effect<Probe, Error> =>
  Effect.callback<Probe, Error>((resume) => {
    const server = createServer()
    server.once('error', (e) => resume(Effect.fail(e)))
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      const bound = typeof address === 'object' && address !== null ? address.port : 0
      let closed: Promise<void> | null = null
      const close = (): Promise<void> => (closed ??= new Promise<void>((done) => server.close(() => done())))
      resume(Effect.succeed({ port: bound, close }))
    })
    return Effect.sync(() => {
      server.close()
    })
  })

/** Whether `port` can be bound now. */
const listenOn = (port: number): Effect.Effect<number, Error> =>
  bindOn(port).pipe(Effect.flatMap((probe) => Effect.promise(() => probe.close()).pipe(Effect.map(() => probe.port))))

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

/** Who listens where a URL's host and `port` point, as `lsof` and `ps` say it. */
export type Ownership = { owned: true } | { owned: false; stranger: number } | { owned: false; unknown: string }

const WILDCARD = new Set(['*', '0.0.0.0', '[::]'])

/**
 * The numeric addresses `lsof` may print for a URL's host: the host itself when it is one, else what the system
 * resolves it to (`localhost`, `/etc/hosts`, DNS), IPv6 in the brackets `lsof` writes. Empty when it does not resolve.
 */
export const addressesOf = (host: string): Effect.Effect<string[]> =>
  Effect.tryPromise({
    try: () => lookup(host.replace(/^\[|\]$/g, ''), { all: true }),
    catch: (e) => e,
  }).pipe(
    Effect.map((found) =>
      [...new Set([host.replace(/^\[|\]$/g, ''), ...found.map((a) => a.address)])].map((a) =>
        isIPv6(a) ? `[${a}]` : a,
      ),
    ),
    Effect.catch(() => Effect.succeed([] as string[])),
  )

/**
 * Whether the listeners that answer `host`:`port` — those bound to that address or to every address, and no other
 * address on the machine — are all in group `pgid`, and at least one is. Anything it cannot establish (no `lsof`,
 * no `ps`, a listener gone between the two, nobody of the group listening yet) is `unknown`, never owned.
 */
export const ownershipOf = (host: string, port: number, pgid: number, resolved: readonly string[] = []): Ownership => {
  const addresses = new Set<string>(host === 'localhost' ? ['127.0.0.1', '[::1]'] : [host])
  for (const a of resolved) addresses.add(a)
  try {
    const out = execFileSync('lsof', ['-nP', '-F', 'pn', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' })
    const pids = new Set<number>()
    let pid = 0
    for (const line of out.split('\n')) {
      if (line.startsWith('p')) pid = Number(line.slice(1))
      else if (line.startsWith('n') && Number.isInteger(pid) && pid > 0) {
        const name = line.slice(1)
        const at = name.lastIndexOf(':')
        if (at < 0 || name.slice(at + 1) !== String(port)) continue
        const address = name.slice(0, at)
        if (WILDCARD.has(address) || addresses.has(address)) pids.add(pid)
      }
    }
    let mine = false
    for (const p of pids) {
      const group = Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(p)], { encoding: 'utf8' }).trim())
      if (!Number.isInteger(group)) return { owned: false, unknown: `no process group for pid ${p}` }
      if (group !== pgid) return { owned: false, stranger: p }
      mine = true
    }
    return mine ? { owned: true } : { owned: false, unknown: `no listener of start's group on ${host}:${port}` }
  } catch (e) {
    return { owned: false, unknown: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * The stop: `SIGTERM` to the group, up to five seconds, `SIGKILL`; then name any member still alive and say
 * whether each port can be bound again, which it cannot when something left the group (`setsid`).
 */
const stopGroup = (pgid: number, ports: readonly number[], note: (line: string) => void): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (alive(pgid)) {
      killGroup(pgid, 'SIGTERM')
      for (let waited = 0; waited < 5_000 && alive(pgid); waited += 50) yield* Effect.sleep(50)
      if (alive(pgid)) killGroup(pgid, 'SIGKILL')
      for (let waited = 0; waited < 1_000 && alive(pgid); waited += 50) yield* Effect.sleep(50)
    }
    for (const member of survivorsOf(pgid)) note(`still alive after stop: ${member}`)
    for (const port of ports) {
      const free = yield* listenOn(port).pipe(Effect.result)
      if (free._tag === 'Failure') note(`port ${port} still held after stop${holderOf(port)}`)
    }
  })

/**
 * The ports an environment declares, taken together: every probe stays bound until each name has its number, so two
 * names never get the same one (the system hands out distinct ports to sockets that are open at once), and a number
 * wanted later finds an earlier `free` probe holding it. A number that cannot be bound is replaced by a free port
 * and `note` says so; nothing is locked. The probes stay bound until the returned `release` runs — the caller runs it
 * only as `start` is about to be spawned, so that nothing else takes a number while `setup` runs. Fails with the sentence of the first `ports` value that is not one.
 */
export const takePorts = (
  declared: Readonly<Record<string, number | string>>,
  bind: (port: number) => Effect.Effect<Probe, Error>,
  note: (line: string) => void,
): Effect.Effect<{ ports: Record<string, { port: number; tcp: boolean }>; release: Effect.Effect<void> }, Error> =>
  Effect.gen(function* () {
    const probes: Probe[] = []
    const taken: Record<string, { port: number; tcp: boolean }> = {}
    const release = Effect.promise(() => Promise.all(probes.map((p) => p.close())).then(() => undefined))
    yield* Effect.gen(function* () {
      for (const [name, value] of Object.entries(declared)) {
        const parsed: PortWant | string = parsePortValue(value)
        if (typeof parsed === 'string') return yield* Effect.fail(new Error(`ports.${name}: ${parsed}`))
        let probe: Probe | null = null
        if (parsed.want !== 'free') {
          const wanted = yield* bind(parsed.want).pipe(Effect.result)
          if (wanted._tag === 'Success') probe = wanted.success
        }
        if (probe === null) {
          probe = yield* bind(0)
          if (parsed.want !== 'free')
            note(`port ${name}: ${parsed.want} is held${holderOf(parsed.want)}, using ${probe.port}`)
        }
        probes.push(probe)
        taken[name] = { port: probe.port, tcp: parsed.tcp }
      }
    }).pipe(Effect.onError(() => release))
    return { ports: taken, release }
  })

/** What a group of its own did: it ran and ended, or it was refused before or just after it began, with the sentence. */
export type Ran = { kind: 'exited'; exitCode: number | null; timedOut: boolean } | { kind: 'refused'; message: string }

/** What `runGrouped` calls on the host, the same as `StartOptions`' own. */
export type GroupHooks = Pick<StartOptions, 'signal' | 'onSpawning' | 'onSpawned' | 'onGroup' | 'onGroupGone'>

/**
 * Runs `argv` to its end in a process group of its own, recorded with the hooks the moment it exists, `SIGKILL`ed
 * whole at `timeoutMs` and on abort, and every chunk of its output handed to `onOutput`. It never fails: a non-zero
 * exit is `exited`, and a group that could not be recorded or a spawn that failed is `refused` with a sentence in
 * `step`'s own words. `setup` and a `given:` line's shell are both this.
 */
export const runGrouped = (
  step: string,
  argv: readonly [string, ...string[]],
  where: { cwd: string; env: Record<string, string> },
  timeoutMs: number,
  hooks: GroupHooks,
  tmp: string,
  onOutput: (chunk: string, stream: 'stdout' | 'stderr') => void,
): Effect.Effect<Ran> =>
  Effect.callback<Ran>((resume) => {
    try {
      hooks.onSpawning?.({ step, tmp })
    } catch (e) {
      resume(
        Effect.succeed({
          kind: 'refused',
          message: `${step} was not started: its process group could not be recorded first: ${e instanceof Error ? e.message : String(e)}`,
        }),
      )
      return Effect.void
    }
    const [file, ...args] = argv
    const child = spawn(file, args, {
      cwd: where.cwd,
      // Next's types, which the board's program loads, make `NODE_ENV` required of a `ProcessEnv`.
      env: where.env as NodeJS.ProcessEnv,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const pgid = child.pid
    // Recorded before anything else is asked of the system: `startedOf` runs `ps`, and a `SIGKILL` of this process
    // during it must leave a record for a restart to find. The record has no start time yet, which a restart reads as
    // "left, named, claim not released" while the leader is there; the second call completes it.
    const group = { step, command: argv.join(' '), tmp }
    if (pgid !== undefined) hooks.onGroup?.({ ...group, pgid, started: null })
    hooks.onSpawned?.(step)
    // A group whose start time cannot be read is one a restart could not safely stop, so it is stopped now and the
    // step is refused: nothing is left running that the record could not name.
    const started = pgid === undefined ? null : startedOf(pgid)
    const unrecordable = pgid !== undefined && started === null
    if (pgid !== undefined && started !== null) hooks.onGroup?.({ ...group, pgid, started })
    if (unrecordable) killGroup(pgid, 'SIGKILL')
    // The group is only forgotten once nothing is left in it: a setup that backgrounds a worker still owns it.
    const forget = (): void => {
      if (pgid !== undefined && !alive(pgid)) hooks.onGroupGone?.(pgid)
    }
    let timedOut = false
    child.stdout?.on('data', (chunk: Buffer) => onOutput(chunk.toString(), 'stdout'))
    child.stderr?.on('data', (chunk: Buffer) => onOutput(chunk.toString(), 'stderr'))
    if (unrecordable) {
      resume(
        Effect.succeed({
          kind: 'refused',
          message: `${step} was stopped: its start time could not be read, so a restart could not tell its group`,
        }),
      )
    }
    const timer = setTimeout(() => {
      timedOut = true
      if (pgid !== undefined) killGroup(pgid, 'SIGKILL')
    }, timeoutMs)
    const onAbort = (): void => {
      if (pgid !== undefined) killGroup(pgid, 'SIGKILL')
    }
    hooks.signal?.addEventListener('abort', onAbort, { once: true })
    child.once('error', (e) => {
      clearTimeout(timer)
      resume(Effect.succeed({ kind: 'refused', message: `${step} did not start: ${e.message}` }))
    })
    // The step is over when the process exits, not when its stdio closes: a descendant that keeps stdout or
    // stderr open holds `close` back. The output gets a moment to drain after `exit`, then the step ends.
    let ended = false
    const end = (code: number | null): void => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      hooks.signal?.removeEventListener('abort', onAbort)
      forget()
      resume(Effect.succeed({ kind: 'exited', exitCode: code, timedOut }))
    }
    child.once('exit', (code) => {
      setTimeout(() => end(code), 100)
    })
    child.once('close', end)
    return Effect.sync(() => {
      clearTimeout(timer)
      hooks.signal?.removeEventListener('abort', onAbort)
      if (pgid !== undefined) killGroup(pgid, 'SIGKILL')
      forget()
    })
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
  Effect.gen(function* () {
    const tail = new Tail()
    const ran = yield* runGrouped(step, ['sh', '-c', command], where, timeoutMs, options, tmp, (text) => {
      tail.push(text)
      for (const line of text.split('\n')) if (line !== '') options.log?.(`[${step}] ${line}`)
    })
    const failed = (message: string): EnvironmentFailed =>
      new EnvironmentFailed({ step, message, tail: tail.tail(), interrupted: options.signal?.aborted === true })
    if (ran.kind === 'refused') {
      // Nothing of a refused step's output is worth a tail, but a spawn that failed has said nothing at all.
      return yield* Effect.fail(failed(ran.message))
    }
    if (ran.exitCode === 0) return
    if (ran.timedOut) return yield* Effect.fail(failed(`${step} did not finish within ${timeoutMs / 1000}s`))
    return yield* Effect.fail(failed(`${step} exited ${ran.exitCode === null ? 'on a signal' : ran.exitCode}`))
  })

/** `12.3s` below a minute, `4m 01s` from a minute up. */
export const elapsedText = (ms: number): string => {
  if (ms < 60_000) return `${(Math.max(0, ms) / 1000).toFixed(1)}s`
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`
}

/**
 * Says `before`, runs `run`, and on success says `<what> done in <t>`. A failure or an interruption says nothing more:
 * the caller's own failure line is the one word on it. `succeeded` is for a `run` that reports its own failure as a
 * value rather than in the failure channel: when it answers false no done line is said. Touches no process and no
 * clock of its own.
 */
export const announced = <A, E, R>(
  before: string,
  what: string,
  run: Effect.Effect<A, E, R>,
  say: (line: string) => void,
  now: () => number,
  succeeded: (result: A) => boolean = () => true,
): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    say(before)
    const started = now()
    return run.pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          if (succeeded(result)) say(`${what} done in ${elapsedText(now() - started)}`)
        }),
      ),
    )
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

    const { ports: taken, release: releasePorts } = yield* takePorts(spec.ports ?? {}, bindOn, note).pipe(
      Effect.mapError(
        (e) =>
          new EnvironmentFailed({ step: 'port', message: `no free port: ${e.message}`, tail: '', interrupted: false }),
      ),
    )
    yield* Effect.addFinalizer(() => releasePorts)
    const tmp = yield* Effect.acquireRelease(
      Effect.sync(() => mkdtempSync(join(runDirParent(tmpdir()), 'lingtai-env-'))),
      (dir) =>
        Effect.sync(() => {
          if (options.keep === true) note(`kept ${dir}`)
          else rmSync(dir, { recursive: true, force: true })
        }),
    )
    const vars = {
      dir: tmp,
      ports: Object.fromEntries(Object.entries(taken).map(([name, t]) => [name, t.port])),
    }
    const env = variablesOf(spec.env, vars, options.carry ?? CARRY)
    const where = { cwd: options.cwd, env }

    // Registered after `{run:dir}` and before `setup`, so that on close it runs after `start` is stopped, while
    // `{run:dir}` still exists, and when `setup`, `start` or `ready` failed partway. It runs without the run's
    // signal: an interruption has already aborted it, and `clean` is owed to what lies outside `{run:dir}`.
    if (spec.clean !== undefined) {
      const clean = spec.clean
      yield* Effect.addFinalizer(() => {
        const { signal: _signal, ...unsignalled } = options
        return runStep('clean', expand(clean, vars), where, timeoutMs, unsignalled, tmp).pipe(
          Effect.catch((e) => Effect.sync(() => note(`clean failed: ${e.message}`))),
        )
      })
    }

    if (spec.setup !== undefined) {
      const setup = expand(spec.setup, vars)
      yield* announced(`setup: ${setup}`, 'setup', runStep('setup', setup, where, timeoutMs, options, tmp), note, () =>
        Date.now(),
      )
    }

    const readies = (typeof spec.ready === 'string' ? [spec.ready] : [...spec.ready]).map((url) => expand(url, vars))
    const opened = spec.open === undefined ? null : expand(spec.open, vars)
    for (const [field, url] of [
      ...readies.map((u) => ['ready', u] as const),
      ...(opened === null ? [] : [['open', opened] as const]),
    ]) {
      if (baseOf(url) === null) {
        return yield* Effect.fail(
          new EnvironmentFailed({
            step: 'ready',
            message: `${field} is "${url}", which is not an http(s) URL`,
            tail: '',
            interrupted: false,
          }),
        )
      }
    }
    const base = opened ?? baseOf(readies[0]!)!

    const startTail = new Tail()
    let exit: { code: number | null; error?: string } | null = null
    let handedOver = false
    // Set before `start` is stopped on purpose: a stop between two cases is not the application dying.
    let stopping = false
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
    // Held until here, through `setup`: a probe released earlier is a number another run can take while this one builds.
    yield* releasePorts
    const child: ChildProcess = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const c = spawn('sh', ['-c', expand(spec.start, vars)], {
          cwd: where.cwd,
          env: env as NodeJS.ProcessEnv,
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
          if (handedOver && !stopping) options.onExit?.(exitFailure(exit, 'while the run was using it'))
        })
        // `exit`, not `close`: a descendant holding stdout or stderr open delays `close` past the process's end.
        c.once('exit', (code) => {
          if (exit !== null) return
          exit = { code }
          if (handedOver && !stopping) options.onExit?.(exitFailure(exit, 'while the run was using it'))
        })
        return c
      }),
      (c) => {
        const pgid = c.pid
        if (pgid === undefined) return Effect.void
        stopping = true
        return stopGroup(pgid, Object.values(vars.ports), note).pipe(
          Effect.ensuring(Effect.sync(() => options.onGroupGone?.(pgid))),
        )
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
    const waiting = new Set(readies)
    for (;;) {
      if (options.signal?.aborted === true) {
        return yield* Effect.fail(
          new EnvironmentFailed({ step: 'ready', message: 'interrupted', tail: startTail.tail(), interrupted: true }),
        )
      }
      if (exit !== null)
        return yield* Effect.fail(exitFailure(exit as { code: number | null; error?: string }, 'before ready answered'))
      // Every pending URL is asked at once, each for no longer than the time left, so the one deadline holds
      // however many there are, and an abort is seen within the round.
      const left = Math.max(1, Math.min(2_000, deadline - Date.now()))
      const answers = yield* Effect.forEach(
        [...waiting],
        (url) =>
          Effect.tryPromise({
            try: () =>
              fetch(url, {
                signal:
                  options.signal === undefined
                    ? AbortSignal.timeout(left)
                    : AbortSignal.any([AbortSignal.timeout(left), options.signal]),
                redirect: 'manual',
              }),
            catch: (e) => e,
          }).pipe(
            Effect.map(() => true),
            Effect.catch(() => Effect.succeed(false)),
            Effect.map((answered) => [url, answered] as const),
          ),
        { concurrency: 'unbounded' },
      )
      for (const [url, answered] of answers) if (answered) waiting.delete(url)
      if (waiting.size === 0) {
        // An answer is only the application's if `start` is still running once it has had a moment to lose a
        // port race (EADDRINUSE): whoever answered may be another process, so exit during or just after the
        // request fails the start.
        yield* Effect.sleep(300)
        if (exit !== null)
          return yield* Effect.fail(exitFailure(exit as { code: number | null; error?: string }, 'as ready answered'))
        // The answer is this start's only if every listener that answers a declared port a `ready` URL names is in
        // its group, and one is: between the probes' release and `start`'s bind another run may have taken the number.
        // What cannot be established fails the start rather than passing it.
        for (const url of readies) {
          const parsedUrl = new URL(url)
          const named = Number(parsedUrl.port)
          if (!Object.values(vars.ports).includes(named)) continue
          const resolved = yield* addressesOf(parsedUrl.hostname)
          const who: Ownership =
            pgid === undefined
              ? { owned: false, unknown: 'start has no process group' }
              : ownershipOf(parsedUrl.hostname, named, pgid, resolved)
          if (who.owned) continue
          return yield* Effect.fail(
            new EnvironmentFailed({
              step: 'ready',
              message:
                'stranger' in who
                  ? `${url} was answered by another process (pid ${who.stranger}), not by start: port ${named} was taken by it`
                  : `${url} answered, but who answered could not be established (${who.unknown})`,
              tail: startTail.tail(),
              interrupted: false,
            }),
          )
        }
        break
      }
      if (Date.now() >= deadline) {
        return yield* Effect.fail(
          new EnvironmentFailed({
            step: 'ready',
            message: `${[...waiting].join(', ')} did not answer within ${timeoutMs / 1000}s`,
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
      dir: tmp,
      ports: taken,
      processEnv: env,
      cwd: where.cwd,
      reset:
        spec.reset === undefined ? null : runStep('reset', expand(spec.reset, vars), where, timeoutMs, options, tmp),
    }
  })
