import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { StepRows } from '../src/app/evidence.tsx'
import { readAcceptance } from '../src/lib/acceptance-read.ts'
import type { VerifyIo } from '../src/lib/verify-files.ts'

const RUN = 'pass-0123abcd-0123-4abc-8def-0123456789ab'
const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

type Node = Uint8Array | { [name: string]: Node }

/** An in-memory `VerifyIo`: the ticket's seeded results directory without touching a disk (0060 §1). */
function fake(root: Node): VerifyIo {
  const at = (path: string): Node | undefined => {
    let node: Node | undefined = root
    for (const part of path.split('/').filter((p) => p !== '')) {
      node = node instanceof Uint8Array ? undefined : node?.[part]
    }
    return node
  }
  const gone = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const isDir = (n: Node | undefined) => n !== undefined && !(n instanceof Uint8Array)
  return {
    home: '/h',
    readdir: async (p) => {
      const n = at(p)
      if (!isDir(n)) throw gone()
      return Object.entries(n as Record<string, Node>).map(([name, c]) => ({ name, isDirectory: () => isDir(c) }))
    },
    lstat: async (p) => {
      const n = at(p)
      if (n === undefined) throw gone()
      return { isFile: () => n instanceof Uint8Array, isDirectory: () => isDir(n), mtimeMs: 1_000_000 }
    },
    readFile: async (p) => {
      const n = at(p)
      if (!(n instanceof Uint8Array)) throw gone()
      return n
    },
  }
}

const result = (
  name: string,
  line: number,
  status: string,
  steps: object[] = [],
  attachments: object[] = [],
): Uint8Array =>
  enc(
    JSON.stringify({
      name,
      status,
      start: line,
      stop: line + 1,
      parameters: [{ name: 'line', value: String(line) }],
      steps,
      attachments,
    }),
  )

const step = (name: string, line: number, status: string, extra: object = {}) => ({
  name,
  status,
  parameters: [{ name: 'line', value: String(line) }],
  attachments: [],
  ...extra,
})

const tree = (dirs: Record<string, Record<string, Uint8Array>>): Node => ({
  h: {
    runs: {
      proj: {
        [RUN]: {
          verify: Object.fromEntries(Object.entries(dirs).map(([d, files]) => [d, { 'allure-results': files }])),
        },
      },
    },
  },
})

const ev = (round: number, costUsd: number | null) => ({
  type: 'RunSpent',
  data: { for: { _tag: 'Acceptance', round }, costUsd },
})

/** One failed use case among twelve, as the ticket's first Done-when asks. */
const twelve = (): Record<string, Uint8Array> => {
  const files: Record<string, Uint8Array> = {}
  for (let i = 1; i <= 11; i++) files[`p${i}-result.json`] = result(`UC${i} passes`, i * 10, 'passed')
  files['f-result.json'] = result(
    'UC12 fails',
    130,
    'failed',
    [
      step('do: open /x', 131, 'passed', { attachments: [{ name: 'screenshot', source: 'first-attachment.png' }] }),
      step('check: the title = "Merged"', 132, 'failed', {
        statusDetails: { message: 'got "Open", want = "Merged"' },
        parameters: [
          { name: 'line', value: '132' },
          { name: 'read from', value: 'heading "Open"' },
        ],
        attachments: [{ name: 'screenshot', source: 'second-attachment.png' }],
      }),
    ],
    [{ name: 'trace.zip', source: 'trace-attachment.zip' }],
  )
  files['first-attachment.png'] = new Uint8Array([1])
  files['second-attachment.png'] = new Uint8Array([2])
  return files
}

const progress = {
  steps: [{ step: 'build', state: 'failed', actions: [] }],
  planKnown: true,
} as never
const verdict = [{ step: 'build', state: 'failed', stale: false, evidence: 'the refusal text', findings: [] }]

describe('the build row with acceptance results', () => {
  it('draws the failed use case open with its line, value, element, both links, and the failing step’s screenshot', async () => {
    const view = await readAcceptance(fake(tree({ '1-1': twelve() })), {
      runId: RUN,
      events: [ev(1, 0.25), ev(1, 0.5)],
      running: false,
    })
    expect(view?.cases).toHaveLength(12)
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    // The failed use case: open, with its line, what was read, and where.
    expect(html).toMatch(/<details class="ucx red" open="">/)
    expect(html).toContain('at line 132')
    expect(html).toContain('got &quot;Open&quot;, want = &quot;Merged&quot;')
    expect(html).toContain('heading &quot;Open&quot;')
    // The thumbnail is the failing step's own screenshot, not the use case's first.
    expect(html).toContain(`/api/verify/${RUN}/1-1/second-attachment.png`)
    expect(html).not.toContain('first-attachment.png')
    expect(html).toContain(
      `/trace/index.html?trace=${encodeURIComponent(`/api/verify/${RUN}/1-1/trace-attachment.zip`)}`,
    )
    expect(html).toContain(`/api/verify/${RUN}/1-1/allure-results.zip`)
    expect(html).toContain('allure-results.zip ↓')
    expect(html).toContain('trace ↗')
    expect(html).toContain('$0.75')
    // The eleven passed are one closed line, and the refusal's own text stays.
    expect(html).toMatch(/<details class="passed"><summary>11 passed of 12<\/summary>/)
    expect(html).not.toMatch(/<details class="passed" open/)
    expect(html).toContain('acceptance 11 of 12 passed · UC12 fails red at line 132')
    expect(html).toContain('the refusal text')
  })

  it('says the directory is gone, with no links and no thumbnail, when the log shows it existed', async () => {
    const view = await readAcceptance(fake({ h: { runs: {} } }), { runId: RUN, events: [ev(2, 1)], running: false })
    expect(view?.gone).toBe(true)
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('acceptance results removed after thirty days')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('allure-results.zip')
    expect(await readAcceptance(fake({ h: { runs: {} } }), { runId: RUN, events: [], running: false })).toBeNull()
  })

  it('names an unparsable result and never draws 0 of 0', async () => {
    const files = { 'torn-result.json': enc('{"name": "UC1", "sta') }
    const done = await readAcceptance(fake(tree({ '1-1': files })), { runId: RUN, events: [], running: false })
    expect(done?.unreadable.map((u) => u.file)).toEqual(['torn-result.json'])
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={done} />)
    expect(html).toContain('1 result could not be read: <code>torn-result.json</code>')
    expect(html).not.toContain('0 of 0')
    // While the step runs it may be half written: skipped, and said nowhere.
    const live = await readAcceptance(fake(tree({ '1-1': files })), { runId: RUN, events: [], running: true })
    expect(live?.unreadable).toEqual([])
  })

  it('draws only the newest execution: an earlier torn directory is not a result of its own', async () => {
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': { 'torn-result.json': enc('{') },
          '1-2': { 'a-result.json': result('UC1', 3, 'passed') },
        }),
      ),
      { runId: RUN, events: [], running: false },
    )
    expect(view?.round).toBe('1-2')
    expect(view?.executions).toBe(2)
    expect(view?.unreadable).toEqual([])
    expect(view?.cases.map((c) => c.name)).toEqual(['UC1'])
  })

  it('reads a result written before #1651, which has no line or element', async () => {
    const old = enc(
      JSON.stringify({
        name: 'UC1',
        status: 'failed',
        start: 1,
        stop: 2,
        steps: [{ name: 'check: x = "y"', status: 'failed', statusDetails: { message: 'got "z"' } }],
      }),
    )
    const view = await readAcceptance(fake(tree({ '1-1': { 'o-result.json': old } })), {
      runId: RUN,
      events: [],
      running: false,
    })
    expect(view?.cases[0]?.failed).toMatchObject({ line: null, readFrom: null, message: 'got "z"' })
  })

  it('draws a broken use case in the refusal style, never red, and a look as an observation', async () => {
    const files = {
      'b-result.json': result('UC1', 3, 'broken', [
        step('look: the card', 4, 'passed', {
          attachments: [
            { name: 'verdict', source: 'v-attachment.txt' },
            { name: 'reason', source: 'r-attachment.txt' },
          ],
        }),
        step('do: click', 5, 'broken', { statusDetails: { message: 'the browser died' } }),
      ]),
      'v-attachment.txt': enc('NO'),
      'r-attachment.txt': enc('the card is blank'),
    }
    const view = await readAcceptance(fake(tree({ '1-1': files })), { runId: RUN, events: [], running: false })
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('<details class="ucx hold" open="">')
    expect(html).not.toContain('ucx red')
    expect(html).toContain('could not run')
    expect(html).toContain('with an observation')
    expect(html).toContain('NO: the card is blank')
  })

  it('keeps the build row, and says why, when the read failed', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={verdict as never}
        progress={progress}
        acceptanceProblem="The acceptance results could not be read: EACCES"
      />,
    )
    expect(html).toContain('could not be read: EACCES')
    expect(html).toContain('the refusal text')
  })
})
