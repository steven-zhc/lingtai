import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { AttemptTab } from '../src/app/attempt-tab.tsx'
import { AttemptStepper } from '../src/app/record-tab-row.tsx'
import type { AttemptTabDetail, AttemptView, StandingView } from '../src/lib/task.ts'

const run = (attempt: number, over: Partial<AttemptView> = {}): AttemptView =>
  ({
    runId: `pass-0000000${attempt}-aaaa-bbbb-cccc-dddddddddddd`,
    attempt,
    at: '2026-11-01T10:00:00.000Z',
    baseSha: 'a'.repeat(40),
    headSha: 'b'.repeat(40),
    configHash: null,
    turns: 12,
    costUsd: { reportedCents: 438, reportedRuns: 1, estimates: [], unknown: 0 },
    durationMs: 60_000,
    outcome: { state: 'finished', detail: null },
    files: [{ path: 'apps/board/a.ts', op: 'edit' }],
    diff: { branch: 'agent/885', files: 1, insertions: 3, deletions: 1 },
    prompt: { version: 'ticket@1', bytes: 1234, text: 'do the thing' },
    awaitingSha: null,
    steps: [],
    progress: null,
    review: null,
    ...over,
  }) as unknown as AttemptView

const standing = (over: Partial<StandingView> = {}): StandingView =>
  ({
    state: 'blocked',
    runId: null,
    deciding: { attempt: 1 },
    diagnosis: { raw: 'the refusal, verbatim', what: 'it refused', done: null, recommendation: null },
    saidBy: 'proposed:review',
    ...over,
  }) as unknown as StandingView

const tab = (r: AttemptView, s: StandingView) => {
  const detail: AttemptTabDetail = {
    taskId: 'ticket-lingtai-885',
    project: 'lingtai',
    run: r,
    standing: s,
    events: [],
    promptShown: null,
    expanded: new Map(),
  }
  return renderToStaticMarkup(<AttemptTab detail={detail} now={Date.parse('2026-11-02T10:00:00Z')} />)
}

describe("an attempt's tab (#885)", () => {
  it('reads the one line, Steps, the step rows, the silent line, then the record row, none open', () => {
    const progress = {
      since: '2026-11-01T10:00:00.000Z',
      now: null,
      planKnown: true,
      steps: [
        { step: 'claim', planned: ['claim'], state: 'passed', actions: [{ name: 'claim', state: 'passed' }] },
        { step: 'build', planned: ['test'], state: 'passed', actions: [{ name: 'test', state: 'passed' }] },
      ],
    }
    const html = tab(
      run(1, {
        progress: progress as never,
        steps: [{ step: 'build', state: 'passed', stale: false, evidence: 'a\nall 12 passed', findings: [] } as never],
      }),
      standing({ state: 'landed', diagnosis: null }),
    )
    const order = [
      'class="ahead"',
      '>Steps<',
      'class="srow"',
      'claim passed with nothing to say',
      '>Changes<',
      '>Prompt<',
      '>Recipe<',
      '>Run log<',
      '>Events<',
    ]
    const at = order.map((s) => html.indexOf(s))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(html).not.toContain('open=""')
    expect(html).not.toContain('aria-expanded="true"')
    expect(html).toContain('all 12 passed')
  })

  it('opens only the step the attempt stopped at', () => {
    const step = (name: string, state: string) => ({
      step: name,
      planned: [name],
      state,
      actions: [{ name, state }],
    })
    const html = tab(
      run(2, {
        outcome: { state: 'failed', detail: null },
        progress: {
          since: '',
          now: null,
          planKnown: true,
          steps: [step('claim', 'passed'), step('build', 'failed'), step('review', 'passed')],
        } as never,
        steps: [
          { step: 'build', state: 'failed', stale: false, evidence: 'boom', findings: [] } as never,
          { step: 'review', state: 'passed', stale: false, evidence: 'fine', findings: [] } as never,
        ],
      }),
      standing({ state: 'landed', diagnosis: null }),
    )
    expect(html.match(/open=""/g)).toHaveLength(1)
    expect(html).toMatch(/<details class="srow" open=""><summary><span class="n fail">build<\/span>/)
    expect(html).toContain('at build')
    expect(html).toContain('c2 fail')
  })

  it('shows the reviewer’s summary under the summary line and before Steps, the first sentence as the lead (#893)', () => {
    const html = tab(
      run(1, { review: { summary: 'Moves `a.b` to c. It also tidies d.', clipped: null } }),
      standing({ state: 'landed', diagnosis: null }),
    )
    const at = html.indexOf('class="areview"')
    expect(at).toBeGreaterThan(html.indexOf('class="ahead"'))
    expect(at).toBeLessThan(html.indexOf('>Steps<'))
    expect(html).toMatch(/class="alead"[^>]*><p>Moves <code>a\.b<\/code> to c\.<\/p>/)
    expect(html).toMatch(/class="arest"[^>]*><p>It also tidies d\.<\/p>/)
    expect(html).not.toContain('the reviewer read the first')
  })

  it('says how much a clipped review read (#893)', () => {
    const html = tab(run(1, { review: { summary: 'Moves it.', clipped: { read: 100, of: 900 } } }), standing())
    expect(html).toContain('the reviewer read the first 100 of 900')
  })

  it('renders nothing for no summary (#893)', () => {
    expect(tab(run(1), standing())).not.toContain('areview')
  })

  it('puts the wait’s reasoning only on the attempt the page is deciding on, before the sections', () => {
    const deciding = tab(run(1), standing())
    expect(deciding).toContain('the refusal, verbatim')
    expect(deciding.indexOf('the refusal, verbatim')).toBeLessThan(deciding.indexOf('>Changes<'))
    expect(deciding.indexOf('>Steps<')).toBeLessThan(deciding.indexOf('the refusal, verbatim'))
    // Attempt 2 of the same blocked ticket is not the one being decided.
    expect(tab(run(2), standing())).not.toContain('the refusal, verbatim')
  })

  it('shows no run id as text, and keeps it in the title', () => {
    const r = run(1)
    const html = tab(r, standing({ state: 'landed', diagnosis: null }))
    expect(html.replace(/<[^>]*>/g, ' ')).not.toContain('pass-')
    expect(html).toContain(`title="${r.runId}"`)
    expect(html.replace(/<[^>]*>/g, ' ')).not.toContain('the run')
  })

  it('captions the prompt by its size, with the version in a title', () => {
    const html = tab(run(1), standing({ state: 'landed', diagnosis: null }))
    expect(html).toContain('<small title="ticket@1">1234 bytes</small>')
  })
})

describe('the stepper', () => {
  const facts = (n: number, outcomes: Record<number, string> = {}) =>
    Array.from({ length: n }, (_, i) => ({
      attempt: i + 1,
      outcome: outcomes[i + 1] ?? 'finished',
      cost: '$4.38',
      time: '9m00s',
    }))
  const stepper = (n: number, fallback: number | null, outcomes: Record<number, string> = {}) =>
    renderToStaticMarkup(
      <AttemptStepper
        taskId="ticket-lingtai-885"
        attempts={facts(n, outcomes)}
        fallback={fallback === null ? null : { attempt: fallback }}
      />,
    )
  const base = '/p/lingtai/ticket/885/attempt/'
  /** The one `<a>` whose href is `path`. */
  const anchor = (html: string, path: string, kind = 'chip') =>
    [...html.matchAll(/<a [^>]*>/g)]
      .map((m) => m[0])
      .find((a) => a.includes(`href="${path}"`) && a.includes(`class="${kind}`))

  it('marks the chosen chip current, and only that one, where the router names none', () => {
    const html = stepper(3, 3)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(anchor(html, `${base}3`)).toContain('aria-current="page"')
    expect(anchor(html, `${base}3`)).toContain('class="chip pass"')
  })

  it('draws a chip per attempt, oldest first, coloured by its outcome', () => {
    const html = stepper(3, 3, { 1: 'failed', 2: 'failed', 3: 'running' })
    expect(anchor(html, `${base}1`)).toContain('class="chip fail"')
    expect(anchor(html, `${base}2`)).toContain('class="chip fail"')
    expect(anchor(html, `${base}3`)).toContain('class="chip run"')
    const chips = html.slice(html.indexOf('class="chips"'))
    expect(chips.indexOf(`${base}1"`)).toBeLessThan(chips.indexOf(`${base}3"`))
  })

  it('says Attempt N of M, the state, and the cost and time', () => {
    const html = stepper(3, 3, { 3: 'running' })
    expect(html).toMatch(/Attempt (<!-- -->)?3<span class="k"> of (<!-- -->)?3<\/span>/)
    expect(html).toContain('<span class="what run">running</span>')
    expect(html).toContain('$4.38 · 9m00s')
  })

  it('leaves out the time of an attempt that has none, rather than a dash', () => {
    const html = renderToStaticMarkup(
      <AttemptStepper
        taskId="ticket-lingtai-885"
        attempts={[{ attempt: 1, outcome: 'running', cost: '$1.00' }]}
        fallback={{ attempt: 1 }}
      />,
    )
    expect(html).toContain('>$1.00<')
  })

  it('links the arrows to the neighbours, and draws a disabled end as a span in the same box', () => {
    const mid = stepper(3, 2)
    expect(anchor(mid, `${base}1`, 'arr')).toContain('aria-label="previous attempt"')
    expect(anchor(mid, `${base}3`, 'arr')).toContain('aria-label="next attempt"')
    expect(mid).not.toContain('arr off')

    const first = stepper(3, 1)
    expect(first).toMatch(/<span class="arr off" aria-disabled="true" aria-label="previous attempt">/)
    expect(first).not.toContain('aria-label="next attempt" aria-disabled')
    const last = stepper(3, 3)
    expect(last).toMatch(/<span class="arr off" aria-disabled="true" aria-label="next attempt">/)
  })

  it('draws one attempt as a line with no controls', () => {
    const html = stepper(1, 1)
    expect(html).not.toContain('<a')
    expect(html).toContain('Attempt')
    expect(html).not.toContain(' of ')
    expect(html).toContain('finished')
  })

  it('folds the oldest of ten into earlier, a link inside a details', () => {
    const html = stepper(10, 10)
    const details = html.slice(html.indexOf('<details'), html.indexOf('</details>'))
    expect(details).toContain('earlier (1)')
    expect(anchor(details, `${base}1`)).toBeDefined()
    expect(html.slice(html.indexOf('</details>'))).not.toContain(`${base}1"`)
  })

  it('draws a folded chosen attempt as a chip beside earlier', () => {
    const html = stepper(10, 1)
    const after = html.slice(html.indexOf('</details>'))
    expect(anchor(after, `${base}1`)).toContain('aria-current="page"')
  })

  it('has no current chip and no label for an attempt that does not exist, and still draws the chips', () => {
    const html = renderToStaticMarkup(
      <AttemptStepper taskId="ticket-lingtai-885" attempts={facts(1)} fallback={{ attempt: 7 }} />,
    )
    expect(html).not.toContain('aria-current')
    expect(html).not.toContain('class="now"')
    expect(html.match(/arr off/g)).toHaveLength(2)
    expect(anchor(html, `${base}1`)).toBeDefined()
  })
})
