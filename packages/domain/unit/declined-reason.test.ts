import { describe, expect, it } from 'vitest'

import { declinedReasonIn } from '../src/events.ts'

const at = (step: string) => (acceptance: Record<string, unknown>) => ({
  type: 'StepEnded',
  data: {
    runId: 'pass-1',
    outcome: {
      step,
      round: 1,
      actions: [{ plugin: 'acceptance', yields: 'design', ...acceptance }],
    },
  },
})
const design = at('design')
const implement = at('implement')
const base = { name: 'the cases', onSha: 'a'.repeat(40), evidence: 'e' }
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
  it('a later design that wrote cases answers null', () => {
    expect(declinedReasonIn([declined('no page'), wrote])).toBeNull()
  })
  it('a last design that does not parse answers null, never an earlier one', () => {
    expect(
      declinedReasonIn([
        declined('no page'),
        { type: 'StepEnded', data: { outcome: { step: 'design', actions: [{ plugin: 'acceptance' }] } } },
      ]),
    ).toBeNull()
  })
  it('reads the step the action runs at, `implement`, and an attempt that recorded it at `design` the same (#1752)', () => {
    const atImplement = implement({
      ...base,
      result: { _tag: 'Drafted', design: { document: '' }, declined: { reason: 'nothing to see' } },
    })
    expect(declinedReasonIn([atImplement])).toBe('nothing to see')
    expect(declinedReasonIn([declined('no page')])).toBe('no page')
  })
  it('a fix round’s `implement`, which holds no acceptance action, does not wipe the reason (#1752)', () => {
    const atImplement = implement({
      ...base,
      result: { _tag: 'Drafted', design: { document: '' }, declined: { reason: 'nothing to see' } },
    })
    const fixRound = {
      type: 'StepEnded',
      data: { runId: 'pass-1', outcome: { step: 'implement', round: 2, actions: [] } },
    }
    expect(declinedReasonIn([atImplement, fixRound])).toBe('nothing to see')
  })
})
