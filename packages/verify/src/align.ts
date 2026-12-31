/**
 * `check: align …` and `check: same space …` (#1988, ADR 0132 §2): the model names the elements, and this module compares
 * where they are. Pure: two rectangles in, a pass or a red sentence with the numbers out. No browser, no model.
 */

import type { Rect, Seen } from './ports.ts'

/** How far apart two edges may be and still be one line: 1 CSS pixel. Not something a case can set. */
export const TOLERANCE_PX = 1

export const EDGES = ['left', 'right', 'top', 'bottom', 'center', 'middle'] as const
export type Edge = (typeof EDGES)[number]

/** `horizontal` is the space left and right of an element; `vertical` the space above and below it. */
export type Axis = 'horizontal' | 'vertical'

/** The rectangle of the window: the container `the window` stands for, from the size without its scrollbars. */
export const windowRect = (size: { width: number; height: number }): Rect => ({
  left: 0,
  top: 0,
  right: size.width,
  bottom: size.height,
})

/** A number as the red shows it: to the half pixel, with no trailing `.0`. The comparison uses the full value. */
export const shown = (n: number): string => String(Math.round(n * 2) / 2)

export const edgeOf = (r: Rect, edge: Edge): number => {
  switch (edge) {
    case 'left':
      return r.left
    case 'right':
      return r.right
    case 'top':
      return r.top
    case 'bottom':
      return r.bottom
    case 'center':
      return (r.left + r.right) / 2
    case 'middle':
      return (r.top + r.bottom) / 2
  }
}

/** Why the model's two answers cannot be measured: it named one element for both descriptions. Never a pass. */
export function sameElementRed(refA: string, refB: string, a: string, b: string): string | null {
  return refA === refB ? `the model named ref ${refA} for both "${a}" and "${b}"` : null
}

/** Why a hidden element fails the step, naming its description and ref; null when it has a place. */
export function hiddenRed(seen: Seen, description: string, ref: string): string | null {
  return 'hidden' in seen
    ? `"${description}" (ref ${ref}) is hidden or has no size, so it has no place on the page`
    : null
}

const SAME_SPACE = { horizontal: ['left', 'right'], vertical: ['above', 'below'] } as const

/** `align <edge> of A and B`: null when the edge (or the midpoint) is within the tolerance, else the red with both numbers. */
export function alignRed(edge: Edge, a: Rect, b: Rect, nameA: string, nameB: string): string | null {
  const x = edgeOf(a, edge)
  const y = edgeOf(b, edge)
  if (Math.abs(x - y) <= TOLERANCE_PX) return null
  return `${edge} of "${nameA}" is ${shown(x)}, ${edge} of "${nameB}" is ${shown(y)}`
}

/**
 * `same space … of A in B`: the gap from A to B's near side against the gap to its far side. B is always the box it
 * occupies, never its contents: its own contents would enclose A and leave no space. Null within the tolerance, else the
 * red with both gaps.
 */
export function spaceOf(axis: Axis, a: Rect, within: Rect): { first: number; second: number } {
  return axis === 'horizontal'
    ? { first: a.left - within.left, second: within.right - a.right }
    : { first: a.top - within.top, second: within.bottom - a.bottom }
}

export function spaceRed(axis: Axis, a: Rect, within: Rect, nameA: string, nameB: string): string | null {
  const [first, second] = SAME_SPACE[axis]
  const { first: one, second: two } = spaceOf(axis, a, within)
  if (Math.abs(one - two) <= TOLERANCE_PX) return null
  return `the space ${first} and ${second} of "${nameA}" in "${nameB}" is not the same: ${first} ${shown(one)}, ${second} ${shown(two)}`
}
