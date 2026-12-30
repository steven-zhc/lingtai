import { describe, expect, it } from 'vitest'

import { anchorOf, cropOf, fitOf, placeOf, zoomOf, type StepMarks } from '@/lib/acceptance-view'

const marksOf = (
  boxes: [number, number, number, number][],
  compared: StepMarks['compared'] = null,
  picture = { width: 1440, height: 900 },
): StepMarks => ({
  picture,
  says: 's',
  expected: null,
  found: null,
  boxes: boxes.map(([left, top, right, bottom], i) => ({ name: `b${i}`, left, top, right, bottom })),
  compared,
})

const cases: [string, [number, number, number, number][]][] = [
  ['top-left corner', [[0, 0, 40, 20]]],
  ['top-right corner', [[1400, 0, 1440, 20]]],
  ['bottom-left corner', [[0, 880, 40, 900]]],
  ['bottom-right corner', [[1400, 880, 1440, 900]]],
  ['a box larger than the crop shape', [[100, 100, 300, 800]]],
  [
    'two far apart',
    [
      [10, 10, 60, 40],
      [1380, 850, 1430, 890],
    ],
  ],
]

describe('the thumbnail crop', () => {
  for (const [name, boxes] of cases)
    it(`holds every box and, drawn inside the 156 × 96 a failed step's thumbnail has, cuts none off: ${name}`, () => {
      const m = marksOf(boxes)
      const crop = cropOf(m)!
      expect(crop.left).toBeGreaterThanOrEqual(0)
      expect(crop.top).toBeGreaterThanOrEqual(0)
      expect(crop.left + crop.width).toBeLessThanOrEqual(1440 + 1e-6)
      expect(crop.top + crop.height).toBeLessThanOrEqual(900 + 1e-6)
      const { scale, inner } = fitOf(crop, m.picture)
      for (const b of m.boxes) {
        expect(b.left).toBeGreaterThanOrEqual(crop.left - 1e-6)
        expect(b.right).toBeLessThanOrEqual(crop.left + crop.width + 1e-6)
        expect(b.top).toBeGreaterThanOrEqual(crop.top - 1e-6)
        expect(b.bottom).toBeLessThanOrEqual(crop.top + crop.height + 1e-6)
        const x0 = inner.left + (b.left - crop.left) * scale
        const x1 = inner.left + (b.right - crop.left) * scale
        const y0 = inner.top + (b.top - crop.top) * scale
        const y1 = inner.top + (b.bottom - crop.top) * scale
        expect(x0).toBeGreaterThanOrEqual(-1e-6)
        expect(x1).toBeLessThanOrEqual(156 + 1e-6)
        expect(y0).toBeGreaterThanOrEqual(-1e-6)
        expect(y1).toBeLessThanOrEqual(96 + 1e-6)
      }
    })
  it('is null with no marks or no boxes', () => {
    expect(cropOf(null)).toBeNull()
    expect(cropOf(marksOf([]))).toBeNull()
  })
})

describe('the enlarged view', () => {
  const align = (by: number) =>
    marksOf(
      [
        [100, 100, 200, 140],
        [102, 200, 220, 240],
      ],
      { kind: 'align', edge: 'left', by },
    )
  it('is there at 2 px, and not at 0 or 8', () => {
    expect(zoomOf(align(2))).not.toBeNull()
    expect(zoomOf(align(0))).toBeNull()
    expect(zoomOf(align(8))).toBeNull()
    expect(zoomOf(marksOf([[1, 1, 2, 2]]))).toBeNull()
  })
})

describe('a label’s place', () => {
  const box = { left: 100, top: 100, right: 200, bottom: 140 }
  const pic = { width: 400, height: 300 }
  const size = { w: 50, h: 20 }
  it('keeps its side where it fits, and takes the next where it would leave the picture or cover its box', () => {
    expect(placeOf({ x: 100, y: 100, at: 'above' }, box, pic, size)).toBe('above')
    expect(placeOf({ x: 100, y: 10, at: 'above' }, { ...box, top: 10 }, pic, size)).not.toBe('above')
    expect(placeOf({ x: 200, y: 100, at: 'right' }, box, pic, size)).toBe('right')
    expect(placeOf({ x: 380, y: 100, at: 'right' }, { ...box, right: 380 }, pic, size)).not.toBe('right')
    expect(placeOf({ x: 100, y: 140, at: 'below' }, box, pic, size)).toBe('below')
    expect(placeOf({ x: 200, y: 100, at: 'left' }, box, pic, size)).not.toBe('left')
  })
  it('moves to another side of the box, not only another test of the same point', () => {
    const corner = { left: 0, top: 0, right: 40, bottom: 20 }
    expect(placeOf({ x: 0, y: 0, at: 'above' }, corner, pic, size)).toBe('below')
    expect(anchorOf(corner, 'below')).toEqual({ x: 0, y: 20 })
    expect(anchorOf(corner, 'right')).toEqual({ x: 40, y: 0 })
  })
  it('goes under the picture where no side has room', () => {
    const all = { left: 0, top: 0, right: 400, bottom: 300 }
    expect(placeOf({ x: 0, y: 0, at: 'above' }, all, pic, size)).toBe('under')
  })
})

describe('two labels of one box', () => {
  it('do not both move to one side: the second takes another or goes under', () => {
    const box = { left: 20, top: 100, right: 390, bottom: 200 }
    const pic = { width: 400, height: 300 }
    const size = { w: 47, h: 20 }
    const first = placeOf({ x: 20, y: 100, at: 'above' }, { ...box, top: 0 }, pic, size)
    const second = placeOf({ x: 390, y: 100, at: 'above' }, { ...box, top: 0 }, pic, size, [first as never])
    expect(second).not.toBe(first)
  })
})
