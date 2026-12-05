import { createSign } from 'node:crypto'

/**
 * GitHub App authentication.
 *
 * An App, not a personal access token. A fine-grained PAT can do everything
 * Lingtai needs and can also be wrong in a way nothing reports: on
 * 2026-08-30 one covered the admin repository's *submodule* but not the
 * repository itself, and every CI run failed with a 403 that said nothing about
 * scope. Which repositories an App can reach is explicit in its installation,
 * so the same mistake is visible at install time rather than a day later.
 * See doc/decisions-archive/0006-github-app.md.
 *
 * Two credentials, two lifetimes:
 *
 *   app JWT             signed locally with the private key, ~9 minutes,
 *                       identifies the *App* and can only read installations
 *   installation token  fetched with that JWT, ~1 hour, identifies the App
 *                       *on one repository* and is what every real call uses
 *
 * Callers never see either. `tokenFor()` hands back a valid installation token
 * and refreshes it before it expires, so "token refresh is transparent" is a
 * property of the type rather than something every call site remembers.
 *
 * No dependency for the JWT: `node:crypto` signs RS256, which is the whole of
 * what GitHub asks for.
 */
import { classify, type PortFailure, type PortKind, type PortSeen } from '@lingtai/domain'
import { OnRetry, RetryPolicy, type RetryLine, retryPort } from '@lingtai/env'
import { Data, Duration, Effect, Ref, Semaphore } from 'effect'

import type { BodyChanged } from './client.ts'
import { type RateLimitHeaders, observedRequest, rateLimitHeadersOf, remainingOf } from './observe.ts'

export const GITHUB_API = 'https://api.github.com'

export interface AppAuth {
  appId: string
  /** PEM. Never logged, never included in an error. */
  privateKey: string
}

export interface Installation {
  id: number
  /** `read` or `write` per permission name, as GitHub reports them. */
  permissions: Readonly<Record<string, string>>
  account: string
  /** `all`, or `selected` when the App was installed on specific repositories. */
  repositorySelection: string
  /**
   * The installation's own settings page — where its repositories and its
   * permissions are changed, so the page a missing repository or a missing
   * scope is fixed on (#168). Null only when GitHub did not send one.
   */
  htmlUrl: string | null
  /** The App's own slug, for its permissions page. Null only when GitHub did not send one. */
  appSlug: string | null
}

/** An installation as GitHub's JSON spells it. */
interface RawInstallation {
  id: number
  permissions: Record<string, string>
  account: { login?: string } | null
  repository_selection: string
  html_url?: string | null
  app_slug?: string | null
}

function toInstallation(raw: RawInstallation, owner = ''): Installation {
  return {
    id: raw.id,
    permissions: raw.permissions,
    account: raw.account?.login ?? owner,
    repositorySelection: raw.repository_selection,
    htmlUrl: raw.html_url ?? null,
    appSlug: raw.app_slug ?? null,
  }
}

export class GitHubFailed extends Data.TaggedError('GitHubFailed')<{
  readonly status: number
  readonly path: string
  readonly detail: string
  /** The response's `x-ratelimit-remaining`; null when absent, unparsable, or no response (the `gh` CLI). */
  readonly ratelimitRemaining: number | null
  readonly ratelimitReset: number | null
  readonly retryAfter: number | null
  /** The `fetch` rejection's `cause.code` (`ECONNRESET`, …) when it gave one. */
  readonly errno: string | null
  /** The answer cannot change on a repeat (an oversized body, a redirect with no `Location`). */
  readonly lasting: boolean
  /** The classification a retry loop ended with (0108 §24); null on a failure that never went through one. */
  readonly kind: PortKind | null
  readonly row: string | null
  readonly repair: string | null
  readonly retries: number
}> {
  constructor(
    status: number,
    path: string,
    detail: string,
    limits?: Partial<RateLimitHeaders>,
    extra?: { errno?: string | null; lasting?: boolean; failure?: PortFailure; cause?: unknown },
  ) {
    super({
      errno: extra?.errno ?? null,
      lasting: extra?.lasting ?? false,
      kind: extra?.failure?.kind ?? null,
      row: extra?.failure?.row ?? null,
      repair: extra?.failure?.repair ?? null,
      retries: extra?.failure?.retries ?? 0,
      ...(extra?.cause === undefined ? {} : { cause: extra.cause }),
      status,
      path,
      detail,
      ratelimitRemaining: limits?.ratelimitRemaining ?? null,
      ratelimitReset: limits?.ratelimitReset ?? null,
      retryAfter: limits?.retryAfter ?? null,
    })
  }

  override get message(): string {
    // Status 0 is "no HTTP answer came": there is no status to name, and a detail that already opens with the path
    // (`gh auth token exited 1: …`) is not prefixed with it again.
    if (this.status === 0) return this.detail.startsWith(this.path) ? this.detail : `${this.path}: ${this.detail}`
    return `${this.status} on ${this.path}: ${this.detail}`
  }
}

/** The App is not installed on that repository — the failure 0006 exists to surface. */
export class NotInstalledError extends Data.TaggedError('NotInstalled')<{
  readonly owner: string
  readonly repo: string
}> {
  constructor(owner: string, repo: string) {
    super({ owner, repo })
  }

  override get message(): string {
    return (
      `the GitHub App is not installed on ${this.owner}/${this.repo}. ` +
      'Install it on that repository (Settings → GitHub Apps → Configure), ' +
      'then run lingtai add again.'
    )
  }
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

/**
 * A short-lived JWT identifying the App itself.
 *
 * `iat` is backdated by 60s because GitHub rejects a token whose `iat` is in its
 * future, and a laptop's clock drifts. `exp` is 9 minutes; GitHub's ceiling is
 * 10 and rejects anything over it.
 */
export function appJwt(auth: AppAuth, now = Date.now()): string {
  const iat = Math.floor(now / 1000) - 60
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64url(JSON.stringify({ iat, exp: iat + 9 * 60, iss: auth.appId }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${payload}`)
  return `${header}.${payload}.${signer.sign(auth.privateKey, 'base64url')}`
}

/** The promise face over every Effect in this package that a caller outside it still holds a promise for (#790). */
export function runGitHub<A>(
  effect: Effect.Effect<A, GitHubFailed | BodyChanged | NotInstalledError>,
  signal?: AbortSignal,
): Promise<A> {
  return Effect.runPromise(effect, { signal })
}

/** A rejection that is not already a `GitHubFailed` is one with status 0: no answer from GitHub. */
function failed(path: string) {
  return (err: unknown): GitHubFailed =>
    err instanceof GitHubFailed
      ? err
      : new GitHubFailed(0, path, (err as Error | null | undefined)?.message ?? String(err), undefined, {
          errno: errnoOf(err),
        })
}

/** Node's `fetch` puts the system error on the rejection's `cause.code`; a rejection with none has no errno. */
const errnoOf = (err: unknown): string | null => {
  const code = (err as { cause?: { code?: unknown } } | null | undefined)?.cause?.code
  return typeof code === 'string' ? code : null
}

/**
 * A credential's failure inside a request's loop. The loop passes it through unclassified (D2): a token
 * has its own loop, and the same `GitHubFailed` would otherwise be retried twice. Never leaves this package.
 */
export class FromCredential {
  readonly error: GitHubFailed
  constructor(error: GitHubFailed) {
    this.error = error
  }
}

/** What a retry loop around a GitHub call reads: a rate limit and a credential's failure are not its own. */
export const seenOfGitHub = (e: GitHubFailed | FromCredential): PortSeen | null => {
  if (e instanceof FromCredential) return null
  if (
    classify({
      platform: 'github',
      status: e.status,
      text: e.detail,
      ratelimitRemaining: e.ratelimitRemaining,
      retryAfter: e.retryAfter,
    })?.kind === 'rate-limited'
  )
    return null
  return {
    port: 'github',
    status: e.status,
    ...(e.errno === null ? {} : { errno: e.errno }),
    ...(e.status >= 500 && e.retryAfter !== null ? { retryAfter: e.retryAfter } : {}),
    ...(e.lasting ? { lasting: true } : {}),
  }
}

/** The failure a spent loop ends with: the last try's own, with its classification and the last as its cause. */
export const spentGitHub = (
  last: GitHubFailed | FromCredential,
  failure: PortFailure,
): GitHubFailed | FromCredential =>
  last instanceof FromCredential
    ? last
    : new GitHubFailed(
        last.status,
        last.path,
        last.detail,
        {
          ratelimitRemaining: last.ratelimitRemaining,
          ratelimitReset: last.ratelimitReset,
          retryAfter: last.retryAfter,
        },
        { errno: last.errno, lasting: last.lasting, failure, cause: last },
      )

/**
 * A read, retried by kind (0108 §24): each try reads the credential again, then sends the request. A failure of
 * the credential ends the loop as it is; every other failure is classified.
 */
export const retryRead = <A>(
  credential: Effect.Effect<string, GitHubFailed>,
  request: (credential: string) => Effect.Effect<A, GitHubFailed>,
): Effect.Effect<A, GitHubFailed> =>
  Effect.gen(function* () {
    const policy = yield* RetryPolicy
    const onRetry = yield* OnRetry
    const ceiling = Duration.toMillis(policy[policy.length - 1] ?? Duration.zero)
    // A `retry-after` past the policy's longest wait is an answer to give up on, not to wait out in part.
    let lastSeen: GitHubFailed | null = null
    const seenOf = (e: GitHubFailed | FromCredential): PortSeen | null => {
      const seen = seenOfGitHub(e)
      if (!(e instanceof FromCredential)) lastSeen = e
      return seen !== null &&
        seen.retryAfter !== undefined &&
        seen.retryAfter !== null &&
        seen.retryAfter * 1000 > ceiling
        ? { ...seen, lasting: true }
        : seen
    }
    return yield* retryPort(
      Effect.flatMap(
        Effect.mapError(credential, (e): GitHubFailed | FromCredential => new FromCredential(e)),
        (c) => request(c),
      ),
      seenOf,
      spentGitHub,
    ).pipe(
      // The line says which request and how it failed, never the token or a header.
      Effect.provideService(OnRetry, (line) =>
        onRetry({
          ...line,
          ...(lastSeen === null ? {} : { path: lastSeen.path, status: lastSeen.status, errno: lastSeen.errno }),
        }),
      ),
    )
  }).pipe(
    Effect.catchIf(
      (e): e is FromCredential => e instanceof FromCredential,
      (e) => Effect.fail(e.error),
    ),
  )

/** The loop's own settings for a client: the waits, and where each retry is told. Absent, the context's (the daemon's). */
export interface GitHubRetry {
  readonly policy?: ReadonlyArray<Duration.Duration>
  readonly onRetry?: (line: RetryLine) => Effect.Effect<void>
}

/** A client's retry settings that say each retry on `log` (the run log): which request, how it failed, how long it waits. */
export const githubRetryLog = (log: (line: string) => void): GitHubRetry => ({
  onRetry: (line) =>
    Effect.sync(() =>
      log(
        `github: retrying ${line.path ?? 'a request'} (${line.status === undefined || line.status === 0 ? (line.errno ?? 'no answer') : line.status}${line.row === null ? '' : `, ${line.row}`}), try ${line.attempt} of ${line.of} after ${Duration.toSeconds(line.wait)}s`,
      ),
    ),
})

/** Runs `eff` with a client's retry settings in place of the context's. */
export const withRetry =
  (retry: GitHubRetry | undefined) =>
  <A, E, R>(eff: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
    if (retry === undefined) return eff
    const policy = retry.policy === undefined ? eff : Effect.provideService(eff, RetryPolicy, retry.policy)
    return retry.onRetry === undefined ? policy : Effect.provideService(policy, OnRetry, retry.onRetry)
  }

/** The App's JWT, as an Effect: it is signed per use, and a key that will not sign is a failure and not a throw. */
const appJwtEffect = (auth: AppAuth, path: string): Effect.Effect<string, GitHubFailed> =>
  Effect.try({ try: () => appJwt(auth), catch: failed(path) })

/**
 * One request to GitHub — the only place a header is built or a non-2xx is
 * turned into a `GitHubFailed`. A rejection from `fetch`, or a 2xx whose body
 * does not parse, is a `GitHubFailed` with status 0. An empty 2xx body is not a parse failure: it reads as `undefined`,
 * as a 204 does (a 201 from `rerun-failed-jobs` can come with none).
 */
export const githubJson = <T>(
  method: string,
  path: string,
  token: string,
  body?: unknown,
): Effect.Effect<T, GitHubFailed> =>
  Effect.gen(function* () {
    // One `tryPromise` owns the signal from the request to the last byte of the
    // body, so an interruption after the headers still aborts the transfer.
    const result = yield* Effect.tryPromise({
      try: (signal) =>
        observedRequest(
          method,
          path,
          (report) =>
            fetch(`${GITHUB_API}${path}`, {
              method,
              headers: {
                accept: 'application/vnd.github+json',
                'x-github-api-version': '2022-11-28',
                // GitHub rejects a request with no User-Agent, with a message that
                // does not say so.
                'user-agent': 'lingtai',
                authorization: `Bearer ${token}`,
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
              },
              body: body === undefined ? undefined : JSON.stringify(body),
              signal,
            }).then(
              (
                response,
              ): Promise<
                { ok: true; data: unknown } | { ok: false; status: number; text: string; limits: RateLimitHeaders }
              > => {
                report(remainingOf(response))
                return !response.ok
                  ? response.text().then((text) => ({
                      ok: false,
                      status: response.status,
                      text,
                      limits: rateLimitHeadersOf(response),
                    }))
                  : response.status === 204
                    ? Promise.resolve({ ok: true, data: undefined })
                    : response.text().then((text) => ({
                        ok: true,
                        data: text === '' ? undefined : (JSON.parse(text) as unknown),
                      }))
              },
            ),
          (result) => !result.ok,
        ),
      catch: failed(path),
    })
    if (!result.ok) {
      let message = result.text.slice(0, 400)
      try {
        message = (JSON.parse(result.text) as { message?: string }).message ?? message
      } catch {
        // Not JSON. The raw prefix is more useful than nothing.
      }
      return yield* new GitHubFailed(result.status, path, message, result.limits)
    }
    return result.data as T
  })

/** The most text `githubText` reads: a body over this fails saying so and is never truncated. */
export const MAX_TEXT_BYTES = 32 * 1024 * 1024

/**
 * The text of `response`, or null when it passes `cap` bytes. Over `content-length` fails before reading; otherwise the
 * running count is checked as the body arrives and the reader is cancelled, so a body with no length is capped too.
 */
const readCapped = (response: Response, cap: number): Promise<string | null> => {
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length > cap) {
    return (response.body?.cancel() ?? Promise.resolve()).then(() => null)
  }
  if (response.body === null) return Promise.resolve('')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let text = ''
  const step = (): Promise<string | null> =>
    reader.read().then(({ done, value }) => {
      if (done) return text + decoder.decode()
      total += value.byteLength
      if (total > cap) return reader.cancel().then(() => null)
      text += decoder.decode(value, { stream: true })
      return step()
    })
  return step()
}

type TextResult =
  | { kind: 'text'; text: string }
  | { kind: 'redirect'; location: string | null }
  | { kind: 'api'; status: number; text: string; limits: RateLimitHeaders }
  | { kind: 'fail'; message: string }

/** GitHub's `message` from an error body, else its first 400 characters. */
const messageOf = (text: string): string => {
  try {
    return (JSON.parse(text) as { message?: string }).message ?? text.slice(0, 400)
  } catch {
    // Not JSON. The raw prefix is more useful than nothing.
    return text.slice(0, 400)
  }
}

/**
 * A plain-text read (#1609): `GET` with `githubJson`'s headers and `redirect: 'manual'`. A redirect's `Location` is
 * pre-signed storage: it is fetched at once **without** the token, which goes only to `api.github.com`, and never
 * logged or recorded. Only the first hop is a GitHub answer; a non-2xx from the second is `GitHubFailed(0, …)` saying
 * which status, so a storage 403 is never read as a missing permission. A body over `MAX_TEXT_BYTES` fails.
 */
export const githubText = (path: string, token: string): Effect.Effect<string, GitHubFailed> =>
  Effect.gen(function* () {
    const result = yield* Effect.tryPromise({
      // One `tryPromise` owns the signal from the first request to the last byte of the second body.
      try: (signal) =>
        observedRequest<TextResult>(
          'GET',
          path,
          (report) =>
            fetch(`${GITHUB_API}${path}`, {
              method: 'GET',
              redirect: 'manual',
              headers: {
                accept: 'application/vnd.github+json',
                'x-github-api-version': '2022-11-28',
                'user-agent': 'lingtai',
                authorization: `Bearer ${token}`,
              },
              signal,
            }).then((response): Promise<TextResult> => {
              report(remainingOf(response))
              if (response.status >= 300 && response.status < 400) {
                return Promise.resolve({ kind: 'redirect', location: response.headers.get('location') })
              }
              if (!response.ok) {
                return response.text().then((text) => ({
                  kind: 'api',
                  status: response.status,
                  text,
                  limits: rateLimitHeadersOf(response),
                }))
              }
              return readCapped(response, MAX_TEXT_BYTES).then((text) =>
                text === null ? { kind: 'fail', message: 'the body is over 32 MiB' } : { kind: 'text', text },
              )
            }),
          (first) => first.kind === 'api',
        ).then((first): Promise<TextResult> => {
          if (first.kind !== 'redirect') return Promise.resolve(first)
          if (first.location === null || first.location === '') {
            return Promise.resolve({ kind: 'fail', message: 'GitHub redirected with no Location' })
          }
          // No `authorization`: the URL is pre-signed and short-lived.
          return fetch(new URL(first.location, GITHUB_API).toString(), {
            method: 'GET',
            headers: { 'user-agent': 'lingtai' },
            signal,
          }).then((storage): Promise<TextResult> => {
            if (!storage.ok) {
              // The body is not quoted: a storage error can echo the signature.
              return (storage.body?.cancel() ?? Promise.resolve()).then((): TextResult => ({
                kind: 'fail',
                message: `the log storage answered ${storage.status}`,
              }))
            }
            return readCapped(storage, MAX_TEXT_BYTES).then((text): TextResult =>
              text === null ? { kind: 'fail', message: 'the log is over 32 MiB' } : { kind: 'text', text },
            )
          })
        }),
      catch: failed(path),
    })
    if (result.kind === 'api')
      return yield* new GitHubFailed(result.status, path, messageOf(result.text), result.limits)
    if (result.kind === 'fail') return yield* new GitHubFailed(0, path, result.message, undefined, { lasting: true })
    if (result.kind === 'redirect') return yield* new GitHubFailed(0, path, 'GitHub redirected twice')
    return result.text
  })

/** Which installation covers a repository, as an Effect. */
export const installationForRepoEffect = (
  auth: AppAuth,
  owner: string,
  repo: string,
): Effect.Effect<Installation, GitHubFailed | NotInstalledError> => {
  const path = `/repos/${owner}/${repo}/installation`
  return retryRead(appJwtEffect(auth, path), (jwt) => githubJson<RawInstallation>('GET', path, jwt)).pipe(
    Effect.map((raw) => toInstallation(raw, owner)),
    // 404 here means "no installation covers this repository", which is not the
    // same as "no such repository" and reads very differently to whoever is
    // trying to onboard it.
    Effect.catchIf(
      (err) => err.status === 404,
      () => Effect.fail(new NotInstalledError(owner, repo)),
    ),
  )
}

/** Which installation covers a repository, and what it may do there. */
export function installationForRepo(
  auth: AppAuth,
  owner: string,
  repo: string,
  signal?: AbortSignal,
): Promise<Installation> {
  return runGitHub(installationForRepoEffect(auth, owner, repo), signal)
}

/**
 * The permissions ADR 0006 settled on, and why each is needed.
 *
 * Checked at add time rather than discovered as a 403 in the middle of a run —
 * which is exactly how the PAT failure went unexplained for a day.
 */
export const REQUIRED_PERMISSIONS: { name: string; level: 'read' | 'write'; why: string }[] = [
  { name: 'issues', level: 'write', why: 'reading work items, writing lingtai:* labels and comments' },
  { name: 'contents', level: 'write', why: 'cloning, pushing agent/*, merging into base' },
  { name: 'pull_requests', level: 'write', why: 'opening and reading pull requests' },
  { name: 'workflows', level: 'write', why: 'pushing changes to .github/workflows' },
  { name: 'actions', level: 'write', why: "reading a job and its log, and re-running a run's failed jobs" },
  { name: 'checks', level: 'read', why: "reading a PR's check runs" },
  { name: 'statuses', level: 'read', why: "reading a PR's commit statuses" },
  { name: 'metadata', level: 'read', why: 'required by GitHub for any App' },
]

export interface PermissionGap {
  name: string
  need: string
  have: string
  why: string
}

/** Every required permission the installation does not actually grant. */
export function permissionGaps(installation: Installation): PermissionGap[] {
  const rank: Record<string, number> = { read: 1, write: 2, admin: 3 }
  return REQUIRED_PERMISSIONS.filter((r) => {
    const have = installation.permissions[r.name]
    return (rank[have ?? ''] ?? 0) < (rank[r.level] ?? 0)
  }).map((r) => ({
    name: r.name,
    need: r.level,
    have: installation.permissions[r.name] ?? 'none',
    why: r.why,
  }))
}

/**
 * What to do about a gap, in order. An installation can only accept what the
 * App already asks for, and a manifest applies only when an App is created — so
 * for an existing App the first step is the App's own permissions page.
 */
export function gapRemedyLines(appSlug: string | null, installationUrl: string | null): string[] {
  const appPage =
    appSlug === null
      ? "the App's permissions page (github.com/settings/apps, or the organisation's equivalent)"
      : `https://github.com/settings/apps/${appSlug}/permissions ` +
        `(an organisation's App: https://github.com/organizations/<org>/settings/apps/${appSlug}/permissions)`
  return [
    `1. If the App does not ask for them yet, add them at ${appPage}.`,
    `2. Then accept the new permissions on the installation: ${installationUrl ?? "the installation's settings page"}.`,
    'Then re-run.',
  ]
}

interface CachedToken {
  token: string
  expiresAtMs: number
}

/**
 * A source of valid installation tokens for one repository, as an `Effect`.
 *
 * Refreshes a minute before expiry rather than on a 401, so a token never
 * expires mid-merge — the one moment where retrying is least welcome.
 *
 * **One refresh at a time**, and that is the part that changed. A burst of
 * calls after expiry should not become a burst of token requests; it used to be
 * an in-flight promise cleared in a `.finally()`, which covers the two endings
 * a promise has and no others. A semaphore's permit is released when the effect
 * *leaves*, interruption included, and the second check inside the permit is
 * what turns "one at a time" into "one request"
 * ([0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md)).
 */
export const installationToken = (
  auth: AppAuth,
  installationId: number,
): Effect.Effect<Effect.Effect<string, GitHubFailed>> =>
  Effect.gen(function* () {
    const refreshing = yield* Semaphore.make(1)
    const cached = yield* Ref.make<CachedToken | null>(null)
    const path = `/app/installations/${installationId}/access_tokens`

    const fresh = Effect.map(Ref.get(cached), (c) =>
      c !== null && c.expiresAtMs - Date.now() > 60_000 ? c.token : null,
    )

    // `tryPromise` hands `fetch` a signal that aborts when the fiber is
    // interrupted, which is how a caller's signal stops the request itself.
    // The minting `POST` is retried by kind: safe to repeat, two valid tokens change nothing else. The loop sits
    // inside the permit (see above, "one refresh at a time"): outside it the next queued caller would take the
    // permit during a wait and send its own mint. This is not a 0122 mirror permit, so `retry.ts`'s "no wait holds
    // a permit" does not apply.
    const fetchToken = retryRead(appJwtEffect(auth, path), (jwt) =>
      githubJson<{ token: string; expires_at: string }>('POST', path, jwt),
    ).pipe(
      Effect.tap((raw) => Ref.set(cached, { token: raw.token, expiresAtMs: Date.parse(raw.expires_at) })),
      Effect.map((raw) => raw.token),
    )

    return Effect.flatMap(fresh, (token) =>
      token !== null
        ? Effect.succeed(token)
        : refreshing.withPermits(1)(
            // Checked again inside the permit: whoever was queued behind the one
            // request wants its answer, not another request.
            Effect.flatMap(fresh, (again) => (again !== null ? Effect.succeed(again) : fetchToken)),
          ),
    )
  })

type TokenSource = Effect.Effect<string, GitHubFailed>

/**
 * What a process has learned from GitHub about one App (#1433), keyed by the App
 * id — which is not secret — and never by the credentials object, which
 * `githubClientAuth()` builds afresh on every call.
 */
interface AuthCache {
  repos: Map<string, Installation>
  tokens: Map<number, TokenSource>
}
const authCaches = new Map<string, AuthCache>()

const authCacheOf = (auth: AppAuth): AuthCache => {
  let cache = authCaches.get(auth.appId)
  if (cache === undefined) {
    cache = { repos: new Map(), tokens: new Map() }
    authCaches.set(auth.appId, cache)
  }
  return cache
}

const repoKey = (owner: string, repo: string): string => `${owner}/${repo}`.toLowerCase()

/** Empties the cache; for tests, which count requests. */
export const forgetGitHubAuthCache = (): void => {
  authCaches.clear()
}

/**
 * The installation covering `owner/repo`, asked of GitHub once per process. Only a
 * success is kept. Onboarding reads `installationForRepo` instead, uncached, for
 * the permissions. Two first lookups may both ask: one extra request, once.
 */
export const installationOf = (
  auth: AppAuth,
  owner: string,
  repo: string,
): Effect.Effect<Installation, GitHubFailed | NotInstalledError> =>
  Effect.gen(function* () {
    const cache = authCacheOf(auth)
    const key = repoKey(owner, repo)
    const hit = cache.repos.get(key)
    if (hit !== undefined) return hit
    const found = yield* installationForRepoEffect(auth, owner, repo)
    cache.repos.set(key, found)
    return found
  })

/** The installation's token source, built once per process so its refresh spans every client. */
export const tokenSourceOf = (auth: AppAuth, installationId: number): Effect.Effect<TokenSource> =>
  Effect.gen(function* () {
    const cache = authCacheOf(auth)
    const hit = cache.tokens.get(installationId)
    if (hit !== undefined) return hit
    const source = yield* installationToken(auth, installationId)
    cache.tokens.set(installationId, source)
    return source
  })

/**
 * Forgets exactly what failed: the token source and the repository's installation,
 * each only if it is still the one that was used, so a slow failure from an old
 * client cannot delete what a newer one has just built.
 */
export const forgetAuthEntry = (
  auth: AppAuth,
  owner: string,
  repo: string,
  installation: Installation,
  source: TokenSource,
): void => {
  const cache = authCaches.get(auth.appId)
  if (cache === undefined) return
  if (cache.tokens.get(installation.id) === source) cache.tokens.delete(installation.id)
  const key = repoKey(owner, repo)
  if (cache.repos.get(key) === installation) cache.repos.delete(key)
}

/** One repository an installation can see. */
export interface VisibleRepository {
  owner: string
  repo: string
  private: boolean
}

/**
 * Reading what the App can see, and nothing else (#168).
 *
 * **`GET` is the only method on it**, and the type says so: this is the
 * surface the repository picker is allowed, and the picker writes nothing. A
 * test hands it a fake that fails any other method, the assertion #161's
 * proposal carries.
 *
 * `as` is who asks: `"app"` is the App's JWT, which can read the App's own
 * installations and nothing inside them; a number is that installation's token.
 * Minting that token is a `POST` to `/app/installations/{id}/access_tokens`,
 * and it lives beneath this seam on purpose — it is authentication, it changes
 * nothing anyone can see, and every `GET` in this system already pays for one.
 */
export interface AppReader {
  request<T>(method: 'GET', path: string, as: 'app' | number): Promise<T>
}

export function createAppReader(auth: AppAuth): AppReader {
  const tokens = new Map<number, Effect.Effect<string, GitHubFailed>>()
  // A miss yields between the `get` and the `set`, so two first reads for one
  // installation can each build a cache: one extra token request, once per reader.
  const readAsApp = <T>(method: string, path: string, as: 'app' | number): Effect.Effect<T, GitHubFailed> =>
    Effect.gen(function* () {
      if (method !== 'GET') return yield* Effect.die(new Error(`the App reader only reads: refused ${method} ${path}`))
      let token: string
      if (as === 'app') {
        token = yield* appJwtEffect(auth, path)
      } else {
        let source = tokens.get(as)
        if (source === undefined) {
          source = yield* installationToken(auth, as)
          tokens.set(as, source)
        }
        token = yield* source
      }
      return yield* githubJson<T>(method, path, token)
    })
  return {
    request: <T>(method: 'GET', path: string, as: 'app' | number) => runGitHub(readAsApp<T>(method, path, as)),
  }
}

/** GitHub's own page size ceiling, and how far a listing pages before it refuses. */
const PAGE = 100
const MAX_PAGES = 20

/**
 * Every installation of this App — the App's own report.
 *
 * `GET /app/installations`, with the App's JWT. This is also what an
 * `installation_id` arriving on the setup URL is checked against: an id that
 * is not in here is not one of this App's installations, whatever the query
 * string says.
 */
export const appInstallationsEffect = (reader: AppReader): Effect.Effect<Installation[], GitHubFailed> =>
  Effect.gen(function* () {
    const out: Installation[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const path = `/app/installations?per_page=${PAGE}&page=${page}`
      const raw = yield* Effect.tryPromise({
        try: () => reader.request<RawInstallation[]>('GET', path, 'app'),
        catch: failed(path),
      })
      out.push(...raw.map((r) => toInstallation(r)))
      if (raw.length < PAGE) return out
    }
    return yield* new GitHubFailed(
      0,
      '/app/installations',
      `more than ${MAX_PAGES * PAGE} installations — the listing is incomplete`,
    )
  })

/**
 * What one installation can see.
 *
 * **`GET /installation/repositories`, the blunt endpoint, on purpose.** There
 * are two finer ones — `GET /user/installations` and
 * `GET /user/installations/{id}/repositories` answer *what can this person
 * see*, which is the better question — and both need a **user-to-server
 * token**, which Lingtai does not have: it has no user OAuth, and
 * [0045](../../../doc/decisions-archive/0045-one-team-one-conductor.md) names who is
 * asking as a separate epic. Under one team and one conductor, *what the App
 * can see* is the right answer rather than a compromise. Reach for the `/user/`
 * endpoints and there is no token to call them with.
 */
export const installationRepositoriesEffect = (
  reader: AppReader,
  installationId: number,
): Effect.Effect<VisibleRepository[], GitHubFailed> =>
  Effect.gen(function* () {
    const out: VisibleRepository[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const path = `/installation/repositories?per_page=${PAGE}&page=${page}`
      const raw = yield* Effect.tryPromise({
        try: () =>
          reader.request<{
            repositories: { name: string; owner: { login: string }; private: boolean }[]
          }>('GET', path, installationId),
        catch: failed(path),
      })
      out.push(...raw.repositories.map((r) => ({ owner: r.owner.login, repo: r.name, private: r.private })))
      if (raw.repositories.length < PAGE) return out
    }
    return yield* new GitHubFailed(
      0,
      '/installation/repositories',
      `installation ${installationId} can see more than ${MAX_PAGES * PAGE} repositories — the listing is incomplete`,
    )
  })
