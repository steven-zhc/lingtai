/** #1698: what the shell of a `given:` line is allowed, as data. No srt, no process: the measurement is a real run's. */
import { describe, expect, it } from 'vitest'

import { type HostFacts, BUILT_IN_DOMAINS, instanceConfig, seedShellSettings } from '../src/index.ts'
import { exitStatusOf } from '../src/seed-shell-child.ts'
import { SEED_SHELL_ARG, SEED_SHELL_PREFIX, seedShellArgv, seedShellEnv, seedShellScript } from '../src/seed-shell.ts'

const host = (platform: string): HostFacts => ({
  platform,
  home: '/t/home',
  tmpdir: '/t/var/T',
  stateDir: '/t/home/.lingtai',
  path: ['/t/usr/bin'],
})

const SRT_ADDED = ['/tmp/claude', '/private/tmp/claude']

const inputs = (ports: Record<string, { port: number; tcp: boolean }>) => ({
  worktree: '/t/home/.lingtai/worktrees/p/w',
  runDir: '/t/var/T/lingtai-env-abc',
  ports,
})

describe('seedShellSettings', () => {
  it('allows exactly 127.0.0.1 and localhost on each declared port, and none of the built-in hosts', () => {
    const s = seedShellSettings(
      host('darwin'),
      inputs({ web: { port: 47811, tcp: false }, api: { port: 47812, tcp: false } }),
    )
    expect(s.network.allowedDomains).toEqual([
      '127.0.0.1:47811',
      'localhost:47811',
      '127.0.0.1:47812',
      'localhost:47812',
    ])
    for (const d of BUILT_IN_DOMAINS) expect(s.network.allowedDomains).not.toContain(d)
  })

  it('does not set allowLocalBinding unless some port is /tcp, and sets it for the whole shell when one is', () => {
    const http = seedShellSettings(host('darwin'), inputs({ web: { port: 47811, tcp: false } }))
    expect('allowLocalBinding' in http.network).toBe(false)
    const tcp = seedShellSettings(
      host('darwin'),
      inputs({ web: { port: 47811, tcp: false }, db: { port: 47813, tcp: true } }),
    )
    expect(tcp.network.allowLocalBinding).toBe(true)
    // The /tcp port's own entry is still the only one listed: the proxy list does not grow.
    expect(tcp.network.allowedDomains).toHaveLength(4)
  })

  it('with no ports declared, allows no host at all', () => {
    expect(seedShellSettings(host('linux'), inputs({})).network.allowedDomains).toEqual([])
  })

  it('writes {run:dir} only: the worktree and HOME are denied over it', () => {
    const s = seedShellSettings(host('darwin'), inputs({}))
    expect(s.filesystem.allowWrite).toEqual(['/t/var/T/lingtai-env-abc'])
    expect(s.filesystem.denyWrite).toEqual([
      '/t/home/.lingtai/worktrees/p/w',
      '/t/home',
      ...SRT_ADDED,
      '/t/home/.npm/_logs',
      '/t/home/.claude/debug',
    ])
    expect(s.filesystem.allowRead).toEqual(['/t/home/.lingtai/worktrees/p/w', '/t/var/T/lingtai-env-abc'])
    expect(s.filesystem.denyRead).toContain('/t/home/.lingtai')
  })

  it('leaves HOME out of denyWrite when {run:dir} is under it, and writes both spellings of {run:dir}', () => {
    const s = seedShellSettings(host('linux'), {
      ...inputs({}),
      runDir: '/t/home/run/a',
      runDirReal: '/real/home/run/a',
    })
    expect(s.filesystem.allowWrite).toEqual(['/t/home/run/a', '/real/home/run/a'])
    expect(s.filesystem.denyWrite).toEqual([
      '/t/home/.lingtai/worktrees/p/w',
      ...SRT_ADDED,
      '/t/home/.npm/_logs',
      '/t/home/.claude/debug',
    ])
  })

  it('denies what srt adds to the allowlist itself, which the configured allowWrite does not show', () => {
    // srt's getDefaultWritePaths puts these in the write allowlist whatever is configured; denyWrite is the only
    // thing that closes them, so another run's files under /tmp/claude are not writable from this shell.
    for (const runDir of ['/t/var/T/lingtai-env-abc', '/t/home/run/a']) {
      const s = seedShellSettings(host('darwin'), { ...inputs({}), runDir })
      for (const p of [...SRT_ADDED, '/t/home/.npm/_logs', '/t/home/.claude/debug'])
        expect(s.filesystem.denyWrite).toContain(p)
    }
  })

  it('refuses a {run:dir} inside what srt makes writable for every run, so no sibling run’s file is left writable', () => {
    // `denyWrite` wins over `allowWrite`: a deny of /tmp/claude would take {run:dir} too, and leaving it out leaves
    // every other run's files under it writable. TMPDIR=/tmp/claude is how a run directory gets there.
    for (const [runDir, runDirReal] of [
      ['/tmp/claude/lingtai-env-abc', undefined],
      ['/tmp/claude/lingtai-env-abc', '/private/tmp/claude/lingtai-env-abc'],
      ['/private/tmp/claude', undefined],
      ['/t/home/.npm/_logs/run', undefined],
      ['/t/home/.claude/debug', undefined],
    ] as const)
      expect(() => seedShellSettings(host('darwin'), { ...inputs({}), runDir, runDirReal })).toThrow(/writable/)
  })

  it('keeps the instance-only settings the shared instance has, and none of its host list', () => {
    for (const platform of ['darwin', 'linux']) {
      const instance = instanceConfig(host(platform))
      const s = seedShellSettings(host(platform), inputs({}))
      expect(s.network.deniedDomains).toEqual(instance.network.deniedDomains)
      expect('allowUnixSockets' in s.network).toBe('allowUnixSockets' in instance.network)
      expect('allowAllUnixSockets' in s.network).toBe('allowAllUnixSockets' in instance.network)
      expect('enableWeakerNetworkIsolation' in s).toBe(platform === 'darwin')
    }
  })
})

describe('the srt invocation', () => {
  it('begins every command with the no_proxy clearing, and then is the model’s command untouched', () => {
    const script = seedShellScript('curl -s http://127.0.0.1:47811/\necho done')
    expect(script).toBe(`${SEED_SHELL_PREFIX}\ncurl -s http://127.0.0.1:47811/\necho done`)
    expect(script.startsWith('export no_proxy= NO_PROXY= NODE_USE_ENV_PROXY=1;')).toBe(true)
    expect(script).toContain('NODE_USE_ENV_PROXY=1')
    expect(script).toContain('unset CLAUDE_CODE_TMPDIR')
  })

  it('starts this program again, as itself: no file of the srt package, which a release does not ship', () => {
    const script = seedShellScript('ls')
    expect(seedShellArgv({ self: ['/n', '/entry.ts'], settingsPath: '/s.json', command: 'ls' })).toEqual([
      '/n',
      '/entry.ts',
      SEED_SHELL_ARG,
      '/s.json',
      script,
    ])
    // A release's executable is Lingtai itself, so it is the whole of `self`.
    expect(seedShellArgv({ self: ['/bin/lingtai'], settingsPath: '/s.json', command: 'ls' })).toEqual([
      '/bin/lingtai',
      SEED_SHELL_ARG,
      '/s.json',
      script,
    ])
  })

  it('hands srt the environment’s variables and CLAUDE_CODE_TMPDIR, and nothing else', () => {
    const env = seedShellEnv({ PATH: '/bin', HOME: '/h', FOO: 'bar' }, '/run')
    expect(Object.keys(env).sort()).toEqual(['CLAUDE_CODE_TMPDIR', 'FOO', 'HOME', 'PATH'])
    expect(env['CLAUDE_CODE_TMPDIR']).toBe('/run')
  })
})

describe('the status the launcher exits with', () => {
  it('is never 0 for a command that was ended by a signal', () => {
    expect(exitStatusOf(null, 'SIGTERM')).toBe(143)
    expect(exitStatusOf(null, 'SIGINT')).toBe(130)
    expect(exitStatusOf(null, 'SIGKILL')).toBe(137)
    expect(exitStatusOf(null, 'SIGHUP')).not.toBe(0)
  })

  it('is the command’s own status when it exited', () => {
    expect(exitStatusOf(0, null)).toBe(0)
    expect(exitStatusOf(3, null)).toBe(3)
  })
})
