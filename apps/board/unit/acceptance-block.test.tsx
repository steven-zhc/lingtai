import { evidenceOfRed, headMovedSinceBuild } from '@lingtai/domain'
import { caseKeyOf } from '@lingtai/domain'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { StepRows } from '../src/app/evidence.tsx'
import { readAcceptance, resultsExist } from '../src/lib/acceptance-read.ts'
import {
  acceptanceLine,
  currentBuildVerdicts,
  onThisCommit,
  parseResult,
  stillBlocked,
} from '../src/lib/acceptance-view.ts'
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
          verify: Object.fromEntries(
            Object.entries(dirs).map(([d, { commit, ...files }]) => [
              d,
              { 'allure-results': files, ...(commit === undefined ? {} : { commit }) },
            ]),
          ),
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
      onThisCommit: () => true,
      evidence: null,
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
    expect(html).toContain('export allure-results.zip')
    expect(html).toContain('trace ↗')
    expect(html).toContain('$0.75')
    // The eleven passed are one closed line, and the refusal's own text stays.
    expect(html).toMatch(/<details class="passed"><summary>11 passed of 12<\/summary>/)
    expect(html).not.toMatch(/<details class="passed" open/)
    expect(html).toContain('acceptance 11 of 12 passed · UC12 fails red at line 132')
    expect(html).toContain('the refusal text')
  })

  it('never draws the screenshot of a failed given: step, which is a blank page and not the use case', async () => {
    const view = await readAcceptance(
      fake(
        tree({
          '0-1': {
            'g-result.json': result('UC3 seeds', 30, 'broken', [
              step('given: a ticket', 31, 'broken', {
                statusDetails: { message: 'the seed failed' },
                attachments: [{ name: 'screenshot', source: 'given-blank-attachment.png' }],
              }),
            ]),
            'given-blank-attachment.png': new Uint8Array([3]),
          },
        }),
      ),
      { runId: RUN, events: [ev(0, 1)], running: false, onThisCommit: () => true, evidence: null },
    )
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('the seed failed')
    expect(html).not.toContain('given-blank-attachment.png')
    expect(html).not.toContain('<img')
  })

  it('knows whether the run has a results directory from the disk alone, not from any spend', async () => {
    expect(await resultsExist(fake(tree({ '0-1': { 'p-result.json': result('UC1', 1, 'passed') } })), RUN)).toBe(true)
    expect(await resultsExist(fake({ h: { runs: { proj: { [RUN]: { verify: {} } } } } }), RUN)).toBe(false)
    expect(await resultsExist(fake({ h: { runs: {} } }), RUN)).toBe(false)
  })

  it('says the directory is gone, with no links and no thumbnail, when the log shows it existed', async () => {
    const view = await readAcceptance(fake({ h: { runs: {} } }), {
      runId: RUN,
      events: [ev(2, 1)],
      running: false,
      onThisCommit: () => true,
      evidence: null,
    })
    expect(view?.gone).toBe(true)
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('acceptance results removed after thirty days')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('allure-results.zip')
    expect(
      await readAcceptance(fake({ h: { runs: {} } }), {
        runId: RUN,
        events: [],
        running: false,
        onThisCommit: () => true,
        evidence: null,
      }),
    ).toBeNull()
  })

  it('names an unparsable result and never draws 0 of 0', async () => {
    const files = { 'torn-result.json': enc('{"name": "UC1", "sta') }
    const done = await readAcceptance(fake(tree({ '1-1': files })), {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: () => true,
      evidence: null,
    })
    expect(done?.unreadable.map((u) => u.file)).toEqual(['torn-result.json'])
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={done} />)
    expect(html).toContain('1 result could not be read: <code>torn-result.json</code>')
    expect(html).not.toContain('0 of 0')
    // While the step runs it may be half written: still said by name, and said to be still being written.
    const live = await readAcceptance(fake(tree({ '1-1': files })), {
      runId: RUN,
      events: [],
      running: true,
      onThisCommit: () => true,
      evidence: null,
    })
    expect(live?.unreadable.map((u) => u.file)).toEqual(['torn-result.json'])
    expect(
      renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={live} />),
    ).toContain('could not be read yet (the run is still writing it)')
    // One complete result beside one torn one is never 'N of N passed' alone.
    const mixed = await readAcceptance(
      fake(tree({ '1-1': { ...files, 'a-result.json': result('UC1', 3, 'passed') } })),
      { runId: RUN, events: [], running: true, onThisCommit: () => true, evidence: null },
    )
    expect(mixed?.cases).toHaveLength(1)
    expect(mixed?.unreadable).toHaveLength(1)
    expect(acceptanceLine(mixed!)).toBe('acceptance 1 of 1 passed · 1 unreadable')
  })

  it('says an earlier execution’s torn result by its directory, and never as a result of its own', async () => {
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': { 'torn-result.json': enc('{') },
          '1-2': { 'a-result.json': result('UC1', 3, 'passed') },
        }),
      ),
      { runId: RUN, events: [], running: false, onThisCommit: () => true, evidence: null },
    )
    expect(view?.round).toBe('1-2')
    expect(view?.executions).toBe(2)
    expect(view?.unreadable.map((u) => u.file)).toEqual(['1-1/torn-result.json'])
    expect(view?.cases.map((c) => c.name)).toEqual(['UC1'])
  })

  it('keeps a use case that failed on the first run and passed on the rerun, with its own screenshot and trace', async () => {
    const red = result(
      'UC1',
      3,
      'failed',
      [
        step('check: x = "y"', 4, 'failed', {
          statusDetails: { message: 'got "z"' },
          attachments: [{ name: 'screenshot', source: 'shot-attachment.png' }],
        }),
      ],
      [{ name: 'trace.zip', source: 'tr-attachment.zip' }],
    )
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': { 'a-result.json': red, 'shot-attachment.png': new Uint8Array([1]) },
          '1-2': { 'a-result.json': result('UC1', 3, 'passed') },
        }),
      ),
      { runId: RUN, events: [], running: false, onThisCommit: () => true, evidence: null },
    )
    expect(view?.earlierRed.map((c) => [c.name, c.earlier])).toEqual([['UC1', '1-1']])
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('red on the first run, not on the rerun at line 4')
    expect(html).toContain(`/api/verify/${RUN}/1-1/shot-attachment.png`)
    expect(html).toContain('acceptance 1 of 1 passed · UC1 red on the first run at line 4')
  })

  it('does not present an earlier fix round’s results as this commit’s', async () => {
    const files = { 'a-result.json': result('UC1', 3, 'passed'), commit: enc('A\n') }
    const view = await readAcceptance(fake(tree({ '1-1': files })), {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: (sha) => sha === 'B',
      evidence: null,
    })
    expect(view?.stale).toEqual({ round: 1, onSha: 'A', now: null })
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('acceptance of an earlier commit (round 1): 1 of 1 passed')
    expect(html).not.toContain('acceptance 1 of 1 passed')
    expect(html).toContain('These results are of round 1, on A — an earlier commit than this one:')
    const now = await readAcceptance(fake(tree({ '2-1': { ...files, commit: enc('B') } })), {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: (sha) => sha === 'B',
      evidence: null,
    })
    expect(now?.stale).toBeNull()
  })

  it('draws the use case lines from the refusal’s text when the directory is gone', async () => {
    const evidence = evidenceOfRed(
      'x.uc',
      [
        {
          name: 'UC12 fails',
          line: 130,
          message: null,
          steps: [
            {
              line: 132,
              name: 'check: the title = "Merged"',
              status: 'failed',
              message: 'got "Open"',
              screenshot: '/x.png',
            },
          ],
        },
      ],
      false,
    )
    const view = await readAcceptance(fake({ h: { runs: {} } }), {
      runId: RUN,
      events: [ev(2, 1)],
      running: false,
      onThisCommit: () => true,
      evidence,
    })
    expect(view?.gone).toBe(true)
    expect(view?.cases.map((c) => [c.name, c.failed?.line, c.failed?.message])).toEqual([
      ['UC12 fails', 132, 'got "Open"'],
    ])
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('UC12 fails')
    expect(html).toContain('at line 132')
    expect(html).toContain('got &quot;Open&quot;')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('allure-results.zip')
    // A directory without allure-results is gone too, and reads the same text.
    const bare = fake({ h: { runs: { proj: { [RUN]: { verify: { '2-1': {} } } } } } })
    const noResults = await readAcceptance(bare, {
      runId: RUN,
      events: [ev(2, 1)],
      running: false,
      onThisCommit: () => true,
      evidence,
    })
    expect(noResults?.cases).toHaveLength(1)
  })

  it('opens a passed use case’s observation with its verdict and reason', async () => {
    const files = {
      'p-result.json': result('UC1', 3, 'passed', [
        step('look: the card', 4, 'passed', {
          attachments: [
            { name: 'verdict', source: 'v-attachment.txt' },
            { name: 'reason', source: 'r-attachment.txt' },
          ],
        }),
      ]),
      'v-attachment.txt': enc('NO'),
      'r-attachment.txt': enc('the card is blank'),
    }
    const view = await readAcceptance(fake(tree({ '1-1': files })), {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: () => true,
      evidence: null,
    })
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toMatch(/<details class="passed">.*<details class="look"><summary>the observation<\/summary>/)
    expect(html).toContain('NO: the card is blank')
  })

  it('says a broken use case with no failed step in the refusal style, never the failure colour', async () => {
    const files = {
      'b-result.json': enc(
        JSON.stringify({
          name: 'UC1',
          status: 'broken',
          start: 1,
          stop: 2,
          statusDetails: { message: 'the browser never started' },
          steps: [],
        }),
      ),
    }
    const view = await readAcceptance(fake(tree({ '1-1': files })), {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: () => true,
      evidence: null,
    })
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('<p class="hold">the browser never started</p>')
    expect(html).not.toContain('<p class="no">the browser never started</p>')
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
      onThisCommit: () => true,
      evidence: null,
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
    const view = await readAcceptance(fake(tree({ '1-1': files })), {
      runId: RUN,
      events: [],
      running: false,
      onThisCommit: () => true,
      evidence: null,
    })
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

describe('whose commit the results are', () => {
  const v = (plugin: string, onSha: string) => ({ step: `build:${plugin}`, plugin, onSha })
  const base = { headSha: 'A', running: false, headMoved: false, resultsSha: 'A' as string | null | undefined }
  it('is the commit the directory recorded, which a verify verdict must also be about', () => {
    expect(onThisCommit({ ...base, verdicts: [v('run', 'A'), v('verify', 'A')] })).toBe(true)
  })
  it('is the merged head’s when the reducer’s headSha was never moved by a clean base merge', () => {
    // headSha is still A, but the repeated build wrote its results on B and every verdict says B.
    const verdicts = [v('run', 'B'), v('verify', 'B')]
    expect(onThisCommit({ ...base, resultsSha: 'B', verdicts })).toBe(true)
    expect(onThisCommit({ ...base, resultsSha: undefined, verdicts })).toBe(true)
  })
  it('is not the head after a clean base merge, when a build command before verify failed on the merged head', () => {
    expect(onThisCommit({ ...base, verdicts: [v('run', 'B'), v('verify', 'A')] })).toBe(false)
  })
  it('is not a verify verdict that wrote no directory: the earlier directory recorded another commit', () => {
    expect(onThisCommit({ ...base, headSha: 'B', verdicts: [v('verify', 'B')] })).toBe(false)
  })
  it('is never a directory that recorded no commit; gone is judged by the verdicts alone', () => {
    expect(onThisCommit({ ...base, resultsSha: null, verdicts: [v('verify', 'A')] })).toBe(false)
    expect(onThisCommit({ ...base, resultsSha: undefined, verdicts: [v('verify', 'A')] })).toBe(true)
    expect(onThisCommit({ ...base, resultsSha: undefined, verdicts: [] })).toBe(false)
  })
  it('is not the previous build’s results while the next build runs, whatever the retained verdicts say', () => {
    // Head moved to B and B's build started; the verdicts on A are still the state's until StepEnded.
    const verdicts = [v('run', 'A'), v('verify', 'A')]
    expect(onThisCommit({ ...base, running: true, headSha: 'B', resultsSha: 'A', verdicts })).toBe(false)
  })
  it('is this commit’s while the build runs only where the head is the commit the directory recorded', () => {
    expect(
      onThisCommit({ ...base, running: true, headSha: 'A', resultsSha: 'A', verdicts: [v('verify', 'old')] }),
    ).toBe(true)
    expect(onThisCommit({ ...base, running: true, headSha: null, resultsSha: 'A', verdicts: [] })).toBe(false)
  })
  it('is not a build the fixer’s next head has not been through, whether or not the directory is there', () => {
    // Build and acceptance pass on A; review asks for changes; the fixer produces B and stops before another build.
    const verdicts = [v('run', 'A'), v('verify', 'A')]
    const events = [
      { type: 'RunProducedDiff', data: { headSha: 'A' } },
      { type: 'StepEnded', data: { outcome: { step: 'build' } } },
      { type: 'RunProducedDiff', data: { headSha: 'B' } },
    ]
    const headMoved = headMovedSinceBuild(events)
    expect(headMoved).toBe(true)
    expect(onThisCommit({ ...base, headSha: 'B', headMoved, resultsSha: 'A', verdicts })).toBe(false)
    expect(onThisCommit({ ...base, headSha: 'B', headMoved, resultsSha: undefined, verdicts })).toBe(false)
    expect(currentBuildVerdicts(verdicts, headMoved)).toEqual([])
  })
})

describe('whether a head was produced after the build', () => {
  const diff = (headSha: string) => ({ type: 'RunProducedDiff', data: { headSha } })
  const built = { type: 'StepEnded', data: { outcome: { step: 'build' } } }
  it('is not so once the next build has ended on the new head', () => {
    expect(headMovedSinceBuild([diff('A'), built, diff('B'), built])).toBe(false)
  })
  it('is not so for a clean base merge, which appends no head', () => {
    expect(headMovedSinceBuild([diff('A'), built])).toBe(false)
  })
  it('is not so where no build has ended', () => {
    expect(headMovedSinceBuild([diff('A'), diff('B')])).toBe(false)
  })
  it('is so for a head only the completion proposal named', () => {
    expect(headMovedSinceBuild([diff('A'), built, { type: 'RunProposedCompletion', data: { headSha: 'C' } }])).toBe(
      true,
    )
  })
  it('is not so where a late head names the commit the build ran on, though the reducer remembered another', () => {
    const builtOnB = { type: 'StepEnded', data: { outcome: { step: 'build', actions: [{ onSha: 'B' }] } } }
    expect(headMovedSinceBuild([diff('A'), builtOnB, diff('B')])).toBe(false)
    expect(headMovedSinceBuild([diff('A'), builtOnB, diff('C')])).toBe(true)
    expect(headMovedSinceBuild([diff('A'), builtOnB])).toBe(false)
  })
  it('keeps the refusal’s text only of verdicts about one commit and no later head', () => {
    const a = { step: 'build:run', plugin: 'run', onSha: 'B', evidence: 'x' }
    const b = { step: 'build:verify', plugin: 'verify', onSha: 'B', evidence: 'y' }
    expect(currentBuildVerdicts([a, b], false)).toEqual([a, b])
    expect(currentBuildVerdicts([a, { ...b, onSha: 'A' }], false)).toEqual([])
    expect(currentBuildVerdicts([a, b], true)).toEqual([])
  })
})

describe('a use case is told from another by its line, never by its title', () => {
  const dup = (status: string) => ({
    'a-result.json': result('Same title', 3, status),
    'b-result.json': result('Same title', 9, status === 'failed' ? 'passed' : status),
  })
  it('keeps the first of two same-titled use cases red on the first run when the second passed there', async () => {
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': dup('failed'),
          '1-2': {
            'a-result.json': result('Same title', 3, 'passed'),
            'b-result.json': result('Same title', 9, 'passed'),
          },
        }),
      ),
      { runId: RUN, events: [], running: false, onThisCommit: () => true, evidence: null },
    )
    expect(view?.earlierRed.map((c) => [c.line, c.earlier])).toEqual([[3, '1-1']])
    const html = renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)
    expect(html).toContain('red on the first run')
    expect(html).toContain('UC1')
    expect(html).toContain('acceptance 2 of 2 passed · Same title red on the first run at line 3')
  })
  it('compares a failure with the same use case’s own earlier failure, not with its namesake’s', async () => {
    const red = (line: number, message: string) =>
      result('Same title', line, 'failed', [step('check: x = "y"', line + 1, 'failed', { statusDetails: { message } })])
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': { 'a-result.json': red(3, 'got "p"'), 'b-result.json': red(9, 'got "q"') },
          '1-2': { 'a-result.json': red(3, 'got "p"'), 'b-result.json': red(9, 'got "r"') },
        }),
      ),
      { runId: RUN, events: [], running: false, onThisCommit: () => true, evidence: null },
    )
    expect(view?.cases.map((c) => [c.line, c.sameAsBefore])).toEqual([
      [3, true],
      [9, false],
    ])
  })
  it('tells results that carry no line apart by their turn', async () => {
    const old = (name: string, start: number, status: string) =>
      enc(JSON.stringify({ name, status, start, stop: start + 1, steps: [] }))
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': { 'a-result.json': old('T', 1, 'failed'), 'b-result.json': old('T', 5, 'passed') },
          '1-2': { 'a-result.json': old('T', 1, 'passed'), 'b-result.json': old('T', 5, 'passed') },
        }),
      ),
      { runId: RUN, events: [], running: false, onThisCommit: () => true, evidence: null },
    )
    expect(view?.cases.map((c) => c.key)).toEqual(['T#1', 'T#2'])
    expect(view?.earlierRed.map((c) => c.key)).toEqual(['T#1'])
  })
})

describe('a result file whose JSON is not a result', () => {
  const none = () => null
  it('is said as unreadable, by its own file, for every malformed shape', () => {
    for (const body of [
      { name: 'n', status: 'passed', steps: [null] },
      { name: 'n', status: 'passed', steps: 'x' },
      { name: 'n', status: 'passed', parameters: {} },
      { name: 'n', status: 'passed', attachments: [1] },
      { name: 'n', status: 'passed', statusDetails: 'x' },
      { name: 'n', status: 'passed', steps: [{ name: 's', parameters: {} }] },
      { name: 'n', status: 'passed', steps: [{ name: 's', attachments: 'x' }] },
    ]) {
      expect(parseResult(JSON.stringify(body), none, none).ok).toBe(false)
    }
  })
  it('leaves the valid use cases beside it drawn, and names the file', async () => {
    const view = await readAcceptance(
      fake(
        tree({
          '1-1': {
            'good-result.json': result('UC1', 3, 'passed'),
            'bad-result.json': enc(JSON.stringify({ name: 'n', status: 'passed', steps: [null] })),
            'bad2-result.json': enc(JSON.stringify({ name: 'n', status: 'passed', parameters: {} })),
          },
        }),
      ),
      { runId: RUN, events: [], running: false, onThisCommit: () => true, evidence: null },
    )
    expect(view?.cases.map((c) => c.name)).toEqual(['UC1'])
    expect(view?.unreadable.map((u) => u.file)).toEqual(['bad-result.json', 'bad2-result.json'])
  })
})

const FULL = 'e92ea5d0000000000000000000000000000000aa'
const HEAD = '78ed5a00000000000000000000000000000000bb'
const OLD = 'a1b2c3d0000000000000000000000000000000cc'
const build = (round: number, verifyOnSha: string, tag = 'Completed') => ({
  type: 'StepEnded',
  data: {
    outcome: {
      step: 'build',
      round,
      actions: [
        { plugin: 'run', yields: 'verdict', onSha: 'ffffffffff', result: { _tag: 'Completed' } },
        { plugin: 'verify', yields: 'verdict', onSha: verifyOnSha, result: { _tag: tag } },
      ],
    },
  },
})
const input = (over: Partial<Parameters<typeof readAcceptance>[1]> = {}) => ({
  runId: RUN,
  events: [],
  running: false,
  onThisCommit: () => true,
  evidence: null,
  ...over,
})
const passed = { 'a-result.json': result('UC1', 3, 'passed') }
const html = (view: Awaited<ReturnType<typeof readAcceptance>>) =>
  renderToStaticMarkup(<StepRows verdicts={verdict as never} progress={progress} acceptance={view} />)

describe('the commit the results ran on (#1849)', () => {
  it('names the directory’s own commit on the facts line, in 7 characters', async () => {
    const view = await readAcceptance(fake(tree({ '1-1': { ...passed, commit: enc(`${FULL}\n`) } })), input())
    expect(view?.onSha).toEqual(['e92ea5d'])
    expect(html(view)).toContain('acceptance 1 of 1 passed · on e92ea5d')
  })

  it('names both commits in the earlier-commit note, and drops the parenthesis without a head', async () => {
    const files = { ...passed, commit: enc(FULL) }
    const stale = input({ onThisCommit: () => false, head: HEAD })
    const view = await readAcceptance(fake(tree({ '5-1': files })), stale)
    expect(view?.stale).toEqual({ round: 5, onSha: 'e92ea5d', now: '78ed5a0' })
    expect(html(view)).toContain(
      'These results are of round 5, on e92ea5d — an earlier commit than this one (78ed5a0): this commit&#x27;s build has not written any yet.',
    )
    const noHead = await readAcceptance(fake(tree({ '5-1': files })), { ...stale, head: null })
    expect(html(noHead)).toContain('an earlier commit than this one: this commit')
    expect(html(noHead)).not.toContain('(78ed5a0)')
  })

  it('falls back to the verify action’s onSha when the directory recorded no commit', async () => {
    const view = await readAcceptance(fake(tree({ '2-1': passed })), input({ events: [build(2, FULL)] }))
    expect(view?.onSha).toEqual(['e92ea5d'])
    expect(html(view)).toContain(' · on e92ea5d')
  })

  it('does not give the newest execution an earlier one’s commit, and judges freshness on the fallback', async () => {
    const mixed = await readAcceptance(
      fake(tree({ '2-1': { ...passed, commit: enc(OLD) }, '2-2': passed })),
      input({ events: [build(2, FULL)] }),
    )
    expect(mixed?.onSha).toEqual(['a1b2c3d', 'e92ea5d'])
    const none = await readAcceptance(
      fake(tree({ '2-1': { ...passed, commit: enc(OLD) }, '2-2': passed })),
      input({ events: [] }),
    )
    expect(none?.onSha).toEqual(['a1b2c3d'])
    // Freshness is the directory's own record: a fallback sha never proves the results are this commit's.
    const stale = await readAcceptance(
      fake(tree({ '2-1': { ...passed, commit: enc(OLD) }, '2-2': passed })),
      input({ events: [build(2, FULL)], onThisCommit: (sha) => sha === FULL, head: FULL }),
    )
    expect(stale?.stale).not.toBeNull()
    // A round still running: the round's last outcome is the previous invocation's, so it names nothing and proves nothing.
    const running = await readAcceptance(
      fake(tree({ '2-1': passed })),
      input({ events: [build(2, FULL)], running: true, onThisCommit: (sha) => sha === FULL, head: FULL }),
    )
    expect(running?.onSha).toEqual([])
    expect(running?.stale).not.toBeNull()
    const ended = await readAcceptance(
      fake(tree({ '2-1': passed })),
      input({ events: [build(2, FULL)], onThisCommit: (sha) => sha === FULL, head: FULL }),
    )
    expect(ended?.onSha).toEqual(['e92ea5d'])
    expect(ended?.stale).not.toBeNull()
  })

  it('falls back the same way when the directory is gone', async () => {
    const view = await readAcceptance(
      fake({ h: { runs: {} } }),
      input({
        events: [{ type: 'RunSpent', data: { for: { _tag: 'Acceptance', round: 2 }, costUsd: 0.1 } }, build(2, FULL)],
      }),
    )
    expect(view?.gone).toBe(true)
    expect(view?.onSha).toEqual(['e92ea5d'])
  })

  it('takes nothing from a verify that was not reached or never started, and nothing from an empty onSha', async () => {
    for (const tag of ['NotReached', 'NeverStarted'])
      expect(
        (await readAcceptance(fake(tree({ '2-1': passed })), input({ events: [build(2, FULL, tag)] })))?.onSha,
      ).toEqual([])
    const blank = await readAcceptance(
      fake(tree({ '2-1': { ...passed, commit: enc('') } })),
      input({ events: [build(2, '')] }),
    )
    expect(blank?.onSha).toEqual([])
    expect(html(blank)).not.toContain(' · on ')
  })

  it('names each commit of a rerun, oldest first, and one where they agree', async () => {
    const two = await readAcceptance(
      fake(tree({ '1-1': { ...passed, commit: enc(OLD) }, '1-2': { ...passed, commit: enc(FULL) } })),
      input(),
    )
    expect(two?.onSha).toEqual(['a1b2c3d', 'e92ea5d'])
    expect(html(two)).toContain(' · on a1b2c3d, then e92ea5d')
    const same = await readAcceptance(
      fake(tree({ '1-1': { ...passed, commit: enc(FULL) }, '1-2': { ...passed, commit: enc(FULL) } })),
      input(),
    )
    expect(same?.onSha).toEqual(['e92ea5d'])
  })

  it('does not put the commit in the acceptance summary the build row’s collapsed line uses', () => {
    const view = { onSha: ['e92ea5d'], stale: null, cases: [], unreadable: [], gone: false, running: false } as never
    expect(acceptanceLine(view)).not.toContain('e92ea5d')
  })
})

describe('the two about-an-earlier-commit lines (#1849)', () => {
  const stale = (step: string, onSha: string | null, evidence: string) =>
    ({ step, state: 'failed', stale: true, onSha, evidence, findings: [] }) as never
  it('name the commit, each once and oldest first, and stay as they were where none is known', () => {
    const out = renderToStaticMarkup(
      <StepRows
        verdicts={[stale('review:a', OLD, 'one'), stale('review:b', FULL, 'two'), stale('review:c', FULL, 'three')]}
        progress={null}
      />,
    )
    expect(out).toContain('three · about an earlier commit, a1b2c3d, then e92ea5d')
    const none = renderToStaticMarkup(<StepRows verdicts={[stale('review:a', '', 'one')]} progress={null} />)
    expect(none).toContain('one · about an earlier commit<')
  })
  it('name the commit on the labelled note under a fresh verdict', () => {
    const fresh = {
      step: 'review:z',
      state: 'passed',
      stale: false,
      onSha: HEAD,
      evidence: 'ok',
      findings: [],
    } as never
    const out = renderToStaticMarkup(
      <StepRows verdicts={[fresh, stale('review:old', FULL, 'old text')]} progress={null} />,
    )
    expect(out).toContain('review:old, about an earlier commit, e92ea5d:')
  })
})

describe("the build row says the lines read as the tooling's, with a way to report them (#1991)", () => {
  const progress = { steps: [{ step: 'build', state: 'failed' }] } as never
  it("opens the bug form in a new tab for Lingtai's fault and has no anchor for a seed", () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[]}
        progress={progress}
        acceptanceProblem="x"
        blocked={[
          {
            words: 'line 3 was not checked. This is a fault in Lingtai',
            link: 'https://github.com/steven-zhc/lingtai/issues/new?template=bug.yml&title=t',
          },
          { words: "line 4 was not checked: a seed of the project's failed", link: null },
        ]}
      />,
    )
    expect(html).toContain('line 3 was not checked')
    expect(html).toMatch(
      /<a href="https:\/\/github\.com\/steven-zhc\/lingtai\/issues\/new\?template=bug\.yml&amp;title=t" target="_blank" rel="noreferrer">Report it to Lingtai<\/a>/,
    )
    expect(html.match(/Report it to Lingtai/g)).toHaveLength(1)
  })
})

describe('a blocked line is said only while its own step still fails (#1991)', () => {
  const step = (name: string, status: string) => ({ name, status }) as never
  const cases = [
    {
      name: 'UC',
      steps: [step('check: a', 'passed'), step('check: b', 'failed'), step('check: c', 'failed')],
    },
  ] as never
  it('line 12 now passes while line 14 still fails: only 14 stays, though the case is failed', () => {
    expect(stillBlocked({ useCase: 'UC', sentence: 'check: b', stepIndex: 1 }, cases)).toBe(true)
    expect(stillBlocked({ useCase: 'UC', sentence: 'check: a', stepIndex: 0 }, cases)).toBe(false)
    expect(stillBlocked({ useCase: 'Other', sentence: 'check: b', stepIndex: 1 }, cases)).toBe(false)
  })

  it('a same-titled, same-worded case of other steps is not this case, though its step at the index fails', () => {
    const mine = [step('check: a', 'passed'), step('check: b', 'failed')]
    const twin = [step('check: a', 'failed'), step('check: b', 'failed'), step('check: c', 'passed')]
    const caseKey = caseKeyOf({ name: 'UC', steps: mine as never })
    const line = { useCase: 'UC', sentence: 'check: b', stepIndex: 1, caseKey }
    expect(stillBlocked(line, [{ name: 'UC', steps: twin }] as never)).toBe(false)
    expect(
      stillBlocked(line, [
        { name: 'UC', steps: twin },
        { name: 'UC', steps: mine },
      ] as never),
    ).toBe(true)
    const passed = { ...line, sentence: 'check: a', stepIndex: 0, caseKey }
    expect(
      stillBlocked(passed, [
        { name: 'UC', steps: twin },
        { name: 'UC', steps: mine },
      ] as never),
    ).toBe(false)
  })

  it('a case rebuilt from the refusal (no steps) is still blocked by the failed step it kept', () => {
    const rebuilt = [{ name: 'UC', steps: [], failed: step('check: b', 'failed'), caseKey: 'k1' }] as never
    const line = { useCase: 'UC', sentence: 'check: b', stepIndex: 1, caseKey: 'k1' }
    expect(stillBlocked(line, rebuilt)).toBe(true)
    expect(stillBlocked({ ...line, caseKey: 'other' }, rebuilt)).toBe(false)
    expect(stillBlocked({ ...line, sentence: 'check: a' }, rebuilt)).toBe(false)
  })

  it('a rebuilt case keeps every failed step: a later one still links', () => {
    const rebuilt = [
      {
        name: 'UC',
        steps: [],
        failed: step('check: b', 'failed'),
        failedAll: [step('check: b', 'failed'), step('check: c', 'failed')],
        caseKey: 'k1',
      },
    ] as never
    expect(stillBlocked({ useCase: 'UC', sentence: 'check: c', stepIndex: 2, caseKey: 'k1' }, rebuilt)).toBe(true)
  })

  it('a shorter same-titled case with another key is not the original, though the index is past its steps', () => {
    const orig = [step('check: a', 'passed'), step('check: b', 'passed'), step('check: c', 'passed')]
    const short = [step('check: x', 'passed'), step('check: c', 'failed')]
    const caseKey = caseKeyOf({ name: 'UC', steps: orig as never })
    const line = { useCase: 'UC', sentence: 'check: c', stepIndex: 2, caseKey }
    expect(stillBlocked(line, [{ name: 'UC', steps: orig }] as never)).toBe(false)
    expect(stillBlocked(line, [{ name: 'UC', steps: short }] as never)).toBe(false)
    expect(
      stillBlocked(line, [
        { name: 'UC', steps: orig },
        { name: 'UC', steps: short },
      ] as never),
    ).toBe(false)
  })

  it('where the results have fewer steps than the index, any step of the case is looked at', () => {
    const short = [{ name: 'UC', steps: [step('check: b', 'failed')] }] as never
    expect(stillBlocked({ useCase: 'UC', sentence: 'check: b', stepIndex: 2 }, short)).toBe(true)
    expect(stillBlocked({ useCase: 'UC', sentence: 'check: z', stepIndex: 2 }, short)).toBe(false)
  })
})
