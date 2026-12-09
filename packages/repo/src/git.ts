/**
 * Running git, and where Lingtai keeps what it clones.
 *
 * **The integrator never uses your checkout.** A worktree cut from a clone
 * Lingtai owns is the blast radius; the operator's own working copy is not
 * touched, read or written. Uncommitted work in it is what made a merge fail
 * with no log, no comment and no label — five re-runs and about $29 on #58/#59.
 */
import { execFile } from 'node:child_process'

import { type PortFailure, type PortKind, type PortSeen } from '@lingtai/domain'
import { BOARD_RETRY_POLICY, OnRetry, retryPort, RetryPolicy } from '@lingtai/env'
import { Context, Data, Effect } from 'effect'

import { holdsMirrorPermit } from './mirror-lock.ts'

/**
 * A token, or something that will produce a current one.
 *
 * The function form is what real runs use. An installation token lasts an hour
 * and a run may last two, so anything holding a string taken at the start is
 * holding something that expires before the integrator pushes. The string form
 * stays for tests, which do not talk to GitHub at all. An Effect is the function
 * form for a caller that already works in Effects: a description, run again on
 * every invocation, so it is never resolved once and passed on as a string.
 */
export type TokenSource = string | (() => Promise<string>) | Effect.Effect<string, unknown>

export interface GitRunOptions {
  cwd?: string
  /** Preserve leading and trailing whitespace for blob content and line positions. */
  trimOutput?: boolean
  /**
   * An installation token, passed through `GIT_CONFIG_*` environment variables
   * rather than on the command line or in `.git/config`.
   *
   * argv is visible in `ps`; `.git/config` outlives the run and would be
   * readable from inside the worktree by the agent itself. The environment of a
   * single child process is neither.
   */
  token?: TokenSource
  env?: NodeJS.ProcessEnv
  /** Kills the child when it aborts; the promise then rejects. */
  signal?: AbortSignal
  /** Written to the child's standard input, which is then closed (`hash-object --stdin`). */
  input?: string
}

/**
 * The subcommands that talk to a remote, and so the only ones that are given a
 * token. An allowlist: a command nobody listed runs without asking for one.
 * The subcommand must be `args[0]`; a global option before it (`-C dir fetch`)
 * is not skipped, and such a call runs unauthenticated and fails loudly
 * (`GIT_TERMINAL_PROMPT=0`).
 */
const REMOTE_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'fetch',
  'push',
  'clone',
  'ls-remote',
  'pull',
  'remote',
  'submodule',
])

/**
 * What `git` is spawned with.
 *
 * `guarded` is that the caller gave a token *source*, resolved or not: the call
 * then runs with `core.hooksPath=/dev/null`, so no code from the managed
 * repository (a husky `pre-push`, `pre-commit`, `post-checkout`) runs. The
 * conductor's local `commit`/`checkout`/`merge` through `gitHere` rely on that
 * though they never fetch a token. The `-c` is argv and carries no secret; git
 * reads it only before the subcommand, so it goes first.
 *
 * A truthy `token` adds the auth header, in the child's environment only.
 */
export function gitInvocation(
  args: string[],
  { guarded, token }: { guarded: boolean; token: string | undefined },
  baseEnv: NodeJS.ProcessEnv,
): { args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...baseEnv }
  let argv = args
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
    env['GIT_CONFIG_COUNT'] = '1'
    env['GIT_CONFIG_KEY_0'] = 'http.https://github.com/.extraheader'
    env['GIT_CONFIG_VALUE_0'] = `AUTHORIZATION: basic ${basic}`
  }
  if (guarded) argv = ['-c', 'core.hooksPath=/dev/null', ...args]
  // Never prompt: a hung credential prompt inside a daemon is indistinguishable
  // from a slow clone.
  env['GIT_TERMINAL_PROMPT'] = '0'
  // English stderr, so `classify`'s git rows (`@lingtai/domain`) read git's words (#1029).
  env['LC_ALL'] = 'C'
  return { args: argv, env }
}

/**
 * The token for one invocation: the source is run, per invocation, only for a
 * subcommand that talks to a remote. Any other subcommand never touches it, so a
 * purely local command cannot fail or stall on a token fetch (#1576).
 */
export const tokenFor = (
  args: readonly string[],
  source: TokenSource | undefined,
): Effect.Effect<string | undefined, RepoFailed> => {
  if (!REMOTE_SUBCOMMANDS.has(args[0] ?? '')) return Effect.succeed(undefined)
  const fail = (err: unknown) =>
    new RepoFailed({
      operation: `git ${args[0] ?? ''}`,
      detail: err instanceof Error ? err.message : String(err),
      command: args,
      exitCode: null,
      tokenFailed: true,
    })
  // Tested before `typeof … === 'function'`, so this never depends on whether an Effect is callable.
  return Effect.isEffect(source)
    ? source.pipe(Effect.mapError(fail))
    : typeof source === 'function'
      ? Effect.tryPromise({ try: () => source(), catch: fail })
      : Effect.succeed(source)
}

/**
 * Anything this package could not do to a repository, in a channel a caller
 * can see.
 *
 * [0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md): the
 * point of the conversion is not that `git` returns an `Effect` — it is that a
 * caller's type says this can fail. `Effect.promise` erases exactly that, which
 * is why the seam it was holding stopped one frame in.
 *
 * One error for the package rather than one per function: the *operation* is a
 * field, so a new call site adds a value and not a type.
 */
export class RepoFailed extends Data.TaggedError('RepoFailed')<{
  /** `git fetch`, `provision`, `integrate` — what was being attempted. */
  readonly operation: string
  readonly detail: string
  /** The argv as passed, without the `-c core.hooksPath` prefix. */
  readonly command?: readonly string[]
  /** `git`'s exit code; null when there was none (spawn failed, killed, `maxBuffer`, aborted). */
  readonly exitCode?: number | null
  readonly stdout?: string
  readonly stderr?: string
  /** The continuation's saved head is not where it was recorded (`provision`'s `at` check), so it cannot be continued (#1205). */
  readonly stale?: boolean
  /** `refs/heads/<base>` is not in the mirror after its fetch: the branch the pass was told to cut from does not exist (#1358). */
  readonly baseAbsent?: boolean
  /** Node killed the child itself (`err.killed`: our abort, or `maxBuffer`). It is never retried. */
  readonly killed?: boolean
  /** The signal that ended the child (`SIGKILL`, …), or null. A death by an outside signal has this and not `killed`. */
  readonly signal?: string | null
  /** A string `err.code` (`ENOENT`, `EAGAIN`). A numeric code stays in `exitCode`. */
  readonly errno?: string
  /** The caller's signal aborted with a `TimeoutError`. */
  readonly timedOut?: boolean
  /** The token source failed: the token port's own failure, never retried by git's loop. */
  readonly tokenFailed?: boolean
  /** The loop's last classification (0108 §24); set only on a failure a loop spent. */
  readonly kind?: PortKind | null
  readonly row?: string | null
  readonly repair?: string | null
  readonly retries?: number
  /** The last try's error, on a spent failure. */
  readonly cause?: unknown
}> {
  /** So a face's rejection reads as `execFile`'s own error did. */
  override get message(): string {
    return this.detail
  }
}

/**
 * What Node's `execFile` error says, as a `RepoFailed`. Pure, so it is tested on synthetic errors.
 * `killed` is Node's own kill (`err.killed`, or `ABORT_ERR`); an outside signal sets `signal` only.
 */
export function failureOf(
  err: unknown,
  args: readonly string[],
  stdout?: string,
  stderr?: string,
  callerSignal?: AbortSignal,
): RepoFailed {
  const e = (err ?? {}) as { code?: unknown; killed?: unknown; signal?: unknown; message?: unknown }
  const code = e.code
  const reason: unknown = callerSignal?.reason
  const timedOut = reason instanceof Error && reason.name === 'TimeoutError'
  return new RepoFailed({
    operation: `git ${args[0] ?? ''}`,
    detail: typeof e.message === 'string' ? e.message : String(err),
    command: args,
    exitCode: typeof code === 'number' ? code : null,
    ...(stdout === undefined ? {} : { stdout }),
    ...(stderr === undefined ? {} : { stderr }),
    ...(e.killed === true || code === 'ABORT_ERR' ? { killed: true } : {}),
    signal: typeof e.signal === 'string' ? e.signal : null,
    ...(typeof code === 'string' ? { errno: code } : {}),
    ...(timedOut ? { timedOut: true } : {}),
  })
}

/**
 * What the git loop reads of a failure; null leaves the loop at once and unchanged.
 * Null for: a failed token source (the token port's own failure, D2); a caller whose signal
 * has aborted (every later try fails at once); a numeric exit with empty stderr (git's answer, as
 * `diff --quiet` or `cat-file -e` give it). Otherwise the signals, and git's words only as `text`.
 */
export const gitSeenOf =
  (callerSignal?: AbortSignal) =>
  (e: RepoFailed): PortSeen | null => {
    if (e.tokenFailed === true) return null
    if (callerSignal?.aborted === true) return null
    if (typeof e.exitCode === 'number' && e.stderr !== undefined && e.stderr.trim() === '') return null
    return {
      port: 'git',
      ...(e.killed === true ? { killed: true } : {}),
      ...(e.exitCode === undefined ? {} : { exitCode: e.exitCode }),
      ...(e.errno === undefined ? {} : { errno: e.errno }),
      ...(e.timedOut === true ? { timedOut: true } : {}),
      text: e.stderr ?? e.detail,
    }
  }

/** A loop's spent failure: the last try's fields, the four of D3, the last try as `cause`. */
export const gitSpent = (last: RepoFailed, failure: PortFailure): RepoFailed =>
  new RepoFailed({
    ...last,
    ...failure,
    cause: last,
    detail: failure.retries > 0 ? `${last.detail} (after ${failure.retries + 1} tries)` : last.detail,
  })

const SAFE_ANY: ReadonlySet<string> = new Set([
  'rev-parse',
  'diff',
  'show',
  'log',
  'rev-list',
  'ls-tree',
  'cat-file',
  'merge-base',
  'merge-tree',
  'status',
  'for-each-ref',
  'symbolic-ref',
  'ls-remote',
  '--version',
  'fetch',
])

/**
 * What the git port may run again after a failure: reads and fetch by subcommand, and the restore's
 * writes only in the forms that name their target state. Anything unlisted is tried once.
 */
export const SAFE_TO_REPEAT: {
  readonly any: ReadonlySet<string>
  readonly forms: ReadonlyArray<(args: readonly string[]) => boolean>
} = {
  any: SAFE_ANY,
  forms: [
    // reset --hard|--mixed <rev>
    (a) =>
      a[0] === 'reset' && (a[1] === '--hard' || a[1] === '--mixed') && a.length === 3 && !(a[2] ?? '-').startsWith('-'),
    // clean -fd / -ffd, with only `-e <pattern>` after
    (a) =>
      a[0] === 'clean' &&
      /^-f+d$/.test(a[1] ?? '') &&
      (a.length - 2) % 2 === 0 &&
      a.slice(2).every((x, i) => (i % 2 === 0 ? x === '-e' : true)),
    // update-ref --no-deref HEAD <sha>
    (a) =>
      a[0] === 'update-ref' &&
      a.length === 4 &&
      a[1] === '--no-deref' &&
      a[2] === 'HEAD' &&
      /^[0-9a-f]{40,64}$/.test(a[3] ?? ''),
    // checkout -- .
    (a) => a.length === 3 && a[0] === 'checkout' && a[1] === '--' && a[2] === '.',
  ],
}

export const safeToRepeat = (args: readonly string[]): boolean =>
  SAFE_TO_REPEAT.any.has(args[0] ?? '') || SAFE_TO_REPEAT.forms.some((f) => f(args))

/** Set while inside another loop (a push's try and look): a git command there is tried once (D2). */
export const InsideRetry = Context.Reference<boolean>('@lingtai/repo/InsideRetry', { defaultValue: () => false })

/**
 * Retry a git call a caller wraps itself, by kind, as the port does for its own spawn — for a call
 * made under a mirror permit (`retryGit(mirrorWrite(…))`: each try takes its own permit, a wait holds
 * none). What runs inside is marked `InsideRetry`, so the port does not loop again.
 */
export const retryGit = <A, R>(effect: Effect.Effect<A, RepoFailed, R>): Effect.Effect<A, RepoFailed, R> =>
  retryPort(Effect.provideService(effect, InsideRetry, true), gitSeenOf(), gitSpent)

export type SpawnGit = (
  args: string[],
  invocation: { args: string[]; env: NodeJS.ProcessEnv },
  options: GitRunOptions,
) => Effect.Effect<string, RepoFailed>

/**
 * **This is `Effect.callback` and not `Effect.tryPromise`, on purpose.**
 * `tryPromise` aborts the signal on interrupt and returns without waiting, and
 * Node's `execFile` reports the abort at once without waiting for the child to
 * exit. A SIGTERMed `git fetch` still holds its ref lock for a moment, and the
 * mirror permit (`mirror-lock.ts`: "one would let a second writer start beside
 * a holder whose git is still running"; 0122 §6) is released when this Effect
 * ends. So the canceller returned below waits for the child's `close`: an
 * interrupt finishes only once git has exited and removed its own locks.
 */
export const spawnGit: SpawnGit = (args, invocation, options) =>
  Effect.callback<string, RepoFailed>((resume, signal) => {
    const signals = [signal, options.signal].filter((s): s is AbortSignal => s !== undefined)
    let child: ReturnType<typeof execFile>
    try {
      child = execFile(
        'git',
        invocation.args,
        {
          cwd: options.cwd,
          env: invocation.env,
          maxBuffer: 32 * 1024 * 1024,
          signal: AbortSignal.any(signals),
        },
        (err, stdout, stderr) => {
          if (err === null) {
            resume(Effect.succeed(options.trimOutput === false ? stdout : stdout.trim()))
            return
          }
          resume(Effect.fail(failureOf(err, args, stdout, stderr, options.signal)))
        },
      )
    } catch (err) {
      // `execFile` throws synchronously for E2BIG and the like; that is a
      // typed failure like any other, not a defect.
      resume(Effect.fail(failureOf(err, args)))
      return Effect.void
    }
    if (options.input !== undefined) {
      // A child that exits before reading its input closes the pipe: that is its own failure to report, not ours.
      child.stdin?.on('error', () => {})
      child.stdin?.end(options.input)
    }
    // The canceller: runs on interrupt, after the signal has sent SIGTERM, and
    // holds the fiber until the child is gone.
    return Effect.callback<void>((done) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        done(Effect.void)
        return
      }
      child.once('close', () => done(Effect.void))
    })
  })

/**
 * The git port over a spawn: the token is resolved once per try before the spawn, and a command on
 * `SAFE_TO_REPEAT` is tried again by the kind of its failure (0108 §24) — unless it runs inside
 * another loop (`InsideRetry`) or under an unreleased mirror permit (a wait never holds one, 0122 §6),
 * when it is tried once. The port never deletes a lock file.
 */
export const gitWith =
  (spawn: SpawnGit) =>
  (args: string[], options: GitRunOptions = {}): Effect.Effect<string, RepoFailed> => {
    const operation = `git ${args[0] ?? ''}`
    const once = Effect.gen(function* () {
      const token = yield* tokenFor(args, options.token)
      const invocation = gitInvocation(
        args,
        { guarded: options.token !== undefined, token },
        options.env ?? process.env,
      )
      return yield* spawn(args, invocation, options)
    })
    return Effect.gen(function* () {
      if (!safeToRepeat(args) || (yield* InsideRetry) || (yield* holdsMirrorPermit)) return yield* once
      const outer = yield* OnRetry
      return yield* retryPort(once, gitSeenOf(options.signal), gitSpent).pipe(
        Effect.provideService(OnRetry, (line) => outer({ ...line, path: operation })),
      )
    }).pipe(Effect.withSpan('repo.git', { attributes: { 'git.subcommand': args[0] ?? '' } }))
  }

/** The one place `git` is spawned. */
export const gitEffect = gitWith(spawnGit)

/** The board's git over a spawn: its shorter policy, three tries and 3 s of waiting. */
export const boardGitWith =
  (spawn: SpawnGit) =>
  (args: string[], options: GitRunOptions = {}): Effect.Effect<string, RepoFailed> =>
    gitWith(spawn)(args, options).pipe(Effect.provideService(RetryPolicy, BOARD_RETRY_POLICY))

/**
 * The promise face. `apps/board/src/app/actions.ts` is a Next.js server action
 * and keeps it by 0101 §7: a face is only a `runPromise` over the Effect. Its caller is the
 * board, so it runs under the board policy.
 */
export function git(args: string[], options: GitRunOptions = {}): Promise<string> {
  return Effect.runPromise(boardGitWith(spawnGit)(args, options))
}
