/** A read, and the token mint, retried by kind (#1594), over a stubbed `fetch` and `TestClock`. */
import { generateKeyPairSync } from 'node:crypto'

import { OnRetry, type RetryLine } from '@lingtai/env'
import { Duration, Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  forgetGitHubAuthCache,
  installationForRepoEffect,
  makeGitHub,
  type AppAuth,
  type GitHub,
  type GitHubFailed,
  type NotInstalledError,
  type Installation,
} from '../src/index.ts'

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})
const auth: AppAuth = { appId: '123456', privateKey }
const installation: Installation = {
  id: 1,
  permissions: {},
  account: 'o',
  repositorySelection: 'selected',
  htmlUrl: null,
  appSlug: null,
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const minted = (n = 0) => json({ token: `ghs_${n}`, expires_at: new Date(Date.now() + 3_600_000).toISOString() }, 201)
const reset = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }))

type Init = { method?: string; headers?: Record<string, string> }
type Answer = (n: number, url: string, init: Init) => Response | Promise<Response>
const requests: { method: string; url: string; authorization: string | undefined }[] = []
let mints = 0
/** Stubs `fetch`: the token request is counted apart, every other one is answered by `answer(n)`, `n` from 1. */
const stub = (answer: Answer, mint: () => Response | Promise<Response> = () => minted(++mints)) => {
  requests.length = 0
  mints = 0
  vi.stubGlobal('fetch', async (url: string, init: Init) => {
    if (String(url).includes('/access_tokens')) return mint()
    requests.push({ method: init.method ?? 'GET', url: String(url), authorization: init.headers?.['authorization'] })
    return answer(requests.length, String(url), init)
  })
}

/** Runs `eff` on a `TestClock` moved a second at a time (the stub's promises resolve between steps); the seconds it took. */
const clocked = async <A>(eff: Effect.Effect<A, GitHubFailed | NotInstalledError>, lines: RetryLine[] = []) => {
  let seconds = 0
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      let done = false
      const fiber = yield* Effect.forkChild(
        Effect.ensuring(
          Effect.result(eff),
          Effect.sync(() => {
            done = true
          }),
        ),
      )
      for (let i = 0; i < 200 && !done; i++) {
        yield* Effect.promise(() => new Promise((r) => setTimeout(r, 0)))
        if (done) break
        yield* TestClock.adjust(Duration.seconds(1))
        seconds++
      }
      return yield* Fiber.join(fiber)
    }).pipe(
      Effect.provideService(OnRetry, (line) => Effect.sync(() => void lines.push(line))),
      Effect.provide(TestClock.layer()),
    ),
  )
  return { result, seconds }
}
const flipped = async <A>(eff: Effect.Effect<A, GitHubFailed | NotInstalledError>, lines?: RetryLine[]) => {
  const { result, seconds } = await clocked(eff, lines)
  if (result._tag !== 'Failure') throw new Error('expected a failure')
  return { error: result.failure as GitHubFailed, seconds }
}

const client = (over: Record<string, unknown> = {}) =>
  makeGitHub({ auth, owner: 'o', repo: 'r', installation, ...over })
const read = () => Effect.flatMap(client(), (g) => g.matchingRefs('x'))

describe('a read retried by kind', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  it('a GET answered 502, 502, 200 returns the 200 after 2 retries', async () => {
    stub((n) => (n < 3 ? json({ message: 'bad gateway' }, 502) : json([])))
    const lines: RetryLine[] = []
    const { result } = await clocked(read(), lines)
    expect(result).toMatchObject({ _tag: 'Success', success: [] })
    expect(requests).toHaveLength(3)
    expect(lines).toHaveLength(2)
  })

  it('ECONNRESET then 200 likewise, and the errno is kept on a spent failure', async () => {
    stub((n) => (n < 2 ? reset() : json([])))
    expect((await clocked(read())).result._tag).toBe('Success')
    expect(requests).toHaveLength(2)

    stub(() => reset())
    const { error } = await flipped(read())
    expect(error).toMatchObject({
      status: 0,
      errno: 'ECONNRESET',
      kind: 'transient',
      row: 'errno-ECONNRESET',
      retries: 3,
    })
    expect(error.cause).toBeDefined()
    expect(requests).toHaveLength(4)
  })

  it('401, 404 and a permission 403 fail at once with retries 0', async () => {
    for (const status of [401, 404, 403]) {
      stub(() => json({ message: 'no' }, status))
      const { error, seconds } = await flipped(read())
      expect(error).toMatchObject({ status, kind: 'lasting', retries: 0 })
      expect(requests).toHaveLength(1)
      expect(seconds).toBe(0)
    }
  })

  it('a POST, a PATCH and rerunFailedJobs answered 502 are each sent exactly once', async () => {
    for (const [method, write] of [
      ['POST', (g: GitHub) => g.comment(1, 'x')],
      ['PATCH', (g: GitHub) => g.updateBody(1, 'x')],
    ] as const) {
      stub(() => json({ message: 'bad gateway' }, 502))
      const { error } = await flipped(
        Effect.flatMap(client(), (g) => write(g) as Effect.Effect<unknown, GitHubFailed | NotInstalledError>),
      )
      expect(error.status).toBe(502)
      expect(error.kind).toBeNull()
      expect(requests.map((r) => r.method)).toEqual([method])
    }
    stub(() => json({ message: 'bad gateway' }, 502))
    await flipped(Effect.flatMap(client(), (g) => g.rerunFailedJobs(9)))
    expect(requests.map((r) => r.method)).toEqual(['POST'])
  })

  it('a rate limit reaches the lock with no loop try, with and without a port', async () => {
    for (const reply of [
      () => json({ message: 'slow down' }, 429),
      () => json({ message: 'denied' }, 403, { 'retry-after': '30' }),
    ]) {
      stub(reply)
      const { error } = await flipped(read())
      expect(error.status).toBeGreaterThan(0)
      expect(error.kind).toBeNull()
      expect(requests).toHaveLength(1)

      stub((n) => (n === 1 ? reply() : json([])))
      let asked = 0
      const onRateLimited = () => Effect.sync(() => (asked++, { kind: 'retry' as const, after: Duration.minutes(1) }))
      const { result } = await clocked(Effect.flatMap(client({ onRateLimited }), (g) => g.matchingRefs('x')))
      // The lock waited a minute, once, and the retry was its own: two requests in all, no loop line.
      expect(result._tag).toBe('Success')
      expect(asked).toBe(1)
      expect(requests).toHaveLength(2)
    }
  })

  it('a 503 with retry-after 5 waits 5 s; with 120 it ends as spent without waiting', async () => {
    stub((n) => (n === 1 ? json({ message: 'busy' }, 503, { 'retry-after': '5' }) : json([])))
    const lines: RetryLine[] = []
    expect((await clocked(read(), lines)).result._tag).toBe('Success')
    expect(lines.map((l) => Duration.toSeconds(l.wait))).toEqual([5])

    stub(() => json({ message: 'busy' }, 503, { 'retry-after': '120' }))
    const { error, seconds } = await flipped(read())
    expect(error).toMatchObject({ status: 503, kind: 'lasting', retries: 0 })
    expect(requests).toHaveLength(1)
    expect(seconds).toBe(0)
  })

  it('reads the token each try, and a failing token source is called once, not four times', async () => {
    stub(
      (n) => (n < 3 ? json({ message: 'bad gateway' }, 502) : json([])),
      () => minted(++mints),
    )
    await clocked(read())
    expect(requests.map((r) => r.authorization)).toEqual(['Bearer ghs_1', 'Bearer ghs_1', 'Bearer ghs_1'])

    // A source that fails with a transient 503: without the credential wrapper the request loop would retry it.
    stub(
      () => json([]),
      () => json({ message: 'down' }, 503),
    )
    forgetGitHubAuthCache()
    const { error } = await flipped(
      Effect.flatMap(makeGitHub({ auth, owner: 'o', repo: 'r', installation }), (g) => g.matchingRefs('x')),
    )
    expect(error.status).toBe(503)
    expect(requests).toHaveLength(0)
  })

  it('a job read answered 502 then 200 succeeds; 502 forever fails timed out at 60 s, never later', async () => {
    stub((n) =>
      n < 2 ? json({ message: 'bad gateway' }, 502) : json({ id: 9, name: 'j', conclusion: 'failure', steps: [] }),
    )
    const ok = await clocked(Effect.flatMap(client(), (g) => g.job(9)))
    expect(ok.result._tag).toBe('Success')

    // The tries' own waits (2 + 10 + 30 s) all fit in 60 s, so a slow GitHub is cut by the bound: make each try hang.
    stub(() => new Promise<Response>(() => {}))
    const { error, seconds } = await flipped(Effect.flatMap(client(), (g) => g.job(9)))
    expect(error.detail).toBe('timed out')
    expect(seconds).toBeLessThanOrEqual(61)
    expect(seconds).toBeGreaterThanOrEqual(60)
  })

  it('githubText failures are lasting and are not retried', async () => {
    stub(() => new Response(null, { status: 302 }))
    const { error } = await flipped(Effect.flatMap(client(), (g) => g.jobLog(9)))
    expect(error).toMatchObject({ status: 0, lasting: true, kind: 'lasting', retries: 0 })
    expect(requests).toHaveLength(1)
  })
})

describe('the mint and the installation lookup', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  it('a mint answered 503 then 201 yields a token; two concurrent callers send one sequence', async () => {
    let n = 0
    stub(
      () => json([]),
      () => (++n < 3 ? json({ message: 'down' }, 503) : minted(n)),
    )
    const { result } = await clocked(
      Effect.flatMap(client(), (g) => Effect.all([g.matchingRefs('a'), g.matchingRefs('b')], { concurrency: 2 })),
    )
    expect(result._tag).toBe('Success')
    expect(n).toBe(3)
  })

  it('the installation lookup answered 502 then 200 builds the client', async () => {
    stub((n, url) =>
      url.endsWith('/installation') && n === 1
        ? json({ message: 'bad gateway' }, 502)
        : url.endsWith('/installation')
          ? json({ id: 7, permissions: {}, account: { login: 'o' }, repository_selection: 'selected' })
          : json([]),
    )
    const { result } = await clocked(
      installationForRepoEffect(auth, 'o', 'r') as Effect.Effect<unknown, GitHubFailed | NotInstalledError>,
    )
    expect(result._tag).toBe('Success')
    expect(requests).toHaveLength(2)
  })
})
