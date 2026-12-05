/**
 * Whether a failure of one of Lingtai's own ports is transient, lasting or unknown — 0108 §24.
 *
 * A port is the GitHub API client, `gh`, `git` or the event store. Each hands over the signals it
 * has (an errno, a status, an exit code, a SQLite code) and `portKind` reads them against
 * `PORT_ROWS`. Nothing here does IO.
 *
 * **A rate limit never reaches this table (D1).** A 429, and a 403 that `classify` reads as
 * rate-limited, belong to the client's rate-limit lock; a port's `seenOf` hands those back
 * untouched, and `portKind` throws if one arrives anyway.
 *
 * Row order is precedence: the first row that matches wins. *Unknown* is the answer when none does
 * and is never a row of its own.
 */
import { classify, type RowBase } from './classify.ts'

export type PortName = 'github' | 'gh' | 'git' | 'store'

/** What a port saw. Every field but `port` is optional: a port sets what it has and invents nothing. */
export interface PortSeen {
  readonly port: PortName
  readonly timedOut?: boolean
  readonly killed?: boolean
  readonly exitCode?: number | null
  readonly errno?: string
  readonly status?: number
  /** The port knows the answer it got cannot change on a repeat (an oversized body, a redirect with no `Location`). */
  readonly lasting?: boolean
  /** Seconds, as the server sent them. Read only on a 5xx. */
  readonly retryAfter?: number | null
  readonly sqliteCode?: string
  readonly sqlState?: string
  readonly text?: string
  /** Which credential a GitHub request used: the App's, or `gh`'s. Absent when the port cannot say. */
  readonly auth?: 'app' | 'gh'
  /** `x-ratelimit-remaining`; read only by the guard that keeps a rate limit out of this table. */
  readonly ratelimitRemaining?: number | null
}

export type PortKind = 'transient' | 'lasting' | 'unknown'

export interface PortRow extends RowBase {
  /** What `portKind` returns as `row`. Unique across the table. */
  readonly name: string
  readonly port?: PortName
  readonly kind: 'transient' | 'lasting'
  /** The command that repairs a lasting failure. */
  readonly repair?: string
  readonly matches: (seen: PortSeen) => boolean
}

const is5xx = (s: PortSeen): boolean => s.status !== undefined && s.status >= 500 && s.status <= 599

/** The credential behind a GitHub failure: what the port says, else `gh` for the `gh` port, else unknown. */
const authOf = (s: PortSeen): 'app' | 'gh' | undefined => s.auth ?? (s.port === 'gh' ? 'gh' : undefined)

const gitText = (s: PortSeen, kind: 'unreachable' | 'remote-error'): boolean => {
  if (s.port !== 'git' || s.text === undefined || s.text === '') return false
  // Read through `classify`, so git's wording lives in one table and its precedence
  // (`base-protected` and `push-rejected` before both) is kept.
  const c = classify({ platform: 'git', text: s.text })
  return c?.platform === 'git' && c.kind === kind
}

const errnoRow = (code: string, says: string): PortRow => ({
  name: `errno-${code}`,
  kind: 'transient',
  says,
  matches: (s) => s.errno === code,
})

/** Tried top to bottom; the first match wins. */
export const PORT_ROWS: readonly PortRow[] = [
  {
    name: 'timed-out',
    kind: 'transient',
    says: 'the port gave up waiting on its own timeout.',
    matches: (s) => s.timedOut === true,
  },
  {
    name: 'killed',
    kind: 'lasting',
    says: 'the process was killed by a signal Lingtai did not send as a timeout: a caller interrupted it, so it is never retried.',
    matches: (s) => s.killed === true && s.timedOut !== true,
  },
  {
    name: 'unusable-answer',
    kind: 'lasting',
    says: 'the port knows a repeat cannot change the answer (an oversized body, a redirect with no `Location`, a `retry-after` past the longest wait): it is never retried.',
    matches: (s) => s.lasting === true,
  },
  errnoRow('ECONNRESET', '`errno` `ECONNRESET`: the connection was dropped.'),
  errnoRow('ETIMEDOUT', '`errno` `ETIMEDOUT`: the connection timed out.'),
  errnoRow('EAI_AGAIN', '`errno` `EAI_AGAIN`: the resolver had a temporary failure.'),
  errnoRow('ECONNREFUSED', '`errno` `ECONNREFUSED`: nothing was listening yet.'),
  // undici's codes: node_modules/.pnpm/undici@8.12.3/node_modules/undici/lib/core/errors.js:26
  // (`UND_ERR_CONNECT_TIMEOUT`) and :260 (`UND_ERR_SOCKET`). The global `fetch` is Node's bundled
  // undici, which is the copy that actually runs; this one is the transitive copy that defines them.
  errnoRow('UND_ERR_CONNECT_TIMEOUT', '`errno` `UND_ERR_CONNECT_TIMEOUT`: undici could not connect in time.'),
  errnoRow('UND_ERR_SOCKET', '`errno` `UND_ERR_SOCKET`: undici lost the socket.'),
  {
    name: 'server-error',
    kind: 'transient',
    says: 'an HTTP status of 500–599: the server failed. A `retry-after` there is honoured, up to the policy’s last wait.',
    matches: is5xx,
  },
  {
    name: 'sqlite-busy',
    kind: 'transient',
    says: '`SQLITE_BUSY` or `SQLITE_LOCKED`: another connection holds the file.',
    matches: (s) => s.sqliteCode === 'SQLITE_BUSY' || s.sqliteCode === 'SQLITE_LOCKED',
  },
  {
    name: 'postgres-connection',
    kind: 'transient',
    says: 'SQLSTATE `08000`, `08006` or `57P01`: the connection failed or the server shut it down.',
    matches: (s) => s.sqlState === '08000' || s.sqlState === '08006' || s.sqlState === '57P01',
  },
  {
    name: 'index-lock',
    port: 'git',
    kind: 'transient',
    says: "git's `Unable to create '….lock': File exists`: another git holds the index.",
    matches: (s) => s.port === 'git' && /Unable to create '[^']*index\.lock': File exists/i.test(s.text ?? ''),
  },
  {
    name: 'unreachable',
    port: 'git',
    kind: 'transient',
    says: "git could not reach origin, by the words of `classify`'s `unreachable` row.",
    matches: (s) => gitText(s, 'unreachable'),
  },
  {
    name: 'remote-error',
    port: 'git',
    kind: 'transient',
    says: "the server answered a push with a 5xx, by the words of `classify`'s `remote-error` row.",
    matches: (s) => gitText(s, 'remote-error'),
  },
  {
    name: 'token-expired',
    port: 'github',
    kind: 'lasting',
    repair:
      'check the GitHub App credentials in `~/.lingtai/config.yml` (`github.app_id`, its private key and installation)',
    says: 'a 401 saying the installation token expired or was revoked: the App must be looked at, not `gh auth login`.',
    matches: (s) =>
      s.port === 'github' && authOf(s) !== 'gh' && s.status === 401 && /expired|revoked/i.test(s.text ?? ''),
  },
  {
    name: 'unauthorised-app',
    kind: 'lasting',
    repair:
      'check the GitHub App credentials in `~/.lingtai/config.yml` (`github.app_id`, its private key and installation)',
    says: "a 401 on a request made with the GitHub App's credentials: the App's credential was refused.",
    matches: (s) => authOf(s) === 'app' && s.status === 401,
  },
  {
    name: 'unauthorised-gh',
    kind: 'lasting',
    repair: 'gh auth login',
    says: "a 401 on a request made with `gh`'s credentials: `gh` is not signed in, or its token was refused.",
    matches: (s) => authOf(s) === 'gh' && s.status === 401,
  },
  {
    name: 'unauthorised',
    kind: 'lasting',
    repair:
      'check which credential Lingtai uses: the GitHub App in `~/.lingtai/config.yml`, or else `gh auth status` (and `gh auth login` if it is signed out)',
    says: 'a 401 where the port does not say which credential it used.',
    matches: (s) => s.status === 401,
  },
  {
    name: 'forbidden-app',
    kind: 'lasting',
    repair: "grant the GitHub App the permission the request needs, in the App's settings",
    says: "a 403 that is not a rate limit, on a request made with the GitHub App's credentials: a permission is missing.",
    matches: (s) => authOf(s) === 'app' && s.status === 403,
  },
  {
    name: 'forbidden-gh',
    kind: 'lasting',
    repair: 'gh auth refresh --scopes <the scope the request needs>, or sign in as an account with access',
    says: "a 403 that is not a rate limit, on a request made with `gh`'s credentials: the signed-in account or its token scopes lack a permission.",
    matches: (s) => authOf(s) === 'gh' && s.status === 403,
  },
  {
    name: 'forbidden',
    kind: 'lasting',
    repair:
      "grant the permission the request needs to the credential Lingtai uses: the GitHub App's settings, or `gh auth refresh --scopes <scope>` for `gh`",
    says: 'a 403 that is not a rate limit, where the port does not say which credential it used: a permission is missing.',
    matches: (s) => s.status === 403,
  },
  {
    name: 'client-error',
    port: 'github',
    kind: 'lasting',
    says: 'a 4xx other than 401, 403 and 408 (a 404, a 422): the request was refused, and the same request is refused again.',
    matches: (s) => s.status !== undefined && s.status >= 400 && s.status <= 499 && s.status !== 408,
  },
  {
    name: 'gh-missing',
    port: 'gh',
    kind: 'lasting',
    repair: 'install gh (https://cli.github.com)',
    says: '`errno` `ENOENT` on spawning `gh`: the command is not installed.',
    matches: (s) => s.port === 'gh' && s.errno === 'ENOENT',
  },
  {
    name: 'git-missing',
    port: 'git',
    kind: 'lasting',
    repair: 'install git',
    says: '`errno` `ENOENT` on spawning `git`: the command is not installed.',
    matches: (s) => s.port === 'git' && s.errno === 'ENOENT',
  },
  {
    name: 'gh-signed-out',
    port: 'gh',
    kind: 'lasting',
    repair: 'gh auth login',
    says: '`gh` exit code 4: it is not authenticated.',
    matches: (s) => s.port === 'gh' && s.exitCode === 4,
  },
  {
    name: 'sqlite-cantopen',
    port: 'store',
    kind: 'lasting',
    repair:
      'check that `lingtai.db` in the state directory (`~/.lingtai`, or `LINGTAI_HOME` when exported) can be opened: the directory exists and the file is readable and writable by this user',
    says: '`SQLITE_CANTOPEN`: the database file, `lingtai.db` under the state directory, cannot be opened.',
    matches: (s) => s.sqliteCode === 'SQLITE_CANTOPEN',
  },
]

export interface PortKindAnswer {
  readonly kind: PortKind
  readonly row: string | null
  readonly repair: string | null
  readonly retryAfter: number | null
}

/**
 * What `seen` means. Throws on a rate limit (D1): a programming error, never a failure — the
 * port's `seenOf` must have handed it back untouched.
 */
export function portKind(seen: PortSeen): PortKindAnswer {
  if (seen.status === 429)
    throw new Error('portKind was handed a 429: a rate limit is the client lock’s, never a port loop’s (0108 §24, D1)')
  if (seen.status === 403) {
    const c = classify({
      platform: 'github',
      status: 403,
      text: seen.text ?? '',
      ratelimitRemaining: seen.ratelimitRemaining ?? null,
      retryAfter: seen.retryAfter ?? null,
    })
    if (c?.kind === 'rate-limited')
      throw new Error(
        'portKind was handed a rate-limited 403: a rate limit is the client lock’s, never a port loop’s (0108 §24, D1)',
      )
  }
  for (const r of PORT_ROWS) {
    if (r.port !== undefined && r.port !== seen.port) continue
    if (!r.matches(seen)) continue
    return {
      kind: r.kind,
      row: r.name,
      repair: r.repair ?? null,
      retryAfter: is5xx(seen) ? (seen.retryAfter ?? null) : null,
    }
  }
  return { kind: 'unknown', row: null, repair: null, retryAfter: is5xx(seen) ? (seen.retryAfter ?? null) : null }
}

/** The four fields a loop ends with, carried on the error it throws. */
export interface PortFailure {
  readonly kind: PortKind
  readonly row: string | null
  readonly repair: string | null
  readonly retries: number
}

const isFailure = (v: unknown): v is PortFailure => {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    (o.kind === 'transient' || o.kind === 'lasting' || o.kind === 'unknown') &&
    typeof o.retries === 'number' &&
    (o.row === null || typeof o.row === 'string') &&
    (o.repair === null || typeof o.repair === 'string')
  )
}

/**
 * The failure fields on an error, or on any error in its `cause` chain. A `PortSpent` carries
 * them under `failure`; a port's own rebuilt error carries them as its own four fields.
 */
export function portFailureOf(error: unknown): PortFailure | null {
  const seen = new Set<unknown>()
  let e: unknown = error
  while (typeof e === 'object' && e !== null && !seen.has(e)) {
    seen.add(e)
    const o = e as { failure?: unknown; cause?: unknown }
    if (isFailure(o.failure)) return o.failure
    if (isFailure(e)) {
      const f = e
      return { kind: f.kind, row: f.row, repair: f.repair, retries: f.retries }
    }
    e = o.cause
  }
  return null
}

/**
 * Whether a port failure is a person's rather than a redo's (0108 §24): `lasting`, or `unknown` after its
 * retry. A `transient` one is spent on a redo, which can still succeed.
 */
export const needsAPerson = (failure: PortFailure): boolean =>
  failure.kind === 'lasting' || (failure.kind === 'unknown' && failure.retries >= 1)
