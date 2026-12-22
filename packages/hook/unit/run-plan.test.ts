import { describe, expect, it, vi } from 'vitest'

import { HOOK_TIMEOUT_MS, answered, codeOf, exitLine, finish, planOf, refusal } from '../src/run-plan.ts'

const argv = (...rest: string[]) => ['node', 'lingtai-hook', ...rest]

describe('planOf (#1848)', () => {
  it('a hook is bounded by the 2 s hook timeout', () => {
    expect(planOf(argv(), {})).toEqual({ mode: 'hook', timeoutMs: HOOK_TIMEOUT_MS })
    expect(HOOK_TIMEOUT_MS).toBe(2_000)
  })

  it('a run request has its own bound and never the hook one', () => {
    const plan = planOf(argv('run', 'test'), {
      LINGTAI_HOOK_RUN_TIMEOUT_MS: '930000',
      LINGTAI_HOOK_TIMEOUT_MS: '50',
    })
    expect(plan).toEqual({ mode: 'run', name: 'test', timeoutMs: 930_000 })
  })

  it('a run request without its bound is refused, not given the hook one', () => {
    expect(planOf(argv('run', 'test'), {}).mode).toBe('refuse')
    expect(planOf(argv('run', 'test'), { LINGTAI_HOOK_RUN_TIMEOUT_MS: 'soon' }).mode).toBe('refuse')
    expect(planOf(argv('run', 'test'), { LINGTAI_HOOK_RUN_TIMEOUT_MS: '0' }).mode).toBe('refuse')
  })

  it('carries a name and nothing else', () => {
    const env = { LINGTAI_HOOK_RUN_TIMEOUT_MS: '1000' }
    expect(planOf(argv('run'), env).mode).toBe('refuse')
    expect(planOf(argv('run', 'test', 'rm -rf /'), env).mode).toBe('refuse')
  })

  it('ends the output with a line an old binary could not write', () => {
    expect(exitLine('test', 0)).toBe('lingtai-hook: test exited 0')
    expect(codeOf({ exitCode: 3, timedOut: false })).toBe(3)
    expect(codeOf({ exitCode: null, timedOut: true })).toBe(124)
    expect(codeOf({ exitCode: null, timedOut: false })).toBe(1)
  })
})

describe('finish (#1921)', () => {
  const held = () => {
    let release: (err?: Error | null) => void = () => {}
    return {
      stream: { write: (_text: string, cb: (err?: Error | null) => void) => void (release = cb) },
      release: (err?: Error | null) => release(err),
    }
  }

  it('does not exit before the write has been handed over, and does after', () => {
    const { stream, release } = held()
    const exit = vi.fn()
    finish(stream, 'text', 3, exit)
    expect(exit).not.toHaveBeenCalled()
    release()
    expect(exit).toHaveBeenCalledExactlyOnceWith(3)
  })

  it('exits with the same code when the write failed', () => {
    const { stream, release } = held()
    const exit = vi.fn()
    finish(stream, 'text', 2, exit)
    release(new Error('EPIPE'))
    expect(exit).toHaveBeenCalledExactlyOnceWith(2)
  })

  it('exits at the bound when the callback never comes, and once when both fire', () => {
    vi.useFakeTimers()
    try {
      const { stream, release } = held()
      const exit = vi.fn()
      finish(stream, 'text', 2, exit, 500)
      vi.advanceTimersByTime(499)
      expect(exit).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(exit).toHaveBeenCalledExactlyOnceWith(2)
      release()
      expect(exit).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('has no bound of its own without one', () => {
    vi.useFakeTimers()
    try {
      const { stream } = held()
      const exit = vi.fn()
      finish(stream, 'text', 0, exit)
      vi.advanceTimersByTime(3_600_000)
      expect(exit).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('how the client ends (#1921)', () => {
  it('a refusal is one line on stderr with code 2', () => {
    expect(refusal('lingtai-hook: no')).toEqual({ to: 'stderr', text: 'lingtai-hook: no\n', code: 2 })
  })

  it('an answer ends with the exited line, and a reply with no output is that one line', () => {
    expect(answered('test', 'out', 1)).toEqual({ to: 'stdout', text: 'out\nlingtai-hook: test exited 1\n', code: 1 })
    expect(answered('test', 'out\n', 0).text).toBe('out\nlingtai-hook: test exited 0\n')
    expect(answered('test', '', 0).text).toBe('lingtai-hook: test exited 0\n')
  })
})
