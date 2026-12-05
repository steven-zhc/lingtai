import { OnRetry, type RetryLine } from '@lingtai/env'
import { Duration, Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from 'vitest'

import {
  GH_TIMEOUT_MS,
  ghExecOptions,
  ghOutcome,
  ghSpawnOptions,
  ghStatusEffect,
  ghTokenEffect,
  scrubbedEnv,
  type GhRun,
} from '../src/gh.ts'

const TOKENS = { GH_TOKEN: 'a', GITHUB_TOKEN: 'b', GH_ENTERPRISE_TOKEN: 'c', GITHUB_ENTERPRISE_TOKEN: 'd' }

describe('scrubbedEnv', () => {
  it('drops the four token variables and keeps the rest', () => {
    const env = scrubbedEnv({ ...TOKENS, PATH: '/bin', HOME: '/h' })
    expect(env).toEqual({ PATH: '/bin', HOME: '/h' })
  })

  it('is what the live runner hands the child', () => {
    const options = ghExecOptions({ ...TOKENS, PATH: '/bin' })
    expect(options.env).toEqual({ PATH: '/bin' })
  })

  it('is what the inherited-terminal runner hands the child, with GH_TOKEN dropped', () => {
    const options = ghSpawnOptions({ ...TOKENS, PATH: '/bin' })
    expect(options.env).toEqual({ PATH: '/bin' })
    expect(options.stdio).toBe('inherit')
  })
})

const ghToken = (run: GhRun) => Effect.runPromise(ghTokenEffect(run))

describe('ghTokenEffect', () => {
  it('trims the token', async () => {
    const run: GhRun = async () => ({ code: 0, stdout: 'gho_abc\n', stderr: '' })
    expect(await ghToken(run)).toBe('gho_abc')
  })

  it('names a failure from the exit code and stderr, never stdout', async () => {
    const run: GhRun = async () => ({ code: 1, stdout: 'gho_SECRET', stderr: 'not logged in' })
    const error = await ghToken(run).catch((e: Error) => e)
    expect(String((error as Error).message)).toContain('exited 1')
    expect(String((error as Error).message)).toContain('not logged in')
    expect(String((error as Error).message)).not.toContain('gho_SECRET')
  })

  it('scrubs a token a stderr echoed', async () => {
    const run: GhRun = async () => ({ code: 1, stdout: '', stderr: 'bad gho_LEAK123 here' })
    const error = (await ghToken(run).catch((e: Error) => e)) as Error
    expect(error.message).not.toContain('gho_LEAK123')
  })

  it('names a missing gh and an empty answer', async () => {
    await expect(ghToken(async () => ({ missing: true }))).rejects.toThrow(/not installed/)
    await expect(ghToken(async () => ({ code: 0, stdout: ' \n', stderr: '' }))).rejects.toThrow(/no token/)
  })
})

describe('ghStatus', () => {
  const hosts = (entries: unknown[]) => JSON.stringify({ hosts: { 'github.com': entries } })
  const answer =
    (stdout: string, code = 0, stderr = ''): GhRun =>
    async () => ({ code, stdout, stderr })

  it('parses the active login and its scopes', async () => {
    const out = hosts([
      { state: 'success', active: false, login: 'old', scopes: 'repo' },
      { state: 'success', active: true, login: 'me', scopes: 'gist, project, read:org, repo, workflow' },
    ])
    expect(await Effect.runPromise(ghStatusEffect(answer(out)))).toEqual({
      ok: true,
      login: 'me',
      scopes: ['gist', 'project', 'read:org', 'repo', 'workflow'],
    })
  })

  it('reads empty scopes as none', async () => {
    const out = hosts([{ state: 'success', active: true, login: 'me', scopes: '' }])
    expect(await Effect.runPromise(ghStatusEffect(answer(out)))).toEqual({ ok: true, login: 'me', scopes: [] })
  })

  it('names missing, signed-out, no account, too old and unparsed', async () => {
    expect(await Effect.runPromise(ghStatusEffect(async () => ({ missing: true })))).toMatchObject({
      ok: false,
      reason: 'missing',
    })
    expect(
      await Effect.runPromise(ghStatusEffect(answer(hosts([{ state: 'error', active: true, login: 'me' }]), 1))),
    ).toMatchObject({
      reason: 'signed-out',
    })
    expect(await Effect.runPromise(ghStatusEffect(answer(hosts([]))))).toMatchObject({ reason: 'no-account' })
    expect(await Effect.runPromise(ghStatusEffect(answer('', 1, 'unknown flag: --json')))).toMatchObject({
      reason: 'too-old',
    })
    expect(await Effect.runPromise(ghStatusEffect(answer('', 0)))).toMatchObject({ reason: 'unparsed' })
  })
})

const quiet = { timerFired: false, callerAborted: false }

describe('ghOutcome', () => {
  it('keeps the 15 s per try, and no longer hands it to execFile', () => {
    expect(GH_TIMEOUT_MS).toBe(15_000)
    expect('timeout' in ghExecOptions({})).toBe(false)
  })

  it('is a timeout only when its own timer fired and the caller did not abort', () => {
    const killed = { code: 'ABORT_ERR', killed: true }
    expect(ghOutcome(killed, '', '', { timerFired: true, callerAborted: false })).toEqual({ timedOut: true })
    expect(ghOutcome(killed, 'x', '', { timerFired: false, callerAborted: true })).not.toHaveProperty('timedOut')
    expect(ghOutcome(killed, '', '', { timerFired: true, callerAborted: true })).not.toHaveProperty('timedOut')
  })

  it('keeps a maxBuffer overrun on the exit code path', () => {
    const over = { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true }
    expect(ghOutcome(over, 'o', 'e', quiet)).toEqual({ code: 1, stdout: 'o', stderr: 'e' })
  })

  it('reads ENOENT as missing, a number as the exit code, success as 0', () => {
    expect(ghOutcome({ code: 'ENOENT' }, '', '', quiet)).toEqual({ missing: true })
    expect(ghOutcome({ code: 4 }, '', 'auth', quiet)).toEqual({ code: 4, stdout: '', stderr: 'auth' })
    expect(ghOutcome(null, 'tok', '', quiet)).toEqual({ code: 0, stdout: 'tok', stderr: '' })
  })
})

/** A fake `gh` that answers from a script, one answer a call, and counts the calls. */
function scripted(answers: GhRun[]) {
  let calls = 0
  const run: GhRun = (args, options) => answers[Math.min(calls++, answers.length - 1)]!(args, options)
  return { run, calls: () => calls }
}
const timedOut: GhRun = async () => ({ timedOut: true })
const exit =
  (code: number, stdout = '', stderr = ''): GhRun =>
  async () => ({ code, stdout, stderr })

/** Runs `effect` on a `TestClock` moved a second at a time; its result and the retry lines it told. */
const runLooped = async <A, E>(effect: Effect.Effect<A, E>) => {
  const lines: RetryLine[] = []
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      let done = false
      const fiber = yield* Effect.forkChild(
        Effect.ensuring(
          Effect.result(effect),
          Effect.sync(() => {
            done = true
          }),
        ),
      )
      for (let i = 0; i < 200 && !done; i++) {
        yield* Effect.promise(() => new Promise((r) => setTimeout(r, 0)))
        if (done) break
        yield* TestClock.adjust(Duration.seconds(1))
      }
      return yield* Fiber.join(fiber)
    }).pipe(
      Effect.provideService(OnRetry, (line) => Effect.sync(() => void lines.push(line))),
      Effect.provide(TestClock.layer()),
    ),
  )
  return { result, lines }
}

describe('ghTokenEffect, retried by kind', () => {
  it('answers after two timeouts, with the retry lines saying which call', async () => {
    const { run, calls } = scripted([timedOut, timedOut, exit(0, 'gho_ok\n')])
    const { result, lines } = await runLooped(ghTokenEffect(run))
    expect(result._tag === 'Success' && result.success).toBe('gho_ok')
    expect(calls()).toBe(3)
    expect(lines.map((l) => [l.path, l.row, l.attempt])).toEqual([
      ['gh auth token', 'timed-out', 1],
      ['gh auth token', 'timed-out', 2],
    ])
  })

  it('fails at once on exit 4, saying gh auth login', async () => {
    const { run, calls } = scripted([exit(4, '', 'not logged in')])
    const { result } = await runLooped(ghTokenEffect(run))
    expect(result._tag === 'Failure' && (result.failure as { repair: string }).repair).toBe('gh auth login')
    expect(calls()).toBe(1)
  })

  it('fails at once on a missing gh, with the install repair', async () => {
    const { run, calls } = scripted([async () => ({ missing: true })])
    const { result } = await runLooped(ghTokenEffect(run))
    expect(result._tag === 'Failure' && (result.failure as { repair: string }).repair).toContain('install gh')
    expect(calls()).toBe(1)
  })

  it('tries an unknown exit code twice', async () => {
    const { run, calls } = scripted([exit(7, '', 'odd')])
    const { result } = await runLooped(ghTokenEffect(run))
    expect(result._tag).toBe('Failure')
    expect(calls()).toBe(2)
    expect(result._tag === 'Failure' && (result.failure as Error).message).toContain('after 1 retries')
  })

  it('fails at once on exit 0 with no output', async () => {
    const { run, calls } = scripted([exit(0, ' \n')])
    const { result } = await runLooped(ghTokenEffect(run))
    expect(result._tag === 'Failure' && (result.failure as { repair: string }).repair).toBe('gh auth login')
    expect(calls()).toBe(1)
  })

  it('never lets a token into the message, the fields or the retry lines', async () => {
    const { run } = scripted([async () => ({ code: 7, stdout: 'gho_SECRET123', stderr: 'bad gho_LEAK456' })])
    const { result, lines } = await runLooped(ghTokenEffect(run))
    const failure = result._tag === 'Failure' ? result.failure : null
    const everything = JSON.stringify([failure, (failure as Error).message, lines])
    expect(everything).not.toContain('gho_SECRET123')
    expect(everything).not.toContain('gho_LEAK456')
    expect(lines.length).toBe(1)
  })

  it('says a spent timeout as a timeout', async () => {
    const { run } = scripted([timedOut])
    const { result } = await runLooped(ghTokenEffect(run))
    expect(result._tag === 'Failure' && (result.failure as Error).message).toContain(
      'did not answer in 15s after 3 retries',
    )
  })
})

describe('ghStatusEffect, retried by kind', () => {
  const json = JSON.stringify({
    hosts: { 'github.com': [{ active: true, state: 'success', login: 'me', scopes: 'repo' }] },
  })

  it('answers the JSON a later try prints', async () => {
    const { run, calls } = scripted([timedOut, exit(0, json)])
    const { result } = await runLooped(ghStatusEffect(run))
    expect(result._tag === 'Success' && result.success).toMatchObject({ ok: true, login: 'me' })
    expect(calls()).toBe(2)
  })

  it('answers timed-out when the loop is spent', async () => {
    const { run, calls } = scripted([timedOut])
    const { result } = await runLooped(ghStatusEffect(run))
    expect(result._tag === 'Success' && result.success).toMatchObject({ ok: false, reason: 'timed-out' })
    expect(calls()).toBe(4)
  })

  it('does not retry signed-out JSON with a non-zero exit', async () => {
    const { run, calls } = scripted([exit(1, JSON.stringify({ hosts: { 'github.com': [] } }))])
    const { result } = await runLooped(ghStatusEffect(run))
    expect(result._tag === 'Success' && result.success).toMatchObject({ ok: false, reason: 'no-account' })
    expect(calls()).toBe(1)
  })

  it('does not retry a gh that is too old or missing', async () => {
    const old = scripted([exit(1, '', 'unknown flag: --json')])
    expect((await runLooped(ghStatusEffect(old.run))).result).toMatchObject({ success: { reason: 'too-old' } })
    expect(old.calls()).toBe(1)
    const gone = scripted([async () => ({ missing: true })])
    expect((await runLooped(ghStatusEffect(gone.run))).result).toMatchObject({ success: { reason: 'missing' } })
    expect(gone.calls()).toBe(1)
  })

  it('reads exit 4 with no JSON as signed-out, at once', async () => {
    const { run, calls } = scripted([exit(4, '', 'login needed')])
    const { result } = await runLooped(ghStatusEffect(run))
    expect(result._tag === 'Success' && result.success).toMatchObject({ ok: false, reason: 'signed-out' })
    expect(calls()).toBe(1)
  })
})
