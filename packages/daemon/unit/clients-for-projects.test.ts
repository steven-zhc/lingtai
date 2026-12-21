import type { ProjectState } from '@lingtai/domain'
import type { GitHubClient } from '@lingtai/github'
/**
 * **A project whose recipe will not resolve is reported, not skipped
 * silently** (`#389`).
 *
 * `clientsForProjects` used to drop such a project with a bare `continue`,
 * which cost it label convergence, the close and #240's leftover-arm sweep
 * with nothing said anywhere — `doctor`'s sentence kept promising "the next
 * reconcile recomputes and writes the difference" for a project reconcile
 * had stopped touching. This is what makes that returned rather than lost:
 * the project's own problem comes back in `unresolved`, alongside the
 * `clients` map every other project still gets.
 *
 * `clientsForProjects` has one caller (`apps/cli/src/lingtai.ts`, at daemon
 * startup), so there is nothing on the work loop that calls it again until
 * the next start — a second sweep "over the same projects" here means a
 * second call in the same test, not a second pass. See its own doc comment.
 *
 * Unit, by 0060 §1: no GitHub App, no network, and a `createMemoryEventStore()`
 * handed in nowhere, because this function appends nothing — it only resolves
 * clients and recipes in memory.
 */
import { describe, expect, it } from 'vitest'

import { clientsForProjects } from '../test/promise-faces.ts'

const OK: ProjectState = {
  project: 'ok',
  owner: 'steven-zhc',
  base: 'main',
  configHash: 'seeded',
  fromSha: '0'.repeat(40),
  refused: null,
  paused: null,
  removed: null,
  recipe: null,
  sandboxObserved: null,
  highestPr: null,
  hosted: new Map(),
  version: 1,
  lastSeq: null,
}

const BROKEN: ProjectState = { ...OK, project: 'broken' }

const LOCAL: ProjectState = { ...OK, project: 'local', owner: null }

const stubClient = {} as GitHubClient

function seams() {
  return {
    hasAuth: () => true,
    clientFor: async () => stubClient,
    recipeFor: async (state: ProjectState) => {
      if (state.project === 'broken') throw new Error('RECIPE INVALID — source.kinds.3: Invalid option')
      return {
        recipe: { version: 2 as const, source: { kinds: ['bug'] }, branch: { main: 'main' } },
        ref: 'main',
        configHash: 'c',
      } as never
    },
  }
}

describe('clientsForProjects, a project whose recipe will not resolve', () => {
  it('is reported once in unresolved, and the other project still gets a client', async () => {
    const { clients, unresolved } = await clientsForProjects([OK, BROKEN], seams())

    expect(clients.has('ok')).toBe(true)
    expect(clients.has('broken')).toBe(false)
    expect(unresolved).toEqual([{ project: 'broken', problem: 'RECIPE INVALID — source.kinds.3: Invalid option' }])
  })

  it('reports the same single entry on a second call, and nothing accumulates', async () => {
    const options = seams()
    const first = await clientsForProjects([OK, BROKEN], options)
    const second = await clientsForProjects([OK, BROKEN], options)

    expect(first.unresolved).toEqual(second.unresolved)
    expect(second.unresolved).toHaveLength(1)
  })
})

/**
 * **A project with no owner (`#355`) builds no `GitHubClient` and needs no
 * App.** `clientFor` throws if it is asked, which is how each case below
 * proves the no-owner branch never reaches it — the same technique
 * `run-ownerless.test.ts` uses for `RunWorld`.
 */
describe('clientsForProjects, a project with no owner', () => {
  const notReached = () => {
    throw new Error('not reached — this project has no owner')
  }

  it('is still in clients, with no App configured and clientFor never called', async () => {
    const { clients, unresolved } = await clientsForProjects([OK, LOCAL], {
      hasAuth: () => false,
      clientFor: notReached,
      recipeFor: async (state) =>
        ({
          recipe: {
            version: 2 as const,
            source: { kinds: ['bug'], tickets: 'db' },
            branch: { main: 'main' },
            repo: { remote: `https://example.invalid/${state.project}.git` },
          },
          ref: 'main',
          configHash: 'c',
        }) as never,
      ticketsOf: async () => ({}) as never,
    })

    // No App: the GitHub project is skipped exactly as it is today.
    expect(clients.has('ok')).toBe(false)
    expect(clients.has('local')).toBe(true)
    expect(unresolved).toEqual([])
  })

  it('lands in unresolved with ownerlessRefusal’s own sentence, for a recipe naming no source.tickets: db', async () => {
    const { clients, unresolved } = await clientsForProjects([LOCAL], {
      hasAuth: () => true,
      clientFor: notReached,
      recipeFor: async () =>
        ({
          recipe: { version: 2 as const, source: { kinds: ['bug'] }, branch: { main: 'main' } },
          ref: 'main',
          configHash: 'c',
        }) as never,
    })

    expect(clients.has('local')).toBe(false)
    expect(unresolved).toEqual([
      {
        project: 'local',
        problem:
          'local has no owner and its recipe does not say source.tickets: db — write source.tickets: db, ' +
          'or re-run lingtai add <owner>/<repo> to record the owner',
      },
    ])
  })
})

describe('clientsForProjects, on a gh machine', () => {
  it('visits a GitHub project when the machine can reach GitHub, asking clientFor for its client', async () => {
    const asked: string[] = []
    const client = { owner: 'steven-zhc', repo: 'ok' } as unknown as GitHubClient
    const { clients, unresolved } = await clientsForProjects([OK], {
      hasAuth: () => true,
      clientFor: async (p) => {
        asked.push(p.project!)
        return client
      },
      recipeFor: async () =>
        ({
          recipe: { version: 2 as const, source: { kinds: ['bug'] }, branch: { main: 'main' } },
          ref: 'main',
          configHash: 'c',
        }) as never,
      ticketsOf: async () => ({}) as never,
    })

    expect(asked).toEqual(['ok'])
    expect(clients.has('ok')).toBe(true)
    expect(unresolved).toEqual([])
  })
})
