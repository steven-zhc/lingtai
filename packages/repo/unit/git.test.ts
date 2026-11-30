import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { gitInvocation, RepoFailed, tokenFor } from '../src/git.ts'

describe('gitInvocation', () => {
  it('runs a guarded call with hooks disabled, ahead of the subcommand', () => {
    const { args, env } = gitInvocation(['push', 'origin', 'main'], { guarded: true, token: 'ghs_secret' }, {})
    expect(args).toEqual(['-c', 'core.hooksPath=/dev/null', 'push', 'origin', 'main'])
    expect(env['GIT_CONFIG_VALUE_0']).toContain('AUTHORIZATION: basic ')
    expect(env['GIT_TERMINAL_PROMPT']).toBe('0')
    expect(env['LC_ALL']).toBe('C')
  })

  it('keeps the token out of argv', () => {
    const { args } = gitInvocation(['fetch'], { guarded: true, token: 'ghs_secret' }, {})
    const basic = Buffer.from('x-access-token:ghs_secret').toString('base64')
    expect(args.join(' ')).not.toContain('ghs_secret')
    expect(args.join(' ')).not.toContain(basic)
  })

  it.each([undefined, ''])('guards a local call whose token source gave %j, with no auth header', (token) => {
    const { args, env } = gitInvocation(['worktree', 'prune'], { guarded: true, token }, {})
    expect(args).toEqual(['-c', 'core.hooksPath=/dev/null', 'worktree', 'prune'])
    expect(env['GIT_CONFIG_COUNT']).toBeUndefined()
    expect(env['GIT_TERMINAL_PROMPT']).toBe('0')
    expect(env['LC_ALL']).toBe('C')
  })

  it('leaves a call with no token source unchanged', () => {
    const { args, env } = gitInvocation(['worktree', 'prune'], { guarded: false, token: undefined }, {})
    expect(args).toEqual(['worktree', 'prune'])
    expect(env['GIT_CONFIG_COUNT']).toBeUndefined()
    expect(env['GIT_TERMINAL_PROMPT']).toBe('0')
    expect(env['LC_ALL']).toBe('C')
  })
})

describe('tokenFor', () => {
  const counting = () => {
    const calls = { n: 0 }
    const source = Effect.sync(() => {
      calls.n += 1
      return 'ghs_secret'
    })
    return { calls, source }
  }

  it.each([['rev-parse'], ['status'], ['reset'], ['--version']])('never runs the source for %s', async (sub) => {
    const { calls, source } = counting()
    expect(await Effect.runPromise(tokenFor([sub, 'HEAD'], source))).toBeUndefined()
    const failing = Effect.fail(new Error('gh did not answer'))
    expect(await Effect.runPromise(tokenFor([sub], failing))).toBeUndefined()
    expect(calls.n).toBe(0)
  })

  it.each([['fetch'], ['push'], ['clone'], ['ls-remote']])('runs the source once per call for %s', async (sub) => {
    const { calls, source } = counting()
    expect(await Effect.runPromise(tokenFor([sub, 'origin'], source))).toBe('ghs_secret')
    expect(calls.n).toBe(1)
    await Effect.runPromise(tokenFor([sub, 'origin'], source))
    expect(calls.n).toBe(2)
  })

  it('runs a function source for a remote subcommand', async () => {
    let n = 0
    const token = await Effect.runPromise(
      tokenFor(['fetch'], async () => {
        n += 1
        return 'ghs_fn'
      }),
    )
    expect(token).toBe('ghs_fn')
    expect(n).toBe(1)
  })

  it('fails as RepoFailed, named for the subcommand, when a remote source fails', async () => {
    const err = await Effect.runPromise(Effect.flip(tokenFor(['push', 'origin'], Effect.fail(new Error('nope')))))
    expect(err).toBeInstanceOf(RepoFailed)
    expect(err.operation).toBe('git push')
    expect(err.detail).toBe('nope')
  })
})
