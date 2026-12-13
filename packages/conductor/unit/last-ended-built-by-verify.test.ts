/**
 * **A round a red `verify:` bought is still known after an account limit cut its fixer off** (#1714): the fixer's own
 * `implement` ending is recorded before the release, so the visit that bought the round is the `build` before it.
 */
import type { Envelope } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { lastEndedBuiltByVerify } from '../src/conduct.ts'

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
