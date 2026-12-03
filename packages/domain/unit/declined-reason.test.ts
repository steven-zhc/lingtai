import { describe, expect, it } from 'vitest'

import { declinedReasonIn } from '../src/events.ts'

const design = (acceptance: Record<string, unknown>) => ({
  type: 'StepEnded',
  data: {
    runId: 'pass-1',
    outcome: {
      step: 'design',
      round: 1,
      actions: [{ plugin: 'acceptance', yields: 'design', ...acceptance }],
    },
  },
})
const base = { name: 'the script', onSha: 'a'.repeat(40), evidence: 'e' }
const declined = (reason: string) =>
  design({ ...base, result: { _tag: 'Drafted', design: { document: '' }, declined: { reason } } })
const wrote = design({ ...base, result: { _tag: 'Drafted', design: { document: '' }, head: 'a'.repeat(40) } })

describe('declinedReasonIn (#1676)', () => {
  it('finds a decline', () => {
    expect(declinedReasonIn([declined('no page')])).toBe('no page')
  })
  it('answers null where there is no design step', () => {
    expect(
      declinedReasonIn([
        { type: 'StepEnded', data: { runId: 'x', outcome: { step: 'build', round: 1, actions: [] } } },
      ]),
    ).toBeNull()
    expect(declinedReasonIn([])).toBeNull()
  })
  it('a later design that wrote a script answers null', () => {
    expect(declinedReasonIn([declined('no page'), wrote])).toBeNull()
  })
  it('a last design that does not parse answers null, never an earlier one', () => {
    expect(
      declinedReasonIn([declined('no page'), { type: 'StepEnded', data: { outcome: { step: 'design' } } }]),
    ).toBeNull()
  })
})
