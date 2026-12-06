import { BOARD_RETRY_POLICY, OnRetry } from '@lingtai/env'
import { Clock, Duration, Effect, Exit, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from 'vitest'

import {
  InsideRetry,
  RepoFailed,
  SAFE_TO_REPEAT,
  boardGitWith,
  failureOf,
  gitSeenOf,
  gitWith,
  retryGit,
  safeToRepeat,
  type SpawnGit,
} from '../src/git.ts'
import { mirrorWrite } from '../src/mirror-lock.ts'

const UNREACHABLE = "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com"

/** A failure as `failureOf` builds it from what Node's `execFile` hands back. */
const died = (args: string[], err: Record<string, unknown>, stderr = '') =>
  failureOf({ message: 'Command failed', ...err }, args, '', stderr)

/** A spawn that answers from a script, one entry per try, and records each try. */
const scripted = (script: ReadonlyArray<RepoFailed | string>) => {
  const state = { tries: 0, at: [] as number[], tokens: [] as Array<string | undefined> }
  const spawn: SpawnGit = (_args, invocation) =>
    Effect.gen(function* () {
      state.at.push((yield* Clock.currentTimeMillis) / 1000)
      state.tokens.push(invocation.env['GIT_CONFIG_VALUE_0'])
      const next = script[Math.min(state.tries, script.length - 1)]!
      state.tries += 1
      return typeof next === 'string' ? next : yield* Effect.fail(next)
    })
  return { state, spawn }
}

/** Runs under TestClock, stepping 1 s at a time until the fiber is done. */
const run = <A, E>(effect: Effect.Effect<A, E>) => {
  const program = Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    for (let i = 0; i < 100 && fiber.pollUnsafe() === undefined; i++) yield* TestClock.adjust(Duration.seconds(1))
    return yield* Effect.exit(Fiber.join(fiber))
  }).pipe(Effect.provide(TestClock.layer()))
  return Effect.runPromise(program)
}

const failure = <A>(exit: Exit.Exit<A, RepoFailed>): RepoFailed => {
  if (exit._tag !== 'Failure') throw new Error('expected failure')
  const e = exit.cause.reasons.find((r) => r._tag === 'Fail')
  if (e === undefined) throw new Error('expected a typed failure')
  return e.error
}

const outsideKill = (args: string[]) => died(args, { code: null, signal: 'SIGKILL' })

describe('failureOf', () => {
  it("keeps Node's own kill, the signal, a string errno and a numeric exit apart", () => {
    const a = ['status']
    expect(died(a, { killed: true, signal: 'SIGTERM', code: null })).toMatchObject({
      killed: true,
      signal: 'SIGTERM',
      exitCode: null,
    })
    expect(died(a, { code: 'ABORT_ERR' })).toMatchObject({ killed: true, errno: 'ABORT_ERR', exitCode: null })
    const outside = outsideKill(a)
    expect(outside.killed).toBeUndefined()
    expect(outside.signal).toBe('SIGKILL')
    expect(died(a, { code: 'ENOENT' })).toMatchObject({ errno: 'ENOENT', exitCode: null })
    expect(died(a, { code: 128 }, 'fatal: x')).toMatchObject({ exitCode: 128, signal: null })
    expect(died(a, { code: 128 }, 'fatal: x').errno).toBeUndefined()
  })

  it("says timed out when the caller's signal aborted with a TimeoutError", () => {
    const signal = AbortSignal.abort(new DOMException('slow', 'TimeoutError'))
    expect(failureOf({ code: 'ABORT_ERR' }, ['fetch'], '', '', signal).timedOut).toBe(true)
    expect(failureOf({ code: 'ABORT_ERR' }, ['fetch'], '', '', AbortSignal.abort()).timedOut).toBeUndefined()
  })
})

describe('gitSeenOf', () => {
  it('leaves at once for a failed token, an aborted caller and an answer with no words', () => {
    const seen = gitSeenOf()
    expect(seen(new RepoFailed({ operation: 'git fetch', detail: 'no token', tokenFailed: true }))).toBeNull()
    expect(seen(died(['diff', '--cached', '--quiet'], { code: 1 }, ''))).toBeNull()
    expect(seen(died(['cat-file', '-e', 'x'], { code: 1 }, '  \n'))).toBeNull()
    const aborted = AbortSignal.abort()
    expect(gitSeenOf(aborted)(outsideKill(['status']))).toBeNull()
  })

  it("reads the signals, and git's words as text (the detail when there is no stderr)", () => {
    expect(gitSeenOf()(died(['status'], { killed: true }))).toMatchObject({ port: 'git', killed: true })
    expect(gitSeenOf()(died(['status'], { code: 'ENOENT' }))).toMatchObject({ errno: 'ENOENT' })
    expect(gitSeenOf()(died(['fetch'], { code: 128 }, UNREACHABLE))?.text).toBe(UNREACHABLE)
    const bare = new RepoFailed({ operation: 'git fetch', detail: UNREACHABLE })
    expect(gitSeenOf()(bare)?.text).toBe(UNREACHABLE)
    // an outside signal sets no flag, so it reads as unknown
    expect(gitSeenOf()(outsideKill(['status']))?.killed).toBeUndefined()
  })
})

describe('SAFE_TO_REPEAT', () => {
  const sha = 'a'.repeat(40)
  it('matches reads and fetch by subcommand', () => {
    for (const c of ['rev-parse', 'diff', 'show', 'log', 'rev-list', 'ls-tree', 'cat-file', 'merge-base'])
      expect(SAFE_TO_REPEAT.any.has(c)).toBe(true)
    for (const c of ['merge-tree', 'status', 'for-each-ref', 'symbolic-ref', 'ls-remote', '--version', 'fetch'])
      expect(safeToRepeat([c, 'x'])).toBe(true)
  })

  it("matches the restore's writes only in the forms that name their target", () => {
    // read off kept-run-port.ts
    expect(safeToRepeat(['reset', '--hard', 'HEAD'])).toBe(true)
    expect(safeToRepeat(['reset', '--mixed', sha])).toBe(true)
    expect(safeToRepeat(['clean', '-fd'])).toBe(true)
    expect(safeToRepeat(['clean', '-ffd', '-e', '/plant'])).toBe(true)
    expect(safeToRepeat(['update-ref', '--no-deref', 'HEAD', sha])).toBe(true)
    expect(safeToRepeat(['checkout', '--', '.'])).toBe(true)

    expect(safeToRepeat(['reset', '-q', '--', 'a/b'])).toBe(false)
    expect(safeToRepeat(['reset', '--hard'])).toBe(false)
    expect(safeToRepeat(['reset', '--hard', '--', 'x'])).toBe(false)
    expect(safeToRepeat(['add', '-A'])).toBe(false)
    expect(safeToRepeat(['clean', '-fdx'])).toBe(false)
    expect(safeToRepeat(['clean', '-fd', 'path'])).toBe(false)
    expect(safeToRepeat(['update-ref', 'refs/heads/x', sha])).toBe(false)
    expect(safeToRepeat(['checkout', 'main'])).toBe(false)
    for (const c of ['commit', 'merge', 'push', 'worktree', 'clone', 'config', 'submodule'])
      expect(safeToRepeat([c, 'x'])).toBe(false)
  })
})

describe('the git port retries by kind', () => {
  it('a rev-parse killed from outside once answers after 1 retry', async () => {
    const { state, spawn } = scripted([outsideKill(['rev-parse', 'HEAD']), 'abc'])
    const exit = await run(gitWith(spawn)(['rev-parse', 'HEAD']))
    expect(exit).toEqual(Exit.succeed('abc'))
    expect(state.tries).toBe(2)
    expect(state.at).toEqual([0, 2])
  })

  it('killed twice is spent as unknown with retries 1, carrying D3 and the last try as cause', async () => {
    const last = outsideKill(['rev-parse', 'HEAD'])
    const { state, spawn } = scripted([outsideKill(['rev-parse', 'HEAD']), last])
    const err = failure(await run(gitWith(spawn)(['rev-parse', 'HEAD'])))
    expect(state.tries).toBe(2)
    expect(err).toMatchObject({ kind: 'unknown', row: null, retries: 1, signal: 'SIGKILL' })
    expect(err.detail).toBe('Command failed (after 2 tries)')
    expect(err.cause).toBe(last)
    expect(last.retries).toBeUndefined()
  })

  it("a kill Node sent is tried once: the 'killed' row is lasting", async () => {
    const { state, spawn } = scripted([died(['rev-parse', 'x'], { killed: true, signal: 'SIGTERM' })])
    const err = failure(await run(gitWith(spawn)(['rev-parse', 'x'])))
    expect(state.tries).toBe(1)
    expect(err).toMatchObject({ kind: 'lasting', row: 'killed', retries: 0 })
  })

  it('a fetch that is unreachable is retried with nobody wrapping it, on the lasting waits', async () => {
    const down = died(['fetch', 'origin'], { code: 128 }, UNREACHABLE)
    const { state, spawn } = scripted([down, down, 'ok'])
    const exit = await run(gitWith(spawn)(['fetch', 'origin']))
    expect(exit).toEqual(Exit.succeed('ok'))
    expect(state.at).toEqual([0, 2, 12])
  })

  it('a spent unreachable fetch keeps its words and says how many tries', async () => {
    const down = died(['fetch', 'origin'], { code: 128 }, UNREACHABLE)
    const { state, spawn } = scripted([down])
    const err = failure(await run(gitWith(spawn)(['fetch', 'origin'])))
    expect(state.tries).toBe(4)
    expect(err).toMatchObject({ kind: 'transient', row: 'unreachable', retries: 3, stderr: UNREACHABLE })
    expect(err.detail).toMatch(/\(after 4 tries\)$/)
  })

  it('reset --mixed killed once is retried; reset -q -- path killed once is tried once', async () => {
    const mixed = ['reset', '--mixed', 'a'.repeat(40)]
    const a = scripted([outsideKill(mixed), 'ok'])
    expect(await run(gitWith(a.spawn)(mixed))).toEqual(Exit.succeed('ok'))
    expect(a.state.tries).toBe(2)
    const unstage = ['reset', '-q', '--', 'x']
    const b = scripted([outsideKill(unstage), 'ok'])
    failure(await run(gitWith(b.spawn)(unstage)))
    expect(b.state.tries).toBe(1)
  })

  it('a killed commit, merge or push is tried exactly once', async () => {
    for (const args of [
      ['commit', '-m', 'x'],
      ['merge', 'x'],
      ['push', 'origin', 'x'],
    ]) {
      const { state, spawn } = scripted([outsideKill(args), 'ok'])
      failure(await run(gitWith(spawn)(args)))
      expect(state.tries).toBe(1)
    }
  })

  it('ENOENT fails at once', async () => {
    const { state, spawn } = scripted([died(['status'], { code: 'ENOENT' })])
    const err = failure(await run(gitWith(spawn)(['status'])))
    expect(state.tries).toBe(1)
    expect(err).toMatchObject({ kind: 'lasting', row: 'git-missing', repair: 'install git', errno: 'ENOENT' })
  })

  it("git's own answer (a numeric exit with nothing on stderr) leaves unchanged, with no D3 fields", async () => {
    const answer = died(['diff', '--cached', '--quiet'], { code: 1 }, '')
    const { state, spawn } = scripted([answer])
    const err = failure(await run(gitWith(spawn)(['diff', '--cached', '--quiet'])))
    expect(state.tries).toBe(1)
    expect(err).toBe(answer)
    expect(err.kind).toBeUndefined()
  })

  it('tells OnRetry which git command is waiting', async () => {
    const lines: Array<string | undefined> = []
    const { spawn } = scripted([outsideKill(['status']), 'ok'])
    const eff = gitWith(spawn)(['status']).pipe(
      Effect.provideService(OnRetry, (l) => Effect.sync(() => void lines.push(l.path))),
    )
    await run(eff)
    expect(lines).toEqual(['git status'])
  })
})

describe('D2: a loop never wraps a call that itself retries', () => {
  it("a command inside the push rule's look is tried once", async () => {
    const { state, spawn } = scripted([outsideKill(['ls-remote']), 'ok'])
    failure(await run(Effect.provideService(gitWith(spawn)(['ls-remote', 'origin']), InsideRetry, true)))
    expect(state.tries).toBe(1)
  })

  it('a token failure is not retried by the git loop', async () => {
    const { state, spawn } = scripted(['ok'])
    const err = failure(
      await run(gitWith(spawn)(['fetch', 'origin'], { token: Effect.fail(new Error('no installation')) })),
    )
    expect(state.tries).toBe(0)
    expect(err).toMatchObject({ detail: 'no installation', tokenFailed: true })
    expect(err.kind).toBeUndefined()
  })

  it('a command under an unreleased permit is tried once', async () => {
    const { state, spawn } = scripted([outsideKill(['fetch']), 'ok'])
    failure(await run(mirrorWrite('/tmp/mirror-d2', gitWith(spawn)(['fetch', 'origin']))))
    expect(state.tries).toBe(1)
  })
})

describe('retryGit around a permit', () => {
  it('releases the permit during each wait', async () => {
    const path = '/tmp/mirror-retry-git'
    const seen: string[] = []
    let tries = 0
    const first = mirrorWrite(
      path,
      Effect.gen(function* () {
        tries += 1
        seen.push(`A${tries}`)
        if (tries === 1) return yield* Effect.fail(outsideKill(['fetch']))
        return 'done'
      }),
    )
    const program = Effect.gen(function* () {
      const a = yield* Effect.forkChild(retryGit(first))
      yield* TestClock.adjust(Duration.millis(1))
      // A is now in its first wait (2 s); B takes the permit before A's second try
      const b = yield* Effect.forkChild(
        mirrorWrite(
          path,
          Effect.sync(() => void seen.push('B')),
        ),
      )
      yield* TestClock.adjust(Duration.millis(1))
      yield* Fiber.join(b)
      expect(seen).toEqual(['A1', 'B'])
      yield* TestClock.adjust(Duration.seconds(2))
      return yield* Fiber.join(a)
    }).pipe(Effect.provide(TestClock.layer()))
    expect(await Effect.runPromise(program)).toBe('done')
    expect(seen).toEqual(['A1', 'B', 'A2'])
  })
})

describe('the board policy', () => {
  it('git() runs three tries and 3 s of waiting', async () => {
    const down = died(['fetch', 'origin'], { code: 128 }, UNREACHABLE)
    const { state, spawn } = scripted([down])
    const err = failure(await run(boardGitWith(spawn)(['fetch', 'origin'])))
    expect(state.tries).toBe(3)
    expect(state.at).toEqual([0, 1, 3])
    expect(err.retries).toBe(2)
    expect(BOARD_RETRY_POLICY.length).toBe(2)
  })
})
