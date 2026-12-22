/** Which project a command is about when `--project` is absent (#1850): the checkout it is run in, with git behind a port. */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  callerDirectory,
  chooseProject,
  matchCheckout,
  originSlug,
  type Checkout,
  type ProjectFacts,
  type ProjectPorts,
} from '../src/pr.ts'

const local = (project: string, remote: string): ProjectFacts => ({ project, owner: null, remote })
const github = (project: string, owner: string | null): ProjectFacts => ({ project, owner, remote: null })
const at = (roots: string[], origin: string | null = null): Checkout => ({ roots, origin })

describe('matchCheckout', () => {
  const facts = [local('locallibrary', '/w/locallibrary'), github('lingtai', 'steven-zhc'), local('other', '/w/other')]

  it('matches a local project on the checkout root', () => {
    expect(matchCheckout(at(['/w/locallibrary']), facts)).toEqual(['locallibrary'])
  })

  it('matches a linked worktree through the main checkout root', () => {
    expect(matchCheckout(at(['/tmp/wt/feature', '/w/locallibrary']), facts)).toEqual(['locallibrary'])
  })

  it('expands ~ and ignores a trailing slash', () => {
    expect(matchCheckout(at(['/home/me/x']), [local('x', '~/x/')], '/home/me')).toEqual(['x'])
  })

  it('does not match on the directory name or a prefix', () => {
    expect(matchCheckout(at(['/elsewhere/locallibrary']), facts)).toEqual([])
    expect(matchCheckout(at(['/w/locallibrary/sub']), facts)).toEqual([])
  })

  it.each([
    'https://github.com/Steven-ZHC/Lingtai.git',
    'https://github.com/steven-zhc/lingtai',
    'git@github.com:steven-zhc/lingtai.git',
    'ssh://git@github.com/steven-zhc/lingtai',
  ])('matches a GitHub project on origin %s', (origin) => {
    expect(matchCheckout(at(['/anywhere'], origin), facts)).toEqual(['lingtai'])
  })

  it('does not match another host that has the same owner/repo', () => {
    for (const origin of [
      'git@gitlab.com:steven-zhc/lingtai.git',
      'https://gitlab.com/steven-zhc/lingtai',
      'ssh://git@gitlab.com/steven-zhc/lingtai',
      'https://github.com.evil.example/steven-zhc/lingtai',
    ])
      expect(matchCheckout(at(['/anywhere'], origin), facts)).toEqual([])
  })

  it('matches a seed worktree through the project mirror its common directory is', () => {
    const mirrorOf = (p: string) => `/home/me/.lingtai/repos/${p}.git`
    const seed: Checkout = {
      roots: ['/tmp/seed/x', '/home/me/.lingtai/repos'],
      commonDir: '/home/me/.lingtai/repos/locallibrary.git',
      origin: '/w/locallibrary',
    }
    expect(matchCheckout(seed, facts, '/home/me', mirrorOf)).toEqual(['locallibrary'])
  })

  it('compares physical paths, so a symlinked home or remote still matches', () => {
    const physical = (p: string) => p.replace(/^\/link\//, '/real/')
    const mirrorOf = (p: string) => `/link/repos/${p}.git`
    const seed: Checkout = { roots: ['/tmp/seed/x'], commonDir: '/real/repos/locallibrary.git', origin: null }
    expect(matchCheckout(seed, facts, '/home/me', mirrorOf, physical)).toEqual(['locallibrary'])
    expect(matchCheckout(at(['/real/w']), [local('x', '/link/w')], '/home/me', mirrorOf, physical)).toEqual(['x'])
  })

  it('cannot match a project with no owner by URL', () => {
    expect(matchCheckout(at(['/x'], 'git@github.com:a/b.git'), [github('b', null)])).toEqual([])
  })

  it('names both when the same repo is registered twice', () => {
    expect(matchCheckout(at(['/w/a']), [local('one', '/w/a'), local('two', '/w/a')])).toEqual(['one', 'two'])
  })
})

describe('originSlug', () => {
  it('is null for a URL it does not know', () => {
    expect(originSlug('/some/path')).toBeNull()
  })
})

describe('callerDirectory', () => {
  it('reads INIT_CWD first, as pnpm sets it', () => {
    expect(callerDirectory({ INIT_CWD: '/w/locallibrary' }, () => '/lingtai')).toBe('/w/locallibrary')
  })
  it('falls back to the cwd', () => {
    expect(callerDirectory({}, () => '/here')).toBe('/here')
    expect(callerDirectory({ INIT_CWD: '' }, () => '/here')).toBe('/here')
  })
})

describe('chooseProject', () => {
  const ports = (names: string[], here: string[], calls = { here: 0 }): ProjectPorts => ({
    registered: () => Effect.succeed(names),
    here: () => {
      calls.here++
      return Effect.succeed(here)
    },
  })
  const run = (given: string | undefined, p: ProjectPorts) => Effect.runSync(chooseProject(given, p, 'seed'))

  it('the named project wins and git is not asked', () => {
    const calls = { here: 0 }
    expect(run('b', ports(['a', 'b'], ['a'], calls))).toEqual({ project: 'b' })
    expect(calls.here).toBe(0)
  })

  it('takes the project the checkout is', () => {
    expect(run(undefined, ports(['a', 'b'], ['b']))).toEqual({ project: 'b' })
  })

  it('refuses naming only the two that match', () => {
    const r = run(undefined, ports(['a', 'b', 'c'], ['a', 'c']))
    expect('refused' in r && r.refused.verdict.detail).toBe('name the project: lingtai seed <project> (a, c)')
  })

  it('outside any checkout or matching nothing, names every project', () => {
    const r = run(undefined, ports(['a', 'b'], []))
    expect('refused' in r && r.refused.verdict.detail).toBe('name the project: lingtai seed <project> (a, b)')
  })

  it('the only project is taken without asking git', () => {
    const calls = { here: 0 }
    expect(run(undefined, ports(['a'], [], calls))).toEqual({ project: 'a' })
    expect(calls.here).toBe(0)
  })
})
