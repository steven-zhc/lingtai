import { readFileSync } from 'node:fs'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { stoppedAtOf, whyOf } from '../src/lib/attempt-why.ts'

const spies = vi.hoisted(() => ({ loadDiff: vi.fn(), runLog: vi.fn() }))
vi.mock('../src/app/actions.ts', () => ({ loadDiff: spies.loadDiff }))
vi.mock('../src/app/landing-line.tsx', () => ({ LandingLineView: () => null }))
vi.mock('../src/app/run-log.tsx', () => ({
  RunLog: (props: { runId: string }) => {
    spies.runLog(props)
    return <div className="alogbody">the log</div>
  },
}))

import { StepRows } from '../src/app/evidence.tsx'
import type { AttemptView } from '../src/lib/task.ts'
import { Attempt } from '../test/attempt-tab.tsx'

const run = (over: Partial<AttemptView> = {}): AttemptView =>
  ({
    runId: 'pass-00000001-aaaa-bbbb-cccc-dddddddddddd',
    attempt: 1,
    at: '2026-11-01T10:00:00.000Z',
    baseSha: 'a'.repeat(40),
    headSha: 'b'.repeat(40),
    turns: 1,
    costUsd: { reportedCents: 1, reportedRuns: 1, estimates: [], unknown: 0 },
    durationMs: 1000,
    outcome: { state: 'finished', detail: null },
    files: [],
    diff: { branch: 'agent/1', files: 1, insertions: 1, deletions: 0 },
    prompt: null,
    steps: [],
    progress: null,
    review: null,
    ...over,
  }) as unknown as AttemptView

describe('opening a record entry is the only thing that reads', () => {
  it('reads nothing with no entry open', () => {
    vi.clearAllMocks()
    renderToStaticMarkup(<Attempt run={run()} />)
    expect(spies.runLog).not.toHaveBeenCalled()
    expect(spies.loadDiff).not.toHaveBeenCalled()
  })

  it('opens the recipe without reading the log or the diff', () => {
    vi.clearAllMocks()
    const detailHtml = renderToStaticMarkup(<Attempt run={run()} open="recipe" />)
    expect(detailHtml).toMatch(/aria-expanded="true"[^>]*><b>Recipe<\/b>/)
    expect(detailHtml.match(/aria-expanded="true"/g)).toHaveLength(1)
    expect(detailHtml).toContain('data-entry="recipe"')
    expect(detailHtml).not.toContain('the log')
    expect(spies.runLog).not.toHaveBeenCalled()
    expect(spies.loadDiff).not.toHaveBeenCalled()
  })

  it('mounts the log once for a running attempt, and never the diff', () => {
    vi.clearAllMocks()
    renderToStaticMarkup(<Attempt run={run({ outcome: { state: 'running', detail: null } })} />)
    expect(spies.runLog).toHaveBeenCalledTimes(1)
    expect(spies.loadDiff).not.toHaveBeenCalled()
  })

  it('says removed at landing, and not as a button', () => {
    vi.clearAllMocks()
    const html = renderToStaticMarkup(
      <Attempt run={run({ landing: { kind: 'x' } as never, outcome: { state: 'finished', detail: null } })} />,
    )
    expect(spies.runLog).not.toHaveBeenCalled()
    expect(html).toContain('removed at landing')
    expect(html).not.toMatch(/<button[^>]*><b>Run log/)
  })
})

describe('the record row’s client graph', () => {
  it('imports nothing but react', () => {
    const src = readFileSync(new URL('../src/app/record-row.tsx', import.meta.url), 'utf8')
    const from = [...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
    expect(from.every((m) => m === 'react' || m === './latch.tsx')).toBe(true)
  })
})

describe('the step rows', () => {
  const step = (name: string, state: string, actions: { name: string; state: string }[] = []) => ({
    step: name,
    planned: actions.map((a) => a.name),
    state,
    actions,
  })
  const progress = (steps: ReturnType<typeof step>[], planKnown = true) =>
    ({ since: '', now: null, planKnown, steps }) as never

  it('draws no chips when the actions are unknown', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[{ step: 'build', state: 'failed', stale: false, evidence: 'x', findings: [] }]}
        progress={null}
      />,
    )
    expect(html).toContain('build')
    expect(html).not.toContain('chips2')
  })

  it('outlines the failed action', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[{ step: 'build', state: 'failed', stale: false, evidence: 'x', findings: [] }]}
        progress={progress([step('build', 'failed', [{ name: 'test', state: 'failed' }])])}
      />,
    )
    expect(html).toContain('<span class="c2 fail">test</span>')
  })

  it('keeps the backlog note for a minor on a passing step', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[
          {
            step: 'review',
            state: 'passed',
            stale: false,
            evidence: null,
            findings: [{ file: 'a.ts', line: 1, claim: 'c', failureScenario: 's', severity: 'minor' }],
          },
        ]}
        progress={progress([step('review', 'passed', [{ name: 'review', state: 'passed' }])])}
      />,
    )
    expect(html).toContain('/backlog')
  })

  it('has only the silent line when no step has anything to say', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[]}
        progress={progress([step('claim', 'passed'), step('admit', 'passed'), step('end', 'pending')])}
      />,
    )
    expect(html).not.toContain('srow')
    expect(html).toContain('claim, admit passed with nothing to say')
  })
})

describe('the step rows keep each action’s provenance', () => {
  const v = (step: string, state: string, stale: boolean, evidence: string) =>
    ({ step, state, stale, evidence, findings: [] }) as never
  it('summarises a step by its current action, not a stale one the round did not reach', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[v('build:test', 'failed', false, 'test boom'), v('build:lint', 'failed', true, 'old lint output')]}
        progress={null}
      />,
    )
    expect(html).toContain('<span class="said1">test boom</span>')
    expect(html).toContain('build:lint, about an earlier commit')
  })
  it('says so when the only evidence is stale', () => {
    const html = renderToStaticMarkup(
      <StepRows verdicts={[v('build:lint', 'failed', true, 'old lint output')]} progress={null} />,
    )
    expect(html).toContain('old lint output · about an earlier commit')
  })
})

describe('why an attempt exists', () => {
  it('does not drop the step a finished attempt was stopped at', () => {
    expect(whyOf({ attempt: 1, outcome: { state: 'finished', detail: null }, stoppedAt: 'review' })).toBe(
      'a fresh start after attempt 1 finished, then stopped at review',
    )
  })
  it('has none for the first attempt', () => {
    expect(whyOf(null)).toBeNull()
  })
  it('names the step the previous attempt went red at', () => {
    expect(whyOf({ attempt: 2, outcome: { state: 'failed', detail: null }, stoppedAt: 'build' })).toBe(
      'a fresh start after attempt 2 went red at build',
    )
  })
  it('says a finished one finished', () => {
    expect(whyOf({ attempt: 1, outcome: { state: 'finished', detail: null }, stoppedAt: null })).toBe(
      'a fresh start after attempt 1 finished',
    )
  })
})

describe('the step an attempt stopped at', () => {
  const verdict = (step: string, state: string, stale = false) =>
    ({ step, state, stale, evidence: null, findings: [] }) as never

  it('is the did-not-finish step, not the earlier review refusal still on the same commit', () => {
    // A fixer that stopped without a new commit leaves both verdicts fresh.
    const v = [verdict('review:review', 'failed'), verdict('implement:fix', 'did-not-finish')]
    expect(stoppedAtOf(v)).toBe('implement')
  })
  it('puts a step that never ran above everything else', () => {
    const v = [verdict('review:review', 'failed'), verdict('proposed:x', 'never-ran'), verdict('merge:x', 'asked')]
    expect(stoppedAtOf(v)).toBe('proposed')
  })
  it('puts a step that asked above a refusal', () => {
    expect(stoppedAtOf([verdict('build:test', 'failed'), verdict('design:q', 'asked')])).toBe('design')
  })
  it('is the last step that failed otherwise', () => {
    expect(stoppedAtOf([verdict('build:test', 'failed', true), verdict('review:review', 'failed')])).toBe('review')
  })
  it('is the fresh build failure, not the stale review refusal recorded after it', () => {
    const v = [verdict('build:test', 'failed'), verdict('review:review', 'failed', true)]
    // Recorded in this order: a later round's build failure sits before the review it superseded.
    expect(stoppedAtOf(v)).toBe('build')
  })
  it('is null when nothing refused', () => {
    expect(stoppedAtOf([verdict('build:test', 'passed')])).toBeNull()
  })
})

describe('the step rows keep structured findings of earlier verdicts', () => {
  const finding = { file: 'a.ts', line: 1, claim: 'the claim', failureScenario: 'the scenario', severity: 'major' }
  it('shows the failure scenario of a stale action beneath the fresh one', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[
          { step: 'review:second', state: 'failed', stale: true, evidence: 'old text', findings: [finding] },
          { step: 'review:first', state: 'failed', stale: false, evidence: 'new text', findings: [] },
        ]}
        progress={null}
      />,
    )
    expect(html).toContain('the scenario')
    expect(html).toContain('review:second, about an earlier commit')
  })
  it('opens a row for a stale verdict that has findings and no evidence', () => {
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[
          { step: 'review:second', state: 'failed', stale: true, evidence: null, findings: [finding] },
          { step: 'review:first', state: 'passed', stale: false, evidence: null, findings: [] },
        ]}
        progress={null}
      />,
    )
    expect(html).toContain('the scenario')
  })
  it('summarises a same-head retry by the action that ran last', () => {
    // `steps` is in the order each action last ran: lint ran, then test was retried.
    const html = renderToStaticMarkup(
      <StepRows
        verdicts={[
          { step: 'build:lint', state: 'failed', stale: false, evidence: 'lint boom', findings: [] },
          { step: 'build:test', state: 'failed', stale: false, evidence: 'test boom', findings: [] },
        ]}
        progress={null}
      />,
    )
    expect(html).toContain('<span class="said1">test boom</span>')
  })
})
