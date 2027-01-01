import { describe, expect, it } from 'vitest'

import { RULES, caseRight, needsConfirming } from '../adopt.ts'

describe('the rule of three runs and three more (ADR 0133 §7)', () => {
  it('has the numbers in one place', () => {
    expect(RULES).toMatchObject({ runsPerCase: 3, confirmRuns: 3 })
  })

  it.each([
    [[true, true, true], false, true],
    [[true, false, true], true, false],
    [[false, true, true], true, false],
    [[false, false, true], false, false],
    [[false, true, false], false, false],
    [[false, false, false], false, false],
  ])('first three %j: confirm %s, right %s before any more', (runs, confirm, right) => {
    expect(needsConfirming(runs)).toBe(confirm)
    expect(caseRight(runs)).toBe(right)
  })

  it('is right where one of three is wrong and the three more are all right', () => {
    expect(caseRight([true, false, true, true, true, true])).toBe(true)
  })

  it.each([
    [[true, false, true, true, true, false]],
    [[true, false, true, false, false, false]],
    [[false, false, true, true, true, true]],
    [[false, false, false, true, true, true]],
  ])('is wrong on %j', (runs) => {
    expect(caseRight(runs)).toBe(false)
  })

  it('asks for no more once the three more are there', () => {
    expect(needsConfirming([true, false, true, true, true, true])).toBe(false)
  })
})
