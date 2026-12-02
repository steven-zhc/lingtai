import { describe, expect, it } from 'vitest'

import { type Boxes, overflowOf, varNames } from '../src/style.ts'

const fit: Boxes = {
  scrollWidth: 100,
  scrollHeight: 50,
  clientWidth: 100,
  clientHeight: 50,
  rect: { left: 10, top: 10, right: 110, bottom: 60 },
  parent: { left: 0, top: 0, right: 200, bottom: 100 },
}

describe('varNames', () => {
  it('lists each named custom property once, fallbacks included', () => {
    expect(varNames('var(--a)')).toEqual(['--a'])
    expect(varNames('var( --a, red) var(--b) var(--a)')).toEqual(['--a', '--b'])
    expect(varNames('#0b5')).toEqual([])
  })
})

describe('overflowOf', () => {
  it('is empty for an element that fits', () => {
    expect(overflowOf(fit)).toEqual([])
  })
  it("names the amount past the element's own box, clipped text included", () => {
    expect(overflowOf({ ...fit, scrollWidth: 137 })).toEqual(['overflows its own box by 37px horizontally'])
    expect(overflowOf({ ...fit, scrollHeight: 70 })).toEqual(['overflows its own box by 20px vertically'])
  })
  it("names the parent's edge it extends past", () => {
    expect(overflowOf({ ...fit, rect: { ...fit.rect, right: 212 } })).toEqual([
      "extends 12px past its parent's right edge",
    ])
  })
  it('lets fractional layout through by 1px and not by more', () => {
    expect(overflowOf({ ...fit, rect: { ...fit.rect, right: 200.4 } })).toEqual([])
    expect(overflowOf({ ...fit, rect: { ...fit.rect, right: 201.5 } })).toHaveLength(1)
  })
  it('skips the own-box test for an inline element with no client box, and keeps the parent test', () => {
    const inline = { ...fit, clientWidth: 0, clientHeight: 0, scrollWidth: 0, scrollHeight: 0 }
    expect(overflowOf(inline)).toEqual([])
    expect(overflowOf({ ...inline, rect: { ...fit.rect, bottom: 130 } })).toEqual([
      "extends 30px past its parent's bottom edge",
    ])
  })
  it('has no parent test without a parent', () => {
    expect(overflowOf({ ...fit, parent: null, rect: { ...fit.rect, right: 900 } })).toEqual([])
  })
})
