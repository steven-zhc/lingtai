/**
 * The marks beside a step's picture (#1998): where each element a check used is in the picture, what was expected, what
 * was found and the result as a sentence. Pure. A check says what to mark (`MarkPlan`, from the numbers it already
 * computed); the runner takes the picture; `marksOf` joins the two. No browser, no model.
 */

import { type Edge, type Axis, shown } from './align.ts'
import type { CheckOp } from './cases.ts'
import type { Picture, PictureTarget, Rect } from './ports.ts'

/** At most this many boxes are written for one step; `found` still carries the true number. */
export const MARK_CAP = 50

export type MarkTarget = PictureTarget & { readonly name: string }

/** What a check wants marked: the elements, and the words and numbers it measured. */
export interface MarkPlan {
  readonly targets: readonly MarkTarget[]
  readonly says: string
  readonly expected: string | null
  readonly found: string | null
  readonly compared:
    | null
    | { readonly kind: 'align'; readonly edge: Edge; readonly by: number }
    | {
        readonly kind: 'space'
        readonly axis: Axis
        readonly first: number
        readonly second: number
        /** The window as the picture has it, or the container's own box (the second target). */
        readonly within: 'window' | 'container'
      }
}

export interface Marks {
  readonly picture: { readonly width: number; readonly height: number }
  readonly says: string
  readonly expected: string | null
  readonly found: string | null
  readonly boxes: readonly { name: string; left: number; top: number; right: number; bottom: number }[]
  readonly compared:
    | null
    | { readonly kind: 'align'; readonly edge: Edge; readonly by: number }
    | {
        readonly kind: 'space'
        readonly axis: Axis
        readonly first: number
        readonly second: number
        readonly within: Rect | null
      }
}

/** A plan for a step that found nothing to mark: it has words and no elements. */
export const noElement = (says: string, expected: string | null): MarkPlan => ({
  targets: [],
  says,
  expected,
  found: null,
  compared: null,
})

/** The expected value with its operator where that is not `=`: `not "Merged"`, `contains "Merged"`. */
export const expectedWords = (op: CheckOp, expected: string): string => {
  switch (op) {
    case '=':
    case 'count =':
      return expected
    case '!=':
      return `not "${expected}"`
    default:
      return `${op} "${expected}"`
  }
}

/** `"the heading" reads "Book List (7)".`, and on a red what was wanted. */
export const saysReads = (description: string, found: string, wanted: string | null): string =>
  wanted === null ? `"${description}" reads "${found}".` : `"${description}" reads "${found}", wanted ${wanted}.`

/** `Found 3 of "the rows".`, and on a red what was wanted. */
export const saysCount = (description: string, found: number, wanted: string | null): string =>
  wanted === null ? `Found ${found} of "${description}".` : `Found ${found} of "${description}", wanted ${wanted}.`

const ACT_VERBS: Record<string, readonly string[]> = {
  click: ['click', 'tap', 'select', 'choose', 'press', 'open'],
  fill: ['type', 'enter', 'fill'],
  press: ['press', 'hit'],
  hover: ['hover over', 'hover'],
}

/** The element an instruction names: the instruction without the leading verb of its act (and `"value" into`), or all of it. */
export const elementOf = (action: string, instruction: string, value: string): string => {
  let s = instruction.trim()
  for (const v of ACT_VERBS[action] ?? []) {
    const m = new RegExp(`^${v}\\s+`, 'i').exec(s)
    if (m !== null) {
      s = s.slice(m[0].length)
      break
    }
  }
  if (action === 'fill' && value !== '') {
    const q = s.replace(/^"[^"]*"\s+(?:into|in)\s+/i, '')
    if (q !== s) s = q
  }
  s = s.replace(/^(?:on|the)\s+(?=the\s)/i, '').trim()
  return s === '' ? instruction.trim() : s
}

/** `Clicked "the first book".`, `Typed "Dune" into "the title".`; a failed act: `Clicking "the first book" failed.` */
export const saysAct = (action: string, instruction: string, value: string, failed: boolean): string => {
  const name = elementOf(action, instruction, value)
  // The adapter presses Enter when the key is empty.
  const key = value === '' ? 'Enter' : value
  if (failed) {
    const ing: Record<string, string> = {
      click: 'Clicking',
      fill: 'Typing into',
      press: 'Pressing a key on',
      hover: 'Hovering over',
    }
    if (action === 'fill') return `Typing "${value}" into "${name}" failed.`
    if (action === 'press') return `Pressing "${key}" on "${name}" failed.`
    return `${ing[action] ?? 'Acting on'} "${name}" failed.`
  }
  switch (action) {
    case 'click':
      return `Clicked "${name}".`
    case 'fill':
      return `Typed "${value}" into "${name}".`
    case 'press':
      return `Pressed "${key}" on "${name}".`
    case 'hover':
      return `Hovered over "${name}".`
    default:
      return `Acted on "${name}".`
  }
}

const BELOW: Record<Edge, readonly [string, string]> = {
  left: ['to the left of', 'to the right of'],
  right: ['to the left of', 'to the right of'],
  center: ['to the left of', 'to the right of'],
  top: ['above', 'below'],
  bottom: ['above', 'below'],
  middle: ['above', 'below'],
}

/** `align`: x and y are the two edges as measured; `by` is the distance without a sign, the sentence has the direction. */
export const saysAlign = (edge: Edge, x: number, y: number, a: string, b: string): string => {
  const by = Math.abs(x - y)
  if (by === 0) return `The ${edge} of "${a}" is level with the ${edge} of "${b}".`
  const [before, after] = BELOW[edge]
  return `The ${edge} of "${a}" is ${shown(by)} px ${x < y ? before : after} the ${edge} of "${b}".`
}

const SIDES = { horizontal: ['left', 'right'], vertical: ['above', 'below'] } as const

/** `same space`: the two distances as the check measured them. */
export const saysSpace = (axis: Axis, first: number, second: number, a: string, b: string): string => {
  const [one, two] = SIDES[axis]
  return `The space ${one} and ${two} of "${a}" in "${b}" is ${shown(first)} px and ${shown(second)} px.`
}

/**
 * A rectangle as the picture has it: moved by `offset` (a whole-page picture is in document coordinates), clamped to the
 * picture, and null when nothing of it is inside.
 */
export const placeIn = (
  r: Rect,
  offset: { x: number; y: number },
  size: { width: number; height: number },
): Rect | null => {
  const left = Math.max(0, r.left + offset.x)
  const top = Math.max(0, r.top + offset.y)
  const right = Math.min(size.width, r.right + offset.x)
  const bottom = Math.min(size.height, r.bottom + offset.y)
  return left < right && top < bottom ? { left, top, right, bottom } : null
}

/** The plan and the picture together, as the file that goes beside the screenshot. */
export function marksOf(plan: MarkPlan, picture: Picture): Marks {
  const boxes = plan.targets.flatMap((t, i) => {
    const r = picture.boxes[i]
    return r === null || r === undefined
      ? []
      : [{ name: t.name, left: r.left, top: r.top, right: r.right, bottom: r.bottom }]
  })
  const c = plan.compared
  return {
    picture: { width: picture.width, height: picture.height },
    says: plan.says,
    expected: plan.expected,
    found: plan.found,
    boxes,
    compared:
      c === null
        ? null
        : c.kind === 'align'
          ? c
          : {
              ...c,
              within: c.within === 'window' ? picture.window : (picture.boxes[1] ?? null),
            },
  }
}
