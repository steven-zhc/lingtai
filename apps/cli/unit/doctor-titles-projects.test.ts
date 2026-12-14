import type { RecipeForEffect } from '@lingtai/conductor/filter'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import type { ProjectState } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { ProjectFiles } from '@lingtai/project'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type CheckResult,
  type DoctorReach,
  codexRoleRow,
  declaredEnvironment,
  endStepRan,
  limitsRow,
  recipeRow,
  runtimeAuth,
  settingsSources,
} from '../src/doctor.ts'

/** What the title of any row in this ticket must not carry: an issue or ADR number, a hash, a path. */
const PLAIN = (title: string | undefined) => {
  expect(title).toBeTruthy()
  expect(title!.length).toBeLessThanOrEqual(60)
  expect(title).not.toMatch(/#\d|\b\d{4}\b|\b[0-9a-f]{7,40}\b|\//)
}
const firstLine = (r: CheckResult) => r.detail.split('\n')[0]!

describe('runtime: other settings in scope', () => {
  it('titles a settings file that does not parse, with the parser message on line 2', async () => {
    const row = await Effect.runPromise(settingsSources(() => Effect.succeed('{ not json')))
    expect(row).toMatchObject({ name: 'runtime: other settings in scope', status: 'warn' })
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
    expect(firstLine(row)).toBe('~/.claude/settings.json does not parse')
  })
})

describe('runtime: signed in', () => {
  it('titles the machine with nothing signed in, and offers no invented login command', async () => {
    const row = await Effect.runPromise(
      runtimeAuth(
        () =>
          [
            {
              capabilities: { id: 'claude-code' },
              checkAuth: async () => ({ state: 'signed-out', loggedIn: false, method: null, detail: 'not logged in' }),
            },
          ] as never,
      ),
    )
    expect(row).toMatchObject({ name: 'runtime: signed in', status: 'fail' })
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
    expect(firstLine(row)).not.toContain('claude-code')
  })
})

describe('steps: end ran on what landed', () => {
  it('titles the failure and replays each item under its own project and issue, once', async () => {
    const queries = {
      endedWithoutEndActions: async () => [
        { streamId: 'ticket-alpha-7', outcome: 'landed' },
        { streamId: 'ticket-beta-9', outcome: 'landed' },
        { streamId: 'ticket-beta-9', outcome: 'landed' },
      ],
    } as never
    const row = await Effect.runPromise(endStepRan(queries, new Map()))
    expect(row).toMatchObject({ name: 'steps: end ran on what landed', status: 'fail' })
    PLAIN(row.title)
    expect(row.fix).toBe('lingtai end replay alpha --issue 7\nlingtai end replay beta --issue 9')
    expect(firstLine(row)).toBe('3 item(s) landed with actions planned at end and none resolved')
  })
})

const filterOk = (agent: string) =>
  ({
    project: 'alpha',
    ok: true,
    configHash: 'abc',
    ref: 'main',
    provenance: {},
    kinds: [],
    exclude: [],
    recipe: { runtime: { agent }, steps: {} },
  }) as never

describe('recipe: <project>', () => {
  it('titles an agent this conductor will not dispatch, remedy on line 2 and no fix', () => {
    const row = recipeRow(filterOk('codex'), 'claude-code')
    expect(row).toMatchObject({ name: 'recipe: alpha', status: 'fail' })
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
    expect(firstLine(row)).toMatch(/nothing will be taken\.$/)
    expect(row.detail.split('\n')[1]).toContain('Name runtime.agent')
  })

  it('titles a recipe that does not resolve', () => {
    const row = recipeRow({ project: 'alpha', ok: false, problem: 'bad yaml' }, 'claude-code')
    expect(row.name).toBe('recipe: alpha')
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
  })
})

describe('runtime: <project> limits', () => {
  it('titles a runtime that ignores a limit, with the lever in the detail and no fix', () => {
    const recipe = { runtime: { limits: { run: { turns: 5, wall: '1h' } } }, steps: {} } as never
    const row = limitsRow('alpha', recipe, { id: 'codex', enforces: ['wall'] } as never)
    expect(row).toMatchObject({ name: 'runtime: alpha limits', status: 'warn' })
    expect(row.title).toBe('alpha: turns does not apply to codex')
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
    expect(firstLine(row)).toMatch(/^codex carries turns and bounds nothing with it, and the runtime does not apply it/)
    expect(row.detail).toContain('The lever is runtime.agent')
  })
})

describe('codexRoleRow', () => {
  it('titles a role with no codex_text', () => {
    const row = codexRoleRow('alpha', 'triage', undefined, () => undefined)
    expect(row).toMatchObject({ name: 'triage: alpha codex ready', status: 'fail' })
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
  })

  it('titles a role whose runtime cannot be built, and a differing model, apart', () => {
    const bad = codexRoleRow('alpha', 'triage', undefined, () => ({ apiKey: '' }) as never)
    const other = codexRoleRow('alpha', 'triage', 'other', () => ({
      apiKey: 'k',
      model: 'priced',
      maxOutputTokens: 32,
      maxUsd: 1,
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 1,
    }))
    for (const row of [bad, other]) {
      expect(row.status).toBe('fail')
      PLAIN(row.title)
      expect(row.fix).toBeUndefined()
    }
    expect(bad.title).not.toBe(other.title)
  })
})

function recipeOf(text: string): RecipeForEffect {
  return ((state: ProjectState, client: unknown) =>
    currentRecipeEffect(state, client, undefined, {
      home: '/nonexistent-home',
      store: createMemoryEventStore(),
      host: 'skip',
      signedIn: async () => [],
    }).pipe(
      Effect.provideService(ProjectFiles, {
        read: async (p: string) => (p.endsWith('recipe.yml') ? text : null),
        replace: async () => {},
      }),
    )) as RecipeForEffect
}

const RECIPE = `
version: 2
branch: { main: main }
repo: { remote: git@example.com:acme/alpha.git }
source: { kinds: [bug], exclude: [], tickets: db }
env: { required: [], plantAt: .env.local }
runtime: { name: x, prompt: y, agent: claude-code }
steps: {}
`

const signedOut = (id: string) =>
  ({
    capabilities: { id, enforces: ['wall'] },
    checkAuth: async () => ({ state: 'signed-out', loggedIn: false, method: null, detail: 'not logged in' }),
  }) as never

describe('per-project rows through declaredEnvironment', () => {
  const state = { project: 'alpha', owner: 'acme', base: 'main' } as ProjectState
  const agentEnv =
    (missing: string[]): DoctorReach['agentEnv'] =>
    async () => ({
      values: {},
      merged: {},
      names: missing.map((name) => ({ name, layer: 'not set' })),
      missing,
      deferred: [],
      file: '/x/alpha.env',
      refusal: null,
    })

  it('env: names each missing value as its own env set command', async () => {
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe: recipeOf(RECIPE),
        agentEnv: agentEnv(['TOKEN_A', 'TOKEN_B']),
        runtimes: (() => []) as never,
      }),
    )
    const row = rows.find((r) => r.name === 'env: alpha')!
    expect(row.status).toBe('fail')
    PLAIN(row.title)
    expect(row.fix).toBe('lingtai env set alpha TOKEN_A\nlingtai env set alpha TOKEN_B')
    expect(firstLine(row)).toBe('2 required names are not set')
  })

  it('a runtime that does not start is titled as not starting, not as signed out', async () => {
    const broken = {
      capabilities: { id: 'claude-code', enforces: ['wall'] },
      checkAuth: async () => ({
        state: 'did-not-start',
        loggedIn: false,
        method: null,
        detail: 'dyld: Library not loaded',
      }),
    } as never
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe: recipeOf(RECIPE),
        agentEnv: agentEnv([]),
        runtimes: (() => [broken]) as never,
      }),
    )
    const row = rows.find((r) => r.name === 'runtime: alpha signed in')!
    expect(row.title).toBe("alpha's runtime agent, claude-code, does not start")
    expect(row.detail).not.toContain('signed in yourself')
  })

  it('a signed-out codex runtime names lingtai token codex; did-not-start codex and signed-out claude-code name nothing', async () => {
    const fixOf = async (agent: string, probe: object) => {
      const rt = {
        capabilities: { id: agent, enforces: ['wall'] },
        checkAuth: async () => ({ loggedIn: false, method: null, detail: 'x', ...probe }),
      } as never
      const rows = await Effect.runPromise(
        declaredEnvironment({}, () => Effect.succeed([state]), {
          recipe: recipeOf(RECIPE.replace('agent: claude-code', `agent: ${agent}`)),
          agentEnv: agentEnv([]),
          runtimes: (() => [rt]) as never,
        }),
      )
      return rows.find((r) => r.name === 'runtime: alpha signed in')!.fix
    }
    expect(await fixOf('codex', { state: 'signed-out' })).toBe('lingtai token codex')
    expect(await fixOf('codex', { state: 'did-not-start' })).toBeUndefined()
    expect(await fixOf('claude-code', { state: 'signed-out' })).toBeUndefined()
  })

  it('env: an unreadable environment is titled and has no fix', async () => {
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe: recipeOf(RECIPE),
        agentEnv: async () => {
          throw new Error('boom')
        },
        runtimes: (() => []) as never,
      }),
    )
    const row = rows.find((r) => r.name === 'env: alpha')!
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
  })

  it('every row a project makes names that project — env, extensions, runtime and steps sign-in', async () => {
    const recipe = recipeOf(RECIPE.replace('steps: {}', 'steps: { review: [{ name: x, prompt: y, agent: codex }] }'))
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe,
        agentEnv: agentEnv(['TOKEN_A']),
        runtimes: (() => [signedOut('claude-code'), signedOut('codex')]) as never,
      }),
    )
    const names = rows.map((r) => r.name)
    for (const expected of [
      'env: alpha',
      'env: alpha extensions',
      'runtime: alpha signed in',
      'steps: alpha codex signed in',
    ]) {
      expect(names, expected).toContain(expected)
    }
    for (const row of rows) expect(row.project, row.name).toBe('alpha')
  })

  it('runtime and steps signed-in rows are titled, and only the signed-out codex one carries a fix', async () => {
    const recipe = recipeOf(RECIPE.replace('steps: {}', 'steps: { review: [{ name: x, prompt: y, agent: codex }] }'))
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe,
        agentEnv: agentEnv([]),
        runtimes: (() => [signedOut('claude-code'), signedOut('codex')]) as never,
      }),
    )
    const signed = rows.filter((r) => r.name.endsWith('signed in') && !r.name.startsWith('discuss'))
    expect(signed.map((r) => r.name)).toEqual(['runtime: alpha signed in', 'steps: alpha codex signed in'])
    for (const row of signed) {
      expect(row.status).toBe('fail')
      PLAIN(row.title)
      expect(row.fix).toBe(row.name.includes('codex') ? 'lingtai token codex' : undefined)
      expect(firstLine(row)).not.toContain('needed by')
    }
    expect(signed[0]!.title).not.toBe(signed[1]!.title)
  })

  it('discuss: a default agent that cannot run warns, a declared one fails (#1476)', async () => {
    const statusOf = async (text: string) => {
      const rows = await Effect.runPromise(
        declaredEnvironment({}, () => Effect.succeed([state]), {
          recipe: recipeOf(text),
          agentEnv: agentEnv([]),
          runtimes: (() => [signedOut('claude-code')]) as never,
        }),
      )
      return rows.find((r) => r.name === 'discuss: alpha signed in')?.status
    }
    expect(await statusOf(RECIPE)).toBe('warn')
    expect(await statusOf(`${RECIPE}\ndiscuss: { agent: claude-code }\n`)).toBe('fail')
  })

  it('discuss: an absent agent with no usable runtime is a warn naming the three commands, never a fail (#1615)', async () => {
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe: recipeOf(RECIPE),
        agentEnv: agentEnv([]),
        runtimes: (() => [signedOut('claude-code'), signedOut('codex'), signedOut('copilot')]) as never,
        discussPorts: (sandboxed: boolean) => ({
          sandboxed,
          probe: () => Effect.die('unused'),
          claudeToken: () => ({ environment: false, file: true, usable: true }),
          copilotToken: () => ({ environment: false, file: true, usable: true, classic: false }),
        }),
      } as never),
    )
    const row = rows.find((r) => r.name === 'discuss: alpha signed in')
    expect(row?.status).toBe('warn')
    expect(row?.detail).toContain('lingtai token claude, codex login, or lingtai token copilot')
    expect(row?.detail).toContain('sandboxed anyway')
    expect(JSON.stringify(rows)).not.toContain('discussions need claude-code signed in')
  })

  it('triage and discuss: signed out, limits and codex-ready rows are titled', async () => {
    const recipe = recipeOf(`${RECIPE}\ntriage: { agent: codex, tools: full }\ndiscuss: { agent: codex }\n`)
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe,
        agentEnv: agentEnv([]),
        runtimes: (() => [signedOut('claude-code'), signedOut('codex')]) as never,
        codexText: () => undefined,
      }),
    )
    expect(rows.find((r) => r.name === 'discuss: alpha codex ready')).toBeUndefined()
    for (const name of ['triage: alpha signed in', 'triage: alpha limits', 'discuss: alpha signed in']) {
      const row = rows.find((r) => r.name === name)!
      expect(row.status).not.toBe('ok')
      PLAIN(row.title)
      expect(row.fix).toBe(name.endsWith('signed in') ? 'lingtai token codex' : undefined)
    }
  })

  it('discuss: signed out on a non-codex agent is titled', async () => {
    const rows = await Effect.runPromise(
      declaredEnvironment({}, () => Effect.succeed([state]), {
        recipe: recipeOf(`${RECIPE}\ndiscuss: { agent: claude-code }\n`),
        agentEnv: agentEnv([]),
        runtimes: (() => [signedOut('claude-code')]) as never,
      }),
    )
    const row = rows.find((r) => r.name === 'discuss: alpha signed in')!
    expect(row.status).toBe('fail')
    PLAIN(row.title)
    expect(row.fix).toBeUndefined()
  })
})

describe('recipe: <project> provenance (#1778)', () => {
  it('is a list of pairs on the row, and the detail still carries every value, its origin and the attempt ceiling', () => {
    const f = {
      ...(filterOk('claude-code') as object),
      provenance: { 'runtime.agent': '← the recipe' },
      limits: { refusalFixes: 1, conflictResolutions: 1, newAttempts: 1, turns: 10, wall: '1h', wallMs: 3_600_000 },
    } as never
    const row = recipeRow(f, 'claude-code')
    expect(row.facts?.[0]).toEqual(['runtime.agent', '← the recipe'])
    expect(row.facts?.at(-1)?.[0]).toBe('an attempt')
    expect(row.detail).toContain('         runtime.agent            ← the recipe\n')
    expect(row.detail).toMatch(/\n {9}an attempt: .+$/)
    expect(row.detail).toBe(row.detail.trimEnd())
  })
})
