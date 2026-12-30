import { describe, expect, it } from 'vitest'

import { expectedWords, marksOf, noElement, placeIn, saysAct, saysAlign, saysSpace } from '../src/marks.ts'
import type { Picture } from '../src/ports.ts'

const picture = (boxes: Picture['boxes']): Picture => ({
  png: new Uint8Array([1]),
  width: 800,
  height: 2000,
  window: { left: 0, top: 600, right: 800, bottom: 1200 },
  boxes,
})

describe('saysAct', () => {
  it('names the element without the verb of the act', () => {
    expect(saysAct('click', 'click the first book', '', false)).toBe('Clicked "the first book".')
    expect(saysAct('fill', 'type "Dune" into the title', 'Dune', false)).toBe('Typed "Dune" into "the title".')
    expect(saysAct('press', 'press Enter in the search', 'Enter', false)).toBe(
      'Pressed "Enter" on "Enter in the search".',
    )
    expect(saysAct('hover', 'hover over the card', '', false)).toBe('Hovered over "the card".')
  })
  it('keeps the whole instruction when no verb of the act leads it', () => {
    expect(saysAct('click', 'remove "Dune"', '', false)).toBe('Clicked "remove "Dune"".')
  })
  it('says the key the adapter presses, and the value typed, even when the act failed', () => {
    expect(saysAct('press', 'press the search', '', false)).toBe('Pressed "Enter" on "the search".')
    expect(saysAct('fill', 'type "Dune" into the title', 'Dune', true)).toBe('Typing "Dune" into "the title" failed.')
    expect(saysAct('press', 'press the search', '', true)).toBe('Pressing "Enter" on "the search" failed.')
  })
  it('says a failed act failed, without the error', () => {
    expect(saysAct('click', 'click the first book', '', true)).toBe('Clicking "the first book" failed.')
  })
})

describe('marks', () => {
  it('writes the operator with the expected value where it is not =', () => {
    expect(expectedWords('=', 'Merged')).toBe('Merged')
    expect(expectedWords('!=', 'Merged')).toBe('not "Merged"')
    expect(expectedWords('contains', 'Merged')).toBe('contains "Merged"')
    expect(expectedWords('does not contain', 'x')).toBe('does not contain "x"')
    expect(expectedWords('count =', '3')).toBe('3')
  })

  it('says the direction of an align from the sign, and the distance without one', () => {
    expect(saysAlign('left', 38, 32, 'the heading', 'the logo')).toBe(
      'The left of "the heading" is 6 px to the right of the left of "the logo".',
    )
    expect(saysAlign('top', 10, 14, 'a', 'b')).toBe('The top of "a" is 4 px above the top of "b".')
    expect(saysAlign('top', 14, 14, 'a', 'b')).toContain('level with')
    expect(saysSpace('horizontal', 12, 30.25, 'a', 'b')).toBe(
      'The space left and right of "a" in "b" is 12 px and 30.5 px.',
    )
  })

  it('moves a rectangle by the page’s offset, clamps it to the picture and drops one outside', () => {
    const size = { width: 800, height: 2000 }
    expect(placeIn({ left: 10, top: 20, right: 50, bottom: 60 }, { x: 0, y: 1000 }, size)).toEqual({
      left: 10,
      top: 1020,
      right: 50,
      bottom: 1060,
    })
    expect(placeIn({ left: -5, top: 1990, right: 900, bottom: 2100 }, { x: 0, y: 0 }, size)).toEqual({
      left: 0,
      top: 1990,
      right: 800,
      bottom: 2000,
    })
    expect(placeIn({ left: 0, top: 0, right: 10, bottom: 10 }, { x: 0, y: -50 }, size)).toBeNull()
  })

  it('drops a target with no box, and takes a container’s box for within', () => {
    const plan = {
      targets: [
        { name: 'a', ref: 'e1' },
        { name: 'b', ref: 'e2', box: true },
      ],
      says: 's',
      expected: null,
      found: null,
      compared: { kind: 'space', axis: 'vertical', first: 1, second: 2, within: 'container' } as const,
    }
    const some = marksOf(plan, picture([null, { left: 1, top: 2, right: 3, bottom: 4 }]))
    expect(some.boxes).toEqual([{ name: 'b', left: 1, top: 2, right: 3, bottom: 4 }])
    expect(some.compared).toMatchObject({ within: { left: 1, bottom: 4 } })
    expect(marksOf(plan, picture([null, null])).compared).toMatchObject({ within: null })
    expect(
      marksOf({ ...plan, compared: { ...plan.compared, within: 'window' } }, picture([null, null])).compared,
    ).toMatchObject({
      within: { top: 600, bottom: 1200 },
    })
  })

  it('a step with no element still has its says', () => {
    expect(marksOf(noElement('nothing', 'x'), picture([]))).toEqual({
      picture: { width: 800, height: 2000 },
      says: 'nothing',
      expected: 'x',
      found: null,
      boxes: [],
      compared: null,
    })
  })
})
