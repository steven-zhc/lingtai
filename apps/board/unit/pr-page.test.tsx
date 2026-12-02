/**
 * One PR's page (#1320): `prPage` per state, built by folding hand-written events with `reducePr` — never a hand-built
 * `PrState`, so a reducer change cannot leave a test passing on a state the reducer would never produce.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { type Envelope, type PrState, catchUpOwed, reducePr } from '@lingtai/domain'
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PrDetail } from '../src/app/pr-detail.tsx'
import { PrFixSlot } from '../src/app/pr-host-stream.tsx'
import {
  type HostRead,
  type PageFix,
  type PrPageView,
  fixOffered,
  hostLine,
  prFixTicketLink,
  prPage,
  previousOf,
  catchUpWaitsOnPerson,
} from '../src/lib/pr-page.ts'
import { addBill, emptyBill } from '../src/lib/spend.ts'

const recipe = {
  mode: 'team',
  branch: { main: 'main', personal: 'foundry' },
  source: { assignee: { take: 'mine', login: 'steven-zhc' } },
  steps: { claim: [] },
  runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
} as unknown as Recipe

const STEPS = ['sync', 'build', 'summary', 'push', 'open', 'ci', 'topup', 'ready']
const T0 = Date.UTC(2026, 10, 20, 11, 0, 0)

/** `[type, data, secondsAfterThePreviousEvent?]` → envelopes with consecutive seq and version. */
type Spec = readonly [string, unknown, number?]
function events(specs: readonly Spec[]): Envelope[] {
  let at = T0
  return specs.map(([type, data, gap], i) => {
    at += (gap ?? 60) * 1000
    return {
      seq: BigInt(i + 1),
      streamId: 'pr-p-7',
      version: i + 1,
      type,
      schemaVer: 1,
      data,
      actor: 'conductor',
      causation: null,
      at: new Date(at),
    }
  })
}

const tickets = [
  { ticket: '41', mergeCommit: 'c41c41c41', title: 'garden shelf' },
  { ticket: '42', mergeCommit: 'c42c42c42', title: 'wall colour' },
]
const requested: Spec = ['PrSubmitRequested', { by: 'human:steven' }]
const started: Spec = [
  'PrInProgress',
  { because: 'submit', branch: 'foundry', main: 'main', frozenSha: 'f0f0f0f0', prBranch: 'foundry-pr-7', tickets },
]
const done = (step: string, gap = 60): Spec => ['PrStepDone', { step, headSha: 'f0f0f0f0' }, gap]
const draftOpened: Spec = [
  'PrDraftOpened',
  { number: 88, nodeId: 'N', url: 'https://github.com/o/p/pull/88', found: 'opened' },
]
const green: Spec = [
  'PrChecked',
  {
    headSha: 'f0f0f0f0',
    verdict: 'green',
    checks: [{ name: 'unit', state: 'success', url: 'https://ci/1' }],
  },
]
const red: Spec = [
  'PrChecked',
  {
    headSha: 'f0f0f0f0',
    verdict: 'red',
    checks: [
      { name: 'unit', state: 'success', url: 'https://ci/1' },
      { name: 'e2e', state: 'failure', url: 'https://ci/2', failing: true },
    ],
  },
]
const waiting = (reason: string, step: string, extra: object = {}): Spec => [
  'PrWaiting',
  { step, reason, detail: `because ${reason}`, headSha: 'f0f0f0f0', ...extra },
]

function page(specs: readonly Spec[], over: Partial<Parameters<typeof prPage>[0]> = {}): PrPageView {
  const evs = events(specs)
  return prPage({
    project: 'p',
    recipe,
    owner: 'o',
    pr: reducePr(evs),
    events: evs,
    draft: [],
    open: null,
    spend: { ...emptyBill(), reportedCents: 402, reportedRuns: 1 },
    stepNames: STEPS,
    now: new Date(T0 + 3 * 3600_000),
    ...over,
  })
}
const labels = (v: PrPageView) => v.buttons.map((b) => b.label)

describe('the draft', () => {
  const draft = { kind: 'draft' as const }
  const base = {
    project: 'p',
    recipe,
    owner: 'o',
    pr: null,
    events: [],
    spend: null,
    stepNames: STEPS,
    now: new Date(),
  }
  it('offers Submit PR, and no step rows or summary', () => {
    const v = prPage({ ...base, draft: [{ ticket: '41', mergeCommit: 'c', title: 'a' }], open: null })
    expect(v.kind).toBe(draft.kind)
    expect(v.header.name).toBe('Next PR')
    expect(v.poster.word).toBe('DRAFT')
    expect(v.poster.tone).toBe('draft')
    expect(labels(v)).toEqual(['Submit PR'])
    expect(v.buttons[0]?.disabled).toBeUndefined()
    expect(v.steps).toEqual([])
    expect(v.summary).toBeNull()
  })
  it("disables Submit, naming the open PR's", () => {
    const open: PrState = reducePr(events([requested, started, draftOpened]))
    const v = prPage({ ...base, draft: [{ ticket: '43', mergeCommit: 'c', title: 'b' }], open })
    expect(v.buttons[0]?.disabled).toContain('PR #88')
  })
  it('says an unread draft is unknown, and offers nothing', () => {
    const v = prPage({ ...base, draft: { error: 'PR 3 could not be read' }, open: null })
    expect(v.buttons).toEqual([])
    expect(v.doNote).toContain('PR 3 could not be read')
  })
})

describe('in progress', () => {
  it('names the step in flight and draws no action', () => {
    const v = page([requested, started, done('sync'), done('build')])
    expect(v.buttons).toEqual([])
    expect(v.steps.find((s) => s.status === 'running')?.step).toBe('summary')
    expect(v.doNote).toContain('working on it')
  })
  it('draws a step duration from the events, and none where there is no time between', () => {
    const v = page([requested, started, done('sync', 90), done('build', 0)])
    expect(v.steps[0]?.duration).toBe('1m 30s')
    expect(v.steps[1]?.duration).toBeNull()
  })
})

describe('waiting on you', () => {
  it('a conflict offers more rounds and check again, and carries the by-hand steps', () => {
    const v = page([
      requested,
      started,
      waiting('sync-conflict', 'sync', {
        conflict: {
          merging: 'main',
          commit: 'abc1234',
          paths: ['shelf.ts'],
          ours: [],
          theirs: [],
          roundsUsed: 3,
          last: null,
        },
      }),
    ])
    expect(labels(v)).toEqual(['Give the agent 3 more rounds', 'I resolved it — check again'])
    expect(v.wait?.byHand.some((c) => c.includes('lingtai pr retry p'))).toBe(true)
    expect(v.wait?.lines.join(' ')).toContain('shelf.ts')
  })
  it('red CI offers check again, a new pr-fix ticket and the run — and never Run CI again', () => {
    const v = page([
      requested,
      started,
      done('sync'),
      done('build'),
      done('push'),
      draftOpened,
      red,
      waiting('ci-red', 'ci'),
    ])
    expect(labels(v)).toEqual(['Check again', 'Open the run ↗'])
    expect(v.fix?.kind).toBe('link')
    expect(v.buttons[1]).toMatchObject({ href: 'https://ci/2' })
    expect(JSON.stringify(v)).not.toContain('Run CI again')
  })
  it('a branch rewritten by hand offers check again only', () => {
    const v = page([requested, started, waiting('sync-rewritten', 'sync')])
    expect(v.buttons.filter((b) => b.kind !== 'retry')).toEqual([])
    expect(JSON.stringify(v)).not.toContain('Run CI again')
  })
  it('draft-unsupported is a sentence and no button', () => {
    const v = page([requested, started, waiting('draft-unsupported', 'open')])
    expect(v.buttons).toEqual([])
    expect(v.wait?.detail).toContain('draft-unsupported')
  })
  it('a PR stopped at CI draws the summary as not reached, never ✓; and CI as stopped', () => {
    const v = page([
      requested,
      started,
      done('sync'),
      done('build'),
      done('push'),
      draftOpened,
      red,
      waiting('ci-red', 'ci'),
    ])
    const summary = v.steps.find((s) => s.step === 'summary')
    expect(summary).toMatchObject({ status: 'not-reached', mark: '·' })
    expect(summary?.text).toContain('not reached')
    expect(v.steps.find((s) => s.step === 'ci')?.mark).toBe('✕')
  })
})

describe('a PR stopped at outside on a read it could not make', () => {
  const detail = 'gh auth token exited 1: gh did not answer in 15s'
  it('names the step, not sync, on the row, the word and the stopped-at line', () => {
    const v = page(
      [
        requested,
        started,
        done('sync'),
        done('build'),
        done('push'),
        draftOpened,
        waiting('sync-unknown', 'outside', { detail }),
      ],
      { stepNames: ['sync', 'outside', ...STEPS.slice(1)] },
    )
    const row = v.steps.find((s) => s.step === 'outside')
    expect(row?.label).toBe('Merge what others pushed')
    expect(row?.text).toBe(`Merge what others pushed: could not tell — ${detail}`)
    expect(v.wait?.word).toBe('Merge what others pushed: could not tell')
    expect(v.wait?.lines).toContain('stopped at Merge what others pushed')
    expect(JSON.stringify(v.wait)).not.toMatch(/sync could not tell/)
  })
})

describe('what Lingtai did', () => {
  const sync = (how: string): Spec => ['BranchSynced', { mainCommit: 'm1', head: 'h1', how }]
  it('a clean sync says there was nothing to bring in, never a conflict row', () => {
    const v = page([requested, started, sync('already'), done('sync')])
    const row = v.steps.find((s) => s.step === 'sync')
    expect(row?.text).toBe('nothing to bring in')
    expect(JSON.stringify(v.steps)).not.toMatch(/conflict/i)
  })
  it('a resolved conflict says so, with the rounds', () => {
    const v = page([requested, started, sync('resolved'), done('sync')])
    expect(v.steps.find((s) => s.step === 'sync')?.text).toContain('conflict resolved')
  })
  it('a project with no workflow says no CI step', () => {
    const v = page([
      requested,
      started,
      done('sync'),
      done('build'),
      done('push'),
      ['PrCiSkipped', { headSha: 'f0f0f0f0', why: 'no workflow on pull requests' }],
      done('ci'),
    ])
    expect(v.steps.find((s) => s.step === 'ci')?.text).toContain('no CI step')
    expect(v.checks.head).toContain('no CI step')
  })
  it('a summary that was not written says why, and is not a ✓', () => {
    const v = page([
      requested,
      started,
      ['PrSummaryNotWritten', { at: 'submit', why: 'the day ceiling', basedOn: 0 }],
      done('summary'),
    ])
    const row = v.steps.find((s) => s.step === 'summary')
    expect(row?.text).toBe('no summary: the day ceiling')
    expect(row?.mark).toBe('—')
    expect(v.summary?.notes).toContain('no summary: the day ceiling')
  })
  it('a PR that never reached CI says no checks ran', () => {
    expect(page([requested, started]).checks).toEqual({ head: 'no checks ran', rows: [], flaky: null })
  })
})

describe('in review, merged, closed', () => {
  const review: Spec[] = [
    requested,
    started,
    draftOpened,
    green,
    ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }],
  ]
  it('in review: a new pr-fix ticket and the review link, on GitHub', () => {
    const v = page(review)
    expect(labels(v)).toEqual(['Review on GitHub ↗'])
    expect(v.fix?.kind).toBe('link')
    expect(v.buttons[0]).toMatchObject({ href: 'https://github.com/o/p/pull/88' })
    expect(v.header.host).toEqual({ label: 'on GitHub ↗', href: 'https://github.com/o/p/pull/88' })
    expect(v.sub).not.toContain('Lingtai PR')
    expect(v.facts[0]).toEqual({ label: 'Lingtai id', value: String(v.n) })
    expect(v.strip.find((s) => s.id === 'review')?.mode).toBe('current')
    expect(v.poster.line).toContain('ON GITHUB')
  })
  it('merged: no action, its tickets are closed', () => {
    const v = page([...review, ['PrMerged', { how: 'host', headSha: 'f0f0f0f0', mergeSha: 'm' }]])
    expect(v.buttons).toEqual([])
    expect(v.doNote).toBe('its tickets are closed')
    expect(v.summary?.editable).toBe(false)
  })
  it('closed without merging: no action, its tickets are back in the draft', () => {
    const v = page([...review, ['PrClosed', { headSha: 'f0f0f0f0' }]])
    expect(v.buttons).toEqual([])
    expect(v.doNote).toContain('back in the draft')
  })
  it('Facts say when the last merge back failed, and that unknown is tried again', () => {
    const fail = (why: string): Spec => ['PrMergeBackFailed', { prHead: 'f0f0f0f0', why, detail: 'x' }]
    const v = page([...review, ['PrPushed', { headSha: 'f0f0f0f0', found: 'pushed' }], fail('unknown')])
    const line = v.facts.find((f) => f.label === 'Merge back')?.value
    expect(line).toContain('not yet on foundry')
    expect(line).toContain('will be tried again')
  })
  it('spend that could not be read is unknown, never $0', () => {
    const v = page(review, { spend: null })
    expect(v.facts.find((f) => f.label === 'Spend')?.value).toBe('spend could not be read')
    expect(v.sub).toContain('spend could not be read')
    expect(v.sub).not.toContain('$0')
  })
  it('a PR whose ticket has a codex run shows its tokens beside the money, never spend unknown', () => {
    const codex = {
      ...emptyBill(),
      unknown: 1,
      usage: [{ model: 'gpt-6-sol', modelFrom: 'config' as const, tokens: { fresh: 286_000, output: 4_000 } }],
      unlisted: ['gpt-6-sol'],
      why: ['gpt-6-sol'],
    }
    const own = { ...emptyBill(), reportedCents: 16, reportedRuns: 1 }
    const v = page(review, { spend: addBill(own, codex), spendParts: { tickets: codex, pr: own } })
    const fact = v.facts.find((f) => f.label === 'Spend')
    expect(fact?.value).toBe('$0.16 + 286k in · 4k out unpriced · tickets 286k in · 4k out · PR runs $0.16')
    expect(fact?.title).toContain('gpt-6-sol is not on the rate card')
    expect(v.sub).toContain('$0.16 + 286k in · 4k out unpriced so far')
    expect(v.subTitle).toContain('gpt-6-sol is not on the rate card')
  })
  it('a part that could not be read leaves the other part its explanation', () => {
    const copilot = {
      ...emptyBill(),
      unknown: 1,
      usage: [{ tokens: { fresh: 71_596, output: 3_401 } }],
      why: ['no model recorded'],
    }
    const v = page(review, { spend: null, spendParts: { tickets: copilot, pr: null } })
    const fact = v.facts.find((f) => f.label === 'Spend')
    expect(fact?.value).toContain('tickets 71k in · 3.4k out')
    expect(fact?.title).toContain('model chosen by the agent; it does not say which')
  })
  it('a part that could not be read says so and the part that was read is still drawn', () => {
    const own = { ...emptyBill(), reportedCents: 16, reportedRuns: 1 }
    const v = page(review, { spend: null, spendParts: { tickets: null, pr: own } })
    expect(v.facts.find((f) => f.label === 'Spend')?.value).toBe(
      'spend could not be read · tickets could not be read · PR runs $0.16',
    )
  })
})

describe('what Lingtai did: durations, top-up, rounds', () => {
  it('a step lasts from the previous step to the event that recorded it, not the last append gap', () => {
    const v = page([
      requested,
      started,
      ['RunSpent', {}, 300],
      ['PrSummaryWritten', { by: 'agent', at: 'submit', title: 'T', summary: 's', basedOn: 0 }, 0.01],
      done('summary', 0.01),
    ])
    expect(v.steps.find((s) => s.step === 'summary')?.duration).toBe('5m 0s')
  })
  it('a step recorded by PrPushed has a duration too', () => {
    const v = page([requested, started, ['PrPushed', { headSha: 'f0f0f0f0', found: 'pushed' }, 90]])
    expect(v.steps.find((s) => s.step === 'push')?.duration).toBe('1m 30s')
  })
  it('the summary top-up is its own row, running while it runs and never a second sync', () => {
    const base = [
      requested,
      started,
      done('sync'),
      done('build'),
      done('summary'),
      done('push'),
      draftOpened,
      green,
      done('ci'),
    ]
    const running = page(base)
    expect(running.steps.find((s) => s.step === 'topup')).toMatchObject({
      status: 'running',
      label: 'Extend the summary',
    })
    expect(JSON.stringify(running.steps)).not.toContain('Bring main in again')
    const ran = page([
      ...base,
      ['PrSummaryWritten', { by: 'agent', at: 'pr-fix', title: 'T', summary: 's', basedOn: 0 }],
      done('topup'),
    ])
    expect(ran.steps.find((s) => s.step === 'topup')).toMatchObject({ status: 'done', label: 'Extend the summary' })
    const none = page([...base, done('topup')])
    expect(none.steps.find((s) => s.step === 'topup')).toBeUndefined()
  })
  it('the conflict row counts this pass, not the PR lifetime', () => {
    const round = (commit: string, i: number): Spec => [
      'SyncRoundStarted',
      { merging: 'main', commit, start: 's', round: i },
    ]
    const sync = (commit: string): Spec => ['BranchSynced', { mainCommit: commit, head: 'h', how: 'resolved' }]
    const v = page([
      requested,
      started,
      round('m1', 1),
      round('m1', 2),
      sync('m1'),
      done('sync'),
      ['PrFixLanded', { ticket: '47', title: 'fix', mergeCommit: 'c47c47c47' }],
      [
        'PrInProgress',
        { because: 'pr-fix', branch: 'foundry', main: 'main', frozenSha: 'f1', prBranch: 'foundry-pr-7', tickets },
      ],
      round('m2', 1),
      sync('m2'),
      done('sync'),
    ])
    expect(v.steps.find((s) => s.step === 'sync')?.text).toContain('1 round')
    expect(v.steps.find((s) => s.step === 'sync')?.text).not.toContain('3 rounds')
  })
})

describe('rounds and the top-up, by their own attempt', () => {
  const round = (commit: string, i: number): Spec => [
    'SyncRoundStarted',
    { merging: 'main', commit, start: 's', round: i },
  ]
  const sync = (commit: string): Spec => ['BranchSynced', { mainCommit: commit, head: 'h', how: 'resolved' }]
  it('a sync resolved again for the same main commit does not count the earlier rounds', () => {
    const v = page([
      requested,
      started,
      round('m1', 1),
      round('m1', 2),
      sync('m1'),
      round('m1', 3),
      sync('m1'),
      done('sync'),
    ])
    expect(v.steps.find((s) => s.step === 'sync')?.text).toContain('1 round')
    expect(v.steps.find((s) => s.step === 'sync')?.text).not.toContain('3 rounds')
  })
  it('a top-up that wrote nothing keeps its row and does not blame the Summary row', () => {
    const v = page([
      requested,
      started,
      done('sync'),
      done('build'),
      ['PrSummaryWritten', { by: 'agent', at: 'submit', title: 'T', summary: 's', basedOn: 0 }],
      done('summary'),
      done('push'),
      draftOpened,
      green,
      done('ci'),
      ['PrSummaryNotWritten', { at: 'pr-fix', why: 'the agent crashed', basedOn: 0 }],
      done('topup'),
    ])
    expect(v.steps.find((s) => s.step === 'topup')).toMatchObject({
      status: 'skipped',
      text: 'no summary: the agent crashed',
    })
    expect(v.steps.find((s) => s.step === 'summary')?.mark).toBe('✓')
  })
})

describe("a retry does not inherit the last pass's top-up failure", () => {
  it('the Summary row is not blamed for a crash recorded before the new pass', () => {
    const v = page([
      requested,
      started,
      done('sync'),
      done('build'),
      ['PrSummaryWritten', { by: 'agent', at: 'submit', title: 'T', summary: 's', basedOn: 0 }],
      done('summary'),
      ['PrSummaryNotWritten', { at: 'pr-fix', why: 'the agent crashed', basedOn: 0 }],
      done('topup'),
      started,
      done('sync'),
      done('build'),
      done('summary'),
    ])
    const row = v.steps.find((s) => s.step === 'summary')
    expect(row).toMatchObject({ status: 'done', mark: '✓' })
    expect(JSON.stringify(v.steps)).not.toContain('the agent crashed')
  })
})

describe('a retry keeps the submit summary failure', () => {
  it('the Summary row still says why, after a new pass that did not run the summary', () => {
    const v = page([
      requested,
      started,
      ['PrSummaryNotWritten', { at: 'submit', why: 'the day ceiling', basedOn: 0 }],
      done('sync'),
      done('build'),
      done('summary'),
      waiting('ci-red', 'ci'),
      started,
      done('sync'),
      done('build'),
      done('summary'),
    ])
    expect(v.steps.find((s) => s.step === 'summary')).toMatchObject({
      status: 'skipped',
      text: 'no summary: the day ceiling',
    })
  })
})

describe('the description and the spend the page shows', () => {
  it('uses the ticket facts the daemon publishes, with no spend in the body: a closed ticket without Closes', () => {
    const v = page([requested, started, draftOpened, green, ['PrOpened', { host: 'github', number: 88, url: 'u' }]], {
      facts: [
        { ticket: '41', open: true },
        { ticket: '42', open: false },
      ],
      spendParts: {
        tickets: { ...emptyBill(), reportedCents: 355, reportedRuns: 2 },
        pr: { ...emptyBill(), reportedCents: 6, reportedRuns: 1 },
      },
      spend: { ...emptyBill(), reportedCents: 361, reportedRuns: 3 },
    })
    const body = v.summary?.generated ?? ''
    expect(body).toContain('Closes #41')
    expect(body).not.toContain('Closes #42')
    expect(body).not.toContain('$')
    expect(body).not.toContain('spend')
    expect(v.facts.find((f) => f.label === 'Spend')?.value).toBe('$3.61 · tickets $3.55 · PR runs $0.06')
  })
})

describe('the generated box knows whether a summary sits above it', () => {
  it('under a summary it is the rule and one Closes line, with no ticket list', () => {
    const v = page(
      [
        requested,
        started,
        ['PrSummaryWritten', { by: 'agent', at: 'submit', title: 'T', summary: 's', basedOn: 0 }],
        draftOpened,
        green,
        ['PrOpened', { host: 'github', number: 88, url: 'u' }],
      ],
      { facts: [{ ticket: '41', open: true }] },
    )
    const body = v.summary?.generated ?? ''
    expect(body).toContain('Closes #41')
    expect(body.split('\n').filter((l) => l.startsWith('- '))).toEqual([])
    expect(body).not.toContain('\ns\n')
  })
})

describe('where New pr-fix ticket goes follows the ticket source, not the remote', () => {
  const review: Spec[] = [
    requested,
    started,
    draftOpened,
    green,
    ['PrOpened', { host: 'github', number: 88, url: 'u' }],
  ]
  it('a GitHub-hosted project with tickets in the db shows the command', () => {
    const db = { ...recipe, source: { tickets: 'db' } } as unknown as Recipe
    const v = page(review, { recipe: db })
    expect(v.fix).toMatchObject({ kind: 'command', command: 'lingtai ticket new --project p' })
  })
  it('a project with a remote of its own and tickets on GitHub shows the issue link', () => {
    const away = { ...recipe, repo: { remote: '/srv/x.git' }, source: { tickets: 'github' } } as unknown as Recipe
    const v = page(review, { recipe: away })
    expect(v.fix?.kind).toBe('link')
  })
})

describe('the CI section says a re-run head was flaky', () => {
  const rerun = (extra: object = {}): Spec => ['PrCiRerun', { headSha: 'f0f0f0f0', checks: ['e2e', 'unit'], ...extra }]
  const following: Spec = ['PrCiFollowing', { headSha: 'f0f0f0f0' }]
  const html = (specs: readonly Spec[]) => renderToStaticMarkup(<PrDetail project="p" view={page(specs)} host={null} />)

  it('green on a head that was re-run: flaky, re-run, with the names', () => {
    const view = page([requested, started, draftOpened, following, rerun(), green])
    expect(view.checks.flaky).toEqual(['e2e', 'unit'])
    expect(html([requested, started, draftOpened, following, rerun(), green])).toContain('flaky, re-run: e2e, unit')
  })

  it('green with no re-run, a refused re-run, or a red head: not flaky', () => {
    expect(page([requested, started, draftOpened, following, green]).checks.flaky).toBeNull()
    expect(
      page([requested, started, draftOpened, following, rerun({ refused: 'denied' }), green]).checks.flaky,
    ).toBeNull()
    expect(page([requested, started, draftOpened, following, rerun(), red]).checks.flaky).toBeNull()
    expect(html([requested, started, draftOpened, following, green])).not.toContain('flaky')
  })
})

describe('the tickets on the rail open their task pages', () => {
  it('number and title link to the task page', () => {
    const html = renderToStaticMarkup(<PrDetail project="p" view={page([requested, started])} host={null} />)
    expect(html).toContain('href="/p/p/ticket/41"')
    expect(html.match(/href="\/p\/p\/ticket\/41"/g)).toHaveLength(2)
  })
})

describe('prFixTicketLink', () => {
  const SHA = '296d90c1111111'
  const row = (
    name: string,
    state = 'failure',
    url = `https://github.com/o/p/actions/runs/1/job/${name.replace(/\W/g, '')}`,
  ) => ({
    name,
    state,
    url,
    failing: true,
  })
  /** A PR waiting on `reason`, folded by the reducer; `checks` are the ones the red verdict was read from. */
  const waitingPr = (
    reason: string,
    detail: string,
    checks: readonly ReturnType<typeof row>[] = [],
    checkedSha = SHA,
  ): PrState =>
    reducePr(
      events([
        requested,
        started,
        draftOpened,
        ...(checks.length > 0 ? [['PrChecked', { headSha: checkedSha, verdict: 'red', checks }] as Spec] : []),
        ['PrWaiting', { step: 'ci', reason, detail, headSha: SHA }],
      ]),
    )
  const decoded = (link: ReturnType<typeof prFixTicketLink>) => {
    expect(link?.kind).toBe('link')
    const url = new URL((link as { href: string }).href)
    return { url, title: url.searchParams.get('title'), body: url.searchParams.get('body') ?? '' }
  }
  const input = { project: 'p', owner: 'o', github: true, name: 'PR #8', assignee: null as string | null }

  it('a red CI run: the title names the failure and the body is a ticket with every failing check', () => {
    const pr = waitingPr('ci-red', 'CI failed', [row('integration (sqlite)'), row('integration (postgres)')])
    const { url, title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(url.origin + url.pathname).toBe('https://github.com/o/p/issues/new')
    expect(url.searchParams.get('labels')).toBe('lingtai:pr-fix')
    expect(title).toBe('pr-fix for PR #8: CI red in integration (sqlite), integration (postgres)')
    expect(body).toBe(
      [
        '| | |',
        '|---|---|',
        '| **Problem** | CI is red on PR #8 (head `296d90c`): integration (sqlite), integration (postgres). |',
        "| **Want** | CI is green on the PR's next head. |",
        '| **Fix** | |',
        '| **Watch out** | |',
        '',
        '---',
        '',
        '## Evidence',
        '',
        '- PR #8, waiting on you, branch `foundry-pr-7`, head `296d90c`.',
        '- Failing checks:',
        '  - integration (sqlite) — failure — https://github.com/o/p/actions/runs/1/job/integrationsqlite',
        '  - integration (postgres) — failure — https://github.com/o/p/actions/runs/1/job/integrationpostgres',
        '',
      ].join('\n'),
    )
  })

  it('forty failing checks: the URL stays under 8,000 characters and the list ends in how many more', () => {
    const checks = Array.from({ length: 40 }, (_, i) => row(`integration (shard ${i}) — a long check name`, 'failure'))
    const pr = waitingPr('ci-red', 'CI failed', checks)
    const link = prFixTicketLink({ ...input, pr })
    const { body } = decoded(link)
    expect((link as { href: string }).href.length).toBeLessThan(8000)
    expect(body).toMatch(/\n {2}- … and \d+ more on the PR page\n$/)
    const listed = body.split('\n').filter((l) => l.startsWith('  - integration')).length
    const more = Number(/ and (\d+) more on the PR page\n$/.exec(body)?.[1])
    expect(listed).toBeGreaterThan(0)
    expect(listed + more).toBe(40)
    expect(body).toContain('https://github.com/o/p/pull/88')
  })

  it('a PR with no wait: the empty table with its name and branch', () => {
    const pr = reducePr(events([requested, started, draftOpened]))
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).toBe('pr-fix for PR #8')
    expect(body).toContain('| **Problem** | |\n| **Want** | |\n| **Fix** | |\n| **Watch out** | |')
    expect(body).toContain('- PR #8, in progress, branch `foundry-pr-7`, head `f0f0f0f`.')
    expect(body).not.toContain('Failing checks')
  })

  it('carries the login the queue takes for, encoded, beside labels, title and body', () => {
    const pr = waitingPr('ci-red', 'CI failed', [row('x')])
    const { url } = decoded(prFixTicketLink({ ...input, pr, assignee: 'steven-zhc' }))
    expect(url.searchParams.get('assignees')).toBe('steven-zhc')
    expect(url.searchParams.get('labels')).not.toBeNull()
    expect(url.searchParams.get('title')).not.toBeNull()
    expect(url.searchParams.get('body')).not.toBeNull()
    expect(decoded(prFixTicketLink({ ...input, pr })).url.searchParams.has('assignees')).toBe(false)
  })

  it('forty failing checks plus a longest login still fit and carry the assignee', () => {
    const checks = Array.from({ length: 40 }, (_, i) => row(`integration (shard ${i}) — a long check name`, 'failure'))
    const login = 'a'.repeat(39)
    const link = prFixTicketLink({ ...input, pr: waitingPr('ci-red', 'CI failed', checks), assignee: login })
    expect((link as { href: string }).href.length).toBeLessThan(8000)
    expect(decoded(link).url.searchParams.get('assignees')).toBe(login)
  })

  it('a PR in review: the title has no dangling colon and the evidence names the state', () => {
    const pr = { ...reducePr(events([requested, started, draftOpened])), status: 'in-review' as const }
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).toBe('pr-fix for PR #8')
    expect(body).toContain('- PR #8, in review, branch')
  })

  it('no PR at all: the title stub and an empty table', () => {
    const { title, body } = decoded(prFixTicketLink({ ...input, pr: null }))
    expect(title).toBe('pr-fix for PR #8')
    expect(body).toContain('| **Problem** | |')
  })

  it('checks read on another head than the wait are not listed', () => {
    const pr = waitingPr('ci-red', 'CI failed on 296d90c: a (failure)', [row('a')], 'abcdef0123')
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).toBe('pr-fix for PR #8: CI failed')
    expect(body).not.toContain('Failing checks')
    expect(body).toContain('| **Problem** | CI failed on PR #8 (head `296d90c`): CI failed on 296d90c: a (failure). |')
  })

  it('another wait: its words and detail in Problem, nothing guessed in Want', () => {
    const pr = waitingPr('sync-conflict', 'src/a.ts\nsrc/b.ts | both changed')
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).toBe('pr-fix for PR #8: conflicts with main')
    expect(body).toContain(
      '| **Problem** | conflicts with main on PR #8 (head `296d90c`): src/a.ts src/b.ts \\| both changed. |',
    )
    expect(body).toContain('| **Want** | |')
  })

  it('a check name with | or a missing link keeps the table whole and the line link-free', () => {
    const pr = waitingPr('ci-red', 'CI failed', [row('a | b'), row('no link', 'timed-out', '')])
    const { body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(body).toContain('  - a | b — failure — https://')
    expect(body).toContain('  - no link — timed-out\n')
    expect(body.split('\n').filter((l) => l.startsWith('|'))).toHaveLength(6)
  })

  it('the head is the one last checked, not the one Lingtai last pushed', () => {
    const pushedA = 'aaaaaaa1111111'
    const pr = reducePr(
      events([
        requested,
        started,
        draftOpened,
        ['PrPushed', { headSha: pushedA, found: 'pushed' }],
        ['PrCiFollowing', { headSha: 'bbbbbbb2222222' }],
        ['PrChecked', { headSha: 'bbbbbbb2222222', verdict: 'green', checks: [] }],
      ]),
    )
    const { body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(body).toContain('head `bbbbbbb`')
    expect(body).not.toContain('aaaaaaa')
  })

  it('a pr-fix landed after the last check: the head is the landing, not the checked one', () => {
    const pr = reducePr(
      events([
        requested,
        started,
        draftOpened,
        green,
        ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }],
        ['PrFixLanded', { ticket: '47', title: 'fix', mergeCommit: 'bbbbbbb2222222' }],
      ]),
    )
    expect(pr.checks?.headSha).not.toBe('bbbbbbb2222222')
    const { body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(body).toContain('head `bbbbbbb`')
    expect(body).not.toContain(`head \`${pr.checks?.headSha.slice(0, 7)}\``)
    const button = page([
      requested,
      started,
      draftOpened,
      green,
      ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }],
      ['PrFixLanded', { ticket: '47', title: 'fix', mergeCommit: 'bbbbbbb2222222' }],
    ]).fix
    expect(button?.kind).toBe('link')
    expect(decodeURIComponent((button as { href: string }).href)).toContain('head `bbbbbbb`')
  })

  it('a wait left on the head before a landing is not written', () => {
    const waiting = waitingPr('ci-red', 'CI failed', [row('a')])
    const pr = reducePr(
      events([
        requested,
        started,
        draftOpened,
        ['PrChecked', { headSha: SHA, verdict: 'red', checks: [row('a')] }],
        ['PrWaiting', { step: 'ci', reason: 'ci-red', detail: 'CI failed', headSha: SHA }],
        ['PrFixLanded', { ticket: '47', title: 'fix', mergeCommit: 'bbbbbbb2222222' }],
      ]),
    )
    expect(waiting.wait).not.toBeNull()
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).toBe('pr-fix for PR #8')
    expect(body).not.toContain('Failing checks')
    expect(body).toContain('head `bbbbbbb`')
  })

  it('a cut never splits an emoji: the link still encodes', () => {
    const name = `${'a'.repeat(99)}🔥 checks`
    const detail = `${'d'.repeat(499)}🔥 end`
    const red = decoded(prFixTicketLink({ ...input, pr: waitingPr('ci-red', 'CI failed', [row(name)]) }))
    expect(red.title).toContain('a'.repeat(99) + '🔥…')
    const other = decoded(prFixTicketLink({ ...input, pr: waitingPr('sync-conflict', detail) }))
    expect(other.body).toContain('d'.repeat(499) + '🔥…')
  })

  it('a fixed part past the limit is cut down until the URL fits', () => {
    const han = '汉'.repeat(100)
    const checks = Array.from({ length: 40 }, (_, i) => row(`${i}${han}`))
    const pr = { ...waitingPr('ci-red', 'CI failed', checks), prBranch: Array(4).fill('分'.repeat(70)).join('/') }
    const link = prFixTicketLink({ ...input, pr })
    expect((link as { href: string }).href.length).toBeLessThan(8000)
    expect(decoded(link).body).toContain('| **Problem** |')
  })

  it('an adopted head: the head is the adopted one, not the frozen commit the walk started again from', () => {
    const adopted: Spec = ['PrHeadAdopted', { head: 'bbbbbbb2222222', by: 'human:steven' }]
    const pr = reducePr(
      events([
        requested,
        started,
        draftOpened,
        ['PrWaiting', { step: 'sync', reason: 'sync-conflict', detail: 'src/a.ts', headSha: 'f0f0f0f0' }],
        adopted,
        started,
      ]),
    )
    expect(pr.adopted).toBe('bbbbbbb2222222')
    expect(pr.target).toBe('f0f0f0f0')
    const { body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(body).toContain('head `bbbbbbb`')
    expect(body).not.toContain('f0f0f0f')
  })

  it('a failure recorded on the adopted head is written, though the adopted flag is still set', () => {
    const adopted: Spec = ['PrHeadAdopted', { head: 'bbbbbbb2222222', by: 'human:steven' }]
    const pr = reducePr(
      events([
        requested,
        started,
        draftOpened,
        adopted,
        started,
        ['BranchSynced', { mainCommit: 'm1', head: 'bbbbbbb2222222', how: 'already' }],
        ['PrWaiting', { step: 'sync', reason: 'sync-red', detail: 'build failed', headSha: 'bbbbbbb2222222' }],
      ]),
    )
    expect(pr.adopted).toBe('bbbbbbb2222222')
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).not.toBe('pr-fix for PR #8')
    expect(body).toContain('(head `bbbbbbb`): build failed.')
  })

  it('a wait left over after the PR moved on is not written', () => {
    const waiting = waitingPr('ci-red', 'CI failed', [row('a')])
    const pr = { ...waiting, status: 'in-progress' as const }
    const { title, body } = decoded(prFixTicketLink({ ...input, pr }))
    expect(title).toBe('pr-fix for PR #8')
    expect(body).not.toContain('Failing checks')
  })

  it('on a local project: the command, and the line to write', () => {
    expect(prFixTicketLink({ project: 'p', owner: null, github: false, name: 'PR 7', assignee: null })).toEqual({
      kind: 'command',
      command: 'lingtai ticket new --project p',
      note: 'put lingtai:pr-fix on its labels: line',
    })
  })
  it('with no owner on record there is no link', () => {
    expect(prFixTicketLink({ project: 'p', owner: null, github: true, name: 'PR 7', assignee: null })).toBeNull()
  })
})

describe('the summary', () => {
  const written: Spec = [
    'PrSummaryWritten',
    { by: 'agent', at: 'submit', title: 'Shelf', summary: 'A shelf and a wall.', basedOn: 0 },
  ]
  const open: Spec[] = [
    requested,
    started,
    written,
    draftOpened,
    green,
    ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }],
  ]
  it('is a textarea over the summary alone, with the generated rest read-only under it', () => {
    const view = page(open)
    expect(view.summary?.text).toBe('A shelf and a wall.')
    expect(view.summary?.generated).toContain('Closes #41')
    expect(view.summary?.generated).not.toContain('A shelf and a wall.')
    const html = renderToStaticMarkup(<PrDetail project="p" view={view} host={null} />)
    const areas = html.match(/<textarea[^>]*>/g) ?? []
    expect(areas).toHaveLength(2)
    expect(areas[0]).not.toContain('readOnly')
    expect(areas[0]).not.toContain('readonly')
    expect(areas[1]).toMatch(/readonly/i)
    expect(html).toContain('Save')
    expect(html).not.toContain('Save to GitHub')
    expect(html).not.toContain('Rewrite with the agent')
  })
  it('a save the daemon has not served is said to be behind', () => {
    const edited = page([...open, ['PrSummaryEdited', { by: 'human:steven', summary: 'Mine.' }]])
    expect(edited.summary?.text).toBe('Mine.')
    expect(edited.summary?.notes.join(' ')).toContain("GitHub's copy is behind")
    expect(edited.summary?.notes.join(' ')).toContain('edited by you')
  })
  it('savePrSummaryNow sends the summary alone', () => {
    const src = readFileSync(join(__dirname, '../src/app/actions.ts'), 'utf8')
    const body = src.slice(src.indexOf('export async function savePrSummaryNow'))
    expect(body.slice(0, body.indexOf('\n}\n'))).toContain('editPrSummary(ref, { by: actor(), summary: input.summary }')
    const editor = readFileSync(join(__dirname, '../src/app/pr-summary-editor.tsx'), 'utf8')
    expect(editor).toContain('savePrSummaryNow({ project, n, summary: text })')
  })
})

describe('the tag colour comes from the status, not the display word (#1459)', () => {
  it('a submitted PR is the queued card, not a navy one', () => {
    const v = page([requested])
    expect(v.poster.word).toBe('SUBMITTED')
    expect(v.poster.tone).toBe('queued')
  })
})

describe('what the code host says', () => {
  it('a failed read is drawn as the failure, never as closed or merged; the log keeps its state', () => {
    const v = page([requested, started, draftOpened, green, ['PrOpened', { host: 'github', number: 88, url: 'u' }]])
    const line = hostLine({ status: 'in-review' }, { kind: 'failed', reason: 'rate limited' })
    expect(line).toEqual({ text: 'GitHub could not be asked: rate limited', failed: true })
    expect(v.poster.word).toBe('IN REVIEW')
    expect(v.poster.tone).toBe('navy')
  })
  it('merged on the host before the log says so is a note, and the buttons follow the log', () => {
    const v = page([requested, started, draftOpened, green, ['PrOpened', { host: 'github', number: 88, url: 'u' }]])
    const line = hostLine({ status: 'in-review' }, { kind: 'ok', state: 'closed', merged: true, draft: false })
    expect(line.text).toBe('merged on GitHub — Lingtai records it within five minutes')
    expect(v.fix).not.toBeNull()
  })
  it('closed on the host; and an open one, draft or not', () => {
    expect(
      hostLine({ status: 'in-review' }, { kind: 'ok', state: 'closed', merged: false, draft: false }).text,
    ).toContain('closed on GitHub — Lingtai records')
    expect(hostLine({ status: 'in-progress' }, { kind: 'ok', state: 'open', merged: false, draft: true }).text).toBe(
      'a draft on GitHub',
    )
  })
})

describe('a PR on a remote that is not GitHub (#1485)', () => {
  const none: Spec = ['PrOpened', { host: 'none', number: null, url: null }]
  const stream: Spec[] = [requested, started, done('sync'), done('build'), done('push'), none]
  it('reads CI and Ready as not followed, and the Checks head says the CI row', () => {
    const v = page(stream)
    const ci = v.steps.find((s) => s.step === 'ci')
    const ready = v.steps.find((s) => s.step === 'ready')
    expect(ci?.status).toBe('skipped')
    expect(ci?.text).toMatch(/^no CI step — .*not GitHub/)
    expect(ready?.status).toBe('skipped')
    expect(ready?.text).toContain('yours to do on this remote')
    expect(`${ci?.text} ${ready?.text}`).not.toContain('not reached')
    expect(v.checks.head).toBe(ci?.text)
  })
  it('reads the current pass, not a draft an earlier GitHub pass left on host', () => {
    const draft: Spec = ['PrDraftOpened', { number: 9, nodeId: 'n', url: 'u' }]
    const v = page([requested, started, done('sync'), done('build'), done('push'), draft, ...stream])
    expect(v.steps.find((s) => s.step === 'ci')?.text).toMatch(/^no CI step — .*not GitHub/)
    expect(v.steps.find((s) => s.step === 'ready')?.text).toContain('yours to do on this remote')
    expect(v.checks.head).toMatch(/^no CI step — /)
  })
  it('a later pass with no open reads as not reached again', () => {
    const v = page([...stream, requested, started])
    expect(v.steps.find((s) => s.step === 'ci')?.status).toBe('not-reached')
    expect(v.steps.find((s) => s.step === 'ready')?.text).toContain('not reached')
  })
})

describe('an empty Next PR', () => {
  const added = (ticket: string): Spec => [
    'PrDraftTicketAdded',
    { ticket, mergeCommit: `c${ticket}`, title: `t${ticket}` },
  ]
  const empty = (previous?: PrState) =>
    prPage({
      project: 'p',
      recipe,
      owner: 'o',
      pr: null,
      events: [],
      draft: [],
      open: null,
      ...(previous === undefined
        ? {}
        : {
            previous: {
              pr: previous,
              codeHost: 'none' as const,
              frozenSha: null,
              caughtUp: null,
              catchUpOwed: catchUpOwed(previous),
              catchUpWaits: catchUpWaitsOnPerson(previous),
            },
          }),
      spend: null,
      stepNames: STEPS,
      now: new Date(),
    })
  const SMALL = 'the next ticket that lands on foundry starts this draft · Submit appears once it has one'

  it('says where the tickets went, links the PR and offers no Submit', () => {
    const v = empty(reducePr(events([added('1'), added('2'), requested, started, draftOpened])))
    expect(v.header.title).toBe('Next PR — nothing in it yet')
    expect(v.buttons).toEqual([])
    expect(v.previous?.lead).toBe('Nothing is waiting for the next PR. The 2 tickets before went into')
    expect(v.previous?.name).toBe('PR #88')
    expect(v.previous?.state).toBe('in progress')
    expect(v.poster.line).toBe(SMALL)
  })
  it('says an owed catch-up is owed, with its reason, and a waiting one waits on you', () => {
    const merged = [
      added('1'),
      requested,
      started,
      draftOpened,
      ['PrMerged', { how: 'host', headSha: 'a', mergeSha: 'b' }],
    ]
    const fail = (why: string): Spec => ['PrCatchUpFailed', { mainSha: 'm', why, detail: `reason ${why}` }]
    const lead = (...more: Spec[]) => empty(reducePr(events([...merged, ...more] as Spec[]))).previous?.lead
    expect(lead()).toBe(
      "The previous PR's catch-up is still owed and retried automatically. The 2 tickets before went into",
    )
    expect(lead(fail('locked'))).toBe(
      "The previous PR's catch-up is still owed and retried automatically, because reason locked. The 2 tickets before went into",
    )
    expect(lead(fail('conflict'))).toBe("The previous PR's catch-up is waiting on you. The 2 tickets before went into")
    expect(lead(fail('from-a-later-board'))).toBe(
      "The previous PR's catch-up is waiting on you. The 2 tickets before went into",
    )
    expect(lead(['PrCaughtUp', { mainSha: 'm', mergeCommit: 'c' }])).toBe(
      'Nothing is waiting for the next PR. The 2 tickets before went into',
    )
  })
  it('links the PR it names, to its page', () => {
    const pr = { ...reducePr(events([added('1'), requested, started, draftOpened])), n: 1 }
    const html = renderToStaticMarkup(<PrDetail project="p" view={empty(pr)} host={null} />)
    expect(html).toContain('<a href="/p/p/pr/88">PR #88 · in progress</a>')
    const unnumbered = renderToStaticMarkup(<PrDetail project="p" view={empty({ ...pr, n: null })} host={null} />)
    expect(unnumbered).toContain('PR #88 · in progress')
    // A PR the host numbered is addressed by that number, even before it has an `n` of its own.
    expect(unnumbered).toContain('href="/p/p/pr/88"')
  })
  it('counts a requested PR from its own draft list', () => {
    const v = empty(reducePr(events([added('1'), added('2'), added('3'), requested])))
    expect(v.previous?.lead).toContain('The 3 tickets before')
    expect(v.previous?.state).toBe('submitted')
  })
  it('says only the small line with no PR, or a closed one', () => {
    expect(empty().previous).toBeNull()
    expect(empty().poster.line).toBe(SMALL)
    const closed = reducePr(events([added('1'), requested, started, ['PrClosed', { by: 'human:steven', why: 'x' }]]))
    expect(empty(closed).previous).toBeNull()
  })
  it('draws no legend where nothing is drawn', () => {
    const html = renderToStaticMarkup(<PrDetail project="p" view={empty()} host={null} />)
    expect(html).not.toContain('prp-legend')
  })
  it('labels now in lowercase, on the drawing that has one', () => {
    const html = renderToStaticMarkup(
      <PrDetail project="p" view={page([requested, started, done('sync')])} host={null} />,
    )
    expect(html).toMatch(/<text[^>]*class="prp-now-t"[^>]*>now<\/text>/)
    expect(html).not.toContain('NOW')
  })
  it('writes the lane names whole, in a column beside the scrolled drawing', () => {
    const v = page([requested, started, done('sync')])
    const html = renderToStaticMarkup(<PrDetail project="p" view={v} host={null} />)
    const d = v.drawing!
    const scroll = html.slice(html.indexOf('prp-drawing-scroll'))
    const names = [...html.matchAll(/<span class="prp-lname[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1])
    expect(names).toContain(d.lanes.main)
    expect(names).toContain(d.lanes.personal)
    for (const n of names) expect(scroll).not.toContain(`>${n}</span>`)
    expect(html).not.toMatch(/<text[^>]*class="prp-lname/)
    expect(html.indexOf('prp-lnames')).toBeLessThan(html.indexOf('prp-drawing-scroll'))
  })
  it('lists only the kinds a drawing holds', () => {
    const v = page([requested, started, done('sync')])
    const html = renderToStaticMarkup(<PrDetail project="p" view={v} host={null} />)
    expect(html).toContain('prp-legend')
    expect(html).toContain('prp-nd ticket')
    expect(html).not.toContain(' waiting on you ')
  })
})

describe('which PR an empty Next PR names (previousOf)', () => {
  const added = (ticket: string): Spec => [
    'PrDraftTicketAdded',
    { ticket, mergeCommit: `c${ticket}`, title: `t${ticket}` },
  ]
  const pr = (...specs: Spec[]) => reducePr(events(specs))
  const merged = { ...pr(added('1'), requested, started, draftOpened), n: 1, status: 'merged' as const }
  const inReview = { ...pr(added('2'), requested, started, draftOpened), n: 2, status: 'in-review' as const }
  const noEvents = () => Effect.succeed([] as Envelope[])
  const run = <A,>(e: Effect.Effect<A, Error>) => Effect.runPromise(Effect.result(e))

  it('fails when the newest PR could not be read, and never falls back to an older one', async () => {
    const r = await run(
      previousOf(
        [],
        [
          { n: 1, pr: merged },
          { n: 2, error: 'disk' },
        ],
        noEvents,
        'none',
      ),
    )
    expect(r._tag).toBe('Failure')
    expect(String((r as { failure: Error }).failure.message)).toContain('a PR of the project could not be read: disk')
  })
  it('reads nothing for a draft with tickets, or one that could not be read', async () => {
    let reads = 0
    const spy = () => {
      reads++
      return noEvents()
    }
    const failing = [
      { n: 1, pr: inReview },
      { n: 2, error: 'disk' },
    ]
    const withTickets = [{ ticket: '9', mergeCommit: 'c9', title: 't9' }]
    expect(await Effect.runPromise(previousOf(withTickets, [{ n: 2, pr: inReview }], spy, 'none'))).toBeNull()
    expect(await Effect.runPromise(previousOf(withTickets, failing, spy, 'none'))).toBeNull()
    expect(await Effect.runPromise(previousOf({ error: 'x' }, failing, spy, 'none'))).toBeNull()
    expect(reads).toBe(0)
  })
  it("reads the newest PR's freeze only while nothing has caught up", async () => {
    const asked: number[] = []
    const evs = events([added('2'), requested, started])
    const read = (n: number) => {
      asked.push(n)
      return Effect.succeed(evs as readonly Envelope[])
    }
    const r = await Effect.runPromise(previousOf([], [{ n: 2, pr: inReview }], read, 'none'))
    expect(asked).toEqual([2])
    expect(r?.frozenSha).toBe('f0f0f0f0')
  })
  it("takes the first freeze, not a later walk's", async () => {
    const later: Spec = [
      'PrInProgress',
      { because: 'pr-fix', branch: 'foundry', main: 'main', frozenSha: 'bbbbbbbb', prBranch: 'foundry-pr-7', tickets },
    ]
    const evs = events([added('2'), requested, started, later])
    const r = await Effect.runPromise(previousOf([], [{ n: 2, pr: inReview }], () => Effect.succeed(evs), 'none'))
    expect(r?.frozenSha).toBe('f0f0f0f0')
  })
  it('fails when the freeze read fails', async () => {
    const r = await run(previousOf([], [{ n: 2, pr: inReview }], () => Effect.fail(new Error('gone')), 'none'))
    expect(r._tag).toBe('Failure')
  })
})

describe('a pr-fix on the PR (#1506)', () => {
  const fix = (over: object = {}) => ({
    kind: 'read' as const,
    tickets: [
      {
        issue: 1505,
        title: 'pr-fix for PR #1503:',
        source: 'claim' as const,
        state: 'running',
        cutFromPr: 7,
        labels: [],
        step: 'build',
        claimedAt: new Date(T0 + 5 * 3600_000).toISOString(),
        ...over,
      },
    ],
  })
  const ciWait = [
    requested,
    started,
    done('sync'),
    done('build'),
    done('push'),
    draftOpened,
    red,
    waiting('ci-red', 'ci'),
  ]

  it('shows the fixing line in place of New pr-fix ticket on a CI wait, and dates the claim in History', () => {
    const v = page(ciWait, { fixes: fix() })
    expect(v.fix).toBeNull()
    expect(v.fixing).toEqual([
      { text: 'fixing: #1505 pr-fix for PR #1503: · running · build', href: '/p/p/ticket/1505' },
    ])
    expect(v.history[0]?.text).toBe('pr-fix #1505 taken')
  })
  it('does the same on In review', () => {
    const v = page(
      [
        requested,
        started,
        draftOpened,
        green,
        ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }] as Spec,
      ],
      { fixes: fix() },
    )
    expect(v.fix).toBeNull()
    expect(v.fixing).toHaveLength(1)
  })
  it('keeps the History line after the ticket landed, and after the PR restarted', () => {
    const landed = fix({ state: 'landed' })
    const v = page(ciWait, { fixes: landed })
    expect(v.history.some((h) => h.text === 'pr-fix #1505 taken')).toBe(true)
    expect(v.fixing).toEqual([])
  })
  it('keeps the button and adds no line for a claim naming another PR', () => {
    const v = page(ciWait, { fixes: fix({ cutFromPr: 3 }) })
    expect(v.fix).not.toBeNull()
    expect(v.fixing).toEqual([])
  })
  it('says a failed read on a PR that is no longer waiting', () => {
    const v = page([requested, started, draftOpened, green, ['PrClosed', { headSha: 'f0f0f0f0' }] as Spec], {
      fixes: { kind: 'failed' as const, error: 'projection down' },
    })
    expect(v.doNote).toContain('could not tell whether a pr-fix is open: projection down')
  })
  it('adds no History line for an unclaimed ticket', () => {
    const v = page(ciWait, { fixes: fix({ source: 'listing', cutFromPr: undefined, claimedAt: null }) })
    expect(v.history.some((h) => h.text.includes('taken'))).toBe(false)
    expect(v.fixing).toHaveLength(1)
  })
  const opened = (head: string, issue: number): Spec[] => [
    ['PrFixOpening', { headSha: head, marker: `<!-- lingtai:pr-fix pr=3 head=${head} -->` }] as Spec,
    ['PrFixOpened', { headSha: head, issue }] as Spec,
  ]
  const limited = [...ciWait.slice(0, -1), ...opened('a1a1a1a1', 41), ...opened('b2b2b2b2', 42), ciWait.at(-1)!]
  it('two pr-fixes opened and CI still red: the limit line names both tickets, each a link (0131 §6 item 4)', () => {
    const v = page(limited)
    expect(v.fixLimit?.text).toBe('Lingtai opened two pr-fixes and CI is still red: #41 and #42')
    expect(v.fixLimit?.links).toEqual([
      { text: '#41', href: '/p/p/ticket/41' },
      { text: '#42', href: '/p/p/ticket/42' },
    ])
    // A person's own pr-fix stays unlimited.
    expect(v.fix).not.toBeNull()
    const html = renderToStaticMarkup(<PrDetail project="p" view={v} host={null} />)
    expect(html).toContain('Lingtai opened two pr-fixes and CI is still red')
    expect(html).toContain('href="/p/p/ticket/41"')
    expect(html).toContain('href="/p/p/ticket/42"')
  })
  it('one pr-fix opened, or none: no limit line', () => {
    expect(page([...ciWait.slice(0, -1), ...opened('a1a1a1a1', 41), ciWait.at(-1)!]).fixLimit).toBeUndefined()
    expect(page(ciWait).fixLimit).toBeUndefined()
  })
})

describe('Do is drawn only when it holds something (#1549)', () => {
  const draftBase = {
    project: 'p',
    recipe,
    owner: 'o',
    pr: null,
    events: [],
    spend: null,
    stepNames: STEPS,
    now: new Date(),
  }
  const html = (view: PrPageView) => renderToStaticMarkup(<PrDetail project="p" view={view} host={null} />)
  const Do = 'aria-label="Do"'

  it('an empty draft has no Do section, with or without a previous PR to name', () => {
    expect(html(prPage({ ...draftBase, draft: [], open: null }))).not.toContain(Do)
  })
  it('a draft with a ticket keeps it, for its Submit button', () => {
    const v = prPage({ ...draftBase, draft: [{ ticket: '41', mergeCommit: 'c', title: 'a' }], open: null })
    expect(html(v)).toContain(Do)
  })
  it('a note keeps it', () => {
    expect(html(page([requested]))).toContain(Do)
    expect(html(page([requested, started]))).toContain(Do)
  })
  it('a wait keeps it', () => {
    expect(html(page([requested, started, waiting('sync-rewritten', 'sync')]))).toContain(Do)
  })
  it('an in-review PR with a host has a button without the fix, so the host read never decides Do', () => {
    const review: Spec[] = [
      requested,
      started,
      draftOpened,
      green,
      ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }],
    ]
    const v = page(review)
    expect(v.buttons.length).toBeGreaterThan(0)
    expect(html({ ...v, fix: null })).toContain(Do)
    // …and a CI wait has its wait.
    const ci = page([
      requested,
      started,
      done('sync'),
      done('build'),
      done('push'),
      draftOpened,
      red,
      waiting('ci-red', 'ci'),
    ])
    expect(ci.wait).not.toBeNull()
  })
  it('a fix on its own keeps it', () => {
    const v = { ...page([requested, started]), doNote: null, fix: { kind: 'link' as const, href: 'https://x' } }
    expect(html({ ...v, buttons: [], wait: null, fixing: [] })).toContain(Do)
    expect(html({ ...v, buttons: [], wait: null, fixing: [], fix: null })).not.toContain(Do)
  })
})

describe('the pr-fix offer waits on the host (#1549)', () => {
  const ok = (state: 'open' | 'closed', merged: boolean, draft = false): HostRead => ({
    kind: 'ok',
    state,
    merged,
    draft,
  })
  const link = { kind: 'link' as const, href: 'https://github.com/o/p/issues/new' }
  const asHtml = async (read: HostRead, fix: PageFix | null = link) => {
    const el = await PrFixSlot({ project: 'p', n: 7, read: Promise.resolve(read), fix })
    return el === null ? '' : renderToStaticMarkup(el)
  }

  it('fixOffered is false only for a closed PR', () => {
    expect(fixOffered(ok('closed', true))).toBe(false)
    expect(fixOffered(ok('closed', false))).toBe(false)
    expect(fixOffered(ok('open', false))).toBe(true)
    expect(fixOffered(ok('open', false, true))).toBe(true)
    expect(fixOffered({ kind: 'failed', reason: 'rate limited' })).toBe(true)
  })
  it('merged on the host: no button and no replacement sentence', async () => {
    expect(await asHtml(ok('closed', true))).toBe('')
    expect(await asHtml(ok('closed', false))).toBe('')
  })
  it('a failed read, an open PR and a draft keep the button', async () => {
    expect(await asHtml({ kind: 'failed', reason: 'x' })).toContain('New pr-fix ticket')
    expect(await asHtml(ok('open', false))).toContain('New pr-fix ticket')
    expect(await asHtml(ok('open', false, true))).toContain('New pr-fix ticket')
  })
  it('a command for a local source is withheld the same way', async () => {
    const command = { kind: 'command' as const, command: 'lingtai ticket new --project p', note: 'n' }
    expect(await asHtml(ok('closed', true), command)).toBe('')
    expect(await asHtml(ok('open', false), command)).toContain('lingtai ticket new --project p')
  })
  it('a PR with no offer draws nothing whatever the host says', async () => {
    expect(await asHtml(ok('open', false), null)).toBe('')
  })
})

describe('an ended PR shows its summary read-only, without the machine sentence (#1549)', () => {
  const review: Spec[] = [
    requested,
    started,
    ['PrSummaryWritten', { by: 'agent', at: 'submit', title: 'Shelf', summary: 'A shelf and a wall.', basedOn: 0 }],
    draftOpened,
    green,
    ['PrOpened', { host: 'github', number: 88, url: 'https://github.com/o/p/pull/88' }],
  ]
  for (const [name, end] of [
    ['merged', ['PrMerged', { how: 'host', headSha: 'f0f0f0f0', mergeSha: 'm' }]],
    ['closed', ['PrClosed', { headSha: 'f0f0f0f0' }]],
  ] as const) {
    it(`${name}: no refusal, not editable, text kept, no Save`, () => {
      const v = page([...review, end])
      expect(v.summary?.refusal).toBeNull()
      expect(v.summary?.editable).toBe(false)
      expect(v.summary?.text).toBe('A shelf and a wall.')
      const out = renderToStaticMarkup(<PrDetail project="p" view={v} host={null} />)
      expect(out).not.toContain('Save')
      expect(out).not.toContain('nothing open to push a summary to')
      expect(out).toContain('A shelf and a wall.')
    })
  }
  it('an open PR still has its Save', () => {
    const out = renderToStaticMarkup(<PrDetail project="p" view={page(review)} host={null} />)
    expect(out).toContain('Save')
  })
})

describe('what Lingtai read under each failing check (#1610)', () => {
  const failure = {
    job: 'e2e',
    step: 'Run tests',
    command: 'pnpm test',
    annotations: [{ path: 'src/a.ts', line: 7, message: 'boom' }],
    excerpt: 'FAIL <b>x</b>\nexpected 1',
  }
  const twoRed: Spec = [
    'PrChecked',
    {
      headSha: 'f0f0f0f0',
      verdict: 'red',
      checks: [
        { name: 'unit', state: 'success', url: 'https://ci/1' },
        { name: 'e2e', state: 'failure', url: '', failing: true },
        { name: 'lint', state: 'failure', url: 'https://ci/3', failing: true },
      ],
    },
  ]
  const read = (headSha = 'f0f0f0f0'): Spec => [
    'PrCiFailureRead',
    {
      headSha,
      checks: [
        { name: 'e2e', url: '', failure },
        { name: 'lint', url: 'https://ci/3', unread: 'the App actions permission is missing' },
        { name: 'unit', url: 'https://ci/1', unread: 'not failing' },
      ],
    },
  ]
  const pre: Spec[] = [requested, started, draftOpened]
  const row = (v: PrPageView, name: string) => v.checks.rows.find((r) => r.name === name)

  it('the read for the checks head gives a failing row its failure and another its reason, matched on the raw url', () => {
    const v = page([...pre, twoRed, read()])
    expect(row(v, 'e2e')?.failure).toEqual(failure)
    expect(row(v, 'e2e')?.url).toBeNull()
    expect(row(v, 'lint')?.unread).toBe('the App actions permission is missing')
    expect(row(v, 'unit')).not.toHaveProperty('failure')
    expect(row(v, 'unit')).not.toHaveProperty('unread')
  })

  it('a read for another head gives none', () => {
    const v = page([...pre, twoRed, read('bbbbbbb2222222')])
    for (const r of v.checks.rows) {
      expect(r).not.toHaveProperty('failure')
      expect(r).not.toHaveProperty('unread')
    }
  })

  it('a head read red that later turns green with no new commit shows no old failure', () => {
    const regreen: Spec = [
      'PrChecked',
      {
        headSha: 'f0f0f0f0',
        verdict: 'green',
        checks: [
          { name: 'e2e', state: 'success', url: '' },
          { name: 'lint', state: 'success', url: 'https://ci/3' },
        ],
      },
    ]
    const v = page([...pre, twoRed, read(), regreen])
    for (const r of v.checks.rows) {
      expect(r).not.toHaveProperty('failure')
      expect(r).not.toHaveProperty('unread')
    }
  })

  it('draws the excerpt in a pre under its row, escaped, and the reason in the unread row', () => {
    const out = renderToStaticMarkup(<PrDetail project="p" view={page([...pre, twoRed, read()])} host={null} />)
    expect(out).toMatch(/<li[^>]*failing[^>]*>.*?<pre>FAIL &lt;b&gt;x&lt;\/b&gt;\nexpected 1<\/pre>/s)
    expect(out).toContain('Run tests · pnpm test')
    expect(out).toContain('src/a.ts:7 boom')
    expect(out).not.toContain('<b>x</b>')
    expect(out).toMatch(/lint<\/b>.*?https:\/\/ci\/3.*?not read: the App actions permission is missing<\/span><\/li>/s)
  })
})
