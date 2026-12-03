import { describe, expect, it } from 'vitest'

import { fixRoundsLeft, offerFor, type Proposal } from '../src/index.ts'

const proposal = { _tag: 'BuildRed', from: 'build', output: 'red', baseState: 'unchecked' } as unknown as Proposal
const policy = (refusalFixes: number) => ({ refusalFixes, newAttempts: 0, conflictResolutions: 0 })
const spent = (rounds: number) => ({
  rounds,
  newAttempts: 0,
  baseMerges: 0,
  conflictRounds: 0,
  stepRedos: 0,
  landingRetries: 0,
})

describe('fixRoundsLeft (#1658)', () => {
  it.each([
    [2, 0, 2],
    [2, 1, 1],
    [2, 2, 0],
    [2, 3, 0],
    [0, 0, 0],
  ])('refusalFixes %i with %i spent leaves %i', (limit, used, left) => {
    expect(fixRoundsLeft(policy(limit), spent(used))).toBe(left)
  })

  it('agrees with offerFor: a round is on offer exactly when one is left', () => {
    for (const limit of [0, 1, 3]) {
      for (const used of [0, 1, 2, 3, 4]) {
        const offer = offerFor(proposal, policy(limit), spent(used))
        const offered = offer.available.some((c) => c.id === 'fix-lines')
        expect(offered).toBe(fixRoundsLeft(policy(limit), spent(used)) > 0)
      }
    }
  })
})
