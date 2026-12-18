/**
 * **What a project's own commands are handed, against a parent that holds Lingtai's secrets** (0127 §15, #1843).
 *
 * A `run:` at every step and the base check run on the host (a verify environment's `setup`, `start` and `reset` do too,
 * and `apps/cli/unit/verify-environment-env.test.ts` holds those: the conductor does not depend on `@lingtai/verify`).
 * Each gets the six carried names and what it declared — and never a `LINGTAI_*` name, a runtime credential or a
 * project variable it did not ask for, whatever the conductor's own process holds.
 *
 * Nothing spawns: the environment is computed by pure functions and handed to a runner that records its options
 * (`ProcessActionSpec.command`, `BaseCheckDeps.run`).
 */
import { actionPortsFromRecipe, type CommandOutcome, type RunCommandOptions } from '@lingtai/actions'
import { extensionEnv, productionPatterns, runnableEnv, type AgentEnv } from '@lingtai/agent-env'
import { type Step } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { runPlugin } from '@lingtai/recipe'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { baseCheckQuestion, createBaseCheck } from '../src/base-check.ts'
import { Repo } from '../src/ports.ts'

const SHA = 'd'.repeat(40)

/** The six names a process needs to be a process, as the parent process holds them. */
const CARRIED = { PATH: '/usr/bin:/bin', HOME: '/home/h', TMPDIR: '/tmp', LANG: 'C.UTF-8', USER: 'u', LOGNAME: 'u' }

/** What the conductor's own process holds besides the carried names: all of it must stay out of a child. */
const LEAKY = {
  LINGTAI_DATABASE_URL: 'postgres://lingtai@db/log',
  LINGTAI_CLAUDE_OAUTH_TOKEN: 'sk-ant-oauth-parent',
  UNDECLARED_PROJECT_VAR: 'from-the-parent-process',
}

/** The project's file: a declared name and one nothing declares. */
const merged = { DECLARED_VAR: 'declared-value', UNDECLARED_PROJECT_VAR: 'in-the-project-file-only' }
const declared = ['DECLARED_VAR']

const expected = { ...CARRIED, DECLARED_VAR: 'declared-value' }

beforeEach(() => {
  for (const [name, value] of Object.entries({ ...CARRIED, ...LEAKY })) vi.stubEnv(name, value)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

const ran: CommandOutcome = { ok: true, evidence: '', timedOut: false, durationMs: 1, exitCode: 0 }

/** Exactly the six carried names plus what was declared: no more, no fewer, and no Lingtai name. */
const holdsOnlyCarriedAndDeclared = (env: Record<string, string> | undefined) => {
  expect(env).toEqual(expected)
  expect(Object.keys(env ?? {}).filter((name) => name.startsWith('LINGTAI_'))).toEqual([])
  expect(JSON.stringify(env)).not.toContain('sk-ant-oauth-parent')
}

describe('a run: at every step', () => {
  const STEPS = Object.keys(runPlugin.at) as Step[]
  // `conduct.ts`'s `envForExtension`, which is these two calls and nothing else.
  const envFor = (names: readonly string[]) => runnableEnv(extensionEnv(merged, names, productionPatterns([])).values)

  it.each(STEPS)('is handed the carried names and what it declared, at %s', async (step) => {
    const spawns: RunCommandOptions[] = []
    const [port] = actionPortsFromRecipe(step, [{ name: 'check', run: 'pnpm test', timeout: '15m', env: declared }], {
      env: envFor,
      command: (options) => Effect.sync(() => void spawns.push(options)).pipe(Effect.as(ran)),
      keptRun: {
        clean: () => Effect.succeed({ ok: true as const }),
        keep: () => Effect.succeed({ nothing: true as const }),
      },
    })
    await Effect.runPromise(port!.run({ runId: 'pass-1', onSha: SHA, cwd: '/wt', env: { ...LEAKY } }))
    expect(spawns).toHaveLength(1)
    expect(spawns[0]).not.toHaveProperty('wrapped')
    holdsOnlyCarriedAndDeclared(spawns[0]!.env)
  })
})

describe('the base check', () => {
  const recipe = {
    steps: {
      admit: [],
      build: [{ name: 'test', run: 'pnpm test', env: declared, timeout: '1m' }],
      prepared: [{ name: 'install', run: 'pnpm install', env: declared, timeout: '2m' }],
    },
    env: { refuseHosts: [], plantAt: '.env.local' },
    repo: { submodules: false },
    runtime: { agent: 'claude-code' },
  } as never
  const env = { merged, values: merged } as unknown as AgentEnv
  const fakeRepo = { git: () => Effect.succeed('') } as never

  it('is handed the carried names and what it declared, for the install and for the command', async () => {
    const built = await baseCheckQuestion({
      project: 'proj',
      base: 'main',
      baseSha: SHA,
      recipe,
      action: 'test',
      env,
      home: '/home/h',
      checkId: 'look-1',
      signal: new AbortController().signal,
      token: undefined,
      gitEnv: undefined,
    }).pipe(Effect.provideService(Repo, fakeRepo), Effect.runPromise)
    if ('notBuilt' in built) throw new Error(built.notBuilt)
    const spawns: RunCommandOptions[] = []
    const check = createBaseCheck({
      store: createMemoryEventStore(),
      run: (options) => Effect.sync(() => void spawns.push(options)).pipe(Effect.as(ran)),
      worktreePath: (project, sha7, id) => `/wt/${project}-${sha7}-${id}`,
      note: () => {},
    })
    // `tree.cut` and `plant` touch git and the filesystem; the environment is what is under test, not the cut.
    const question = { ...built.question, tree: { cut: async () => {}, remove: async () => {}, plant: async () => {} } }
    await Effect.runPromise(check.ask(question))
    expect(spawns.map((s) => s.run)).toEqual(['pnpm install', 'pnpm test'])
    for (const spawn of spawns) {
      expect(spawn).not.toHaveProperty('wrapped')
      holdsOnlyCarriedAndDeclared(spawn.env)
    }
  })
})
