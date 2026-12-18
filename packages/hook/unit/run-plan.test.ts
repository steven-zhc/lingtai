import { describe, expect, it } from 'vitest'

import { HOOK_TIMEOUT_MS, codeOf, exitLine, planOf } from '../src/run-plan.ts'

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
