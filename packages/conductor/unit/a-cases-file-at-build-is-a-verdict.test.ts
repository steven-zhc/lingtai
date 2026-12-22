import type { Action, ActionContext } from '@lingtai/actions'
import {
  type VerifyActionDeps,
  type VerifyFlakyAnswer,
  type VerifyFlakyAsk,
  type VerifyRunAnswer,
  type VerifyUseCaseRead,
} from '@lingtai/actions'
import { actionsFromRecipe } from '@lingtai/actions/promise-actions'
import { STEPS, type Step } from '@lingtai/domain'
import { StepMap } from '@lingtai/recipe'
/**
 * **The ticket's cases at `build`** (#1648): `verify:` over a fake port, through the real pipeline, router and
 * fix-round loop. The real port (a started environment, Chromium, `claude`) is the integration half's.
 *
 * - green passes;
 * - red twice is `BuildRed` and a fix round whose brief carries the failing line;
 * - red then green is red unless §17's conditions are met, and then passes with a minor finding for the first red;
 * - a use case that is `broken`, an environment that failed and a port that throws are a person's, with **no
 *   round bought** — and no `BuildRed` — and the base check is never asked.
 */
import { Cause, Effect, Fiber } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { interruptedReasonOf } from '../src/conduct.ts'
import {
  runAttemptEffect,
  attemptPortsFrom,
  type AttemptOptions,
  type StepBodies,
  type StepEnding,
} from '../src/run-attempt.ts'
import { REQUEUE_THIS_ITEM } from '../src/step-outcome.ts'

const context: ActionContext = { runId: 'pass-1', onSha: 'abc1234def', cwd: '/nowhere', env: {} }
const PASSED = { verdict: 'passed' as const, evidence: 'green', findings: [] }

const CASES = [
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

/** A use case with two `look:` steps, one answered YES and one NO, as the results left them. */
const withLooks = (): VerifyUseCaseRead => ({
  ...useCase('passed'),
  steps: [
    {
      line: 5,
      name: 'look: the pill says merged',
      status: 'passed',
      message: null,
      screenshot: '/runs/pass-1/verify/0-1/allure-results/a.png',
      look: { verdict: 'YES', reason: 'it does', model: 'claude-sonnet-5-5' },
    },
    {
      line: 6,
      name: 'look: the pill is muted',
      status: 'passed',
      message: null,
      screenshot: null,
      look: { verdict: 'NO', reason: 'it is red', model: 'claude-sonnet-5-5' },
    },
  ],
})

const read = (...useCases: VerifyUseCaseRead[]): VerifyRunAnswer => ({ _tag: 'Read', useCases })

/** A port that answers each run in turn, and records what it was asked. */
function port(answers: (VerifyRunAnswer | Error)[], cases: string | null = CASES) {
  const asked: number[] = []
  const deps: VerifyActionDeps = {
    readCases: async (path) =>
      cases === null || path.endsWith('cases.steps.json') ? { _tag: 'Absent' } : { _tag: 'Text', text: cases },
    run: async (spec) => {
      asked.push(spec.attempt)
      await Effect.runPromise(
        spec.spent({ useCase: 'A closed PR sits in the last column', line: 3 }, {
          runtime: 'claude-code',
          turns: 1,
          usage: [],
          costUsd: 0.01,
          durationMs: 5,
        } as never),
      )
      const answer = answers[asked.length - 1] ?? answers.at(-1)!
      if (answer instanceof Error) throw answer
      return answer
    },
    brief: false,
    attemptCases: async () => 'tickets/{{issue}}/cases.md',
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

const captured: { type: string; data: unknown }[] = []

describe('the ticket’s cases at build', () => {
  beforeEach(() => {
    captured.length = 0
  })

  it('green passes', async () => {
    const { deps, asked } = port([read(useCase('passed'))])
    const { result } = await run(deps, 2)
    expect(asked).toEqual([1])
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    expect(result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
  })

  it('each look: the run reached is appended as AcceptanceLooked, with the verdict the results hold', async () => {
    const { deps } = port([read(withLooks())])
    const { events } = await run(deps, 2)
    const looked = events.filter((e) => e.type === 'AcceptanceLooked').map((e) => e.data)
    expect(looked).toMatchObject([
      {
        cases: 'tickets/1648/cases.md',
        useCase: 'A closed PR sits in the last column',
        line: 5,
        step: 'look: the pill says merged',
        verdict: 'YES',
        reason: 'it does',
        screenshot: '/runs/pass-1/verify/0-1/allure-results/a.png',
        model: 'claude-sonnet-5-5',
        mode: 'observe',
        action: 'acceptance',
        round: 0,
        attempt: 1,
      },
      { line: 6, verdict: 'NO', reason: 'it is red', screenshot: null, round: 0, attempt: 1 },
    ])
  })

  it('a refused append of an observation leaves the verdict and is said in the evidence', async () => {
    const { deps } = port([read(withLooks())])
    const { result } = await run(deps, 2, {
      emit: (e: { type: string }) => {
        if (e.type === 'AcceptanceLooked') throw new Error('log said no')
      },
    })
    const build = result.steps.find((s) => s.step === 'build')
    expect(build?.ending.ending).toBe('passed')
    expect(JSON.stringify(result)).toContain('AcceptanceLooked not recorded: log said no')
  })

  it.each([
    ['a lock', { _tag: 'Locked', said: 'the run was stopped unfinished: the project is paused' }],
    ['a model that did not answer', { _tag: 'EnvironmentFailed', said: 'the model did not answer: crash' }],
    ['an interruption', { _tag: 'Interrupted' }],
  ])('the looks of a use case that finished before %s are still appended', async (_name, stop) => {
    const { deps } = port([{ ...stop, completed: [withLooks()] } as VerifyRunAnswer])
    const events: { type: string; data: unknown }[] = []
    await run(deps, 2, {
      emit: (e: { type: string; data: unknown }) => {
        events.push(e)
      },
    }).catch(() => {})
    expect(events.filter((e) => e.type === 'AcceptanceLooked').map((e) => (e.data as { line: number }).line)).toEqual([
      5, 6,
    ])
  })

  it('a refused append of an observation is not lost when the run is interrupted', async () => {
    const { deps } = port([{ _tag: 'Interrupted', completed: [withLooks()] } as VerifyRunAnswer])
    const { result } = await run(deps, 2, {
      emit: (e: { type: string }) => {
        if (e.type === 'AcceptanceLooked') throw new Error('log said no')
      },
    })
    const build = result.steps.find((s) => s.step === 'build')
    expect(build?.ending.ending).toBe('did-not-finish')
    expect(JSON.stringify(result)).toContain('AcceptanceLooked not recorded: log said no')
  })

  it('a refused append of an observation is not lost when the caller aborts while it is pending', async () => {
    const { deps } = port([{ _tag: 'Interrupted', completed: [withLooks()] } as VerifyRunAnswer])
    let reject: (e: Error) => void = () => {}
    let reached: () => void = () => {}
    const atEmit = new Promise<void>((r) => (reached = r))
    const pending = new Promise<void>((_, rej) => (reject = rej))
    const fiber = Effect.runFork(
      runAttemptEffect(
        attemptPortsFrom({
          recipe: { steps: StepMap.parse({}) },
          context,
          emit: (e: { type: string }) => {
            if (e.type !== 'AcceptanceLooked') return
            reached()
            return pending
          },
          bodies,
          actionsAt: actionsAt(deps),
          ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
          judge: async () => ({ noJudge: true as const }),
        }),
      ),
    )
    await atEmit
    const stopped = Effect.runPromise(Fiber.interrupt(fiber))
    reject(new Error('log said no'))
    await stopped
    const exit = await Effect.runPromise(Fiber.await(fiber))
    expect(exit._tag).toBe('Failure')
    if (exit._tag === 'Failure') {
      expect(Cause.hasInterruptsOnly(exit.cause)).toBe(false)
      expect(JSON.stringify(Cause.pretty(exit.cause))).toContain('AcceptanceLooked not recorded: log said no')
    }
    // The conductor's release is the only record that outlives the run: it names the refusal, not just the abort.
    expect(interruptedReasonOf(exit)).toContain('the run was interrupted; AcceptanceLooked not recorded: log said no')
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
    expect(first.evidence).toContain('tickets/1648/cases.md:6')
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

  it('a receipt is appended the moment it is made, while a later call has not returned', async () => {
    // The port makes one paid call and then never answers: where a `SIGKILL` of the daemon leaves the run, with no
    // finalizer and no ending. What was spent has to be in the log already.
    const { deps } = port([read(useCase('passed'))])
    const hung: VerifyActionDeps = {
      ...deps,
      run: async (spec) => {
        await Effect.runPromise(
          spec.spent({ useCase: 'First', line: 3 }, {
            runtime: 'claude-code',
            turns: 0,
            usage: [],
            costUsd: 0.02,
            durationMs: 5,
          } as never),
        )
        return await new Promise<VerifyRunAnswer>(() => {})
      },
    }
    void run(hung, 0, {
      emit: (e: { type: string; data: unknown }) => {
        captured.push(e)
      },
    })
    for (let i = 0; i < 100 && !captured.some((e) => e.type === 'RunSpent'); i++)
      await new Promise((r) => setTimeout(r, 10))
    const spent = captured.filter((e) => e.type === 'RunSpent')
    expect(spent).toHaveLength(1)
    expect(spent[0]!.data).toMatchObject({
      for: { _tag: 'Acceptance', step: 'build', name: 'acceptance', round: 0, useCase: 'First', line: 3 },
      costUsd: 0.02,
    })
    expect(buildEnded(captured)).toHaveLength(0)
  })

  it('red then green is still red when nothing says it is not this diff’s (0108 §17)', async () => {
    const { deps, asked } = port([read(useCase('failed', 'flaked')), read(useCase('passed'))])
    const baseIsRed = vi.fn(async () => ({ notRed: 'green' as const }))
    const { events } = await run(deps, 0, { baseIsRed })
    expect(asked).toEqual([1, 2])
    const evidence = buildEnded(events)[0]!.outcome.actions[0]!.evidence
    expect(evidence).toContain('red then green; not let through')
    expect(evidence).toContain('tickets/1648/cases.md:6')
  })

  it('red then green passes with the first red filed, once §17’s conditions are met', async () => {
    const { deps, apart } = (() => {
      const made = port([read(useCase('failed', 'flaked')), read(useCase('passed'))])
      const flaky = vi.fn(async (ask: VerifyFlakyAsk): Promise<VerifyFlakyAnswer> => ({
        passed: true,
        findings: ask.red.map((u) => ({
          file: ask.casesPath,
          line: u.line,
          claim: `flaky: ${ask.casesPath} > ${u.name} failed then passed on a rerun of \`verify: ${ask.environment}\``,
          failureScenario: 'red then green',
          severity: 'minor' as const,
        })),
      }))
      return { deps: { ...made.deps, flaky }, apart: { asked: made.asked, flaky } }
    })()
    const { result } = await run(deps, 2)
    expect(apart.asked).toEqual([1, 2])
    expect(apart.flaky).toHaveBeenCalledOnce()
    expect(apart.flaky.mock.calls[0]![0]).toMatchObject({ casesPath: 'tickets/1648/cases.md', environment: 'web' })
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    expect(result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
  })

  it('a refused append of the acceptance spend is the pass’s, never a failed verdict', async () => {
    const { deps } = port([read(useCase('passed'))])
    let refused = 0
    const { result, events } = await run(deps, 2, {
      emit: (e: { type: string; data: unknown }) => {
        captured.push(e)
        if (e.type === 'RunSpent' && refused++ === 0) throw new Error('append refused')
      },
    })
    // The refusal ends the pass at `build` as the pass's own fault, naming it — and not as a refusal of the diff:
    // the build step never ended, so no `BuildRed` was recorded and no fix round bought on a spend that was understated.
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed', step: 'build' } })
    expect(JSON.stringify(result.end)).toContain('append refused')
    expect(buildEnded(captured)).toHaveLength(0)
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    void events
  })

  it('a receipt whose append was refused is asked again as the same event, so the log can tell it from a new one', async () => {
    // The refusal may be a lost acknowledgement: the append committed. What is retried must be the very event
    // first appended, which is what lets `conduct.ts`'s `emit` look for it past the head it was first appended at
    // instead of writing a second `RunSpent` for the one call.
    const { deps } = port([read(useCase('passed'))])
    const seen: unknown[] = []
    await run(deps, 0, {
      emit: (e: { type: string; data: unknown }) => {
        if (e.type !== 'RunSpent') return
        seen.push(e)
        if (seen.length === 1) throw new Error('acknowledgement lost')
      },
    })
    expect(seen.length).toBeGreaterThan(1)
    expect(seen[1]).toBe(seen[0])
  })

  it('a lock met mid-run is the project’s: never-ran and marked, so no account is stood down for it', async () => {
    const { deps } = port([{ _tag: 'Locked', said: 'the run was stopped unfinished: the project is paused' }])
    const { result, events } = await run(deps, 2)
    const build = result.steps.find((s) => s.step === 'build')!
    expect(build.ending).toMatchObject({ ending: 'never-ran', projectLocked: true })
    expect(result.end).toEqual({ _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope: REQUEUE_THIS_ITEM } })
    // Nothing was judged, so no round was bought and no person was asked.
    expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    expect(buildEnded(events)[0]!.outcome.actions[0]!.result).toMatchObject({
      _tag: 'NeverStarted',
      scope: REQUEUE_THIS_ITEM,
    })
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

  it('absent cases are red, unless the ticket is known to be a brief', async () => {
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

  describe('a brief ticket red after its rounds lands (#1658)', () => {
    type Assessed = {
      outcome: { actions: { result: { _tag: string; assessment?: { acceptance?: { why: string } } } }[] }
    }
    const acceptanceOf = (events: { type: string; data: unknown }[]) =>
      (buildEnded(events).at(-1) as unknown as Assessed).outcome.actions[0]!.result.assessment?.acceptance

    it('spec: red with no round left reaches a person', async () => {
      for (const brief of [false, null]) {
        const { deps } = port([read(useCase('failed', 'the title says Open'))])
        const { result } = await run({ ...deps, brief }, 0, { baseIsRed: async () => ({ notRed: 'green' as const }) })
        expect(result.end._tag).toBe('WaitOnPerson')
      }
    })

    it('brief: red twice with no round left passes, with the flag on the log', async () => {
      const { deps } = port([read(useCase('failed', 'the title says Open'))])
      const { result, events } = await run({ ...deps, brief: true }, 0)
      expect(result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
      const ended = buildEnded(events).at(-1)!.outcome.actions[0]!
      expect(ended.evidence.startsWith('acceptance not passed')).toBe(true)
      expect(ended.evidence).toContain('the title says Open')
      expect(acceptanceOf(events)).toMatchObject({
        why: 'red',
        casesPath: 'tickets/1648/cases.md',
        reason: null,
        useCases: [
          {
            name: 'A closed PR sits in the last column',
            line: 3,
            status: 'failed',
            screenshot: '/runs/pass-1/verify/0-1/allure-results/shot.png',
          },
        ],
      })
    })

    it('brief: a red while rounds are left is still a refusal, and lands once they are spent', async () => {
      const { deps } = port([read(useCase('failed', 'the title says Open'))])
      const { result, events } = await run({ ...deps, brief: true }, 1, {
        baseIsRed: async () => ({ notRed: 'green' as const }),
      })
      // The first red bought a round; the second, with none left, landed.
      expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(2)
      expect(buildEnded(events)[0]!.outcome.actions[0]!.result._tag).toBe('Completed')
      expect(acceptanceOf(events)?.why).toBe('red')
      expect(result.steps.at(-1)?.ending.ending).not.toBe('failed')
    })

    it('brief: an environment failure is still a person’s with no round left', async () => {
      const { deps } = port([{ _tag: 'EnvironmentFailed', said: 'start exited 1' } as VerifyRunAnswer])
      const { result } = await run({ ...deps, brief: true }, 0)
      expect(result.end).toMatchObject({
        _tag: 'WaitOnPerson',
        reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'EnvironmentFailed', from: 'build' } },
      })
    })

    it('brief: no cases passes and says so as a field', async () => {
      const { deps } = port([read()], null)
      const { result, events } = await run({ ...deps, brief: true }, 0)
      expect(result.steps.find((s) => s.step === 'build')?.ending.ending).toBe('passed')
      expect(buildEnded(events)[0]!.outcome.actions[0]!.evidence).toContain('no acceptance cases:')
      expect(acceptanceOf(events)).toMatchObject({ why: 'no-cases', reason: null, useCases: [] })
    })

    it('green cases carries no flag', async () => {
      const { deps } = port([read(useCase('passed'))])
      const { events } = await run({ ...deps, brief: true }, 0)
      expect(acceptanceOf(events)).toBeUndefined()
    })
  })
})
