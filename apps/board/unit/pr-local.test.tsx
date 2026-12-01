/**
 * A local project's PR (#1544): the PR is a branch in the person's checkout, there is no CI and no pull request, and
 * finishing it is a merge into main. Beside the GitHub cases and never in place of them: a GitHub project and one on
 * another remote URL read as they always did.
 */
import { type Envelope, reducePr } from '@lingtai/domain'
import type { Recipe } from '@lingtai/recipe'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PrDetail } from '../src/app/pr-detail.tsx'
import { summarise } from '../src/lib/history.ts'
import { type CardView, type PrBoardInput, prBoard } from '../src/lib/pr-board.ts'
import { type PrPageView, prPage } from '../src/lib/pr-page.ts'
import { emptyBill } from '../src/lib/spend.ts'

const base = {
  mode: 'team',
  branch: { main: 'main', personal: 'lingtai-base' },
  steps: { claim: [] },
  runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
}
const local = { ...base, repo: { remote: '/path/comic-local' }, source: { tickets: 'db' } } as unknown as Recipe
const tilde = { ...base, repo: { remote: '~/work/comic' }, source: { tickets: 'db' } } as unknown as Recipe
const gitlab = {
  ...base,
  repo: { remote: 'git@gitlab.com:o/p.git' },
  source: { tickets: 'github' },
} as unknown as Recipe
const github = { ...base, source: { tickets: 'github' } } as unknown as Recipe

const STEPS = ['sync', 'build', 'summary', 'push', 'open', 'ci', 'topup', 'ready']
const T0 = Date.UTC(2026, 10, 20, 11, 0, 0)
type Spec = readonly [string, unknown, number?]
function events(specs: readonly Spec[]): Envelope[] {
  let at = T0
  return specs.map(([type, data, gap], i) => {
    at += (gap ?? 60) * 1000
    return {
      seq: BigInt(i + 1),
      streamId: 'pr-p-1',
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
const tickets = [{ ticket: '1', mergeCommit: 'c1c1c1c1', title: 'a page' }]
const requested: Spec = ['PrSubmitRequested', { by: 'human:steven' }]
const started: Spec = [
  'PrInProgress',
  {
    because: 'submit',
    branch: 'lingtai-base',
    main: 'main',
    frozenSha: 'f0f0f0f0',
    prBranch: 'lingtai-base-pr-1',
    tickets,
  },
]
const done = (step: string): Spec => ['PrStepDone', { step, headSha: 'f0f0f0f0' }]
const opened: Spec = ['PrOpened', { host: 'none', number: null, url: null }]
const review: Spec[] = [requested, started, done('sync'), done('build'), done('summary'), done('push'), opened]

function page(specs: readonly Spec[], recipe: Recipe): PrPageView {
  const evs = events(specs)
  return prPage({
    project: 'p',
    recipe,
    owner: null,
    pr: reducePr(evs),
    events: evs,
    draft: [],
    open: null,
    spend: { ...emptyBill(), reportedCents: 100, reportedRuns: 1 },
    stepNames: STEPS,
    now: new Date(T0 + 3600_000),
  })
}

const MERGE = ['git -C /path/comic-local switch main', 'git -C /path/comic-local merge --no-ff lingtai-base-pr-1']

describe('the Draft card of a project whose remote is a path', () => {
  const input = (recipe: Recipe): PrBoardInput => ({
    project: 'p',
    recipe,
    prs: [],
    draft: [{ ticket: '1', title: 'a page', mergeCommit: 'c1' }],
    stepNames: STEPS,
    spend: new Map(),
    daemon: 'running',
    viewer: 'human:me',
    newFixHref: { kind: 'link', href: 'https://example.test/new' },
  })
  const submit = (recipe: Recipe) => {
    const card = prBoard(input(recipe)).columns.find((c) => c.id === 'draft')!.cards[0] as CardView
    return card.sub.find((s) => s.startsWith('submit:')) ?? ''
  }
  it('names the checkout and mentions no GitHub, no CI and no draft PR', () => {
    const line = submit(local)
    expect(line).toContain('pushes the PR branch into your checkout')
    expect(line).not.toMatch(/GitHub|CI|draft PR/)
  })
  it('a ~/ path is a checkout too', () => {
    expect(submit(tilde)).toContain('into your checkout')
  })
  it('another remote URL and GitHub read exactly as before', () => {
    expect(submit(gitlab)).toContain('brings main in, builds, pushes, runs CI on a GitHub draft PR, writes the summary')
    expect(submit(gitlab)).not.toContain('checkout')
    expect(submit(github)).toContain('brings main in, builds, pushes, runs CI on a GitHub draft PR, writes the summary')
  })
})

describe('the page of a local project’s PR in review', () => {
  const v = page(review, local)
  it('the open row says what happened: a branch pushed into the checkout', () => {
    const open = v.steps.find((s) => s.step === 'open')!
    expect(open.status).toBe('done')
    expect(open.label).toBe('Push the branch into your checkout')
    expect(v.steps.find((s) => s.step === 'push')?.text).toBe(
      'pushed · f0f0f0f → lingtai-base-pr-1 into /path/comic-local',
    )
  })
  it('CI and Ready give a reason of their own, with no GitHub in it', () => {
    const ci = v.steps.find((s) => s.step === 'ci')!
    const ready = v.steps.find((s) => s.step === 'ready')!
    expect(ci.text).toBe('no CI step — there is no CI: the PR is a branch in your checkout')
    expect(ready.text).toBe('nothing to mark ready: merge the branch into main')
    expect(v.checks.head).toBe(ci.text)
    expect(`${ci.text} ${ready.text}`).not.toMatch(/GitHub|remote/)
  })
  it('the summary heading names no GitHub and there is no paste note', () => {
    expect(v.summary?.heading).toBe('Summary — what this PR holds')
    expect(v.summary?.notes.join(' ')).not.toMatch(/paste|GitHub/)
  })
  it('the Do panel prints the two merge commands and says Lingtai sees the merge', () => {
    expect(v.merge).toEqual({ main: 'main', commands: MERGE })
    expect(v.doNote).toContain('lingtai-base-pr-1')
    expect(v.doNote).toContain('Lingtai sees the merge')
    expect(v.wait).toBeNull()
    const html = renderToStaticMarkup(<PrDetail project="p" view={v} host={null} />)
    expect(html).toContain('git -C /path/comic-local switch main')
    expect(html).toContain('git -C /path/comic-local merge --no-ff lingtai-base-pr-1')
    expect(html).toContain('Summary — what this PR holds')
    expect(html).not.toContain('on GitHub')
  })
  it('History says the branch is in the checkout to merge, not “open it by hand”', () => {
    const text = v.history.map((h) => h.text).join('\n')
    expect(text).toContain('pushed into your checkout: merge it into main')
    expect(text).not.toContain('open it by hand')
  })
  it('a ~/ path is printed as recorded', () => {
    expect(page(review, tilde).merge?.commands[0]).toBe('git -C ~/work/comic switch main')
  })
})

describe('the same PR on another remote URL and on GitHub reads as before', () => {
  it('another remote: open it by hand, yours to do on this remote, paste', () => {
    const v = page(review, gitlab)
    expect(v.merge).toBeNull()
    expect(v.steps.find((s) => s.step === 'open')?.label).toBe('Open the draft PR')
    expect(v.steps.find((s) => s.step === 'ready')?.text).toContain('yours to do on this remote')
    expect(v.steps.find((s) => s.step === 'ci')?.text).toMatch(/not GitHub/)
    expect(v.summary?.heading).toBe("Summary — the PR's description on GitHub")
    expect(v.summary?.notes.join(' ')).toContain('printed for you to paste')
    expect(v.history.map((h) => h.text).join('\n')).toContain('open it by hand, it is not followed')
  })
  it('GitHub: the heading and no merge commands', () => {
    const v = page(
      [requested, started, ['PrDraftOpened', { number: 3, nodeId: 'N', url: 'https://github.com/o/p/pull/3' }]],
      github,
    )
    expect(v.summary?.heading).toBe("Summary — the PR's description on GitHub")
    expect(v.merge).toBeNull()
  })
  it('the history sentence reads as today where the caller gave no destination', () => {
    const [e] = events([opened])
    expect(summarise(e!, { attempts: new Map() })).toBe('The PR is in review: open it by hand, it is not followed')
  })
})

describe('a local PR waiting on a conflict prints git -C, as its card does', () => {
  it('the by-hand commands name the checkout', () => {
    const v = page(
      [requested, started, ['PrWaiting', { step: 'sync', reason: 'sync-conflict', detail: 'x', headSha: 'f0f0f0f0' }]],
      local,
    )
    expect(v.wait?.byHand).toEqual([
      'git -C /path/comic-local switch -c lingtai-base-pr-1 f0f0f0f',
      'git -C /path/comic-local merge main # resolve, commit',
      'git -C /path/comic-local switch main # leave lingtai-base-pr-1, so later landings are not refused',
      'lingtai pr retry p # checks it, builds it, goes on',
    ])
    expect(v.wait?.byHand.join('\n')).not.toMatch(/origin|push/)
  })
})

describe('the catch-up line (#1371) on a local PR’s page', () => {
  it('is in History after PrMerged', () => {
    const v = page(
      [
        ...review,
        ['PrMerged', { how: 'git', headSha: 'f0f0f0f0', mergeSha: null }],
        ['PrCaughtUp', { mainSha: 'e2243c7aaaaaaa', mergeCommit: 'abc1234def' }],
      ],
      local,
    )
    expect(v.history.map((h) => h.text)).toContain('The personal branch was caught up with main at e2243c7 as abc1234')
    expect(v.merge).toBeNull()
  })
})

describe('words of a local PR hold no GitHub where the page is rendered', () => {
  it('the rendered in-review page never mentions a pull request to open', () => {
    const html = renderToStaticMarkup(<PrDetail project="p" view={page(review, local)} host={null} />)
    expect(html).not.toContain('open the pull request')
  })
})
