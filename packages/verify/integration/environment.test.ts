/**
 * A tiny HTTP server as an environment: ready, cases run against it, a stop that leaves the port free and
 * the process group gone — including a backgrounded grandchild. No model is needed: `do: open /`.
 *
 * Run only this file: `pnpm vitest run --project integration packages/verify/integration/environment.test.ts`.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type EnvironmentSpec, startEnvironment } from '../src/environment.ts'
import {
  type Model,
  exitCodeOf,
  fsResultWriter,
  fsStash,
  parseCases,
  prepareResultsDir,
  runCases,
} from '../src/index.ts'
import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '../src/playwright.ts'

// Through the one door, so PLAYWRIGHT_BROWSERS_PATH is set before Playwright's registry is fixed (#1720).
const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))

const SERVER = `node -e "require('http').createServer((q,r)=>r.end('<h1>up</h1>')).listen(process.env.PORT,'127.0.0.1')"`

const spec = (over: Partial<EnvironmentSpec> = {}): EnvironmentSpec => ({
  ports: { web: 'free' },
  env: { PORT: '{port:web}' },
  start: `sleep 300 & ${SERVER}`,
  ready: 'http://127.0.0.1:{port:web}/',
  timeout: '20s',
  ...over,
})

const portFree = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const s = createServer()
    s.once('error', () => done(false))
    s.listen(port, '127.0.0.1', () => s.close(() => done(true)))
  })

const noModel: Model = { ask: () => Effect.succeed({ answer: null, costUsd: 0, failure: 'no model' }) }

describe('an environment', () => {
  it('starts, answers, and is gone afterwards — port free, tmp removed, grandchild killed', async () => {
    const lines: string[] = []
    const seen = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* startEnvironment(spec(), {
            cwd: process.cwd(),
            root: process.cwd(),
            log: (l) => lines.push(l),
          })
          const res = yield* Effect.promise(() => fetch(e.base))
          return { e, status: res.status }
        }),
      ),
    )
    expect(seen.status).toBe(200)
    expect(await portFree(seen.e.ports['web']!.port)).toBe(true)
    expect(existsSync(seen.e.dir)).toBe(false)
    expect(lines.filter((l) => l.includes('still alive') || l.includes('still held'))).toEqual([])
  }, 60_000)

  it('is stopped when the scope fails, too', async () => {
    let port = 0
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* startEnvironment(spec(), { cwd: process.cwd(), root: process.cwd() })
          port = e.ports['web']!.port
          return yield* Effect.fail('red')
        }),
      ).pipe(Effect.result),
    )
    expect(result._tag).toBe('Failure')
    expect(await portFree(port)).toBe(true)
  }, 60_000)

  it('names the step and the output tail when start exits', async () => {
    const r = await Effect.runPromise(
      Effect.scoped(
        startEnvironment(spec({ start: 'echo boom >&2; exit 1' }), { cwd: process.cwd(), root: process.cwd() }),
      ).pipe(Effect.result),
    )
    expect(r._tag).toBe('Failure')
    if (r._tag === 'Failure') {
      expect(r.failure.step).toBe('start')
      expect(r.failure.tail).toContain('boom')
    }
  }, 60_000)

  it('fails when another process answers ready and start exits (EADDRINUSE-like)', async () => {
    const other = createHttpServer((_q, r) => r.end('wrong app'))
    await new Promise<void>((done) => other.listen(0, '127.0.0.1', done))
    const otherPort = (other.address() as { port: number }).port
    try {
      const r = await Effect.runPromise(
        Effect.scoped(
          startEnvironment(
            spec({ start: 'sleep 0.2; echo EADDRINUSE >&2; exit 1', ready: `http://127.0.0.1:${otherPort}/` }),
            {
              cwd: process.cwd(),
              root: process.cwd(),
            },
          ),
        ).pipe(Effect.result),
      )
      expect(r._tag).toBe('Failure')
      if (r._tag === 'Failure') expect(r.failure.step).toBe('start')
    } finally {
      other.close()
    }
  }, 60_000)

  it('fails when start exits while a descendant still holds its stdout and stderr', async () => {
    const other = createHttpServer((_q, r) => r.end('wrong app'))
    await new Promise<void>((done) => other.listen(0, '127.0.0.1', done))
    const otherPort = (other.address() as { port: number }).port
    try {
      const r = await Effect.runPromise(
        Effect.scoped(
          startEnvironment(
            spec({ start: 'sleep 30 & echo EADDRINUSE >&2; exit 1', ready: `http://127.0.0.1:${otherPort}/` }),
            { cwd: process.cwd(), root: process.cwd() },
          ),
        ).pipe(Effect.result),
      )
      expect(r._tag).toBe('Failure')
      if (r._tag === 'Failure') {
        expect(r.failure.step).toBe('start')
        expect(r.failure.tail).toContain('EADDRINUSE')
      }
    } finally {
      other.close()
    }
  }, 60_000)

  it('fails when start cannot spawn (missing workdir) though another process answers ready', async () => {
    const other = createHttpServer((_q, r) => r.end('wrong app'))
    await new Promise<void>((done) => other.listen(0, '127.0.0.1', done))
    const otherPort = (other.address() as { port: number }).port
    try {
      const r = await Effect.runPromise(
        Effect.scoped(
          startEnvironment(spec({ start: 'sleep 30', ready: `http://127.0.0.1:${otherPort}/` }), {
            cwd: join(tmpdir(), 'lingtai-no-such-workdir'),
            root: process.cwd(),
          }),
        ).pipe(Effect.result),
      )
      expect(r._tag).toBe('Failure')
      if (r._tag === 'Failure') {
        expect(r.failure.step).toBe('start')
        expect(r.failure.message).toContain('did not start')
      }
    } finally {
      other.close()
    }
  }, 60_000)

  it('ends setup when it exits though a descendant holds its output', async () => {
    const r = await Effect.runPromise(
      Effect.scoped(
        startEnvironment(spec({ setup: 'sleep 30 & echo nope; exit 3' }), { cwd: process.cwd(), root: process.cwd() }),
      ).pipe(Effect.result),
    )
    expect(r._tag === 'Failure' && r.failure.step).toBe('setup')
  }, 20_000)

  it('tells the run when start exits after it was handed over', async () => {
    const other = createHttpServer((_q, r) => r.end('ok'))
    await new Promise<void>((done) => other.listen(0, '127.0.0.1', done))
    const otherPort = (other.address() as { port: number }).port
    let died: string | null = null
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            yield* startEnvironment(spec({ start: 'sleep 1.5', ready: `http://127.0.0.1:${otherPort}/` }), {
              cwd: process.cwd(),
              root: process.cwd(),
              onExit: (f) => {
                died = f.message
              },
            })
            yield* Effect.sleep(2_500)
          }),
        ),
      )
      expect(died).toContain('while the run was using it')
    } finally {
      other.close()
    }
  }, 60_000)

  it('records each group the moment it exists, before its start time is read, then completes the record', async () => {
    const seen: { step: string; started: string | null; leaderAlive: boolean }[] = []
    const alive = (pgid: number): boolean => {
      try {
        process.kill(-pgid, 0)
        return true
      } catch {
        return false
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        startEnvironment(spec({ setup: 'sleep 0.5' }), {
          cwd: process.cwd(),
          root: process.cwd(),
          onGroup: (g) => seen.push({ step: g.step, started: g.started, leaderAlive: alive(g.pgid) }),
        }),
      ),
    )
    for (const step of ['setup', 'start']) {
      const mine = seen.filter((g) => g.step === step)
      // The first call carries no start time: a SIGKILL while `ps` runs leaves this record, and no other.
      expect(mine[0]?.started).toBeNull()
      expect(mine[0]?.leaderAlive).toBe(true)
      expect(mine.at(-1)?.started).not.toBeNull()
    }
  }, 60_000)

  it('names setup when setup fails', async () => {
    const r = await Effect.runPromise(
      Effect.scoped(
        startEnvironment(spec({ setup: 'echo nope; exit 3' }), { cwd: process.cwd(), root: process.cwd() }),
      ).pipe(Effect.result),
    )
    expect(r._tag === 'Failure' && r.failure.step).toBe('setup')
  }, 60_000)

  it.skipIf(!chromiumInstalled)(
    'runs cases against it',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'verify-env-'))
      try {
        const parsed = parseCases('# s\n## UC1: opens\n- do: open /\n')
        if (!parsed.ok) throw new Error('cases did not parse')
        const code = await Effect.runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const e = yield* startEnvironment(spec(), { cwd: process.cwd(), root: process.cwd() })
              const results = yield* prepareResultsDir(dir)
              const browser = yield* launchBrowser()
              const summary = yield* runCases(parsed.useCases, {
                browser,
                model: noModel,
                spent: () => Effect.void,
                stash: fsStash(results),
                write: fsResultWriter(results, 's.md'),
                base: e.base,
                signal: new AbortController().signal,
                runStamp: 'env-test',
              })
              return exitCodeOf(summary)
            }),
          ),
        )
        expect(code).toBe(0)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
    120_000,
  )
})
