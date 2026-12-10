/**
 * #1736: a test run never sees a `LINGTAI_HOME` it inherited.
 *
 * Two claims. The function removes the variable from whatever environment it
 * is handed, which is checkable anywhere, including a gate whose environment
 * never carries it. And this process has none, which asserts something only
 * where the run exported one: `check.yml` does, on purpose.
 */
import { describe, expect, it } from 'vitest'

import { dropInheritedHome } from '../test-support/inherited-home.ts'

describe('dropInheritedHome', () => {
  it('removes a home the environment names', () => {
    const env: NodeJS.ProcessEnv = { LINGTAI_HOME: '/Volumes/Forge/lingtai' }
    dropInheritedHome(env)
    expect('LINGTAI_HOME' in env).toBe(false)
  })

  it('removes an empty one, since an empty string would become the state directory', () => {
    const env: NodeJS.ProcessEnv = { LINGTAI_HOME: '' }
    dropInheritedHome(env)
    expect('LINGTAI_HOME' in env).toBe(false)
  })

  it('leaves an environment without one as it was', () => {
    const env: NodeJS.ProcessEnv = { HOME: '/nonexistent' }
    dropInheritedHome(env)
    expect(env).toEqual({ HOME: '/nonexistent' })
  })

  it('touches no other key', () => {
    const env: NodeJS.ProcessEnv = {
      HOME: '/nonexistent',
      LINGTAI_HOME: '/Volumes/Forge/lingtai',
      LINGTAI_TEST_LOCK_DIR: '/tmp/locks',
    }
    dropInheritedHome(env)
    expect(env).toEqual({ HOME: '/nonexistent', LINGTAI_TEST_LOCK_DIR: '/tmp/locks' })
  })
})

describe('a test run', () => {
  it('has no LINGTAI_HOME of its shell', () => {
    expect(process.env['LINGTAI_HOME']).toBeUndefined()
  })
})
