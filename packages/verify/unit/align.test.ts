import { describe, expect, it } from 'vitest'

import { EDGES, TOLERANCE_PX, alignRed, hiddenRed, sameElementRed, spaceRed, windowRect } from '../src/align.ts'
import type { Rect } from '../src/ports.ts'

const at = (left: number, top = 0, width = 100, height = 20): Rect => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
})

describe('align: the tolerance is 1 CSS pixel', () => {
  it('is one constant', () => expect(TOLERANCE_PX).toBe(1))
  it.each([
    [0, true],
    [1, true],
    [2, false],
  ])('edges %d px apart: passes %s', (apart, passes) => {
    const red = alignRed('left', at(16 + apart), at(16), 'the title', 'the logo')
    expect(red === null).toBe(passes)
  })
  it('names both numbers, rounded to the half pixel', () => {
    expect(alignRed('left', at(24), at(16), 'the title', 'the logo')).toBe(
      'left of "the title" is 24, left of "the logo" is 16',
    )
    expect(alignRed('left', at(24.26), at(16), 'a', 'b')).toBe('left of "a" is 24.5, left of "b" is 16')
  })
  it.each([
    ['left', at(10, 0, 50), at(10, 40, 80)],
    ['right', at(10, 0, 50), at(0, 40, 60)],
    ['top', at(0, 5), at(30, 5, 10, 90)],
    ['bottom', at(0, 5, 10, 15), at(30, 0, 10, 20)],
    ['center', at(10, 0, 100), at(0, 40, 120)],
    ['middle', at(0, 10, 10, 40), at(30, 0, 10, 60)],
  ] as const)('%s passes on a pair that shares it', (edge, a, b) => {
    expect(alignRed(edge, a, b, 'a', 'b')).toBeNull()
  })
  it('center and middle give both midpoints', () => {
    expect(alignRed('center', at(0, 0, 100), at(20, 0, 100), 'a', 'b')).toBe('center of "a" is 50, center of "b" is 70')
    expect(alignRed('middle', at(0, 0, 10, 20), at(0, 30, 10, 20), 'a', 'b')).toBe(
      'middle of "a" is 10, middle of "b" is 40',
    )
  })
  it('knows every edge', () => expect(EDGES).toHaveLength(6))
})

describe('same space', () => {
  const box = at(0, 0, 400, 100)
  it.each([
    [0, true],
    [1, true],
    [2, false],
  ])('the two sides %d px apart: passes %s', (apart, passes) => {
    // The left gap is 16; the right is 16 + apart.
    const inner = at(16, 0, 400 - 32 - apart)
    expect(spaceRed('horizontal', inner, box, 'the content', 'the page') === null).toBe(passes)
  })
  it('names both gaps', () => {
    expect(spaceRed('horizontal', at(16, 0, 353), box, 'the content', 'the bar')).toBe(
      'the space left and right of "the content" in "the bar" is not the same: left 16, right 31',
    )
  })
  it('measures above and below on the vertical axis', () => {
    const inner = { left: 0, top: 10, right: 50, bottom: 70 }
    expect(spaceRed('vertical', inner, box, 'a', 'b')).toBe(
      'the space above and below of "a" in "b" is not the same: above 10, below 30',
    )
    expect(spaceRed('vertical', { ...inner, bottom: 90 }, box, 'a', 'b')).toBeNull()
  })
  it('in the window, the right-hand space is measured from the width without the scrollbar', () => {
    // A 1280-wide layout in a window whose clientWidth is 1265 (a 15 px scrollbar): the content sits 16 from the left
    // and 16 from the right of the 1265, which is 1233 wide. Measured from innerWidth (1280) it would be 31.
    const content = at(16, 0, 1265 - 32)
    expect(
      spaceRed('horizontal', content, windowRect({ width: 1265, height: 700 }), 'the content', 'the window'),
    ).toBeNull()
    expect(
      spaceRed('horizontal', content, windowRect({ width: 1280, height: 700 }), 'the content', 'the window'),
    ).toContain('left 16, right 31')
  })
  it('window rectangle is the origin and the size', () => {
    expect(windowRect({ width: 800, height: 600 })).toEqual({ left: 0, top: 0, right: 800, bottom: 600 })
  })
})

describe('the model names the same element twice, or a hidden one', () => {
  it('the same ref for both is red, never a pass', () => {
    expect(sameElementRed('e4', 'e4', 'the title', 'the logo')).toBe(
      'the model named ref e4 for both "the title" and "the logo"',
    )
    expect(sameElementRed('e4', 'e5', 'a', 'b')).toBeNull()
  })
  it('a hidden element is red, naming its description and ref', () => {
    const red = hiddenRed({ hidden: true }, 'the logo', 'e2')
    expect(red).toContain('"the logo"')
    expect(red).toContain('e2')
    expect(red).toContain('hidden')
    expect(hiddenRed(at(0), 'the logo', 'e2')).toBeNull()
  })
})
