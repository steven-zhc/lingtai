/**
 * #1698: what a `given:` line's shell is handed. The shell is srt's CLI spawned with `seedShellEnv(variablesOf(…))`;
 * a conductor whose own process holds `LINGTAI_*` values and a runtime's credentials must hand it none of them.
 * (srt adds `SANDBOX_RUNTIME`, `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, `no_proxy` and `TMPDIR` inside the sandbox;
 * those are srt's, and the command's own first line clears the proxy exemptions.)
 */
import { seedShellEnv } from '@lingtai/sandbox/seed-shell'
import { CARRY, variablesOf } from '@lingtai/verify/environment'
import { describe, expect, it } from 'vitest'

const conductor: Record<string, string> = {
  PATH: '/usr/bin',
  HOME: '/home/op',
  TMPDIR: '/tmp/x',
  LANG: 'en_US.UTF-8',
  USER: 'op',
  LOGNAME: 'op',
  LINGTAI_DATABASE_URL: 'postgres://secret',
  LINGTAI_GITHUB_APP_PRIVATE_KEY: 'pem',
  LINGTAI_HOME: '/home/op/.lingtai',
  ANTHROPIC_API_KEY: 'sk-ant-secret',
  CLAUDE_CODE_OAUTH_TOKEN: 'oauth-secret',
  OPENAI_API_KEY: 'sk-secret',
  GITHUB_TOKEN: 'ghp_secret',
  no_proxy: 'localhost,127.0.0.1',
}

describe('the environment of a seed shell', () => {
  const vars = { dir: '/run/dir', ports: { web: 47811 } }

  it('is exactly the carried names, the environment’s env expanded, and CLAUDE_CODE_TMPDIR', () => {
    const processEnv = variablesOf(
      { APP_URL: 'http://127.0.0.1:{port:web}', DATA: '{run:dir}/data' },
      vars,
      CARRY,
      conductor,
    )
    const env = seedShellEnv(processEnv, '/run/dir')
    expect(Object.keys(env).sort()).toEqual([...CARRY, 'APP_URL', 'CLAUDE_CODE_TMPDIR', 'DATA'].sort())
    expect(env['APP_URL']).toBe('http://127.0.0.1:47811')
    expect(env['DATA']).toBe('/run/dir/data')
    expect(env['CLAUDE_CODE_TMPDIR']).toBe('/run/dir')
  })

  it('holds no LINGTAI_* name and no runtime credential, whatever the conductor’s process holds', () => {
    const env = seedShellEnv(variablesOf(undefined, vars, CARRY, conductor), '/run/dir')
    for (const name of Object.keys(env)) {
      expect(name.startsWith('LINGTAI_')).toBe(false)
    }
    for (const secret of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'OPENAI_API_KEY', 'GITHUB_TOKEN']) {
      expect(env).not.toHaveProperty(secret)
    }
    expect(Object.values(env)).not.toContain('postgres://secret')
    // The conductor's own proxy exemption is not carried; srt's is cleared by the command itself.
    expect(env).not.toHaveProperty('no_proxy')
  })

  it('leaves out a carried name that is not set', () => {
    const env = seedShellEnv(variablesOf(undefined, vars, CARRY, { PATH: '/bin' }), '/run/dir')
    expect(Object.keys(env).sort()).toEqual(['CLAUDE_CODE_TMPDIR', 'PATH'])
  })
})
