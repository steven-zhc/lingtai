/**
 * Setup's host answer is the discussion's: a host whose facts cannot be read cannot sandbox, whatever is installed (#1616).
 */
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { provideHostAnswer, sandboxHostHere } from '../src/projects.ts'

describe('sandboxHostHere().answer', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    provideHostAnswer(Effect.void)
  })

  it('succeeds when the host can be read and the programs answer is able', async () => {
    vi.stubEnv('HOME', '/home/someone')
    vi.stubEnv('TMPDIR', '/tmp')
    provideHostAnswer(Effect.void)
    await Effect.runPromise(sandboxHostHere().answer)
  })

  it('fails on a relative TMPDIR even where every program is installed', async () => {
    vi.stubEnv('HOME', '/home/someone')
    vi.stubEnv('TMPDIR', 'relative')
    provideHostAnswer(Effect.void)
    const failed = await Effect.runPromise(Effect.flip(sandboxHostHere().answer))
    expect(failed.reason).toBe('TMPDIR is not absolute')
  })
})
