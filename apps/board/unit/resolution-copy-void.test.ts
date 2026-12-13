/** #1763: `Approve` on a fixer's dispute says what it does — the findings do not stand. */
import { WaitReason } from '@lingtai/domain/wait'
import { describe, expect, it } from 'vitest'

import { RESOLUTION_COPY, resolutionCopyFor } from '../src/lib/resolution-copy.ts'

const run = { runId: 'pass-1' }
const direct = WaitReason.parse({
  _tag: 'FixerDisagrees',
  run,
  said: 'finding 1: out of scope',
  disputed: [{ finding: { severity: 'major', file: 'a.ts', line: 1, claim: 'c', failureScenario: 'f' }, why: 'w' }],
})
const escalated = WaitReason.parse({
  _tag: 'ProposedEscalated',
  run,
  proposal: {
    _tag: 'FixerDisagrees',
    said: 'finding 1: out of scope',
    disputed: [{ finding: { severity: 'major', file: 'a.ts', line: 1, claim: 'c', failureScenario: 'f' }, why: 'w' }],
  },
  because: { _tag: 'NotAsked' },
})
const casesAnswered = WaitReason.parse({
  _tag: 'ProposedEscalated',
  run,
  proposal: { _tag: 'FixerDisagrees', said: 'x', cases: 'the cases stand' },
  because: { _tag: 'NotAsked' },
})

describe('the board labels Approve on a fixer’s dispute', () => {
  for (const [name, reason] of [
    ['FixerDisagrees', direct],
    ['ProposedEscalated over FixerDisagrees', escalated],
  ] as const) {
    it(`${name}: the findings do not stand, void them and continue`, () => {
      const copy = resolutionCopyFor('Approve', reason)
      expect(copy.title).toBe('The findings do not stand: void them and continue')
      expect(copy.consequence).toContain('backlog')
      expect(copy.consequence).toContain('proposed')
    })
  }

  it('leaves every other wait, and the cases agent’s dispute, with the generic sentence', () => {
    expect(resolutionCopyFor('Approve', casesAnswered)).toEqual(RESOLUTION_COPY.Approve)
    expect(resolutionCopyFor('Approve', null)).toEqual(RESOLUTION_COPY.Approve)
    expect(resolutionCopyFor('FixRefusal', direct)).toEqual(RESOLUTION_COPY.FixRefusal)
  })
})
