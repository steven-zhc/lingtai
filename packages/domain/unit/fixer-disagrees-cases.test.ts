/**
 * A fixer's objection the cases agent answered *the cases stand* (#1714): neither agent changed anything, so it
 * reaches a person with both answers and no judge or fix round is offered to go round again.
 */
import { describe, expect, it } from 'vitest'

import { offerFor } from '../src/failure/respond.ts'
import { Proposal } from '../src/proposal.ts'

const policy = { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 }
const spent = { rounds: 0, newAttempts: 0 }

describe('FixerDisagrees', () => {
  it('with the cases agent having answered, offers only the person, with rounds left', () => {
    const proposal = Proposal.parse({ _tag: 'FixerDisagrees', said: 'finding 1: line 5 is wrong', cases: 'it stands' })
    const offer = offerFor(proposal, policy, spent)
    expect(offer.available.map((c) => c.id)).toEqual(['hand-to-person'])
  })

  it('without an answer from the cases agent still offers a fix round', () => {
    const proposal = Proposal.parse({ _tag: 'FixerDisagrees', said: 'finding 1: line 5 is wrong' })
    const offer = offerFor(proposal, policy, spent)
    expect(offer.available.map((c) => c.id)).toEqual(['fix-lines', 'hand-to-person'])
  })
})
