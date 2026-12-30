/**
 * **A layout step that could not be tested is not a step that was not reached** (#2001): its row says why, with its
 * picture, its lightbox pill is not red, and its use case starts open though the pill is green. Old results have no
 * parameter, so a skipped step is *not reached* as before.
 */
import { describe, expect, it } from 'vitest'

import { type AcceptanceCase, type AcceptanceStep, rowOf, useCaseOf } from '../src/lib/acceptance-view.ts'

const WHY = 'cannot be tested: the stylesheet https://cdn.example/bootstrap.css did not load'
const step = (extra: Partial<AcceptanceStep> = {}): AcceptanceStep =>
  ({
    name: 'check: align left of the title and the logo',
    status: 'skipped',
    message: WHY,
    line: 5,
    readFrom: null,
    notTested: null,
    screenshot: '/shot.png',
    look: null,
    ...extra,
  }) as AcceptanceStep

const caseOf = (steps: AcceptanceStep[]): AcceptanceCase =>
  ({
    key: 'k',
    name: 'a',
    line: 3,
    status: 'passed',
    message: null,
    start: 0,
    stop: 1,
    checks: 1,
    checksPassed: 0,
    steps,
    failed: null,
    looks: [],
    trace: null,
    sameAsBefore: false,
    earlier: null,
  }) as AcceptanceCase

describe('the row of a step that was not tested', () => {
  it('says the reason, with its picture, and is not red', () => {
    const row = rowOf(step({ notTested: WHY }))
    expect(row).toMatchObject({
      kind: 'page',
      frame: 'image',
      href: '/shot.png',
      note: WHY,
      red: false,
      notTested: true,
    })
    expect(row.kind === 'page' && row.open).toMatchObject({ href: '/shot.png', pill: 'not tested' })
  })
  it('has no frame to show where the picture could not be taken', () => {
    expect(rowOf(step({ notTested: WHY, screenshot: null }))).toMatchObject({
      frame: 'no-screenshot',
      note: WHY,
      notTested: true,
    })
  })
  it('is still not reached where the result has no such parameter', () => {
    expect(rowOf(step())).toMatchObject({ frame: 'not-reached', href: null, note: 'not reached', notTested: false })
  })
})

describe('the use case that has one', () => {
  it('starts unfolded though its pill is green', () => {
    const uc = useCaseOf(caseOf([step({ notTested: WHY })]), undefined)
    expect(uc.pill).toBe('green')
    expect(uc.folded).toBe(false)
  })
  it('is folded as before where nothing was untested', () => {
    expect(useCaseOf(caseOf([step({ status: 'passed', message: null })]), undefined).folded).toBe(true)
  })
})
