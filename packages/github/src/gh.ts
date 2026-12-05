/**
 * The saved `gh` login as a way to reach GitHub (0114 §1, §8).
 *
 * `gh` reads `GH_TOKEN`, then `GITHUB_TOKEN`, ahead of its saved login, so the
 * child is never handed the parent's environment: `scrubbedEnv` is what the
 * live runner passes as `env`. Everything here goes through one port, `GhRun`,
 * so a unit test fakes the spawn and still tests the code that decides what to
 * do with the answer.
 *
 * **The token is held for one call.** It is never cached, never logged and
 * never in an error: `execFile`'s rejection carries `stdout`, which is the
 * token, so `liveGh` catches it and no rejection object leaves this module.
 */
import { execFile, spawn } from 'node:child_process'

import type { PortFailure, PortSeen } from '@lingtai/domain'
import { OnRetry, retryPort } from '@lingtai/env'
import { Effect } from 'effect'

import { GitHubFailed } from './app.ts'

/** The variables `gh` prefers to its saved login. */
const TOKEN_VARIABLES = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'] as const

/** The oldest `gh` whose `auth status` takes `--json`. */
export const GH_MIN_VERSION = '2.81.0'

const HOST = 'github.com'
/** How long one `gh` try may take. `liveGh` owns the timer that enforces it, so it can say a timeout was one. */
export const GH_TIMEOUT_MS = 15_000

/** A copy of `parent` without the variables that would override the saved login. */
export function scrubbedEnv(parent: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...parent }
  for (const name of TOKEN_VARIABLES) delete env[name]
  return env
}

/** What happened: an exit code, `gh` not installed, or this port's own timer firing. Never a guess from `killed`. */
export type GhRunResult = { code: number; stdout: string; stderr: string } | { missing: true } | { timedOut: true }

export interface GhRunOptions {
  /** `inherit` hands the terminal over (an interactive login); the output is then empty. */
  stdio?: 'pipe' | 'inherit'
  signal?: AbortSignal
}

/** The port: run `gh` with these arguments. It resolves on every outcome and never rejects with output attached. */
export type GhRun = (args: readonly string[], options?: GhRunOptions) => Promise<GhRunResult>

/** The options `liveGh` gives `execFile`, with the environment always scrubbed. */
export function ghExecOptions(parent: NodeJS.ProcessEnv, signal?: AbortSignal) {
  return { env: scrubbedEnv(parent), signal, encoding: 'utf8' as const }
}

/**
 * The decision `liveGh` makes about what `execFile` returned, as a pure function so a test reaches it
 * without spawning `gh`. A timeout is *our timer fired and the caller did not abort first*: Node also
 * sets `killed` for a kill through the caller's signal and for a `maxBuffer` overrun, and neither is
 * one. Those take the exit-code path (an abort is an interruption, the fiber is already ending).
 */
export function ghOutcome(
  error: { code?: string | number; killed?: boolean } | null,
  stdout: string,
  stderr: string,
  state: { timerFired: boolean; callerAborted: boolean },
): GhRunResult {
  if (error === null) return { code: 0, stdout, stderr }
  if (error.code === 'ENOENT') return { missing: true }
  if (state.timerFired && !state.callerAborted) return { timedOut: true }
  return { code: typeof error.code === 'number' ? error.code : 1, stdout, stderr }
}

/** The options `liveGh` gives `spawn` when it hands the terminal over, with the environment always scrubbed. */
export function ghSpawnOptions(parent: NodeJS.ProcessEnv, signal?: AbortSignal) {
  return { env: scrubbedEnv(parent), stdio: 'inherit' as const, signal }
}

export const liveGh: GhRun = (args, options = {}) => {
  if (options.stdio === 'inherit') {
    return new Promise((resolve) => {
      const child = spawn('gh', [...args], ghSpawnOptions(process.env, options.signal))
      child.on('error', (error: NodeJS.ErrnoException) =>
        resolve(error.code === 'ENOENT' ? { missing: true } : { code: 1, stdout: '', stderr: error.message }),
      )
      child.on('close', (code) => resolve({ code: code ?? 1, stdout: '', stderr: '' }))
    })
  }
  return new Promise((resolve) => {
    const own = new AbortController()
    let timerFired = false
    const timer = setTimeout(() => {
      timerFired = true
      own.abort()
    }, GH_TIMEOUT_MS)
    const signal = options.signal === undefined ? own.signal : AbortSignal.any([own.signal, options.signal])
    execFile('gh', [...args], ghExecOptions(process.env, signal), (error, stdout, stderr) => {
      clearTimeout(timer)
      resolve(ghOutcome(error, stdout, stderr, { timerFired, callerAborted: options.signal?.aborted === true }))
    })
  })
}

/** Drops anything shaped like a GitHub token from text that is about to go into a message. */
function withoutTokens(text: string): string {
  return text.replace(/\b(gh[opsu]_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+)/g, '[token]').trim()
}

const TOKEN_PATH = 'gh auth token'
const STATUS_PATH = 'gh auth status'

/** What one try of a looped `gh` call came to. Never holds stdout: the token is in it. */
type Outcome =
  | { readonly timedOut: true }
  | { readonly missing: true }
  | { readonly code: number; readonly stderr: string }
  | { readonly threw: string }

/** The loop's own error. It never leaves this module: the loop's result is mapped to a `GitHubFailed` or a `GhStatus`. */
class GhAttempt {
  readonly outcome: Outcome
  readonly failure: PortFailure | null
  constructor(outcome: Outcome, failure: PortFailure | null = null) {
    this.outcome = outcome
    this.failure = failure
  }
}

function outcomeOf(result: Exclude<GhRunResult, { code: 0 }>): Outcome {
  if ('timedOut' in result) return { timedOut: true }
  if ('missing' in result) return { missing: true }
  return { code: result.code, stderr: withoutTokens(result.stderr) }
}

/** The one `seenOf` of this port: a timeout, `gh` missing or an exit code. stderr is never matched for a kind. */
function seenOf(error: GhAttempt): PortSeen | null {
  const o = error.outcome
  if ('threw' in o) return null
  if ('timedOut' in o) return { port: 'gh', timedOut: true }
  if ('missing' in o) return { port: 'gh', errno: 'ENOENT' }
  return { port: 'gh', exitCode: o.code }
}

/**
 * One `gh` call retried by the kind of its failure (0108 §24). The loop's retry line says which call, and
 * the signal and the try, never stdout. The call's error is a `GhAttempt`; a spent loop ends with the same.
 */
const ghLoop = <A>(once: Effect.Effect<A, GhAttempt>, path: string): Effect.Effect<A, GhAttempt> =>
  Effect.gen(function* () {
    const outer = yield* OnRetry
    return yield* retryPort(once, seenOf, (last, failure) => new GhAttempt(last.outcome, failure)).pipe(
      Effect.provideService(OnRetry, (line) => outer({ ...line, path })),
    )
  })

const triesNote = (failure: PortFailure | null): string =>
  failure !== null && failure.retries > 0 ? ` after ${failure.retries} retries` : ''

/**
 * `gh auth token`: one call's token, or a named error built from the exit code and stderr only.
 *
 * The one `run` is retried by kind: a timeout is transient, `gh` missing or signed out (exit 4) is
 * lasting with its repair, any other exit is tried once more. Exit 0 with no output is lasting and
 * never enters the loop. **Worst cases, 15 s a try:** under the daemon's policy four tries and 42 s of
 * waiting, about 102 s; under the board's, three tries and 3 s, about 48 s. A caller's own bound
 * (`gh-reader`'s 15 s, a client's 60 s) wraps the loop and wins.
 */
export const ghTokenEffect = Effect.fn('github.ghToken')(function* (run: GhRun = liveGh) {
  const once = Effect.gen(function* () {
    const result = yield* Effect.tryPromise({
      try: (signal) => run(['auth', 'token', '--hostname', HOST], { signal }),
      catch: (err) => new GhAttempt({ threw: (err as Error).message }),
    })
    if ('code' in result && result.code === 0) return result.stdout
    return yield* Effect.fail(new GhAttempt(outcomeOf(result as Exclude<GhRunResult, { code: 0 }>)))
  })
  const stdout = yield* ghLoop(once, TOKEN_PATH).pipe(
    Effect.mapError((e): GitHubFailed => {
      const o = e.outcome
      const extra = e.failure === null ? undefined : { failure: e.failure }
      if ('threw' in o) return new GitHubFailed(0, TOKEN_PATH, o.threw)
      if ('missing' in o) {
        return new GitHubFailed(
          0,
          TOKEN_PATH,
          'gh is not installed — install the GitHub CLI and run `gh auth login`',
          undefined,
          extra,
        )
      }
      if ('timedOut' in o) {
        return new GitHubFailed(
          0,
          TOKEN_PATH,
          `gh auth token did not answer in ${GH_TIMEOUT_MS / 1000}s${triesNote(e.failure)}`,
          undefined,
          extra,
        )
      }
      return new GitHubFailed(
        0,
        TOKEN_PATH,
        `gh auth token exited ${o.code}${triesNote(e.failure)}: ${o.stderr || 'no output'}`,
        undefined,
        extra,
      )
    }),
  )
  const token = stdout.trim()
  if (token === '') {
    return yield* new GitHubFailed(0, TOKEN_PATH, 'gh answered no token — run `gh auth login`', undefined, {
      failure: { kind: 'lasting', row: null, repair: 'gh auth login', retries: 0 },
    })
  }
  return token
})

export type GhStatus =
  | { ok: true; login: string; scopes: string[] }
  | {
      ok: false
      reason: 'missing' | 'signed-out' | 'no-account' | 'too-old' | 'unparsed' | 'timed-out'
      detail: string
    }

interface HostEntry {
  state?: string
  active?: boolean
  login?: string
  scopes?: string
}

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/**
 * `gh auth status --json hosts`, as a value rather than a throw: a caller renders the reason.
 *
 * Only a failure with no answer in it is retried: a timeout, or a non-zero exit with no JSON. `gh`
 * missing, any stdout that parses (a signed-out host may exit non-zero and still print JSON) and
 * `unknown flag` (too old) are answers and are never looped. A loop that is spent becomes a reason, so
 * this never fails. Worst cases are `ghTokenEffect`'s: about 102 s under the daemon's policy, about 48 s
 * under the board's.
 */
export const ghStatusEffect = Effect.fn('github.ghStatus')(function* (run: GhRun = liveGh) {
  const once = Effect.gen(function* () {
    const result = yield* Effect.promise((signal) =>
      run(['auth', 'status', '--hostname', HOST, '--json', 'hosts'], { signal }),
    )
    if ('missing' in result || 'timedOut' in result) {
      return 'missing' in result ? result : yield* Effect.fail(new GhAttempt({ timedOut: true }))
    }
    if (isJson(result.stdout) || /unknown flag/i.test(withoutTokens(result.stderr))) return result
    return yield* Effect.fail(new GhAttempt(outcomeOf(result)))
  })
  return yield* ghLoop(once, STATUS_PATH).pipe(
    Effect.map(statusFrom),
    Effect.catch((e) => Effect.succeed(spentStatus(e.outcome))),
  )
})

/** The status a spent loop answers: what its last try came to. */
function spentStatus(o: Outcome): GhStatus {
  if ('timedOut' in o) {
    return { ok: false, reason: 'timed-out', detail: `gh auth status did not answer in ${GH_TIMEOUT_MS / 1000}s` }
  }
  if ('missing' in o) return { ok: false, reason: 'missing', detail: 'gh is not installed' }
  if ('threw' in o) return { ok: false, reason: 'unparsed', detail: `gh auth status failed: ${o.threw}` }
  if (o.code === 4) {
    return { ok: false, reason: 'signed-out', detail: `gh is signed out of ${HOST} — run \`gh auth login\`` }
  }
  return {
    ok: false,
    reason: 'unparsed',
    detail: `gh auth status gave no JSON (exit ${o.code})${o.stderr === '' ? '' : `: ${o.stderr}`}`,
  }
}

function statusFrom(result: GhRunResult): GhStatus {
  if ('missing' in result) return { ok: false, reason: 'missing', detail: 'gh is not installed' }
  if ('timedOut' in result) return spentStatus({ timedOut: true })
  // A signed-out host may exit non-zero and still print JSON, so the code is not read first.
  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout)
  } catch {
    const stderr = withoutTokens(result.stderr)
    if (/unknown flag/i.test(stderr)) {
      return {
        ok: false,
        reason: 'too-old',
        detail: `gh is too old for \`auth status --json\`; ${GH_MIN_VERSION} or later is needed`,
      }
    }
    return {
      ok: false,
      reason: 'unparsed',
      detail: `gh auth status gave no JSON (exit ${result.code})${stderr === '' ? '' : `: ${stderr}`}`,
    }
  }
  const hosts = (parsed as { hosts?: Record<string, HostEntry[]> } | null)?.hosts?.[HOST]
  const entries = Array.isArray(hosts) ? hosts : []
  const active = entries.find((entry) => entry.active === true)
  if (active === undefined) {
    return { ok: false, reason: 'no-account', detail: `gh has no ${HOST} account — run \`gh auth login\`` }
  }
  if (active.state !== 'success' || typeof active.login !== 'string') {
    return { ok: false, reason: 'signed-out', detail: `gh is signed out of ${HOST} — run \`gh auth login\`` }
  }
  const scopes = (active.scopes ?? '')
    .split(',')
    .map((scope) => scope.trim())
    .filter((scope) => scope !== '')
  return { ok: true, login: active.login, scopes }
}

/** The `gh auth refresh` that grants the missing `repo` / `workflow` scopes, or null when it has both. */
export function ghScopeRefresh(status: Extract<GhStatus, { ok: true }>): string | null {
  const missing = ['repo', 'workflow'].filter((scope) => !status.scopes.includes(scope))
  if (missing.length === 0) return null
  return `gh auth refresh --hostname github.com --scopes ${missing.join(',')}`
}

/**
 * The sentence for a signed-in login that lacks `repo` or `workflow`, or null when it has both.
 * Shared by `lingtai doctor` and `lingtai add`, so the fix is worded once.
 */
export function ghScopeGap(status: Extract<GhStatus, { ok: true }>): string | null {
  const refresh = ghScopeRefresh(status)
  if (refresh === null) return null
  const missing = ['repo', 'workflow'].filter((scope) => !status.scopes.includes(scope))
  return `gh is signed in as ${status.login} without ${missing.join(' and ')} — run \`${refresh}\``
}
