/**
 * **A round a red `verify:` bought is still known after an account limit cut its fixer off** (#1714): the fixer's own
 * `implement` ending is recorded before the release, so the visit that bought the round is the `build` before it.
 */
import type { Envelope } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { lastEndedBuiltByVerify, observedOnOf } from '../src/conduct.ts'

const ended = (step: string, plugin: string): Envelope =>
  ({
    type: 'StepEnded',
    data: { runId: 'r', outcome: { step, actions: [{ plugin, result: { _tag: 'Completed' } }] } },
  }) as unknown as Envelope

describe('whether the last visit to end was a build a red verify: stopped', () => {
  it('is true for a build verify stopped, with nothing after it', () => {
    expect(lastEndedBuiltByVerify([ended('build', 'verify')])).toBe(true)
  })

  it("is still true once the cut-off fixer's own implement ending follows it", () => {
    expect(lastEndedBuiltByVerify([ended('build', 'verify'), ended('implement', 'agent')])).toBe(true)
  })

  it('is false where a run: stopped the build, with the fixer cut off after it', () => {
    expect(lastEndedBuiltByVerify([ended('build', 'run'), ended('implement', 'agent')])).toBe(false)
  })

  it('is false for a stream with no build', () => {
    expect(lastEndedBuiltByVerify([ended('implement', 'agent')])).toBe(false)
  })
})

describe('the commits a red was observed on (#1840)', () => {
  const verifyRed = (onSha: string): Envelope =>
    ({
      type: 'StepEnded',
      data: {
        runId: 'r',
        outcome: { step: 'build', actions: [{ plugin: 'verify', onSha, result: { _tag: 'NotDone' } }] },
      },
    }) as unknown as Envelope
  const signoff = (): Envelope =>
    ({
      type: 'StepEnded',
      data: {
        runId: 'r',
        outcome: {
          step: 'build',
          actions: [{ plugin: 'conductor', name: 'conductor:judge', onSha: 'ffff', result: { _tag: 'Completed' } }],
        },
      },
    }) as unknown as Envelope

  it('is the refusing verify action’s, past the conductor’s signoff appended when the ticket waits', () => {
    expect(observedOnOf([verifyRed('abc1234'), signoff()])).toEqual(['abc1234'])
  })

  it('is empty where the verify action did not know its commit', () => {
    expect(observedOnOf([verifyRed(''), signoff()])).toEqual([])
    expect(lastEndedBuiltByVerify([verifyRed('')])).toBe(true)
  })
})
