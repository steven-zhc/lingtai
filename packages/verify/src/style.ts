/**
 * The pure half of `check: style` (#1642): which `var(--x)` an expected value names, the sentences a style
 * step fails with, and the overflow rule over numbers a page reported. No IO; the browser's half is
 * `playwright.ts`'s `styleOf` and `boxesOf`.
 */

/** The custom properties a `var(--a, fallback)` expression names, once each, in order. */
export function varNames(expected: string): string[] {
  const names: string[] = []
  for (const m of expected.matchAll(/var\(\s*(--[^\s,)]+)/g)) {
    if (!names.includes(m[1]!)) names.push(m[1]!)
  }
  return names
}

export const undefinedVarsSentence = (names: readonly string[]): string =>
  `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} not defined on the page`

export const invalidValueSentence = (property: string, expected: string): string =>
  `\`${expected}\` is not a valid ${property} value`

export const styleMismatchSentence = (property: string, actual: string, expected: string, raw: string): string =>
  `${property} is "${actual}", want "${expected}"${raw === expected ? '' : ` (from "${raw}")`}`

export interface Boxes {
  scrollWidth: number
  scrollHeight: number
  clientWidth: number
  clientHeight: number
  /** The element's border box, in viewport coordinates. */
  rect: { left: number; top: number; right: number; bottom: number }
  /** The parent's padding box (inside its border), in viewport coordinates; null with no parent. */
  parent: { left: number; top: number; right: number; bottom: number } | null
}

/** Fractional layout puts an edge 0.4px past a box that fits. */
const TOLERANCE = 1

/** What overflows, as sentences; empty when the element fits its own box and its parent's. */
export function overflowOf(b: Boxes): string[] {
  const out: string[] = []
  // An inline element has no client box of its own to measure; only its parent's edge can say.
  if (b.clientWidth !== 0 || b.clientHeight !== 0) {
    const w = b.scrollWidth - b.clientWidth
    const h = b.scrollHeight - b.clientHeight
    if (w > 0) out.push(`overflows its own box by ${w}px horizontally`)
    if (h > 0) out.push(`overflows its own box by ${h}px vertically`)
  }
  if (b.parent !== null) {
    const r = b.rect
    const p = b.parent
    const edges: [string, number][] = [
      ['left', p.left - r.left],
      ['right', r.right - p.right],
      ['top', p.top - r.top],
      ['bottom', r.bottom - p.bottom],
    ]
    for (const [edge, by] of edges) {
      if (by > TOLERANCE) out.push(`extends ${Math.round(by)}px past its parent's ${edge} edge`)
    }
  }
  return out
}
