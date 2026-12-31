import { readFileSync } from 'node:fs'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { marksOf as writerMarksOf } from '../../../packages/verify/src/marks.ts'
import { MarksLayer, drawingOf, nextShown, toggleLabel } from '../src/app/marks-layer'
import { Lightbox } from '../src/app/use-case-row'
import { readAcceptance } from '../src/lib/acceptance-read.ts'
import {
  lightboxOf,
  marksOf,
  parseResult,
  rowOf,
  useCasesOf,
  type AcceptanceView,
  type StepMarks,
  type StepRow,
} from '../src/lib/acceptance-view.ts'
import uc4 from './fixture-uc4/seed-uc4-result.json'
import { MARK_FILES } from './uc4-marks.ts'

const RUN = 'pass-0123abcd-0123-4abc-8def-0123456789ab'
const pic = { width: 640, height: 400 }
const align: StepMarks = {
  picture: pic,
  says: 'x',
  expected: null,
  found: null,
  boxes: [
    { name: 'the logo', left: 40, top: 30, right: 120, bottom: 70 },
    { name: 'the heading', left: 46, top: 100, right: 300, bottom: 140 },
  ],
  compared: { kind: 'align', edge: 'left', by: 6 },
}

const read = () => {
  const r = parseResult(
    JSON.stringify(uc4),
    (s) => (s in MARK_FILES ? JSON.stringify(MARK_FILES[s]) : null),
    (s) => `/api/verify/${RUN}/0-1/${s}`,
  )
  if (!r.ok) throw new Error(r.why)
  return r.value
}

describe('reading a marks file (#1999)', () => {
  it('reads what the writer wrote, so the board’s copy of the shape has not drifted', () => {
    const w = writerMarksOf(
      {
        targets: [{ name: 'a' }] as never,
        says: 'sentence',
        expected: 'e',
        found: 'f',
        compared: { kind: 'align', edge: 'left', by: 3 },
      },
      { width: 100, height: 80, boxes: [{ left: 10, top: 20, right: 60, bottom: 50 }] } as never,
    )
    expect(marksOf(JSON.stringify(w))).toMatchObject({ says: 'sentence', compared: { kind: 'align', by: 3 } })
  })
  it('is null for absent, malformed, wrongly shaped and out-of-picture files, sentence and all', () => {
    expect(marksOf(null)).toBeNull()
    expect(marksOf('{ no')).toBeNull()
    expect(marksOf('{"says":"x"}')).toBeNull()
    const outside = { ...align, boxes: [{ name: 'a', left: 600, top: 0, right: 700, bottom: 10 }] }
    expect(marksOf(JSON.stringify(outside))).toBeNull()
    expect(marksOf(JSON.stringify({ ...align, compared: { kind: 'other' } }))).toBeNull()
  })
  it('reads each of the fixture’s steps’ marks, and the before picture of the do:', () => {
    const steps = read().steps
    expect(steps.map((s) => s.marks?.boxes.length ?? null)).toEqual([null, 1, 2, 1, 1, 0])
    expect(steps[1]!.before?.marks?.says).toContain('Clicked')
    expect(steps[2]!.before).toBeNull()
  })
  it('opens a do: on its before picture and every other step on its screenshot, with the step’s own verdict', () => {
    const rows = useCasesOf({
      ...(base() as AcceptanceView),
      cases: [{ ...read(), key: 'k', sameAsBefore: false, earlier: null }],
    })[0]!.rows
    const images = lightboxOf({ rows } as never)
    expect(images.map((i) => [i.href.split('/').pop(), i.pill])).toEqual([
      ['uc4-before-attachment.png', 'passed'],
      ['uc4-do-attachment.png', 'passed'],
      ['uc4-align-attachment.png', 'failed'],
      ['uc4-value-attachment.png', 'failed'],
      ['uc4-pass-attachment.png', 'passed'],
      ['uc4-missing-attachment.png', 'failed'],
    ])
    const page = rows.filter((r): r is Extract<StepRow, { kind: 'page' }> => r.kind === 'page')
    // The thumbnail opens the page before; the next picture is the page after, unmarked.
    expect(images.slice(0, 2).map((i) => [i.row, i.side])).toEqual([
      [page.indexOf(page[0]!) + 1, 'before'],
      [page.indexOf(page[0]!) + 1, 'after'],
    ])
    expect(images[1]!.marks).toBeNull()
    expect(images[0]!.marks).not.toBeNull()
    expect(images[5]!.marks!.boxes).toEqual([])
  })
  it('gives a step with no marks file no marks', () => {
    const row = rowOf({
      name: 'check: x',
      status: 'passed',
      message: null,
      line: 1,
      readFrom: null,
      notTested: null,
      screenshot: '/s.png',
      look: null,
    })
    expect(row).toMatchObject({ open: { href: '/s.png', marks: null } })
  })
})

const base = () => ({
  round: '0-1',
  executions: 1,
  cases: [],
  earlierRed: [],
  unreadable: [],
  running: false,
  durationMs: null,
  costUsd: null,
  keptUntil: null,
  zip: null,
  gone: false,
  onSha: [],
  stale: null,
  listed: [],
})

describe('reading marks through readAcceptance', () => {
  it('reads a -attachment.json from the disk, which a unit test with its own readText never proves', async () => {
    const dir = { isDirectory: () => true, isFile: () => false }
    const file = { isFile: () => true, isDirectory: () => false }
    const result = JSON.stringify({
      name: 'a',
      status: 'failed',
      start: 1,
      stop: 2,
      steps: [
        {
          name: 'check: x',
          status: 'failed',
          attachments: [{ name: 'marks', source: 'm-attachment.json' }],
          parameters: [],
        },
      ],
    })
    const v = `/h/runs/p/${RUN}/verify`
    const tree: Record<string, string[]> = {
      '/h/runs': ['p'],
      [v]: ['0-1'],
      [`${v}/0-1/allure-results`]: ['a-result.json', 'm-attachment.json'],
    }
    const files: Record<string, string> = {
      [`${v}/0-1/allure-results/a-result.json`]: result,
      [`${v}/0-1/allure-results/m-attachment.json`]: JSON.stringify(align),
    }
    const io = {
      home: '/h',
      readdir: async (p: string) => {
        const n = tree[p]
        if (n === undefined) throw Object.assign(new Error('gone'), { code: 'ENOENT' })
        return n.map((name) => ({ name, ...(name.includes('.') ? file : dir) }))
      },
      lstat: async (p: string) => (p.includes('.') ? file : dir),
      readFile: async (p: string) => {
        const f = files[p]
        if (f === undefined) throw Object.assign(new Error('gone'), { code: 'ENOENT' })
        return new TextEncoder().encode(f)
      },
    }
    const view = await readAcceptance(io as never, {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: () => true,
      evidence: null,
    })
    expect(view?.cases[0]?.steps[0]?.marks?.boxes).toHaveLength(2)
  })
})

describe('the drawing (#1999)', () => {
  const html = (m: StepMarks, tone: 'pass' | 'fail', shown = true) =>
    renderToStaticMarkup(<MarksLayer marks={m} tone={tone} shown={shown} />)

  it('draws a red mark and a green one, in the picture’s own pixels', () => {
    const red = html(align, 'fail')
    expect(red).toContain('viewBox="0 0 640 400"')
    expect(red).toContain('var(--fail)')
    expect(red).not.toContain('var(--pass)')
    expect(html(align, 'pass')).toContain('var(--pass)')
    // White under the colour: two rects per box.
    expect(red.match(/<rect/g)).toHaveLength(4)
  })
  it('draws a dashed line along each edge compared, and the difference as written', () => {
    const d = drawingOf(align)
    expect(d.lines).toHaveLength(2)
    expect(d.lines.every((l) => l.dashed && l.x1 === l.x2)).toBe(true)
    expect(d.labels.map((l) => l.text)).toContain('6 px')
  })
  it('numbers several boxes, and drops the names past ten', () => {
    const many = (n: number): StepMarks => ({
      ...align,
      compared: null,
      boxes: Array.from({ length: n }, (_, i) => ({ name: `row${i}`, left: i, top: 0, right: i + 1, bottom: 5 })),
    })
    expect(drawingOf(many(3)).labels.map((l) => l.text)).toEqual(['1 row0', '2 row1', '3 row2'])
    expect(
      drawingOf(many(11))
        .labels.map((l) => l.text)
        .slice(0, 2),
    ).toEqual(['1', '2'])
  })
  it('gives equal space its two distances from first, second and within', () => {
    const space: StepMarks = {
      ...align,
      boxes: [{ name: 'card', left: 100, top: 100, right: 200, bottom: 150 }],
      compared: {
        kind: 'space',
        axis: 'horizontal',
        first: 100,
        second: 440,
        within: { left: 0, top: 0, right: 640, bottom: 400 },
      },
    }
    const d = drawingOf(space)
    expect(d.labels.map((l) => l.text)).toEqual(['100 px', '440 px'])
    expect(d.lines).toHaveLength(2)
    const noWithin = drawingOf({ ...space, compared: { ...space.compared!, within: null } as never })
    expect(noWithin.labels.map((l) => l.text)).toEqual(['card'])
  })
  it('labels a lone action box with its element, and gives labels a background that follows the theme', () => {
    const a = MARK_FILES['uc4-before-marks-attachment.json'] as StepMarks
    expect(drawingOf(a).labels.map((l) => l.text)).toEqual(['the add button'])
    const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')
    expect(css).toContain('.lightbox .marks.pass .mlabel { background: var(--pass-soft)')
    expect(css).toContain('.lightbox .marks.fail .mlabel { background: var(--fail-soft)')
  })
  it('says a value as expected and found', () => {
    const v = drawingOf(MARK_FILES['uc4-value-marks-attachment.json'] as StepMarks)
    expect(v.labels[0]!.text).toBe('expected Book List (8) · found Book List (7)')
  })
  it('draws nothing for an element not found, and offers no button', () => {
    const m = MARK_FILES['uc4-missing-marks-attachment.json'] as StepMarks
    expect(html(m, 'fail')).toBe('')
    const page = renderToStaticMarkup(
      <Lightbox image={{ href: '/a.png', caption: 'c', pill: 'failed', marks: m }} onClose={() => {}} />,
    )
    expect(page).toContain('No element matched')
    expect(page).not.toContain('Hide marks')
  })
  it('draws the layer with the marks shown and hidden, and goes from one to the other', () => {
    expect(html(align, 'fail', false)).toBe('')
    expect(nextShown(true)).toBe(false)
    expect(nextShown(false)).toBe(true)
    expect(toggleLabel(true)).toBe('Hide marks')
    expect(toggleLabel(false)).toBe('Show marks')
    const open = (shown: boolean) =>
      renderToStaticMarkup(
        <Lightbox
          image={{ href: '/a.png', caption: 'c', pill: 'passed', marks: align }}
          shown={shown}
          onClose={() => {}}
        />,
      )
    expect(open(true)).toContain('Hide marks')
    expect(open(true)).toContain('<svg')
    expect(open(false)).toContain('Show marks')
    expect(open(false)).not.toContain('<svg')
    expect(open(true)).toContain('passed')
  })
  it('draws a lightbox without marks as before: no sentence line, no button', () => {
    const page = renderToStaticMarkup(<Lightbox image={{ href: '/a.png', caption: 'c' }} onClose={() => {}} />)
    expect(page).not.toContain('Hide marks')
    expect(page).not.toContain('class="says"')
  })
})
