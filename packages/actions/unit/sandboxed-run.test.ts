/**
 * Every step `runPlugin` serves: a `run:` is never wrapped (0127 §15, #1843), whatever the pass decided for its
 * agents. The runner is a fake that records: no process starts, and the real `Sandbox` is never loaded.
 */
import type { Step } from '@lingtai/domain'
import { runPlugin } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import type { CommandOutcome, RunCommandOptions } from '../src/command.ts'
import { actionPortsFromRecipe, type ActionPortDeps } from '../src/from-recipe.ts'

const STEPS = Object.keys(runPlugin.at) as Step[]
const context: ActionContext = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: { SECRET: 'agent' } }
const action = { name: 'check', run: 'pnpm test', timeout: '15m', env: [] as string[] }

function fakes() {
  const spawns: RunCommandOptions[] = []
  const recorded: { step: Step; action: string }[] = []
  const command = (options: RunCommandOptions): Effect.Effect<CommandOutcome> => {
    spawns.push(options)
    return Effect.succeed({ ok: true, evidence: 'ok', timedOut: false, durationMs: 1, exitCode: 0 })
  }
  const commits: string[] = []
  const deps: ActionPortDeps = {
    env: () => ({ PATH: '/bin' }),
    command,
    recordUnwrapped: (keys) => Effect.sync(() => void recorded.push({ step: keys.step, action: keys.action })),
    keptRun: {
      clean: () => Effect.succeed({ ok: true as const }),
      keep: (name) => {
        commits.push(name)
        return Effect.succeed({ nothing: true as const })
      },
    },
  }
  return { spawns, deps, commits, recorded }
}

describe('a run:, at every step it is served', () => {
  it.each(STEPS)('spawns %s with its own environment and never a wrapped argv', async (step) => {
    const f = fakes()
    const [port] = actionPortsFromRecipe(step, [action], f.deps)
    const result = await Effect.runPromise(port!.run(context))
    expect(result.verdict).toBe('passed')
    expect(f.spawns).toHaveLength(1)
    expect(f.spawns[0]).toMatchObject({ run: 'pnpm test', cwd: '/tmp/wt', env: { PATH: '/bin' } })
    expect(f.spawns[0]).not.toHaveProperty('wrapped')
    // Not the agent's environment either.
    expect(JSON.stringify(f.spawns[0])).not.toContain('SECRET')
  })

  it.each(STEPS)('records its boundary once, at %s, under the step and the action', async (step) => {
    const f = fakes()
    const [port] = actionPortsFromRecipe(step, [action], f.deps)
    await Effect.runPromise(port!.run(context))
    expect(f.recorded).toEqual([{ step, action: 'check' }])
  })

  it('records nothing when no recorder was handed, and still spawns', async () => {
    const f = fakes()
    const { recordUnwrapped: _recorder, ...deps } = f.deps
    const [port] = actionPortsFromRecipe('build', [action], deps)
    await Effect.runPromise(port!.run(context))
    expect(f.spawns).toHaveLength(1)
    expect(f.recorded).toEqual([])
  })

  it('keeps the kept run at implement: the command runs unwrapped, then the keep', async () => {
    const f = fakes()
    const [port] = actionPortsFromRecipe('implement', [action], f.deps)
    const result = await Effect.runPromise(port!.run(context))
    expect(result.verdict).toBe('passed')
    expect(f.spawns).toHaveLength(1)
    expect(f.spawns[0]).not.toHaveProperty('wrapped')
    expect(f.commits).toEqual(['check'])
  })
})
