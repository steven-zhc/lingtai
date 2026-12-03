import { checkInstallationEffect } from '@lingtai/conductor/onboard'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { Installation } from '@lingtai/github'
import { NotInstalledError } from '@lingtai/github'
import { recipePath, ProjectFiles } from '@lingtai/project'
import type { RecipeFiles } from '@lingtai/recipe'
import { resolveSource } from '@lingtai/recipe'
import { applySetup } from '@lingtai/setup'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isMap, isScalar, parseDocument, type Node, type YAMLMap } from 'yaml'

import { githubProjectAnswersEffect, type AskBeforeGithubAddDeps } from '../src/add-github.ts'
/**
 * `askBeforeGithubAdd` (#402): the installation and its permissions are
 * checked before a single question is asked or a single answer written. A
 * refused check reaches `deps.read`, `deps.write` and `deps.ask` zero times —
 * the unit-level stand-in for "recipe.yml byte-for-byte unchanged", since a
 * byte comparison against a real file is the filesystem and belongs to the
 * integration half (0060 §1).
 *
 * `deps.check` wraps the real `checkInstallation` with a fake lookup, so
 * these tests pin the whole chain — `askBeforeGithubAdd` gating on its
 * result — rather than a stand-in that always returns null.
 */
import { fakeDiscussAgents } from '../test/discuss-fakes.ts'

const fx = <A>(f: () => Promise<A>) => Effect.tryPromise({ try: f, catch: (e) => e })

/** `askBeforeGithubAdd` writes nothing (#968); `applySetup` does, just before the registration — done here in its place. */
type TestDeps = AskBeforeGithubAddDeps & { files: RecipeFiles }

async function askBeforeGithubAdd(
  slug: string,
  flags: Record<string, string>,
  { files, ...deps }: TestDeps,
  buildFlags?: readonly string[],
) {
  const result = await Effect.runPromise(
    githubProjectAnswersEffect(slug, flags, deps, buildFlags).pipe(Effect.provideService(ProjectFiles, files)),
  )
  if (typeof result === 'object') {
    await Effect.runPromise(
      applySetup({ by: 'human:me', store: createMemoryEventStore() }, result.answers, Effect.void).pipe(
        Effect.provideService(ProjectFiles, files),
      ),
    )
  }
  return result
}
import { SAID } from '@lingtai/setup'

const PREVIOUS_ENV = { ...process.env }

beforeEach(() => {
  // `hasGitHubApp()` is read directly (#402 — there is nothing to check with
  // no App configured at all), so these two make it answer true without
  // reaching the filesystem's `config.yml`, for every test that wants an App
  // present. The tests that want no App deletes these two again.
  process.env['LINGTAI_GITHUB_APP_ID'] = '1'
  process.env['LINGTAI_GITHUB_APP_PRIVATE_KEY'] = 'not-a-real-key'
})

afterEach(() => {
  process.env = { ...PREVIOUS_ENV }
})

const SLUG = 'steven-zhc/nextloom-ai-admin'

const FULLY_PERMISSIONED: Installation = {
  id: 7,
  permissions: {
    issues: 'write',
    contents: 'write',
    pull_requests: 'write',
    workflows: 'write',
    actions: 'write',
    checks: 'read',
    statuses: 'read',
    metadata: 'read',
  },
  account: 'steven-zhc',
  repositorySelection: 'selected',
  htmlUrl: null,
  appSlug: null,
}

const GAPPY: Installation = {
  id: 7,
  permissions: {
    issues: 'read',
    contents: 'write',
    pull_requests: 'write',
    workflows: 'write',
    actions: 'write',
    checks: 'read',
    statuses: 'read',
    metadata: 'read',
  },
  account: 'steven-zhc',
  repositorySelection: 'selected',
  htmlUrl: null,
  appSlug: null,
}

interface Counted {
  deps: TestDeps
  reads: string[]
  writes: number
  asks: number
  /** The latest text written at each path — `files.replace`'s own store. */
  written: Record<string, string>
}

function countedDeps(
  lookup: (owner: string, repo: string) => Promise<Installation>,
  // Most tests never reach `deps.picker` — it is asked only once `deps.check`
  // has refused (#402 fix round 3) — so the default throws, which the code
  // under test catches and falls back on, same as a picker that failed for a
  // real reason would.
  picker: AskBeforeGithubAddDeps['picker'] = () =>
    fx(async () => {
      throw new Error('no picker in this test')
    }),
  // An absent file is now created once this check passes (#432) — overridden
  // by the tests that reach that far; every earlier-refusing test never
  // calls either.
  overrides: { runtimes?: AskBeforeGithubAddDeps['runtimes']; history?: AskBeforeGithubAddDeps['history'] } = {},
): Counted {
  const counted: Counted = {
    deps: null as unknown as TestDeps,
    reads: [],
    writes: 0,
    asks: 0,
    written: {},
  }
  counted.deps = {
    check: (slug, log) => checkInstallationEffect(slug, log, undefined, lookup),
    auth: () => 'app',
    discussAgents: fakeDiscussAgents(),
    interactive: () => true,
    // The App tests prove `gh` is never touched.
    ghAccess: () =>
      fx(async () => {
        throw new Error('gh was asked on an App machine')
      }),
    picker,
    files: {
      read: async (path) => {
        counted.reads.push(path)
        return counted.written[path] ?? null
      },
      replace: async (path, text) => {
        counted.writes++
        counted.written[path] = text
      },
    },
    // A test that reaches an absent file's creation needs a reader
    // `askInstallAndBuild` can call without throwing — overridden by any
    // test that cares what it finds.
    reader: () => fx(async () => ({ has: () => Effect.succeed(false), read: () => Effect.succeed(null) })),
    ask: async () => {
      counted.asks++
      return null
    },
    runtimes: overrides.runtimes ?? (() => Effect.succeed([])),
    history: overrides.history ?? (() => Effect.succeed([])),
    // No network: every branch the list asks about exists, and no compare has a commit.
    client: () =>
      Effect.succeed({
        branchExists: async () => true,
        request: async () => ({ commits: [] }),
        token: async () => 'token',
        refSha: async () => 'sha',
        createBranch: async () => {},
      } as never),
  }
  return counted
}

describe('askBeforeGithubAdd (#402)', () => {
  it('returns 1 and reads, writes and asks nothing when the App is not installed', async () => {
    const counted = countedDeps(async (owner, repo) => {
      throw new NotInstalledError(owner, repo)
    })

    const code = await askBeforeGithubAdd(SLUG, {}, counted.deps)

    expect(code).toBe(1)
    expect(counted.reads).toEqual([])
    expect(counted.writes).toBe(0)
    expect(counted.asks).toBe(0)
  })

  it('returns 1 and reads, writes and asks nothing when the installation is missing a permission', async () => {
    const counted = countedDeps(async () => GAPPY)

    const code = await askBeforeGithubAdd(SLUG, {}, counted.deps)

    expect(code).toBe(1)
    expect(counted.reads).toEqual([])
    expect(counted.writes).toBe(0)
    expect(counted.asks).toBe(0)
  })

  it('names the repository and the installation page, through choose(), when the App is installed on the owner but not this repository (#402 fix round 3)', async () => {
    const installation: Installation = {
      id: 7,
      permissions: {
        issues: 'write',
        contents: 'write',
        pull_requests: 'write',
        workflows: 'write',
        actions: 'write',
        checks: 'read',
        statuses: 'read',
        metadata: 'read',
      },
      account: 'someowner',
      repositorySelection: 'selected',
      htmlUrl: 'https://github.com/organizations/someowner/settings/installations/7',
      appSlug: null,
    }
    const counted = countedDeps(
      async (owner, repo) => {
        throw new NotInstalledError(owner, repo)
      },
      () =>
        fx(async () => ({
          installations: [
            {
              installation,
              unanswered: null,
              gaps: [],
              repositories: [
                {
                  owner: 'someowner',
                  repo: 'other-repo',
                  private: true,
                  slug: 'someowner/other-repo',
                  onboarded: null,
                },
              ],
            },
          ],
          installUrl: null,
        })),
    )
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((msg: unknown) => {
      errors.push(String(msg))
    })

    const code = await askBeforeGithubAdd('someowner/somerepo', {}, counted.deps)
    spy.mockRestore()

    expect(code).toBe(1)
    expect(errors.join('\n')).toContain(
      'The App is installed on someowner for selected repositories, and someowner/somerepo is not one of them.',
    )
    expect(errors.join('\n')).toContain(`Add somerepo on the installation's page: ${installation.htmlUrl}`)
    expect(counted.reads).toEqual([])
    expect(counted.writes).toBe(0)
    expect(counted.asks).toBe(0)
  })

  it("prints checkInstallation's gap list, not choose()'s onboarded sentence, for a project Lingtai already has (#402 review)", async () => {
    const counted = countedDeps(
      async () => GAPPY,
      () =>
        fx(async () => ({
          installations: [
            {
              installation: GAPPY,
              unanswered: null,
              gaps: [],
              repositories: [
                {
                  owner: 'steven-zhc',
                  repo: 'nextloom-ai-admin',
                  private: true,
                  slug: SLUG,
                  onboarded: 'registered',
                },
              ],
            },
          ],
          installUrl: null,
        })),
    )
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((msg: unknown) => {
      errors.push(String(msg))
    })

    const code = await askBeforeGithubAdd(SLUG, {}, counted.deps)
    spy.mockRestore()

    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('the installation is missing permissions:')
    expect(errors.join('\n')).toContain('issues: have read, need write')
    expect(errors.join('\n')).not.toContain('already onboarded')
    expect(counted.writes).toBe(0)
  })

  it('reaches the recipe check once the installation is good, showing the order is not just "always return"', async () => {
    // No agent runtime signed in (`countedDeps`'s default) — the list refuses at its writer question rather than
    // succeeding, but by then it has already read the file (the one draft), proving the installation check ran first
    // and did not short the rest of the function out. `--defaults` (#433) answers the list's own first question,
    // "use this setup?".
    const counted = countedDeps(async () => FULLY_PERMISSIONED)

    const code = await askBeforeGithubAdd(SLUG, { main: 'main', defaults: '', mode: 'solo' }, counted.deps)

    expect(code).toBe(1)
    expect(counted.reads.length).toBe(1)
    expect(counted.writes).toBe(0)
  })

  it('names the App, rather than rethrowing raw, when the lookup fails for a reason other than "not installed"', async () => {
    const counted = countedDeps(async () => {
      throw new Error('error:1E08010C:DECODER routines::unsupported')
    })
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((msg: unknown) => {
      errors.push(String(msg))
    })

    const code = await askBeforeGithubAdd(SLUG, {}, counted.deps)
    spy.mockRestore()

    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('the GitHub App configured here does not answer')
    expect(errors.join('\n')).toContain('error:1E08010C:DECODER routines::unsupported')
    expect(counted.reads).toEqual([])
    expect(counted.writes).toBe(0)
    expect(counted.asks).toBe(0)
  })

  it('creates an absent recipe once, with every first-run answer and a SAID comment above each block, when no GitHub App is configured yet (#432)', async () => {
    delete process.env['LINGTAI_GITHUB_APP_ID']
    delete process.env['LINGTAI_GITHUB_APP_PRIVATE_KEY']
    const counted = countedDeps(async () => FULLY_PERMISSIONED, undefined, {
      runtimes: () => fx(async () => [{ id: 'claude-code', state: 'signed-in', signedIn: true, detail: 'signed in' }]),
    })
    // Every question takes its own default or detected answer; `install` and
    // `build` are answered directly by flag, since neither has one to take.
    counted.deps.ask = async () => ''

    const code = await askBeforeGithubAdd(
      'steven-zhc/nextloom-ai-admin',
      { main: 'main', mode: 'solo', install: 'none' },
      counted.deps,
      ['none'],
    )

    expect(code).toMatchObject({ trial: expect.anything(), hints: expect.any(Array) })
    expect(counted.writes).toBe(1)

    const path = recipePath('nextloom-ai-admin')
    const text = counted.written[path]!
    const resolved = resolveSource(text, path, path).recipe
    expect(resolved.branch.main).toBe('main')
    expect(resolved.env.plantAt).toBe('.env.local')
    expect(resolved.source.tickets).toBe('github')
    expect(resolved.runtime.agent).toBe('claude-code')
    expect(resolved.steps.end).toMatchObject([
      { name: 'close the ticket', when: 'landed', close: true },
      { name: 'close the ticket a person ended', when: 'closed', close: true },
    ])

    // `steps.proposed` and `runtime.limits` are not yet decided at the point
    // this write happens — `askLanding`/`askLimits` have not asked — so they
    // alone may be missing rather than carry a comment (#432 fix round,
    // finding 2).
    const doc = parseDocument(text)
    for (const [dotted, sentence] of Object.entries(SAID)) {
      const keyPath = dotted.split('.')
      const parent = (keyPath.length === 1 ? doc.contents : doc.getIn(keyPath.slice(0, -1), true)) as YAMLMap
      expect(isMap(parent), dotted).toBe(true)
      const pair = parent.items.find((p) => isScalar(p.key) && p.key.value === keyPath[keyPath.length - 1])
      if (!pair) {
        // `sandbox` is asked only where the caller read the host (#1160), which this test does not.
        expect(['steps.proposed', 'runtime.limits', 'sandbox', 'repo', 'discuss'], dotted).toContain(dotted)
        continue
      }
      const comment = (pair.key as Node).commentBefore ?? (parent.items[0] === pair ? parent.commentBefore : '') ?? ''
      expect(comment.replace(/\s+/g, ' ').trim(), dotted).toBe(sentence)
    }

    // The file carries only what was asked — no schema or plugin-schema
    // default spelled out as though it had been chosen (#432 fix round,
    // finding 2's own failure scenario).
    expect(doc.getIn(['runtime', 'limits'])).toBeUndefined()
    expect(doc.getIn(['runtime', 'tier'])).toBeUndefined()
    expect(doc.getIn(['runtime', 'budget'])).toBeUndefined()
    expect(doc.getIn(['discuss', 'agent'])).toBe('claude-code')
    expect(doc.getIn(['source', 'backoff'])).toBeUndefined()
    expect(doc.getIn(['repo', 'submodules'])).toBeUndefined()
    expect(doc.getIn(['env', 'deny'])).toBeUndefined()
    // A new recipe declares the writer as its judge for `findings` (#1448), and no hold.
    expect((doc.getIn(['steps', 'proposed']) as { toJSON(): unknown }).toJSON()).toEqual([
      { name: 'send findings back to the writer', judge: doc.getIn(['runtime', 'agent']), when: 'findings' },
    ])
  })

  it('asks the sandbox step of a re-run too: the first add writes the block, and `--sandbox off` over it changes only `enabled` (#1474)', async () => {
    delete process.env['LINGTAI_GITHUB_APP_ID']
    delete process.env['LINGTAI_GITHUB_APP_PRIVATE_KEY']
    const counted = countedDeps(async () => FULLY_PERMISSIONED, undefined, {
      runtimes: () => fx(async () => [{ id: 'claude-code', state: 'signed-in', signedIn: true, detail: 'signed in' }]),
    })
    counted.deps.ask = async () => ''
    let hostReads = 0
    counted.deps.sandboxHost = () => {
      hostReads++
      return { answer: Effect.void, install: null, builtIns: ['api.example.com'] }
    }
    const path = recipePath('nextloom-ai-admin')

    await askBeforeGithubAdd(
      'steven-zhc/nextloom-ai-admin',
      { main: 'main', mode: 'solo', install: 'none' },
      counted.deps,
      ['none'],
    )
    expect(hostReads).toBe(1)
    const created = counted.written[path]!
    expect(resolveSource(created, path, path).recipe.sandbox).toMatchObject({ enabled: true, required: false })

    // Asking again over the recipe it just wrote: the host is read, and the answer changes `enabled` alone.
    await askBeforeGithubAdd(
      'steven-zhc/nextloom-ai-admin',
      { main: 'main', mode: 'solo', install: 'none', sandbox: 'off' },
      counted.deps,
      ['none'],
    )
    expect(hostReads).toBe(2)
    expect(resolveSource(counted.written[path]!, path, path).recipe.sandbox).toMatchObject({
      enabled: false,
      required: false,
    })
  })

  it('leaves an existing recipe byte for byte as it was, with its own empty end:, and seeds no steps.end (#749)', async () => {
    delete process.env['LINGTAI_GITHUB_APP_ID']
    delete process.env['LINGTAI_GITHUB_APP_PRIVATE_KEY']
    const counted = countedDeps(async () => FULLY_PERMISSIONED, undefined, {
      runtimes: () => fx(async () => [{ id: 'claude-code', state: 'signed-in', signedIn: true, detail: 'signed in' }]),
    })
    counted.deps.ask = async () => ''
    const path = recipePath('nextloom-ai-admin')
    // First run creates it; replace its end: with an empty one and re-run.
    await askBeforeGithubAdd(
      'steven-zhc/nextloom-ai-admin',
      { main: 'main', mode: 'solo', install: 'none' },
      counted.deps,
      ['none'],
    )
    const created = counted.written[path]!
    expect(created).toContain('close the ticket')
    const emptied = created.replace(/end:[\s\S]*?(?=\n\S|$)/, 'end: []')
    expect(emptied).not.toBe(created)
    counted.written[path] = emptied

    await askBeforeGithubAdd(
      'steven-zhc/nextloom-ai-admin',
      { main: 'main', mode: 'solo', install: 'none' },
      counted.deps,
      ['none'],
    )

    // The re-run may still write its own answers; the person's `end: []` is not touched.
    const rerun = counted.written[path]!
    expect(rerun).toContain('end: []')
    expect(rerun).not.toContain('close the ticket')
  })

  it('refuses by name, asking nothing, when there is no --main and no default branch to start an absent file from (#432)', async () => {
    delete process.env['LINGTAI_GITHUB_APP_ID']
    delete process.env['LINGTAI_GITHUB_APP_PRIVATE_KEY']
    const counted = countedDeps(async () => FULLY_PERMISSIONED)
    counted.deps.interactive = () => false
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((msg: unknown) => {
      errors.push(String(msg))
    })

    const code = await askBeforeGithubAdd(SLUG, { mode: 'solo' }, counted.deps)
    spy.mockRestore()

    expect(code).toBe(1)
    expect(errors.join('\n')).toContain("could not read the repository's default branch")
    expect(errors.join('\n')).toContain('--main <branch>')
    expect(counted.writes).toBe(0)
    expect(counted.asks).toBe(0)
  })

  it('draws a refusal after the list through the frame when it has one, and with console.error when it has not (#1577)', async () => {
    delete process.env['LINGTAI_GITHUB_APP_ID']
    delete process.env['LINGTAI_GITHUB_APP_PRIVATE_KEY']
    const counted = countedDeps(async () => FULLY_PERMISSIONED)
    counted.deps.interactive = () => false
    const drawn: string[] = []
    counted.deps.refuse = (line) => {
      drawn.push(line)
      return true
    }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const code = await askBeforeGithubAdd(SLUG, { mode: 'solo' }, counted.deps)
    const bare = spy.mock.calls.length
    spy.mockRestore()

    expect(code).toBe(1)
    expect(drawn.join('\n')).toContain("could not read the repository's default branch")
    expect(bare).toBe(0)
  })
})
