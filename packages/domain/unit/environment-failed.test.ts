/** #1648: an environment a script ran in that did not work reaches a person as `EnvironmentFailed`, with no round. */
import { describe, expect, it } from 'vitest'

import { Action, StepOutcome } from '../src/action.ts'
import { nextOf } from '../src/attempt-next.ts'
import { BUILT_IN_FOR, offerFor } from '../src/failure/respond.ts'
import { Proposal, StoredProposal, fromOf, judgeWhenOfTag } from '../src/proposal.ts'
import type { Step } from '../src/vocabulary.ts'

const run = { runId: 'pass-1' }
const failed = (step: Step) =>
  StepOutcome.parse({
    step,
    round: 0,
    actions: [
      Action.parse({
        plugin: 'verify',
        name: 'acceptance',
        onSha: 'sha',
        evidence: 'start exited 1',
        yields: 'verdict',
        result: { _tag: 'EnvironmentFailed', said: 'start exited 1' },
      }),
    ],
  })

describe('EnvironmentFailed', () => {
  it('is proposed at build with the sentence a person reads, and carries no output to fix', () => {
    expect(nextOf(failed('build'), run)).toEqual({
      _tag: 'Propose',
      proposal: { _tag: 'EnvironmentFailed', from: 'build', said: 'start exited 1' },
    })
  })

  it('cannot happen anywhere but build', () => {
    expect(() => nextOf(failed('review'), run)).toThrow(/EnvironmentFailed cannot happen at review/)
  })

  it('is answered under `environment`, which no built-in or judge answers', () => {
    expect(judgeWhenOfTag('EnvironmentFailed')).toBe('environment')
    expect(BUILT_IN_FOR.environment).toBeNull()
  })

  it('is read from build, and parses as stored', () => {
    const proposal = Proposal.parse({ _tag: 'EnvironmentFailed', from: 'build', said: 'x' })
    expect(fromOf(StoredProposal.parse(proposal))).toBe('build')
  })

  it('offers only the person who is always there, and excludes nothing: no round is bought', () => {
    const proposal = Proposal.parse({ _tag: 'EnvironmentFailed', from: 'build', said: 'x' })
    const offer = offerFor(
      proposal,
      { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 },
      { rounds: 0, newAttempts: 0 },
    )
    expect(offer.available.map((c) => c.id)).toEqual(['hand-to-person'])
    expect(offer.unavailable).toEqual([])
  })
})
