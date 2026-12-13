/** An action that ran beside the others and was set aside keeps what it said in the step's outcome (#1752). */
import type { PipelineResult } from '@lingtai/actions'
import { describe, expect, it } from 'vitest'

import { outcomeOf } from '../src/step-outcome.ts'

describe('outcomeOf with an action that was set aside', () => {
  it('records the evidence of a cases agent that ran, instead of an empty not-reached', () => {
    const result: PipelineResult = {
      ok: false,
      failedAt: 'implement',
      heldAt: null,
      neverRanAt: null,
      didNotFinishAt: null,
      askedAt: null,
      results: [{ action: 'implement', verdict: 'failed', evidence: 'crashed', findings: [] }],
      skipped: ['cases'],
      setAside: [{ action: 'cases', verdict: 'failed', evidence: 'twice unparseable', findings: [] }],
    }
    const outcome = outcomeOf(
      'implement',
      0,
      'a'.repeat(40),
      [
        { name: 'implement', kind: 'agent', yields: 'verdict' },
        { name: 'cases', kind: 'acceptance', yields: 'design' },
      ],
      result,
    )
    // In front of the failed work, so the work is what decided the step; and it did run, so it is not `NotReached`.
    expect(outcome.actions.map((a) => a.name)).toEqual(['cases', 'implement'])
    const cases = outcome.actions[0]!
    expect(cases.result._tag).not.toBe('NotReached')
    expect(cases.evidence).toBe('twice unparseable')
  })
})
