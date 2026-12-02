/** `job`, `annotations` and `jobLog` (#1609), over a stubbed `fetch`. */
import { generateKeyPairSync } from 'node:crypto'

import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  forgetGitHubAuthCache,
  makeGitHub,
  type GitHubFailed,
  PermissionDenied,
  type AppAuth,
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
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const token = () => json({ token: 'ghs_x', expires_at: new Date(Date.now() + 3_600_000).toISOString() }, 201)
const STORAGE = 'https://storage.example/log?sig=SECRET'
const redirect = () => new Response(null, { status: 302, headers: { location: STORAGE } })

type Init = { method?: string; headers?: Record<string, string> }
const calls: { url: string; init: Init }[] = []
const github = (answer: (url: string, init: Init) => Response) => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init: Init) => {
    if (String(url).includes('/access_tokens')) return token()
    calls.push({ url: String(url), init })
    return answer(String(url), init)
  })
  return makeGitHub({ auth, owner: 'o', repo: 'r', installation })
}
const jobLog = (answer: (url: string, init: Init) => Response) =>
  Effect.mapError(
    Effect.flatMap(github(answer), (g) => g.jobLog(9)),
    (e) => e as GitHubFailed,
  )

describe('the job reads', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('jobLog follows the redirect with no authorization and returns its text', async () => {
    const text = await Effect.runPromise(
      jobLog((url) => (url.startsWith('https://api.github.com') ? redirect() : new Response('the log'))),
    )
    expect(text).toBe('the log')
    expect(calls).toHaveLength(2)
    expect(calls[0]!.init.headers!['authorization']).toBe('Bearer ghs_x')
    expect(calls[1]!.url).toBe(STORAGE)
    expect(Object.keys(calls[1]!.init.headers ?? {}).map((k) => k.toLowerCase())).not.toContain('authorization')
  })

  it('a 403 is PermissionDenied naming actions at read', async () => {
    const err = await Effect.runPromise(Effect.flip(jobLog(() => json({ message: 'Resource not accessible' }, 403))))
    expect(err).toBeInstanceOf(PermissionDenied)
    expect((err as PermissionDenied).permission).toBe('actions')
    expect((err as PermissionDenied).level).toBe('read')
  })

  it('404 and 410 fail with their status', async () => {
    for (const status of [404, 410]) {
      const err = await Effect.runPromise(Effect.flip(jobLog(() => json({ message: 'gone' }, status))))
      expect(err).not.toBeInstanceOf(PermissionDenied)
      expect(err.status).toBe(status)
    }
  })

  it('a storage 403 is not a missing permission, and the URL is not recorded', async () => {
    const err = await Effect.runPromise(
      Effect.flip(
        jobLog((url) =>
          url.startsWith('https://api.github.com') ? redirect() : new Response('SECRET', { status: 403 }),
        ),
      ),
    )
    expect(err).not.toBeInstanceOf(PermissionDenied)
    expect(err.status).toBe(0)
    expect(err.detail).toContain('403')
    expect(JSON.stringify(err)).not.toContain('SECRET')
  })

  it('a redirect with no Location fails', async () => {
    const err = await Effect.runPromise(Effect.flip(jobLog(() => new Response(null, { status: 302 }))))
    expect(err.detail).toContain('Location')
  })

  it('a body over 32 MiB fails saying so, by length and by streamed count', async () => {
    const big = (headers: Record<string, string>, chunks: number) => () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (chunks-- > 0) controller.enqueue(new Uint8Array(1024 * 1024))
            else controller.close()
          },
        }),
        { headers },
      )
    const viaRedirect = (second: () => Response) => (url: string) =>
      url.startsWith('https://api.github.com') ? redirect() : second()
    const byLength = await Effect.runPromise(
      Effect.flip(jobLog(viaRedirect(big({ 'content-length': String(33 * 1024 * 1024) }, 1)))),
    )
    expect(byLength.detail).toContain('32 MiB')
    const streamed = await Effect.runPromise(Effect.flip(jobLog(viaRedirect(big({}, 40)))))
    expect(streamed.detail).toContain('32 MiB')
  })

  it('a stalled answer fails as a timeout', async () => {
    vi.useFakeTimers()
    const stalled = () => new Response(new ReadableStream<Uint8Array>({ start() {} }))
    const outcome = Effect.runPromise(
      Effect.flip(jobLog((url) => (url.startsWith('https://api.github.com') ? redirect() : stalled()))),
    )
    await vi.advanceTimersByTimeAsync(61_000)
    const err = await outcome
    expect(err.status).toBe(0)
    expect(err.detail).toBe('timed out')
  })

  it('a stalled token fetch fails as a timeout too', async () => {
    vi.useFakeTimers()
    calls.length = 0
    vi.stubGlobal('fetch', (url: string) =>
      String(url).includes('/access_tokens') ? new Promise<Response>(() => {}) : Promise.resolve(json({})),
    )
    const outcome = Effect.runPromise(
      Effect.flip(Effect.flatMap(makeGitHub({ auth, owner: 'o', repo: 'r', installation }), (g) => g.job(9))),
    )
    await vi.advanceTimersByTimeAsync(61_000)
    const err = (await outcome) as GitHubFailed
    expect(err.detail).toBe('timed out')
  })

  it('job and annotations parse the API shape', async () => {
    const job = await Effect.runPromise(
      Effect.flatMap(
        github(() =>
          json({
            id: 9,
            run_id: 3,
            name: 'check',
            conclusion: 'failure',
            steps: [{ number: 1, name: 'test', conclusion: 'failure' }],
          }),
        ),
        (g) => g.job(9),
      ),
    )
    expect(job).toEqual({
      id: 9,
      runId: 3,
      name: 'check',
      conclusion: 'failure',
      steps: [{ number: 1, name: 'test', conclusion: 'failure' }],
    })
    const annotations = await Effect.runPromise(
      Effect.flatMap(
        github(() => json([{ path: 'a.ts', start_line: 4, annotation_level: 'failure', title: 't', message: 'm' }])),
        (g) => g.annotations(9),
      ),
    )
    expect(annotations).toEqual([{ path: 'a.ts', startLine: 4, level: 'failure', title: 't', message: 'm' }])
    expect(calls[0]!.url).toContain('/check-runs/9/annotations?per_page=50')
  })

  it('a 403 on annotations names checks; on job names actions', async () => {
    const forbidden = () => json({ message: 'no' }, 403)
    const a = await Effect.runPromise(Effect.flip(Effect.flatMap(github(forbidden), (g) => g.annotations(1))))
    expect((a as PermissionDenied).permission).toBe('checks')
    const j = await Effect.runPromise(Effect.flip(Effect.flatMap(github(forbidden), (g) => g.job(1))))
    expect((j as PermissionDenied).permission).toBe('actions')
  })
  describe('rerunFailedJobs', () => {
    const rerun = (answer: (url: string, init: Init) => Response) =>
      Effect.mapError(
        Effect.flatMap(github(answer), (g) => g.rerunFailedJobs(11)),
        (e) => e as GitHubFailed,
      )

    it('posts to the run and a 201 with a body or none is success', async () => {
      await Effect.runPromise(rerun(() => json({}, 201)))
      expect(calls[0]!.init.method).toBe('POST')
      expect(calls[0]!.url).toMatch(/\/actions\/runs\/11\/rerun-failed-jobs$/)
      await Effect.runPromise(rerun(() => new Response(null, { status: 201 })))
    })

    it('a 403 is PermissionDenied naming actions at write', async () => {
      const err = await Effect.runPromise(Effect.flip(rerun(() => json({ message: 'Resource not accessible' }, 403))))
      expect(err).toBeInstanceOf(PermissionDenied)
      expect((err as PermissionDenied).permission).toBe('actions')
      expect((err as PermissionDenied).level).toBe('write')
    })

    it('a 403 for a run not completed is a plain failure with GitHub message', async () => {
      // The wording is GitHub's, not ours: pinned here from the ticket, to be settled by #1633's first refused re-run.
      const err = await Effect.runPromise(
        Effect.flip(rerun(() => json({ message: 'This workflow run is not completed' }, 403))),
      )
      expect(err).not.toBeInstanceOf(PermissionDenied)
      expect(err.status).toBe(403)
      expect(err.message).toContain('not completed')
    })

    it('a 422 and a 5xx fail with their status', async () => {
      for (const status of [422, 502]) {
        const err = await Effect.runPromise(Effect.flip(rerun(() => json({ message: 'no' }, status))))
        expect(err.status).toBe(status)
      }
    })
  })
})
