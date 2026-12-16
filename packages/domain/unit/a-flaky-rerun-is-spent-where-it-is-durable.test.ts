/**
 * **The once-an-attempt flaky rerun is spent on its `StepRedone`** (#1825, 0108 §25): the redo's own row is on the log
 * before the wait, and the `ProposalRouted` that names the route is the end-of-walk batch's, which a store may refuse
 * while the release that follows is accepted. A continuation that read the count off the route alone offered the rerun
 * a second time.
 */
import { describe, expect, it } from 'vitest'

import { offerFor, reduceAttempt, type Proposal, type RoutingPolicy } from '../src/index.ts'
import { makeStream } from '../test/support.ts'

const policy: RoutingPolicy = { refusalFixes: 2, newAttempts: 1, conflictResolutions: 2 }
const red: Proposal = { _tag: 'AcceptanceRed', output: 'cases/1.md:12  a step  — it failed' }
const redone = (cause: 'acceptance-flaky' | 'crash') =>
  makeStream('attempt-r1')('StepRedone', { runId: 'r1', step: 'build', rerun: 1, said: 'x', waitMs: 0, cause })

const offered = (events: Parameters<typeof reduceAttempt>[0]) => {
  const run = reduceAttempt(events)
  return offerFor(red, policy, {
    rounds: 0,
    newAttempts: 0,
    stepRedos: run.stepRedos ?? 0,
    casesReruns: run.casesReruns ?? 0,
  }).available.map((c) => c.id)
}

describe('a flaky rerun is spent where its StepRedone is, and not only where its route is', () => {
  it('folding the StepRedone alone spends it, so the second red is not offered `rerun-cases`', () => {
    const run = reduceAttempt([redone('acceptance-flaky')])
    expect(run).toMatchObject({ stepRedos: 1, casesReruns: 1 })
    expect(offered([redone('acceptance-flaky')])).not.toContain('rerun-cases')
  })

  it('is the same count where the route was appended too: the two rows are one rerun', () => {
    const e = makeStream('attempt-r1')
    const row = e('StepRedone', {
      runId: 'r1',
      step: 'build',
      rerun: 1,
      said: 'x',
      waitMs: 0,
      cause: 'acceptance-flaky',
    })
    expect(reduceAttempt([row, row]).casesReruns).toBe(1)
  })

  it('a redo of the build that is not a flaky rerun spends nothing of it', () => {
    expect(reduceAttempt([redone('crash')]).casesReruns).toBeUndefined()
    expect(offered([redone('crash')])).toContain('rerun-cases')
  })

  it('an attempt that has not rerun is offered it', () => {
    expect(offered([])).toContain('rerun-cases')
  })
})
