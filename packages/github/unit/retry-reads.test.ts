/** A read, and the token mint, retried by kind (#1594), over a stubbed `fetch` and `TestClock`. */
import { generateKeyPairSync } from 'node:crypto'

import { BOARD_RETRY_POLICY, OnRetry, type RetryLine } from '@lingtai/env'
import { Clock, Duration, Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  forgetGitHubAuthCache,
  githubRetryLog,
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
/** An answer that never settles, and is not waited for: the effect is then parked on the clock alone. */
const hang = Symbol('hang')
type Answer = (n: number, url: string, init: Init) => Response | Promise<Response> | typeof hang
const requests: { method: string; url: string; authorization: string | undefined }[] = []
let mints = 0

/**
 * What the effect under test is doing, as far as the clock driver needs to know: answers the stub has in flight,
 * answers that settled and have not yet been followed by a reaction (a `fetch`, a sleep, the end), the sleeps pending
 * with their deadlines. The driver moves the clock only when nothing is in flight and nothing is owed.
 */
const watch = {
  inflight: 0,
  owed: 0,
  armed: false,
  ended: false,
  sleeps: [] as { at: number }[],
  notify: undefined as (() => void) | undefined,
  idle: () => watch.ended || (watch.armed && watch.inflight === 0 && watch.owed === 0),
  check: () => {
    if (!watch.idle()) return
    const notify = watch.notify
    watch.notify = undefined
    notify?.()
  },
  react: () => {
    watch.owed = Math.max(0, watch.owed - 1)
    watch.check()
  },
  reset: () => {
    Object.assign(watch, { inflight: 0, owed: 0, armed: false, ended: false, sleeps: [], notify: undefined })
  },
}
const tracked = (answer: Response | Promise<Response> | typeof hang): Promise<Response> => {
  // In flight first, then the reaction: the other order is a moment with nothing in flight and nothing owed.
  if (answer !== hang) watch.inflight++
  watch.react()
  if (answer === hang) return new Promise<Response>(() => {})
  const settled = () => {
    watch.inflight--
    watch.owed++
    watch.check()
  }
  return Promise.resolve(answer).then(
    (response) => (settled(), response),
    (error: unknown) => {
      settled()
      throw error
    },
  )
}
/** Stubs `fetch`: the token request is counted apart, every other one is answered by `answer(n)`, `n` from 1. */
const stub = (answer: Answer, mint: () => Response | Promise<Response> = () => minted(++mints)) => {
  requests.length = 0
  mints = 0
  vi.stubGlobal('fetch', (url: string, init: Init) => {
    if (String(url).includes('/access_tokens')) return tracked(mint())
    requests.push({ method: init.method ?? 'GET', url: String(url), authorization: init.headers?.['authorization'] })
    return tracked(answer(requests.length, String(url), init))
  })
}

const MOST_ADVANCES = 50
/**
 * Runs `eff` on a `TestClock`, moved only to the earliest pending deadline and only once the stub has nothing in flight
 * and every settled answer has been followed by a reaction; the seconds it took are the clock's own.
 */
const clocked = async <A>(eff: Effect.Effect<A, GitHubFailed | NotInstalledError>, lines: RetryLine[] = []) => {
  watch.reset()
  let seconds = 0
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const testClock = yield* TestClock.testClockWith(Effect.succeed)
      let kicked: () => void = () => {}
      const kickedP = new Promise<void>((r) => (kicked = r))
      // Every sleep the effect makes is recorded with its deadline, and forgotten when it ends, interrupted or not.
      const recording: Clock.Clock = {
        ...testClock,
        sleep: (duration) =>
          Effect.suspend(() => {
            const entry = {
              at: testClock.currentTimeMillisUnsafe() + Duration.toMillis(Duration.fromInputUnsafe(duration)),
            }
            watch.sleeps.push(entry)
            watch.react()
            kicked()
            return Effect.ensuring(
              testClock.sleep(duration),
              Effect.sync(() => void watch.sleeps.splice(watch.sleeps.indexOf(entry), 1)),
            )
          }),
      }
      // The effect starts inside a clock wake, so the clock tracks its run up to the first suspension.
      const fiber = yield* Effect.forkChild(
        Effect.provideService(
          Effect.andThen(
            Effect.sleep(Duration.millis(1)),
            Effect.ensuring(
              Effect.result(eff),
              Effect.sync(() => {
                watch.ended = true
                watch.check()
              }),
            ),
          ),
          Clock.Clock,
          recording,
        ),
      )
      yield* Effect.promise(() => kickedP)
      yield* TestClock.adjust(Duration.millis(1))
      const start = testClock.currentTimeMillisUnsafe()
      watch.armed = true
      for (let advances = 0; ; advances++) {
        yield* Effect.promise(
          () =>
            new Promise<void>((r) => {
              watch.notify = r
              watch.check()
            }),
        )
        if (watch.ended) break
        const next = watch.sleeps.reduce<number | undefined>(
          (m, s) => (m === undefined || s.at < m ? s.at : m),
          undefined,
        )
        if (next === undefined) {
          yield* Fiber.interrupt(fiber)
          return yield* Effect.die(new Error('the effect is parked on nothing the clock can end'))
        }
        if (advances >= MOST_ADVANCES) {
          yield* Fiber.interrupt(fiber)
          return yield* Effect.die(new Error(`the effect still waits after ${MOST_ADVANCES} advances of the clock`))
        }
        yield* TestClock.adjust(Duration.millis(next - testClock.currentTimeMillisUnsafe()))
      }
      const answer = yield* Fiber.join(fiber)
      seconds = (testClock.currentTimeMillisUnsafe() - start) / 1000
      return answer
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

  it('reads the credential again on every try: a token near its end is minted afresh each time', async () => {
    // A token with 30 s left is never handed out (more than 60 s are needed), so each try reads, and mints, anew.
    const shortLived = () =>
      json({ token: `ghs_${++mints}`, expires_at: new Date(Date.now() + 30_000).toISOString() }, 201)
    stub((n) => (n < 3 ? json({ message: 'bad gateway' }, 502) : json([])), shortLived)
    const { result } = await clocked(read())
    expect(result._tag).toBe('Success')
    // Credential acquisition outside the loop would send all three with `ghs_1` and mint once.
    expect(requests.map((r) => r.authorization)).toEqual(['Bearer ghs_1', 'Bearer ghs_2', 'Bearer ghs_3'])
    expect(mints).toBe(3)
  })

  it('a credential that fails 503 is retried by its own loop once, and the request loop does not retry it again', async () => {
    let mintRequests = 0
    stub(
      () => json([]),
      () => (++mintRequests, json({ message: 'down' }, 503)),
    )
    const { error } = await flipped(read())
    expect(error).toMatchObject({ status: 503, kind: 'transient', retries: 3 })
    // One mint sequence is 1 + 3 tries; the request loop passing the failure on gives 4, not 4 x 4.
    expect(mintRequests).toBe(4)
    expect(requests).toHaveLength(0)
  })

  it("the board policy ends a read after three requests and 3 s, where the daemon's takes four and 42 s", async () => {
    stub(() => json({ message: 'bad gateway' }, 502))
    const board = await flipped(
      Effect.flatMap(client({ retry: { policy: BOARD_RETRY_POLICY } }), (g) => g.matchingRefs('x')),
    )
    expect(board.error).toMatchObject({ status: 502, retries: 2 })
    expect(requests).toHaveLength(3)
    expect(board.seconds).toBe(3)

    stub(() => json({ message: 'bad gateway' }, 502))
    const daemon = await flipped(read())
    expect(requests).toHaveLength(4)
    expect(daemon.seconds).toBe(42)
  })

  it("a retry is told with the request path and what it met, through the client's own onRetry", async () => {
    stub((n) => (n < 3 ? json({ message: 'bad gateway' }, 502) : json([])))
    const lines: RetryLine[] = []
    const told: string[] = []
    const retry = { onRetry: (line: RetryLine) => Effect.sync(() => void lines.push(line)) }
    await clocked(Effect.flatMap(client({ retry }), (g) => g.matchingRefs('x')))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ status: 502, row: 'server-error' })
    expect(lines[0]?.path).toContain('matching-refs')

    stub((n) => (n < 2 ? reset() : json([])))
    const logged = githubRetryLog((line) => void told.push(line))
    await clocked(Effect.flatMap(client({ retry: logged }), (g) => g.matchingRefs('x')))
    expect(told).toHaveLength(1)
    expect(told[0]).toMatch(/matching-refs.*ECONNRESET/)
    expect(told[0]).not.toMatch(/ghs_|authorization/i)
  })

  it('a job read answered 502 then 200 succeeds; 502 forever fails timed out at 60 s, never later', async () => {
    stub((n) =>
      n < 2 ? json({ message: 'bad gateway' }, 502) : json({ id: 9, name: 'j', conclusion: 'failure', steps: [] }),
    )
    const ok = await clocked(Effect.flatMap(client(), (g) => g.job(9)))
    expect(ok.result._tag).toBe('Success')

    // Three 502s spend the waits (2 + 10 + 30 s) and the fourth try hangs: the 60 s bound is the whole loop's, so it
    // ends at 60 s and not at 42 s + 60 s. A bound reset on each try would end this at 102 s.
    stub((n) => (n <= 3 ? json({ message: 'bad gateway' }, 502) : hang))
    const { error, seconds } = await flipped(Effect.flatMap(client(), (g) => g.job(9)))
    expect(error.detail).toBe('timed out')
    expect(requests).toHaveLength(4)
    expect(seconds).toBe(60)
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
