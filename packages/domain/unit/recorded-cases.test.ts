import { describe, expect, it } from 'vitest'

import { recordedCasesOf } from '../src/implement-outcome.ts'

describe('recordedCasesOf', () => {
  it('reads the first record of where the pass’s cases were, not a later one', () => {
    const early = {
      type: 'AcceptanceModeDecided',
      data: { verify: { cases: 'acceptance/{{issue}}/cases.md', seeds: 's' } },
    }
    const late = { type: 'StepsResolved', data: { recipe: { ticket: 'tickets/{{issue}}', verify: {} } } }
    expect(recordedCasesOf([{ type: 'Other', data: {} }, early, late])).toEqual({
      cases: 'acceptance/{{issue}}/cases.md',
    })
    expect(recordedCasesOf([late, early])).toEqual({ recipe: late.data.recipe })
  })
  it('is null where nothing was recorded, or the record has no verify block', () => {
    expect(recordedCasesOf([])).toBeNull()
    expect(recordedCasesOf([{ type: 'AcceptanceModeDecided', data: {} }])).toBeNull()
    expect(recordedCasesOf([{ type: 'StepsResolved', data: { recipe: {} } }])).toBeNull()
  })
})
