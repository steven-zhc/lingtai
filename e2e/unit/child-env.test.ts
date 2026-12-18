import { describe, expect, it } from 'vitest'

import { childEnv } from '../env/child-env.ts'

describe('childEnv', () => {
  it('refuses without E2E_HOME, even with an inherited LINGTAI_HOME', () => {
    expect(childEnv({})).toEqual({ refused: expect.stringContaining('E2E_HOME is not set') })
    expect(childEnv({ E2E_HOME: '' })).toHaveProperty('refused')
    expect(childEnv({ LINGTAI_HOME: '/real' })).toHaveProperty('refused')
  })

  it('overwrites an inherited LINGTAI_HOME with E2E_HOME', () => {
    expect(childEnv({ E2E_HOME: '/run/home', LINGTAI_HOME: '/real' })).toMatchObject({ LINGTAI_HOME: '/run/home' })
  })

  it('sets the board port and host from E2E_*, and drops inherited ones when those are unset', () => {
    expect(childEnv({ E2E_HOME: '/h', E2E_BOARD_PORT: '4000', E2E_BOARD_HOST: '127.0.0.1' })).toMatchObject({
      LINGTAI_BOARD_PORT: '4000',
      LINGTAI_BOARD_HOST: '127.0.0.1',
    })
    const env = childEnv({ E2E_HOME: '/h', LINGTAI_BOARD_PORT: '9', LINGTAI_BOARD_HOST: 'x' })
    expect(env).not.toHaveProperty('LINGTAI_BOARD_PORT')
    expect(env).not.toHaveProperty('LINGTAI_BOARD_HOST')
  })

  it('passes everything else through', () => {
    expect(childEnv({ E2E_HOME: '/h', PATH: '/bin' })).toMatchObject({ PATH: '/bin' })
  })
})
