/**
 * **What a verify environment's `setup`, `start` and `reset` are handed, against a parent that holds Lingtai's secrets**
 * (0127 §15, #1843). The sibling of `packages/conductor/unit/host-spawn-environment.test.ts`, which holds a `run:` and
 * the base check; the conductor does not depend on `@lingtai/verify`, so this half lives where both are.
 *
 * `setup`, `start`, `reset` and `clean` all run with `where.env`, the one value `variablesOf` makes
 * (`packages/verify/src/environment.ts`). Nothing spawns here.
 */
import { CARRY, variablesOf } from '@lingtai/verify/environment'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const CARRIED = { PATH: '/usr/bin:/bin', HOME: '/home/h', TMPDIR: '/tmp', LANG: 'C.UTF-8', USER: 'u', LOGNAME: 'u' }
const LEAKY = {
  LINGTAI_DATABASE_URL: 'postgres://lingtai@db/log',
  LINGTAI_CLAUDE_OAUTH_TOKEN: 'sk-ant-oauth-parent',
  UNDECLARED_PROJECT_VAR: 'from-the-parent-process',
}
const vars = { dir: '/run/dir', ports: { web: 4100 } }

beforeEach(() => {
  for (const [name, value] of Object.entries({ ...CARRIED, ...LEAKY })) vi.stubEnv(name, value)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('a verify environment’s setup, start and reset', () => {
  it('are handed exactly the six carried names plus what the environment declares', () => {
    const env = variablesOf({ DECLARED_VAR: 'declared-value' }, vars)
    expect(CARRY).toEqual(['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'LOGNAME'])
    expect(env).toEqual({ ...CARRIED, DECLARED_VAR: 'declared-value' })
    expect(Object.keys(env).filter((name) => name.startsWith('LINGTAI_'))).toEqual([])
    expect(JSON.stringify(env)).not.toContain('sk-ant-oauth-parent')
  })

  it('expands a declared value against the run and reads no other name from the parent', () => {
    const env = variablesOf({ ROOT: '{run:dir}/home', PORT: '{port:web}' }, vars)
    expect(env).toEqual({ ...CARRIED, ROOT: '/run/dir/home', PORT: '4100' })
  })
})
