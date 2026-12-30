'use client'

/**
 * The marks over a step's picture (#1999): what the check looked at, drawn as a layer and never into the file. The
 * geometry is an SVG whose `viewBox` is the picture's own pixels (`marks.picture`), so a mark lands where it was
 * measured however small the picture is drawn; the words are HTML laid at the same fractions, so they stay at their CSS
 * size instead of shrinking with the picture. What the marks say is written in the file and drawn as written: nothing
 * here computes a verdict or a difference.
 *
 * Its import graph is React and the types of `acceptance-view.ts` (#230).
 */
import { anchorOf, placeOf, type StepMarks } from '@/lib/acceptance-view'

/** Past this many boxes the numbers stay and the names go. */
export const LABELLED_UP_TO = 10

/** What the button above the picture does: the layer's visibility, flipped. */
export const nextShown = (shown: boolean): boolean => !shown
export const toggleLabel = (shown: boolean): string => (shown ? 'Hide marks' : 'Show marks')

type Box = StepMarks['boxes'][number]
interface Label {
  x: number
  y: number
  text: string
  /** Which way the label sits from its point. */
  at: 'above' | 'below' | 'right' | 'left'
  /** The index of the box the label belongs to. */
  box: number
}
interface Line {
  x1: number
  y1: number
  x2: number
  y2: number
  dashed: boolean
}

const edgeLine = (
  edge: string,
  b: Box,
  span: { top: number; bottom: number; left: number; right: number },
): Line | null => {
  switch (edge) {
    case 'left':
      return { x1: b.left, x2: b.left, y1: span.top, y2: span.bottom, dashed: true }
    case 'right':
      return { x1: b.right, x2: b.right, y1: span.top, y2: span.bottom, dashed: true }
    case 'center': {
      const x = (b.left + b.right) / 2
      return { x1: x, x2: x, y1: span.top, y2: span.bottom, dashed: true }
    }
    case 'top':
      return { y1: b.top, y2: b.top, x1: span.left, x2: span.right, dashed: true }
    case 'bottom':
      return { y1: b.bottom, y2: b.bottom, x1: span.left, x2: span.right, dashed: true }
    case 'middle': {
      const y = (b.top + b.bottom) / 2
      return { y1: y, y2: y, x1: span.left, x2: span.right, dashed: true }
    }
    default:
      return null
  }
}

/** The lines and labels the table in `the-board-style.md` asks for, as geometry in the picture's pixels. */
export function drawingOf(marks: StepMarks): { lines: Line[]; labels: Label[] } {
  const { boxes, compared } = marks
  const lines: Line[] = []
  const labels: Label[] = []
  const many = boxes.length > 1
  const named = boxes.length <= LABELLED_UP_TO
  const span = {
    top: Math.min(...boxes.map((b) => b.top)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
    left: Math.min(...boxes.map((b) => b.left)),
    right: Math.max(...boxes.map((b) => b.right)),
  }
  boxes.forEach((b, i) => {
    if (many)
      labels.push({ x: b.left, y: b.top, text: named ? `${i + 1} ${b.name}` : String(i + 1), at: 'above', box: i })
  })
  const first = boxes[0]
  if (first === undefined) return { lines, labels }
  if (compared?.kind === 'align') {
    for (const b of boxes) {
      const l = edgeLine(compared.edge, b, span)
      if (l !== null) lines.push(l)
    }
    const edgeBox = Math.max(
      0,
      boxes.findIndex((b) => b.right === span.right),
    )
    labels.push({ x: span.right, y: span.top, text: `${compared.by} px`, at: 'right', box: edgeBox })
  } else if (compared?.kind === 'space') {
    const w = compared.within
    const horizontal = compared.axis === 'horizontal'
    if (w !== null) {
      const y = (first.top + first.bottom) / 2
      const x = (first.left + first.right) / 2
      if (horizontal) {
        lines.push({ x1: w.left, x2: first.left, y1: y, y2: y, dashed: false })
        lines.push({ x1: first.right, x2: w.right, y1: y, y2: y, dashed: false })
        labels.push({ x: (w.left + first.left) / 2, y, text: `${compared.first} px`, at: 'above', box: 0 })
        labels.push({ x: (first.right + w.right) / 2, y, text: `${compared.second} px`, at: 'above', box: 0 })
      } else {
        lines.push({ x1: x, x2: x, y1: w.top, y2: first.top, dashed: false })
        lines.push({ x1: x, x2: x, y1: first.bottom, y2: w.bottom, dashed: false })
        labels.push({ x, y: (w.top + first.top) / 2, text: `${compared.first} px`, at: 'right', box: 0 })
        labels.push({ x, y: (first.bottom + w.bottom) / 2, text: `${compared.second} px`, at: 'right', box: 0 })
      }
    }
  } else if (marks.expected !== null || marks.found !== null) {
    const words = [
      marks.expected === null ? null : `expected ${marks.expected}`,
      marks.found === null ? null : `found ${marks.found}`,
    ].filter((x) => x !== null)
    labels.push({ x: first.right, y: first.top, text: words.join(' · '), at: 'right', box: 0 })
  }
  // A lone box that nothing else labels (an action) carries its element's name.
  if (boxes.length === 1 && labels.length === 0)
    labels.push({ x: first.left, y: first.top, text: first.name, at: 'above', box: 0 })
  return { lines, labels }
}

/** The mono character's width and a label's height, in CSS pixels, and its padding and border. */
const CHAR = 7
const LABEL_H = 20
const LABEL_PAD = 12

/** Each label's side at this scale (CSS pixels per picture pixel); `under` is the list below the picture. */
export function labelSides(marks: StepMarks, scale: number): Record<number, Label['at'] | 'under'> {
  const { labels } = drawingOf(marks)
  const s = scale > 0 ? scale : 1
  const out: Record<number, Label['at'] | 'under'> = {}
  // The sides of each box that a moved label already took: a second one is anchored to the same point.
  const taken = new Map<number, Label['at'][]>()
  labels.forEach((l, i) => {
    const box = marks.boxes[l.box] ?? marks.boxes[0]!
    const mine = taken.get(l.box) ?? []
    const at = placeOf(l, box, marks.picture, { w: (l.text.length * CHAR + LABEL_PAD) / s, h: LABEL_H / s }, mine)
    out[i] = at
    if (at !== 'under' && at !== l.at) taken.set(l.box, [...mine, at])
  })
  return out
}

/** The labels that found no side, numbered, for the list under the picture. */
export function underOf(marks: StepMarks, sides: Record<number, Label['at'] | 'under'>): { n: number; text: string }[] {
  return drawingOf(marks)
    .labels.map((l, i) => ({ n: i + 1, text: l.text, side: sides[i] }))
    .filter((l) => l.side === 'under')
}

/** The layer itself: nothing where the marks are hidden or there is nothing to mark. */
export function MarksLayer({
  marks,
  tone,
  shown,
  sides = {},
}: {
  marks: StepMarks
  tone: 'pass' | 'fail'
  shown: boolean
  sides?: Record<number, Label['at'] | 'under'>
}) {
  if (!shown || marks.boxes.length === 0) return null
  const { width, height } = marks.picture
  const { lines, labels } = drawingOf(marks)
  const colour = tone === 'pass' ? 'var(--pass)' : 'var(--fail)'
  // Each shape twice, white under the colour, so the page beneath may be any colour.
  const shapes = (stroke: string, w: number) => (
    <>
      {marks.boxes.map((b, i) => (
        <rect
          key={`b${i}`}
          x={b.left}
          y={b.top}
          width={b.right - b.left}
          height={b.bottom - b.top}
          fill="none"
          stroke={stroke}
          strokeWidth={w}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {lines.map((l, i) => (
        <line
          key={`l${i}`}
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
          stroke={stroke}
          strokeWidth={w}
          strokeDasharray={l.dashed ? '6 4' : undefined}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </>
  )
  return (
    <div className={`marks ${tone}`} data-marks={marks.boxes.length}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {shapes('#fff', 4)}
        {shapes(colour, 2)}
      </svg>
      {labels.map((l, i) => {
        const at = sides[i] ?? l.at
        if (at === 'under') {
          // No side has room: a number on the box, the words in the list under the picture.
          return (
            <span
              key={i}
              className="mlabel right num"
              style={{
                left: `${(l.x / width) * 100}%`,
                top: `${(l.y / height) * 100}%`,
                borderColor: colour,
                color: colour,
              }}
            >
              {i + 1}
            </span>
          )
        }
        // Another side than its own is anchored to that side of its box.
        const pt = at === l.at ? l : anchorOf(marks.boxes[l.box] ?? marks.boxes[0]!, at)
        return (
          <span
            key={i}
            className={`mlabel ${at}`}
            style={{
              left: `${(pt.x / width) * 100}%`,
              top: `${(pt.y / height) * 100}%`,
              borderColor: colour,
              color: colour,
            }}
          >
            {l.text}
          </span>
        )
      })}
    </div>
  )
}
