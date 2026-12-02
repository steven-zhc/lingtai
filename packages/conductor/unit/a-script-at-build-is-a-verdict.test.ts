import type { Action, ActionContext } from '@lingtai/actions'
import { type VerifyActionDeps, type VerifyRunAnswer, type VerifyUseCaseRead } from '@lingtai/actions'
import { actionsFromRecipe } from '@lingtai/actions/promise-actions'
import { STEPS, type Step } from '@lingtai/domain'
import { StepMap } from '@lingtai/recipe'
/**
 * **The ticket's script at `build`** (#1648): `verify:` over a fake port, through the real pipeline, router and
 * fix-round loop. The real port (a started environment, Chromium, `claude`) is the integration half's.
 *
 * - green passes;
 * - red twice is `BuildRed` and a fix round whose brief carries the failing line;
 * - red then green passes, and files a minor finding for the first run's red;
 * - a use case that is `broken`, an environment that failed and a port that throws are a person's, with **no
 *   round bought** — and no `BuildRed` — and the base check is never asked.
 */
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'

import {
  runAttemptEffect,
  attemptPortsFrom,
  type AttemptOptions,
  type StepBodies,
  type StepEnding,
} from '../src/run-attempt.ts'

const context: ActionContext = { runId: 'pass-1', onSha: 'abc1234def', cwd: '/nowhere', env: {} }
const PASSED = { verdict: 'passed' as const, evidence: 'green', findings: [] }

const SCRIPT = [
  '# The page',
  '',
  '## UC1: A closed PR sits in the last column',
  '- given: project {"project": "demo"}',
  '- do: open /p/demo/pr',
  '- check: the title = "Merged"',
  '',
].join('\n')

const bodies = Object.fromEntries(
  STEPS.map((step) => [step, (): Effect.Effect<StepEnding> => Effect.succeed<StepEnding>({ ending: 'passed' })]),
) as unknown as StepBodies

const useCase = (status: VerifyUseCaseRead['status'], message: string | null = null): VerifyUseCaseRead => ({
  name: 'A closed PR sits in the last column',
  line: 3,
  status,
  message,
  steps: [
    { line: 4, name: 'given: a project {}', status: 'passed', message: null, screenshot: null },
    {
      line: 6,
      name: 'check: the title = "Merged"',
      status: status === 'passed' ? 'passed' : status,
      message,
      screenshot: status === 'passed' ? null : '/runs/pass-1/verify/0-1/allure-results/shot.png',
    },
  ],
})

const read = (...useCases: VerifyUseCaseRead[]): VerifyRunAnswer => ({ _tag: 'Read', useCases })

/** A port that answers each run in turn, and records what it was asked. */
function port(answers: (VerifyRunAnswer | Error)[], script: string | null = SCRIPT) {
  const asked: number[] = []
  const deps: VerifyActionDeps = {
    readScript: async () => (script === null ? { _tag: 'Absent' } : { _tag: 'Text', text: script }),
    run: async (spec) => {
      asked.push(spec.attempt)
      spec.spent({ useCase: 'A closed PR sits in the last column', line: 3 }, {
        runtime: 'claude-code',
        turns: 1,
        usage: [],
        costUsd: 0.01,
        durationMs: 5,
      } as never)
      const answer = answers[asked.length - 1] ?? answers.at(-1)!
      if (answer instanceof Error) throw answer
      return answer
    },
    brief: false,
    scripts: 'e2e/tickets/{{issue}}.md',
    issue: '1648',
  }
  return { deps, asked }
}

const actionsAt =
  (verify: VerifyActionDeps): AttemptOptions['actionsAt'] =>
  (step: Step): Action[] => {
    if (step === 'admit')
      return [{ name: 'cut', kind: 'worktree', yields: 'worktree', run: async (c) => ({ ...PASSED, head: c.onSha }) }]
    if (step === 'implement')
      return [{ name: 'write', kind: 'agent', yields: 'commit', run: async () => ({ ...PASSED, head: 'c0ffee0' }) }]
    if (step === 'build') {
      return actionsFromRecipe('build', [{ name: 'acceptance', verify: 'web' }], { verify })
    }
    return []
  }

const run = (verify: VerifyActionDeps, rounds: number, over: Partial<AttemptOptions> = {}) => {
  const events: { type: string; data: unknown }[] = []
  return Effect.runPromise(
    runAttemptEffect(
      attemptPortsFrom({
        recipe: { steps: StepMap.parse({}) },
        context,
        emit: (e: { type: string; data: unknown }) => {
          events.push(e)
        },
        bodies,
        actionsAt: actionsAt(verify),
        ceilings: { refusalFixes: rounds, conflictResolutions: rounds, newAttempts: 0, newAttemptsSpent: 0 },
        judge: async () => ({ noJudge: true as const }),
        ...over,
      }),
    ),
  ).then((result) => ({ result, events }))
}

type Ended = { outcome: { step: string; actions: { evidence: string; result: { _tag: string } }[] } }
const buildEnded = (events: { type: string; data: unknown }[]): Ended[] =>
  events.filter((e) => e.type === 'StepEnded' && (e.data as Ended).outcome.step === 'build').map((e) => e.data as Ended)

describe('the ticket’s script at build', () => {
  it('green passes', async () => {
    const { deps, asked } = port([read(useCase('passed'))])
    const { result } = await run(deps, 2)
    expect(asked).toEqual([1])
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    expect(result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
  })

  it('red twice is BuildRed and a fix round whose brief carries the failing line', async () => {
    const { deps, asked } = port([read(useCase('failed', 'the title says Open'))])
    const baseIsRed = vi.fn(async () => ({ notRed: 'green' as const }))
    const { result, events } = await run(deps, 1, { baseIsRed })
    // Run once, then once more in a fresh environment, before it refuses; again in the fix round.
    expect(asked.slice(0, 2)).toEqual([1, 2])
    expect(result.steps.filter((s) => s.step === 'implement').length).toBeGreaterThan(1)
    const first = buildEnded(events)[0]!.outcome.actions[0]!
    expect(first.result._tag).toBe('Completed')
    expect(first.evidence).toContain('e2e/tickets/1648.md:6')
    expect(first.evidence).toContain('check: the title = "Merged"')
    expect(first.evidence).toContain('the title says Open')
    expect(first.evidence).toContain('screenshot: /runs/pass-1/verify/0-1/allure-results/shot.png')
    expect(first.evidence).toContain('Disputed')
    // Each model call of each run is billed on its own, to the use case and line.
    const billed = events.filter((e) => e.type === 'RunSpent').map((e) => (e.data as { for: unknown }).for)
    expect(billed[0]).toEqual({
      _tag: 'Acceptance',
      step: 'build',
      name: 'acceptance',
      round: 0,
      useCase: 'A closed PR sits in the last column',
      line: 3,
    })
  })

  it('red then green passes, and the first run’s red is filed as a minor finding', async () => {
    const { deps, asked } = port([read(useCase('failed', 'flaked')), read(useCase('passed'))])
    const { result } = await run(deps, 2)
    expect(asked).toEqual([1, 2])
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    expect(result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
  })

  it.each([
    ['a broken use case', [read(useCase('broken', 'the model did not answer'))]],
    ['an environment that did not start', [{ _tag: 'EnvironmentFailed', said: 'start exited 1' } as VerifyRunAnswer]],
    ['a port that dies', [new Error('chromium is not installed')]],
  ])('%s is a person’s, buys no round and never asks the base', async (_name, answers) => {
    const { deps, asked } = port(answers)
    const baseIsRed = vi.fn(async () => ({
      red: { command: 'x', base: 'main', baseSha: 'a'.repeat(40), evidence: '', boundary: 'unsandboxed' as const },
    }))
    const { result, events } = await run(deps, 2, { baseIsRed })
    // Nothing reruns an environment failure.
    expect(asked).toEqual([1])
    expect(baseIsRed).not.toHaveBeenCalled()
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'EnvironmentFailed', from: 'build' } },
    })
    expect(buildEnded(events)[0]!.outcome.actions[0]!.result._tag).toBe('EnvironmentFailed')
    expect(buildEnded(events)).toHaveLength(1)
  })

  it('an absent script is red, unless the ticket is known to be a brief', async () => {
    const red = await run(port([read()], null).deps, 0)
    expect(red.result.end._tag).toBe('WaitOnPerson')
    const brief = port([read()], null)
    const passed = await run({ ...brief.deps, brief: true }, 0)
    expect(passed.result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
    const unknown = port([read()], null)
    const stillRed = await run({ ...unknown.deps, brief: null }, 0)
    expect(stillRed.result.steps.find((s) => s.step === 'build')?.ending.ending).not.toBe('passed')
    expect(unknown.asked).toEqual([])
  })
})
