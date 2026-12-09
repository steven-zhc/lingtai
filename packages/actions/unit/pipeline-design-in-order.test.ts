/**
 * The actions at `design` run one at a time, in the order the recipe declares them: the design agent, then the
 * acceptance agent that writes the cases. They once ran together (#1702), and two actions appending to one attempt's
 * stream at once lost the race every time — "is no longer at version 18; could not append version 19" — so #1719 and
 * #1722 never got past `design` in sixteen and thirteen attempts.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  runActionPipelineEffect,
  type ActionContext,
  type ActionPort,
  type ActionResult,
  type PipelineResult,
} from '../src/action.ts'

const context: ActionContext = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} }

const PASSED: ActionResult = { verdict: 'passed', evidence: 'ok', findings: [] }
const FAILED: ActionResult = { verdict: 'failed', evidence: 'refused', findings: [] }

const port = (
  name: string,
  kind: ActionPort['kind'],
  run: (ctx: ActionContext) => Effect.Effect<ActionResult>,
): ActionPort => ({ name, kind, yields: 'verdict', run })

const run = (actions: readonly ActionPort[]) =>
  runActionPipelineEffect({ step: 'design', actions, context, emit: () => {} })

const go = (eff: Effect.Effect<PipelineResult, unknown>) => Effect.runPromise(eff)

describe('the design step runs its actions in declaration order', () => {
  it('starts the acceptance agent only once the design agent has ended', async () => {
    const trace: string[] = []
    const result = await go(
      run([
        port('shape it', 'agent', () =>
          Effect.gen(function* () {
            trace.push('shape it started')
            yield* Effect.yieldNow
            trace.push('shape it ended')
            return { ...PASSED, document: 'NOTE' }
          }),
        ),
        port('cases', 'acceptance', () =>
          Effect.sync(() => {
            trace.push('cases started')
            return PASSED
          }),
        ),
      ]),
    )
    expect(result.ok).toBe(true)
    expect(trace).toEqual(['shape it started', 'shape it ended', 'cases started'])
    expect(result.results.map((r) => r.action)).toEqual(['shape it', 'cases'])
  })

  it('never starts the acceptance agent when the design agent did not pass', async () => {
    let casesRan = false
    const result = await go(
      run([
        port('shape it', 'agent', () => Effect.succeed(FAILED)),
        port('cases', 'acceptance', () =>
          Effect.sync(() => {
            casesRan = true
            return PASSED
          }),
        ),
      ]),
    )
    expect(result.ok).toBe(false)
    expect(casesRan).toBe(false)
  })
})
