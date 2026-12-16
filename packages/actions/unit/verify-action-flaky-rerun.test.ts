/**
 * **The run a judge asked for as a flake is one run** (#1825, 0108 §25): the acceptance had already run twice, so the
 * third is the whole of what was asked for. A red is not run again by the action and goes back to the judge; a green is
 * a pass and nothing else is run.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import {
  makeVerifyAction,
  type VerifyPortDeps,
  type VerifyRunAnswer,
  type VerifyRunSpec,
  type VerifyUseCaseRead,
} from '../src/verify-action.ts'

const CASES = '# t\n\n## a\n- open the board\n'
const useCase = (status: 'passed' | 'failed'): VerifyUseCaseRead => ({
  name: 'a',
  line: 3,
  status,
  message: null,
  steps: [
    { line: 4, name: 'open the board', status, message: status === 'failed' ? 'it was shut' : null, screenshot: null },
  ],
})

function build(answers: VerifyRunAnswer[]) {
  const ran: VerifyRunSpec[] = []
  const deps: VerifyPortDeps = {
    readCases: (path) =>
      Effect.succeed(path.endsWith('cases.steps.json') ? { _tag: 'Absent' } : { _tag: 'Text', text: CASES }),
    run: (spec) => {
      ran.push(spec)
      return Effect.succeed(answers[ran.length - 1] ?? answers.at(-1)!)
    },
    brief: false,
    attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    issue: '1825',
    flaky: () => Effect.succeed({ passed: true, findings: [] }),
  }
  return { action: makeVerifyAction({ name: 'verify', environment: 'web' }, deps), ran }
}

const context = (extra: Partial<ActionContext> = {}) =>
  ({ runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2, ...extra }) as unknown as ActionContext
const red: VerifyRunAnswer = { _tag: 'Read', useCases: [useCase('failed')] }
const green: VerifyRunAnswer = { _tag: 'Read', useCases: [useCase('passed')] }

describe('the run a judge asked for as a flake (#1825)', () => {
  it('a red run asked for is the verdict: one run, no second, and the evidence claims nothing of the runs before it', async () => {
    const { action, ran } = build([red, red])
    const result = await Effect.runPromise(action.run(context({ acceptanceOnce: true })))
    expect(ran).toHaveLength(1)
    expect(result.verdict).toBe('failed')
    expect(result.evidence).toContain('asked for the cases to run once more')
    expect(result.evidence).not.toMatch(/both runs|third|second/)
    expect(result.evidence).toContain('cases/1825'.slice(0, 0) + 'it was shut')
  })

  it('a green third run passes, and nothing else runs', async () => {
    const { action, ran } = build([green])
    const result = await Effect.runPromise(action.run(context({ acceptanceOnce: true })))
    expect(ran).toHaveLength(1)
    expect(result.verdict).toBe('passed')
  })

  it('without the flag a red is still run a second time, as 0108 §17 has it', async () => {
    const { action, ran } = build([red, red])
    await Effect.runPromise(action.run(context()))
    expect(ran).toHaveLength(2)
  })
})
