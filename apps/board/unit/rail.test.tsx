/**
 * The ten steps, drawn as the sequence they are.
 *
 * A running card carried thirteen objects and two of them were sequences
 * wearing the clothes of a counter (#170,
 * [the-card.md](../../../doc/design/the-card.md)). The steps were a wrapped
 * row of equal pills in the same `.meta` class as the money and the turns, so
 * `pill pass` green meant *a gate action passed* in one list and *this step
 * passed* in the other, and a reader had to know which list they were in before
 * the colour meant anything.
 *
 * What is asserted here is the part a screenshot cannot settle: that all ten
 * steps are drawn in every lane that reduces, that the three states which look
 * empty are told apart by something other than lightness, that the step name
 * is said once, and that the row stayed the unit — six objects, not thirteen.
 *
 * It was five until 2026-09-23 (0058 §3, `#227`), and this file is what holds
 * the ten — `doc/design/the-card.md` sends a reader here for exactly that. The
 * count moved and the rule did not: the bar may not draw fewer than the
 * vocabulary has, whatever the vocabulary has.
 *
 * The geometry is asserted against `globals.css` rather than against a browser,
 * because this suite has no DOM (the root `vitest.config.ts` sets no environment). A
 * number read out of the stylesheet fails when somebody changes the stylesheet,
 * which is the property that matters; a number copied into this file would
 * assert its own copy.
 */
import { readFileSync } from 'node:fs'

import type { StepPlan } from '@lingtai/conductor/filter'
import {
  decideRoute,
  offerFor,
  reduceAttempt,
  STEPS,
  type Action,
  type Envelope,
  type Finding,
  type JudgeReply,
  type Proposal,
  type Step,
} from '@lingtai/domain'
import { aWaitId } from '@lingtai/domain/test/events'
import type { TaskCard } from '@lingtai/projector/task-view'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { landedCount } from '../src/app/footer.tsx'
import { Card, LandedRow } from '../src/app/page.tsx'
import { Rail, segTitle } from '../src/app/rail.tsx'
import { LANDED_OPEN, WAITING_RAILS, railCandidates, toCard } from '../src/lib/board.ts'
import { progressOf, spentOf, type AttemptProgress, type StepProgress } from '../src/lib/progress.ts'
import { planOf, type PlanView } from '../src/lib/queued.ts'
import { emptyBill, grantedOf, type Bill } from '../src/lib/spend.ts'

/** A bill with one reported row, for a card fixture that wants a single dollar figure. */
function billFor(usd: number | null): Bill {
  if (usd === null) return emptyBill()
  return { ...emptyBill(), reportedCents: Math.round(usd * 100), reportedRuns: 1 }
}

/**
 * `task()`'s own fixture money, now that `TaskCard` carries neither figure
 * (`#506`): the board reads both off `spend`, so this fixture hands `card()`
 * the same two bills directly rather than threading them through the card.
 */
const COST_USD = 5.92
const REPAIR_COST_USD = 4.88

const CSS = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')

// --- the log ---------------------------------------------------------------

let seq = 0n

function at(time: string, type: string, data: unknown): Envelope {
  seq += 1n
  return {
    seq,
    streamId: 'pass-170',
    version: Number(seq),
    type,
    schemaVer: 2,
    data,
    actor: 'conductor',
    causation: null,
    at: new Date(time),
  }
}

/**
 * `StepStarted{runId, step, round}` and `StepEnded{runId, outcome}` — the
 * two events a real step visit writes since #502, replacing the per-action
 * `StepRequested`/`StepStarted(step,action)`/`StepPassed`/`StepFailed` this
 * file used to build directly.
 */
const started = (step: Step, round = 0) => ({ runId: 'pass-170', step, round })
const ended = (step: Step, actions: Action[], round = 0) => ({ runId: 'pass-170', outcome: { step, round, actions } })

/** A `verdict`-yield action, the shape a `run:`/`agent:` check or review declares. */
function verdictAction(
  name: string,
  evidence: string,
  verdict: 'accepted' | 'refused' = 'accepted',
  findings: Finding[] = [],
): Action {
  return {
    plugin: 'run',
    name,
    onSha: 'b1b8694',
    evidence,
    yields: 'verdict',
    result: { _tag: 'Completed', assessment: { verdict, findings } },
  }
}

/** A `signoff`-yield action with a live, unanswered request — `ApprovalRequested`'s replacement (#502). */
function signoffAction(name: string, question: string): Action {
  return {
    plugin: 'human',
    name,
    onSha: 'b1b8694',
    evidence: '',
    yields: 'signoff',
    result: { _tag: 'Completed', requested: { question } },
  }
}

/**
 * A recipe with a point holding two actions, which the repository's own does:
 * `proposed` is `build` and `review`, and it is the case `1 passed` answered
 * worst — one action of two, reported as a whole point going green.
 */
const PLAN: StepPlan = new Map([
  ['admit', []],
  ['prepared', [{ name: 'install', budgetMs: 10 * 60_000 }]],
  [
    'proposed',
    [
      { name: 'build', budgetMs: 20 * 60_000 },
      { name: 'review', budgetMs: 20 * 60_000 },
    ],
  ],
  ['merge', []],
  ['end', [{ name: 'close the ticket', budgetMs: null }]],
])

/** `StepsResolved`, from a plan — the log's own record of what was configured. */
const resolved = (plan: StepPlan) =>
  at('2026-09-15T17:12:30Z', 'StepsResolved', {
    runId: 'pass-170',
    configHash: 'abc',
    steps: STEPS.map((step) => ({
      step: step,
      actions: (plan.get(step) ?? []).map((a) => a.name),
    })),
  })

/** Installed, agent finished, build running and review not reached. */
function running(): Envelope[] {
  seq = 0n
  return [
    at('2026-09-15T17:12:20Z', 'StepStarted', started('prepared')),
    at('2026-09-15T17:12:26Z', 'StepEnded', ended('prepared', [verdictAction('install', 'ok')])),
    at('2026-09-15T17:12:30Z', 'RunStarted', {
      ticketId: 'ticket-lingtai-170',
      invocation: {
        command: 'claude',
        args: [],
        limits: { turns: 150, wallMs: 3_600_000 },
      },
    }),
    resolved(PLAN),
    at('2026-09-15T17:20:42Z', 'RunFinished', {
      exitCode: 0,
      turns: 48,
      durationMs: 492_000,
    }),
    at('2026-09-15T17:20:43Z', 'StepStarted', started('proposed')),
  ]
}

/** The same run, refused at the build. */
const refused = (): Envelope[] => [
  ...running(),
  at('2026-09-15T17:34:00Z', 'StepEnded', ended('proposed', [verdictAction('build', '2 tests failed', 'refused')])),
]

/**
 * The same refusal, with the round the pipeline ordinarily buys to answer it
 * — mid-round: the fixer is running and nothing about the pass has concluded
 * yet.
 *
 * `rounds: 3` in this repository's own recipe, so this is the common path and
 * not an edge: `StepStarted{implement, round: 1}`, no `RunStarted` between (a
 * round is a step inside a run), and `task_view` keeps the card `running`
 * throughout (`task-view.ts:554`).
 *
 * **No `PassRouted` here** (`#502`'s own gap, closed here): `conduct.ts`
 * appends every `PassRouted` in one batch after the whole pass's walk
 * returns, strictly after this `StepStarted` and after whatever the round
 * goes on to do — so while the round is actually running, as this fixture
 * is, the log has not written one yet. `fixSpent` below is where it belongs.
 */
const fixRound = (): Envelope[] => [...refused(), at('2026-09-15T17:34:01Z', 'StepStarted', started('implement', 1))]

/**
 * That round back, having committed nothing: the refusal stands, and only
 * now — the whole pass over — does `PassRouted` land, last on the stream,
 * for the same reason `fixRound` above has none.
 */
const fixSpent = (): Envelope[] => {
  const proposal: Proposal = { _tag: 'BuildRed', output: '2 tests failed' }
  const offer = offerFor(
    proposal,
    { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 },
    { rounds: 0, newAttempts: 0 },
  )
  const reply: JudgeReply = { _tag: 'Selected', candidate: 'fix-lines', why: 'same-worktree judge' }
  const decision = decideRoute(offer, reply)
  return [
    ...fixRound(),
    at(
      '2026-09-15T17:48:00Z',
      'StepEnded',
      ended(
        'implement',
        [
          {
            plugin: 'agent',
            name: 'write the change',
            onSha: 'b1b8694',
            evidence: '',
            yields: 'commit',
            result: { _tag: 'Completed', head: null, question: null },
          },
        ],
        1,
      ),
    ),
    at('2026-09-15T17:48:01Z', 'PassRouted', { runId: 'pass-170', offer, reply, decision }),
  ]
}

/**
 * A pass every gate passed, and the merge lane refused.
 *
 * The scenario verbatim: `RunStarted, StepsResolved, RunFinished`, the build
 * and the review green — and then nothing at all, because `IntegrationRefused`
 * is appended to `int-lingtai-main` and never touches the run's stream. What
 * reaches the card is `task_view`'s doing: Waiting, and `conflict: base moved`
 * as the note (`task-view.ts:637`).
 */
function refusedByTheLane(): Envelope[] {
  // Up through `RunFinished`, before `proposed` ever starts — `running()` is
  // now six events long and the last of them is `proposed`'s own
  // `StepStarted`, which this fixture writes itself below.
  const upToTheAgent = running().slice(0, 5)
  return [
    ...upToTheAgent,
    at('2026-09-15T17:20:43Z', 'StepStarted', started('proposed')),
    at(
      '2026-09-15T17:22:00Z',
      'StepEnded',
      ended('proposed', [verdictAction('build', 'ok'), verdictAction('review', 'no findings')]),
    ),
  ]
}

/**
 * The install refused, so the pipeline stopped there.
 *
 * The plan is on the record and names `build` and `review` at `proposed`, and
 * nothing whatever happened at that point — which is the same *shape* as the
 * doctor's finding below and is the opposite of it in meaning: the pipeline
 * stops at the first refusal (0041 §4), so those two not running is the
 * pipeline working.
 */
function refusedAtPrepared(): Envelope[] {
  seq = 0n
  return [
    at('2026-09-15T17:12:20Z', 'StepStarted', started('prepared')),
    resolved(PLAN),
    at(
      '2026-09-15T17:12:26Z',
      'StepEnded',
      ended('prepared', [verdictAction('install', 'the lockfile is out of date', 'refused')]),
    ),
  ]
}

/**
 * A run that recorded no plan at all: `RunStarted`, `RunFinished`, nothing else.
 *
 * A run that died before `StepsResolved` was appended, or one predating the
 * event. The reducer falls back to the recipe being read *now*, which is exactly
 * the case the doctor's `planned` CTE cannot see, because it selects from
 * `StepsResolved` rows.
 */
function noPlanRecorded(): Envelope[] {
  seq = 0n
  return [
    at('2026-09-15T17:12:30Z', 'RunStarted', {
      ticketId: 'ticket-lingtai-170',
      invocation: {
        command: 'claude',
        args: [],
        limits: { turns: 150, wallMs: 3_600_000 },
      },
    }),
    at('2026-09-15T17:20:42Z', 'RunFinished', {
      exitCode: 0,
      turns: 12,
      durationMs: 492_000,
      costUsd: 1.1,
    }),
  ]
}

/**
 * **The three items `lingtai doctor` used to name, as a fixture.**
 *
 * The comparison finds an item that landed whose last run's
 * `StepsResolved` named actions at a point and whose stream carries no gate
 * event there at all — no request, no verdict, no approval, no waiver. That is
 * #49, #53 and #55 at `merge`, and until #170 it reached the doctor as a FAIL
 * and the board as nothing whatever; since `#257` the doctor row is gone and
 * the rail is the only place it is drawn.
 *
 * So: `merge` is configured, every other point ran, and the item landed.
 */
const MERGE_PLAN: StepPlan = new Map([...PLAN, ['merge', [{ name: 'approve', budgetMs: null }]]])

function landedPastMerge(): Envelope[] {
  seq = 0n
  return [
    at('2026-09-15T17:12:20Z', 'StepStarted', started('prepared')),
    at('2026-09-15T17:12:26Z', 'StepEnded', ended('prepared', [verdictAction('install', 'ok')])),
    at('2026-09-15T17:12:30Z', 'RunStarted', {
      ticketId: 'ticket-lingtai-55',
      invocation: {
        command: 'claude',
        args: [],
        limits: { turns: 150, wallMs: 3_600_000 },
      },
    }),
    resolved(MERGE_PLAN),
    at('2026-09-15T17:20:42Z', 'RunFinished', {
      exitCode: 0,
      turns: 25,
      durationMs: 492_000,
    }),
    at('2026-09-15T17:20:43Z', 'StepStarted', started('proposed')),
    at(
      '2026-09-15T17:22:00Z',
      'StepEnded',
      ended('proposed', [verdictAction('build', 'ok'), verdictAction('review', 'no findings')]),
    ),
    // And nothing at all at `merge`. That is the whole of the finding.
  ]
}

// --- the card --------------------------------------------------------------

function task(over: Partial<TaskCard> = {}): TaskCard {
  return {
    taskId: 'ticket-lingtai-170',
    project: 'lingtai',
    issue: '170',
    title: 'the five steps are a sequence, so draw one',
    kind: 'tech-debt',
    state: 'running',
    runId: 'pass-170',
    turns: 48,
    passed: 1,
    failed: 0,
    waived: 0,
    approved: 0,
    baseSha: null,
    headSha: null,
    files: null,
    insertions: null,
    deletions: null,
    note: null,
    updatedAt: new Date('2026-09-15T17:20:43Z'),
    closedAt: null,
    attempts: 2,
    newAttempts: 1,
    newAttemptsOf: 1,
    lastAttemptAt: null,
    awaitingSha: null,
    awaitingApproval: false,
    // A real wait when the caller asks for `state: 'waiting'` — `wait: null`
    // there is the combination `toCard`/`waitOf` can never produce.
    wait:
      over.state === 'waiting'
        ? { waitId: aWaitId(), reason: { _tag: 'OwnQuestion', question: 'still relevant?', by: 'steven' } }
        : null,
    answer: null,
    split: null,
    triage: { started: null, result: null },
    triageHeadSha: null,
    repairPending: false,
    ...over,
  }
}

/**
 * What the board hands `toCard` for the held line (#826): the rounds off the
 * run's state, no grants (these fixtures carry no `RunSpent`), and nothing
 * where there is no progress, so no held line either.
 */
const roundsFor = (events: Envelope[], progress: AttemptProgress | null) =>
  progress === null
    ? null
    : { spent: spentOf(reduceAttempt(events).roundsOpened, grantedOf([])), granted: grantedOf([]) }

const card = (
  t: Partial<TaskCard>,
  events: Envelope[],
  plan = PLAN,
  over = false,
  limits: { refusalFixes: number; newAttempts: number } | null = null,
) => {
  const merged = task(t)
  const progress = progressOf(reduceAttempt(events), plan, over ? 'landed' : null)
  return toCard(
    merged,
    null,
    progress,
    null,
    limits,
    billFor(COST_USD),
    billFor(REPAIR_COST_USD),
    undefined,
    null,
    roundsFor(events, progress),
  )
}

const render = (
  t: Partial<TaskCard>,
  events: Envelope[],
  plan = PLAN,
  over = false,
  limits: { refusalFixes: number; newAttempts: number } | null = null,
) =>
  renderToStaticMarkup(
    <Card card={card(t, events, plan, over, limits)} showProject={false} issue={null} paused={false} />,
  )

/**
 * The card as the *board* builds it, with `railCandidates` supplying `over`
 * rather than the test asserting its own answer.
 *
 * `laneProgress` is the one thing here that cannot be called without a
 * database, and `over` is the whole of what it decides — so the decision lives
 * in a pure function and this composes the two the way the board does.
 */
const asBoard = (t: Partial<TaskCard>, events: Envelope[], plan = PLAN) => {
  const one = task(t)
  const [candidate] = railCandidates([one])
  const progress = candidate ? progressOf(reduceAttempt(events), plan, candidate.ending) : null
  return toCard(one, null, progress, null, null, undefined, undefined, undefined, null, roundsFor(events, progress))
}

// --- reading the markup ----------------------------------------------------

/** The ten segments, as the step state each carries. */
const segments = (html: string): string[] => [...html.matchAll(/<li class="seg s-([a-z-]+)"/g)].map((m) => m[1] ?? '')

/** Every cell's tone, in order, across the whole rail. */
const cells = (html: string): string[] => [...html.matchAll(/<span class="scell (t-[a-z]+)"/g)].map((m) => m[1] ?? '')

/** The cells belonging to one step, by its position in `STEPS`. */
function cellsAt(html: string, step: Step): string[] {
  const parts = html.split(/<li class="seg s-[a-z-]+"/).slice(1)
  const one = parts[STEPS.indexOf(step)] ?? ''
  return [...one.matchAll(/<span class="scell (t-[a-z]+)"/g)].map((m) => m[1] ?? '')
}

/** The ten names under the bar, each with the weight it carries. */
const labels = (html: string): [string, string][] =>
  [...html.matchAll(/<span class="slab (l-[a-z]+)">([^<]*)<\/span>/g)].map((m) => [m[1] ?? '', m[2] ?? ''])

/** The one sentence under the bar, as a reader sees it — never its title. */
function sentence(html: string): string {
  const m = /<p class="snow[^"]*"[^>]*>(.*?)<\/p>/s.exec(html)
  return (m?.[1] ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * What the card carries, counted the way #170 counts it: every pill, plus the
 * sequence, which is one object however many segments it draws. That is the
 * whole of the design — the bar, its labels and its sentence are one thing
 * that answers *where has this got to*, and thirteen boxed facts were thirteen.
 * The bar going from five segments to ten does not move this number, which is
 * the property the counting rule was written for.
 */
const objects = (html: string): number =>
  (html.match(/<li class="pill/g) ?? []).length + (html.match(/<div class="seq"/g) ?? []).length

// --- what a running card says ---------------------------------------------

describe('a running card', () => {
  it('draws the bar, the ten names and one sentence', () => {
    const html = render({}, running())

    expect(segments(html)).toEqual([
      // `claim` ran, or there would be no attempt (#941); `admit` has a default
      // action and has not been reached.
      'passed',
      'pending',
      'passed',
      // `design`, `build`, `review` — nothing configured and no default.
      'skipped',
      // `implement` has a default action and is not reached yet.
      'pending',
      'skipped',
      'skipped',
      'running',
      // `merge` has a default action, not reached yet.
      'pending',
      'pending',
    ])
    expect(labels(html).map(([, name]) => name)).toEqual([...STEPS])
    expect((html.match(/<p class="snow/g) ?? []).length).toBe(1)
  })

  /**
   * It read `proposed:build 42s / 20m`. The highlighted label already says
   * `proposed`, so the sentence used to be the action and its bound and
   * nothing else — one fact said once.
   *
   * **Since #502, a running step carries no action at all** (`StepStarted`
   * is `{step, round}`, with no action — `progress.ts`'s own header on
   * `StepStarted`) — so there is no second name left to say, and the
   * sentence is bare elapsed time.
   */
  it("says the step's name in the label and names no action, since a running step carries none any more", () => {
    const html = render({}, running())

    expect(labels(html)).toContainEqual(['l-at', 'proposed'])
    // `elapsed()`'s own three shapes — `41s`, `2m34s`, `1h07m` — and nothing else.
    expect(sentence(html)).toMatch(/^\d+s$|^\d+m\d+s$|^\d+h\d+m$/)
    expect(sentence(html)).not.toContain('proposed')
  })

  /**
   * **No denominator while a step is running, since #502** — the per-action
   * budget `StepStarted{step,action}` used to carry went with the per-action
   * event itself; `StepStarted{step,round}` sets `budgetMs: null`
   * (`progress.ts`).
   */
  it('carries no denominator while a step is running', () => {
    expect(sentence(render({}, running()))).not.toContain('/')
  })

  /**
   * Four tones, and `off` is the one doing work no colour can: *nothing
   * configured* and *not reached yet* are both grey, so the difference has to
   * survive being grey. It is italic, in `globals.css`.
   */
  it('gives each name the weight its step has earned', () => {
    expect(labels(render({}, running()))).toEqual([
      ['l-done', 'claim'],
      ['l-done', 'admit'],
      ['l-done', 'prepared'],
      ['l-off', 'design'],
      ['l-done', 'implement'],
      ['l-off', 'build'],
      ['l-off', 'review'],
      ['l-at', 'proposed'],
      ['l-done', 'merge'],
      ['l-done', 'end'],
    ])
    expect(CSS).toMatch(/\.slab\.l-off\s*\{[^}]*font-style:\s*italic/)
  })

  it('says so when the agent has finished and no step has started', () => {
    // `running()` is six events; the sixth is `proposed`'s own `StepStarted`.
    const between = running().slice(0, 5)
    expect(sentence(render({}, between))).toBe('between steps')
  })

  /**
   * **Six, down from thirteen.** The row is the unit: every pill on the old
   * card was a true fact somebody added for a good reason, and none of those
   * arguments was about the row (`the-bar.md`, one surface along).
   *
   * This fixture is the heaviest running card there is — elapsed, turns, the
   * work's money, what answering cost, a second attempt, a restart, a passed
   * gate and a live phase.
   */
  it('carries six objects, not thirteen', () => {
    const html = render({}, running())

    expect(objects(html)).toBeLessThanOrEqual(6)
    // And it is six because it still says all of it, not because facts were
    // dropped: the work's money and what answering cost stay two numbers (#84).
    expect(html).toContain('$5.92')
    expect(html).toContain('$4.88 answering')
    expect(html).toContain('48 turns')
  })

  /**
   * `attempt 2` and `restart 1 of 1` are 0040's two axes — depth and breadth —
   * and they sat as two unrelated pills among the scalars. One object, and the
   * two numbers still distinct inside it.
   */
  it('says which round as one object and still says both numbers', () => {
    const html = render({}, running(), PLAN, false, { refusalFixes: 3, newAttempts: 1 })
    const pills = [...html.matchAll(/<li class="pill sig"[^>]*>([^<]*)</g)].map((m) => m[1])

    expect(pills).toContain('Attempt 2 · restart 1 of 1')
  })

  /**
   * `1 passed` and a green `prepared` segment are one fact at two
   * granularities. The counter goes and the rail keeps it, per point and in
   * order — and a point holding two actions draws a cell each, which is the
   * granularity the counter had and the flat row did not.
   *
   * **A third, running cell since #502.** A step in flight carries no action
   * of its own any more — `StepStarted{step,round}` marks the running flag on
   * the bare step key `${step}:`, which the reducer reads back as one more
   * unnamed action beside the two the plan actually names
   * (`progress.ts`'s own header: *the board loses which action of a step is
   * running*). Neither `build` nor `review` can be told apart from the other
   * while the step is still open; both read `pending` until a real
   * `StepEnded` names one of them.
   */
  it('drops the step counters the rail already says, per action', () => {
    const html = render({}, running())

    expect(html).not.toContain('1 passed')
    // `proposed` is `build` and `review`, plus the running step's own
    // unnamed placeholder cell — neither action is reached yet.
    expect(cellsAt(html, 'proposed')).toEqual(['t-run'])
    expect(cellsAt(html, 'prepared')).toEqual(['t-pass'])
  })

  /** A card whose stream would not read keeps the counters it always had. */
  it('keeps the counters on a card with no rail to replace them', () => {
    const html = renderToStaticMarkup(
      <Card card={toCard(task({ state: 'queued' }))} showProject={false} issue={null} paused={false} />,
    )

    expect(html).toContain('1 passed')
    expect(segments(html)).toEqual([])
  })
})

// --- all ten, in every lane that reduces -------------------------------------

describe('all ten steps, in every lane', () => {
  /**
   * ADR 0016 §4. A step that is merely omitted is indistinguishable from one
   * that was configured and silently did not run, and only the second of those
   * is Lingtai's bug — so the bar cannot be *filled means done*, and cannot
   * draw fewer than ten.
   *
   * **Ten and not "the ones that are configured", which is the trap this file
   * exists to hold shut.** Four of the ten are `skipped` on every card whatever
   * the recipe says — six until `build` and `review` were opened on 2026-09-27
   * — and dropping them would be the width argument winning an argument it is
   * not allowed to have: a bar that hides a `skipped` step cannot tell it from
   * a step that was configured and silently did not run, which is exactly
   * 0016 §4's failure and exactly what 0061 §5 forbids. What gives way for the
   * width is the label, in `globals.css`.
   */
  it('draws ten segments on a running card', () => {
    expect(segments(render({}, running()))).toHaveLength(10)
  })

  it('draws ten segments on a blocked card', () => {
    const html = render({ state: 'waiting', failed: 1, awaitingSha: 'b'.repeat(40) }, refused())

    expect(segments(html)).toHaveLength(10)
    expect(segments(html)[STEPS.indexOf('proposed')]).toBe('failed')
    expect(labels(html)).toContainEqual(['l-bad', 'proposed'])
  })

  it('draws ten segments on a landed row', () => {
    const landed = card({ state: 'landed' }, landedPastMerge(), MERGE_PLAN, true)
    const html = renderToStaticMarkup(<LandedRow card={landed} showProject={false} issue={null} />)

    expect(segments(html)).toHaveLength(10)
    // No names on the rail, though the row is two lines (#1493); the marks are what
    // is scanned, and each segment's title says the rest.
    expect(labels(html)).toEqual([])
  })
})

// --- a card stopped on a person --------------------------------------------

/**
 * The Waiting lane reduces since #170, and a reducer is not a run in flight. What is
 * asserted here is that the rail keeps its own reading while the waiting card
 * sheds its metadata pills. The sentence under the bar still agrees with its
 * segment above it.
 */
describe('a card stopped on a person', () => {
  const blocked = () => render({ state: 'waiting', failed: 1, awaitingSha: 'b'.repeat(40) }, refused())

  it('shows no status pill and never claims the run is in flight', () => {
    const html = blocked()

    expect(html).not.toContain('class="pill')
    expect(html).not.toContain(`class="pill run"`)
  })

  /**
   * `between points` carries the title *the agent has finished and no point has
   * started yet*, which on this card is the opposite of what happened: the
   * build was refused, the segment above the sentence is red, and a person is
   * being asked. The sentence is the action and what came of it, the same shape
   * the live line has.
   *
   * **Qualified `step:action`, which the live line is not and this one has to
   * be.** `build` and `review` are two of this repository's action names at
   * `proposed` and, since the vocabulary went to ten, two of the labels on the
   * bar above — drawn grey and dashed, because no pipeline is constructed at
   * them. A bare `build refused` sent an operator to the `build` label, which
   * is empty and always will be. The live line keeps dropping the step because
   * its own label is lit; nothing is lit under a refusal.
   */
  it('says what refused it, under the segment that says so', () => {
    const html = blocked()

    // The budget line is appended here too — `task()`'s own fixture carries
    // `restarts: 1, newAttemptsOf: 1`, and no project limits are given here, so
    // the rounds ceiling is unknown rather than zero (`#415`'s own distinction
    // — see `describeHeld`). The budget line is its own describe block below.
    expect(sentence(html)).toBe('proposed:build refused — 0 rounds · 0 restarts left')
    // And not the bare action name, which is also a label on the same bar.
    expect(labels(html).map(([, name]) => name)).toContain('build')
    expect(html).not.toContain('between steps')
    expect(html).not.toContain('the agent has finished and no step has started yet')
  })

  /** And a run with nothing refused keeps the neutral sentence it had. */
  it('leaves the in-between sentence to a run that is in between', () => {
    expect(sentence(render({}, running().slice(0, 5)))).toBe('between steps')
  })

  /**
   * **A refusal that is not on this stream.** Every gate passed, the run's
   * stream ends at the last verdict, and the pass is stopped anyway: the merge
   * lane refused the integration on `int-lingtai-main`, which this reduce does
   * not read. Nothing in flight and nothing refused here is *also* what a run
   * one second between two points looks like, so the lane settles it — and
   * `between points`, whose title says the agent has just finished and
   * something is coming, was the wrong half of that on the one lane 0016 §8
   * calls the lane the board exists for.
   */
  it('never says between steps about a pass that is not between anything', () => {
    const html = render(
      {
        state: 'waiting',
        note: 'stale note',
        wait: { waitId: aWaitId(), reason: { _tag: 'OwnQuestion', question: 'conflict: base moved', by: 'steven' } },
        updatedAt: new Date('2026-09-15T17:25:00Z'),
      },
      refusedByTheLane(),
    )

    // No project limits are given here either, so the rounds ceiling is
    // unknown rather than zero (`#415`'s `describeHeld`).
    expect(sentence(html)).toBe('nothing running — 0 rounds · 0 restarts left')
    expect(html).not.toContain('between steps')
    expect(html).not.toContain('the agent has finished and no step has started yet')
    // The rail itself is unchanged and honest: the gates it drew all passed.
    expect(cellsAt(html, 'proposed')).toEqual(['t-pass'])
    // And the reason is on the card, one line down, from the row's wait.
    expect(html).toContain('conflict: base moved')
  })
})

// --- a card answering a refusal --------------------------------------------

/**
 * **A refusal being answered is not a refusal**, and with `rounds: 3` it is the
 * ordinary path here rather than an edge. The pipeline stops at the first
 * refusal and then buys a round: an agent patching the diff, minutes at a time,
 * on a card `task_view` keeps `running`.
 *
 * The reducer had nothing in flight for the whole of that agent's run, so the card
 * read `build refused` under a hover saying nothing was running and a person
 * was being waited on — both false, while money was being spent. The round is a
 * phase now, which is what the fixture above this stops short of.
 */
describe('a card answering a refusal', () => {
  it('names the round it is spending rather than calling the pass refused', () => {
    const html = render({}, fixRound())

    // No "of 3": `RouteOffer` never stores the recipe's own ceiling (#502),
    // so `progressOf` has no denominator to read off the event itself.
    expect(sentence(html)).toMatch(/^fixing round 1 \d/)
    expect(html).not.toContain('build refused')
    expect(html).not.toContain('between steps')
    expect(html).not.toContain('the pipeline stops at the first refusal and waits for a person')
  })

  /**
   * The round's event carries no ceiling of its own, and the fixer is launched
   * under the same `runtime.limits.wall` the implementer was (`conduct.ts`, one
   * recipe read once per pass) — which `RunStarted` is the only event to write
   * down. *Slow* and
   * *about to be killed* are the two this line exists to separate.
   */
  it('measures the round against the wall clock the run recorded', () => {
    expect(sentence(render({}, fixRound()))).toMatch(/\/ 1h$/)
  })

  /**
   * And the gap between a refusal and the round bought to answer it, which is
   * the same second the conductor spends deciding. `build refused` carries a
   * title saying a person is being waited on — a claim about the lane, and one
   * this card is the wrong lane for.
   */
  it('keeps the refusal off a card whose lane says the pass is still working', () => {
    const html = render({}, refused())

    expect(sentence(html)).toBe('between steps')
    expect(html).not.toContain('build refused')
    // The segment is red all the same. The bar reports the verdict; the
    // sentence reports who is waiting on what.
    expect(cellsAt(html, 'proposed')).toEqual(['t-fail'])
  })

  /**
   * **`implement` is highlighted, since `#502`'s own `StepStarted{step,
   * round}` is a real running placeholder and not just the phase's name
   * sliced.** `now.label` is the whole sentence `fixing round 1`, which
   * `stepOf` cannot read a step out of — but `implement`'s own verdict is
   * genuinely `running` for the span this fixture is a snapshot of, the same
   * placeholder any other step in flight carries, and `labelTone` highlights
   * a running step on that alone.
   */
  it("highlights `implement`, the step the round's own agent is running", () => {
    const html = render({}, fixRound())

    expect(labels(html).filter(([tone]) => tone === 'l-at')).toEqual([['l-at', 'implement']])
    // And the refused segment stays red: the round is answering that verdict,
    // not replacing it.
    expect(cellsAt(html, 'proposed')).toEqual(['t-fail'])
  })

  /**
   * And the round coming back does not leave a phase standing. A fixer that
   * committed nothing is the refusal standing: the card goes to a person, and
   * what it says is what refused it.
   */
  it('goes back to the refusal when the round is spent', () => {
    // The ceiling is the recipe's to hand in now (#502: the event carries no
    // `of` of its own), the same fallback `describeHeld` always had for a
    // run that never bought one.
    const html = render({ state: 'waiting', failed: 1, awaitingSha: 'b'.repeat(40) }, fixSpent(), PLAN, false, {
      refusalFixes: 3,
      newAttempts: 1,
    })

    // The round `fixSpent()` bought is now on the budget line too.
    expect(sentence(html)).toBe('proposed:build refused — 1 of 3 rounds · 0 restarts left')
  })
})

// --- a held item's budget ---------------------------------------------------

/**
 * What refused, the rounds spent, the restarts left (`#415`) — one line,
 * composed from the run's own stream and `task_view`'s columns, with the
 * recipe as the fallback for whichever ceiling the log never named.
 */
describe("a held item's budget", () => {
  it('reads the rounds a bought round named, and the restarts the card itself carries', () => {
    // The rounds ceiling is the recipe's to hand in since #502 — see the
    // sibling test above.
    const html = render(
      { state: 'waiting', failed: 1, awaitingSha: 'b'.repeat(40), newAttempts: 1, newAttemptsOf: 2 },
      fixSpent(),
      PLAN,
      false,
      { refusalFixes: 3, newAttempts: 2 },
    )

    expect(sentence(html)).toBe('proposed:build refused — 1 of 3 rounds · 1 restart left')
  })

  /**
   * **The event where the log has one, the recipe only where it does not.** A
   * run that never bought a round has nothing of its own to say what the
   * ceiling was, and a ticket on its first approach has nothing of its own
   * either — both read the project's `AttemptLimitsView` instead.
   */
  it("falls back to the recipe's own ceiling when the run never bought one", () => {
    const html = render(
      { state: 'waiting', failed: 1, awaitingSha: 'b'.repeat(40), newAttempts: 0, newAttemptsOf: 0 },
      refused(),
      PLAN,
      false,
      { refusalFixes: 2, newAttempts: 1 },
    )

    expect(sentence(html)).toBe('proposed:build refused — 0 of 2 rounds · 1 restart left')
  })

  /**
   * **The pill said it until the rail did too.** A waiting card draws `held`
   * under its rail, and `card.arm`'s own `restart 1 of 1` beside `attempt N`
   * would be the same fact twice — so the pill drops it wherever the rail
   * carries it, and keeps it on a queued card, which draws no rail at all.
   */
  it('drops the arm from the pill wherever the rail carries it, and keeps it on a queued card', () => {
    const waiting = render(
      { state: 'waiting', failed: 1, awaitingSha: 'b'.repeat(40), newAttempts: 1, newAttemptsOf: 1 },
      refused(),
    )
    // Not the arm's own words — the held line beside it says "restarts left"
    // in a different sentence, which is not what this drops.
    expect(waiting).not.toContain('restart 1 of 1')

    const queuedHtml = renderToStaticMarkup(
      <Card
        card={toCard(task({ state: 'queued', newAttempts: 1, newAttemptsOf: 1 }), null, null, null, {
          refusalFixes: 3,
          newAttempts: 1,
        })}
        showProject={false}
        issue={null}
        paused={false}
      />,
    )
    expect(queuedHtml).toContain('restart 1 of 1')
  })

  /**
   * **An open approval is a hold too, and it is the common one** (`#415`). A
   * waiting card whose `proposed` visit declared a `signoff` action that is
   * still open (`Completed{requested: {question}}`, with nothing resolving
   * it) has a phase still in `now` — nothing clears it while nobody has
   * answered (`progress.ts`'s own `SignoffRequested` case, fed by
   * `boardFactOf`'s special-cased `StepEnded`; `ApprovalRequested` is gone,
   * #502) — so `Rail` takes its first branch rather than `refused`'s. That
   * branch carries the budget line too, because the card is not `live`: an
   * open approval is a person being waited on, not work in flight.
   */
  it('carries the budget line on an open approval, not just a refusal', () => {
    const html = render(
      { state: 'waiting', newAttempts: 1, newAttemptsOf: 1 },
      [
        ...running().slice(0, 5),
        at('2026-09-15T17:20:43Z', 'StepStarted', started('proposed')),
        at(
          '2026-09-15T17:23:00Z',
          'StepEnded',
          ended('proposed', [
            verdictAction('build', 'ok'),
            verdictAction('review', 'no findings'),
            signoffAction('human', 'does this change belong?'),
          ]),
        ),
      ],
      PLAN,
      false,
      { refusalFixes: 3, newAttempts: 1 },
    )

    expect(sentence(html)).toContain('— 0 of 3 rounds · 0 restarts left')
    expect(html).not.toContain('restart 1 of 1')
  })
})

// --- the eight states ------------------------------------------------------

describe('the eight states', () => {
  /**
   * Three of them look empty and mean different things. The bar has to tell
   * them apart with something that is not a lightness, or the state 0016 §4
   * calls our bug renders as somebody's configuration.
   */
  it('gives never-ran a mark of its own, apart from skipped and from pending', () => {
    const html = renderToStaticMarkup(
      <LandedRow
        card={card({ state: 'landed' }, landedPastMerge(), MERGE_PLAN, true)}
        showProject={false}
        issue={null}
      />,
    )

    expect(cellsAt(html, 'merge')).toEqual(['t-never'])
    expect(cellsAt(html, 'design')).toEqual(['t-skipped'])
    expect(cellsAt(html, 'end')).toEqual(['t-pending'])

    // Three classes is not three treatments. The stylesheet is where that is
    // decided, so it is where it is asserted: a hatch, an outline with no fill,
    // and a flat rule.
    expect(CSS).toMatch(/\.scell\.t-never\s*\{[^}]*repeating-linear-gradient/)
    expect(CSS).toMatch(/\.scell\.t-skipped\s*\{[^}]*background:\s*transparent[^}]*dashed/)
    expect(CSS).toMatch(/\.scell\.t-pending\s*\{[^}]*background:\s*var\(--rule\)/)
  })

  it('the ask under a running card is a row, with the full-width children ordered first (#1366)', () => {
    expect(CSS).toMatch(/\.running-ask \.chat\s*\{[^}]*flex-direction:\s*row/)
    expect(CSS).toMatch(/\.running-ask \.chat > \.chatscroll[^{]*\{[^}]*order:\s*-1/)
    expect(CSS).toMatch(/\.running-ask \.chat > \.chatcontext[^{]*\{[^}]*order:\s*-1/)
    expect(CSS).toMatch(/\.running-ask \.chat > \.chatscroll\s*\{[^}]*max-height:/)
  })

  /**
   * **A question and broken machinery are drawn apart** (`#296`, and the ticket's
   * own `Done when`).
   *
   * They shared `t-never` while they shared an ending, so a step that stopped to
   * ask wore the one mark on the bar that means *this is our bug* — in the fail
   * colour, with no verdict behind it. The hatch is kept, because *nothing judged
   * this diff here* is still true and is what the hatch says; the colour is the
   * one `waived` wears, because what stands in for a verdict is a person either
   * way. Asserted on the stylesheet because that is where the treatment is
   * decided, which is `t-never`'s own argument one row up.
   */
  it('hatches asked in the held colour, and never in the fail one', () => {
    expect(CSS).toMatch(/\.scell\.t-asked\s*\{[^}]*repeating-linear-gradient/)
    expect(CSS).toMatch(/\.scell\.t-asked\s*\{[^}]*var\(--held\)/)
    expect(CSS).not.toMatch(/\.scell\.t-asked\s*\{[^}]*var\(--fail\)/)
    // And the name above it is not red either: `l-bad` over a step that did not
    // fail is the sentence the split exists to stop the card saying.
    expect(CSS).toMatch(/\.slab\.l-held\s*\{[^}]*var\(--held\)/)
  })

  it('fills passed, failed, running and waived, and never waived in green', () => {
    expect(CSS).toMatch(/\.scell\.t-pass\s*\{[^}]*var\(--pass\)/)
    expect(CSS).toMatch(/\.scell\.t-fail\s*\{[^}]*var\(--fail\)/)
    expect(CSS).toMatch(/\.scell\.t-run\s*\{[^}]*var\(--accent\)/)
    // A person's word standing in for a step: the held colour, and an override
    // of a red build must not look like a build that went green.
    expect(CSS).toMatch(/\.scell\.t-waived\s*\{[^}]*var\(--held\)/)
    expect(CSS).not.toMatch(/\.scell\.t-waived\s*\{[^}]*var\(--pass\)/)
  })

  /**
   * The same comparison `lingtai doctor` makes, made where a person is already
   * looking. It failed on #49, #53 and #55 for months; the board drew `merge`
   * as `skipped`-coloured silence, because the reducer had no way to know the pass
   * was over.
   */
  it('reaches the card from the run doctor fails on', () => {
    const over = progressOf(reduceAttempt(landedPastMerge()), MERGE_PLAN, 'landed')
    expect(over?.steps.find((p) => p.step === 'merge')?.state).toBe('never-ran')

    // And never on a run still in flight, where a point not reached yet is the
    // ordinary case and painting it red would put the fail colour everywhere.
    const live = progressOf(reduceAttempt(landedPastMerge()), MERGE_PLAN, null)
    expect(live?.steps.find((p) => p.step === 'merge')?.state).toBe('pending')
  })
})

// --- what may be called our bug --------------------------------------------

/**
 * `never-ran` is the one mark on the rail that accuses Lingtai rather than
 * reporting on a run, so the rule that draws it is held to the strict
 * comparison — *this item landed*, and *against the plan the log says this run
 * was given*. Everything looser than that puts
 * the hatch on a pipeline that was working.
 */
describe('the hatch, and what may not draw it', () => {
  /**
   * The pipeline stops at the first refusal (0041 §4), so a run refused at
   * `prepared` has a `proposed` that correctly recorded nothing. Close the
   * ticket and the card joins the Landed column — `COLUMN_OF.closed` is
   * `landed` — which is the whole of how a closed item can be mistaken for a
   * landed one. The doctor is anchored on `TicketLanded` and never reports
   * this run; the board must not either.
   */
  it('never draws it on a closed item whose run was refused', () => {
    const html = renderToStaticMarkup(
      <Card
        card={asBoard({ state: 'closed', failed: 1 }, refusedAtPrepared())}
        showProject={false}
        issue={null}
        paused={false}
      />,
    )

    expect(segments(html)).toEqual([
      'passed',
      'pending',
      'failed',
      'skipped',
      'pending',
      'skipped',
      'skipped',
      'pending',
      'pending',
      'pending',
    ])
    expect(cells(html)).not.toContain('t-never')
  })

  /** And the flag itself, which is where that is decided. */
  it('calls an item landed only when it landed', () => {
    const landed = railCandidates([task({ state: 'landed' })])
    const closed = railCandidates([task({ state: 'closed' })])

    expect(landed.map((c) => c.ending)).toEqual(['landed'])
    expect(closed.map((c) => c.ending)).toEqual([null])
  })

  /**
   * The doctor's `planned` CTE selects from `StepsResolved` rows, so a stream
   * without one contributes nothing to it. Here such a stream falls back to the
   * recipe being read *now* — which may not be the one this run got — and a
   * recipe the run never saw cannot accuse it of skipping a step.
   */
  it('never draws it from a plan the log did not record', () => {
    const over = progressOf(reduceAttempt(noPlanRecorded()), PLAN, 'landed')

    expect(over?.steps.map((p) => p.state)).toEqual([
      'passed',
      'pending',
      'pending',
      'skipped',
      'pending',
      'skipped',
      'skipped',
      'pending',
      'pending',
      'pending',
    ])
  })

  // #1252: a satisfied ticket's steps that recorded nothing were never meant to run.
  it('draws a satisfied ending as skipped where a landed one draws never-ran', () => {
    const at = (ending: 'landed' | 'satisfied') =>
      progressOf(reduceAttempt(landedPastMerge()), MERGE_PLAN, ending)?.steps ?? []
    const landed = at('landed')
    const satisfied = at('satisfied')
    expect(landed.find((p) => p.step === 'merge')?.state).toBe('never-ran')
    expect(satisfied.find((p) => p.step === 'merge')?.state).toBe('skipped')
    // Every cell of it, not only the point: the red hatch must not survive in an action.
    expect(satisfied.flatMap((p) => [p.state, ...p.actions.map((a) => a.state)])).not.toContain('never-ran')
    expect(satisfied.filter((p) => p.state === 'skipped').length).toBeGreaterThan(0)
  })

  it('tells a satisfied task apart from landed and closed, and counts it as landed', () => {
    expect(railCandidates([task({ state: 'satisfied' })]).map((c) => c.ending)).toEqual(['satisfied'])
    const board = asBoard({ state: 'satisfied' }, landedPastMerge(), MERGE_PLAN)
    expect(board.satisfied).toBe(true)
    expect(board.closed).toBe(false)
    expect(board.column).toBe('landed')
    expect(landedCount([board])).toBe(1)
    expect(landedCount([asBoard({ state: 'closed' }, landedPastMerge(), MERGE_PLAN)])).toBe(0)
  })
})

// --- what a lane costs, and what it says -----------------------------------

describe('which cards draw a rail', () => {
  /**
   * The lane the board exists for (0016 §8) is also the lane that stalls —
   * `COLUMNS` says "45 items and growing" — and the rail reads a whole run
   * stream per card on a route that re-renders on every append (`live.tsx`).
   * *It is small* is not a bound; `WAITING_RAILS` is.
   */
  it('bounds the Waiting reduce, however long the lane is', () => {
    const lane = Array.from({ length: 45 }, (_, i) =>
      task({ taskId: `ticket-${i}`, runId: `pass-${i}`, state: 'waiting' }),
    )

    const reduced = railCandidates(lane)
    expect(reduced).toHaveLength(WAITING_RAILS)
    // The head of the lane, in the order `readTasks` gives it — oldest wait
    // first, which is what to do next.
    expect(reduced.map((c) => c.task.taskId)).toEqual(lane.slice(0, WAITING_RAILS).map((t) => t.taskId))
  })

  /**
   * `Landed` opens the newest `LANDED_OPEN` rows of *all* its cards and
   * collapses the rest, and a ticket closed on GitHub before any run was
   * claimed has no `runId` and a fresh `updatedAt` — so it occupies an open row
   * without reducing. Filtering `runId` before the slice rather than after would
   * fill that place from the fourth-newest card, drawing a rail on a row inside
   * the `older` disclosure.
   */
  it('reduces the Landed rows the lane draws open, and no others', () => {
    const row = (taskId: string, runId: string | null, state: TaskCard['state'], hour: number) =>
      task({ taskId, runId, state, updatedAt: new Date(`2026-09-16T0${hour}:00:00Z`) })
    const rows = [
      row('never-claimed', null, 'closed', 9),
      row('landed-b', 'pass-b', 'landed', 8),
      row('closed-c', 'pass-c', 'closed', 7),
      row('collapsed-d', 'pass-d', 'landed', 6),
    ]
    expect(rows).toHaveLength(LANDED_OPEN + 1)

    const reduced = railCandidates(rows)
    expect(reduced.map((c) => c.task.taskId)).toEqual(['landed-b', 'closed-c'])
  })
})

// --- the geometry, the motion and the palette ------------------------------

describe('what the column can give a card', () => {
  /**
   * Ten labels do not fit whole in every lane, and the thing that gives way is
   * the label rather than a segment — dropping a segment would put the bar
   * back in 0016 §4's failure. So this asks what guarantees a cut label is cut
   * on a whole character:
   *
   * 1. the bar is a **grid of ten**, not a flex row that wraps; and
   * 2. `.slab` hides overflow and ends it in an ellipsis on one line, so the
   *    browser cuts between glyphs at any width.
   *
   * No pixel width is asserted: nothing here lays a card out, and a window
   * resize must not move this test.
   */
  it('cuts a label on a whole character at any width', () => {
    expect(CSS).toMatch(/\.segs\s*\{[^}]*grid-template-columns:\s*repeat\(10,/)
    expect(CSS).toMatch(/\.slab\s*\{[^}]*white-space:\s*nowrap/)
    expect(CSS).toMatch(/\.slab\s*\{[^}]*overflow:\s*hidden/)
    expect(CSS).toMatch(/\.slab\s*\{[^}]*text-overflow:\s*ellipsis/)
    expect(CSS).not.toMatch(/\.slab\s*\{[^}]*text-overflow:\s*clip/)
  })

  /** The `title` the ellipsis leans on, which is the rail's and not the card's. */
  it('carries the whole name on every segment, clipped label or not', () => {
    const html = render({}, running())
    for (const step of STEPS) {
      expect(html).toContain(`title="${step}:`)
    }
  })
})

describe('the motion', () => {
  /** Every class the card and its row draw, so "on the card" is a list and not a hope. */
  const CARD_CLASSES = [
    'card',
    'arrive',
    'id',
    'ti',
    'proj',
    'iss',
    'kdot',
    'meta',
    'pill',
    'seq',
    'segs',
    'seg',
    'sbar',
    'scell',
    'slab',
    'snow',
    'question',
    'held',
    'btnrow',
    'lrow',
    'lseq',
    'lmeta',
    'lbody',
    'lline',
    'lspend',
    'lbill',
    'lwork',
    'lturns',
  ]

  /** Selector → declarations, for every rule that sets an animation. */
  const animated = [...CSS.matchAll(/([^{}]+)\{([^}]*animation:[^}]*)\}/g)].map((m) => ({
    selector: (m[1] ?? '').trim().split('\n').at(-1)?.trim() ?? '',
    body: m[2] ?? '',
  }))

  it('moves the running segment and, once on insertion, a card GitHub newly offers (#897)', () => {
    const moving = animated.filter((r) => !/animation:\s*none/.test(r.body))
    const onCard = moving.filter((r) => CARD_CLASSES.some((c) => new RegExp(`\\.${c}\\b`).test(r.selector)))

    expect(onCard.map((r) => r.selector)).toEqual(['.scell.t-run', '.arrive'])
  })

  it('holds still for a reader who has asked it to', () => {
    // The blanket rule at the top of the file, and the segment's own — so that
    // deleting the first cannot quietly leave a card pulsing.
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \* \{[^}]*animation: none/)
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.scell\.t-run \{ animation: none; \} \}/)
  })
})

describe('the palette', () => {
  /** Everything `var(--…)` the sequence's own rules reach for. */
  const block = CSS.slice(CSS.indexOf('--- the sequence'), CSS.indexOf('--- queued ---'))
  const used = new Set([...block.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1] ?? ''))

  it('adds no token, and names one that both themes define', () => {
    const light = CSS.slice(CSS.indexOf(':root {'), CSS.indexOf('@media (prefers-color-scheme'))
    const dark = CSS.slice(CSS.indexOf('@media (prefers-color-scheme'), CSS.indexOf('* { box-sizing'))

    expect(used.size).toBeGreaterThan(0)
    for (const token of used) {
      // Declared, and declared at the top of the file rather than here: the bar
      // adds no colour of its own.
      const declared = new RegExp(`${token}:\\s*([^;]+);`).exec(light)
      expect(declared, `${token} is not a token`).not.toBeNull()
      // A colour has a second value, for the other ground. Type and the mark
      // are not a theme's and are declared once — `--mono` is the same face in
      // both, which is why it is not in the dark block.
      if ((declared?.[1] ?? '').trim().startsWith('#')) {
        expect(dark, `${token} has no dark value`).toContain(`${token}:`)
      }
    }
  })

  /**
   * Amber means *a person is the thing being waited on* and nothing else. On a
   * card that is the blocked lane, which is a pill above; the bar has seven
   * states and not one of them is a person waiting.
   */
  it('leaves amber to the lane that is asking for somebody', () => {
    expect(used.has('--signal')).toBe(false)
    expect(used.has('--signal-soft')).toBe(false)
  })
})

describe('the plan reduced into the rail (#781)', () => {
  const view = planOf(PLAN, {
    limits: { turns: 150, wall: '1h', refusalFixes: 2, conflictResolutions: 2, newAttempts: 0 },
  })
  const none = () => {
    const p = progressOf(reduceAttempt([resolved(PLAN)]), PLAN, null)
    if (p === null) throw new Error('a resolved plan reduces to progress')
    return p
  }

  it("draws no plan under the rail: the list is the queued panel's", () => {
    const html = renderToStaticMarkup(<Rail progress={none()} live={false} plan={view} />)
    expect(html).not.toContain('srailplan')
    expect(html).not.toContain('splancell')
    expect(html).not.toContain('What the next attempt does at each step')
    expect(html).not.toContain('150 turns')
  })

  it('draws nothing extra without a plan', () => {
    const html = renderToStaticMarkup(<Rail progress={none()} live={false} />)
    expect(html).not.toContain('srailplan')
    expect(html).not.toContain('style=')
  })

  it('appends a plan step the rail lacks as a column', () => {
    const extra: PlanView = { ...view, steps: [...view.steps, { step: 'later', actions: ['x'], skipped: false }] }
    const appended = renderToStaticMarkup(<Rail progress={none()} live={false} plan={extra} />)
    expect(appended).toContain(`--steps:${none().steps.length + 1}`)
    expect(segments(appended)).toHaveLength(none().steps.length)
  })

  it('draws the plan as segments, with no sentence, when nothing has run', () => {
    const html = renderToStaticMarkup(<Rail progress={null} live={false} plan={view} />)
    expect(html.match(/<li class="seg /g)).toHaveLength(STEPS.length)
    expect(html).not.toContain('snow')
  })

  it('draws nothing without a plan or progress, and nothing for an unreadable one (the panel says it)', () => {
    expect(renderToStaticMarkup(<Rail progress={null} live={false} plan={null} />)).toBe('')
    expect(renderToStaticMarkup(<Rail progress={null} live={false} />)).toBe('')
  })
})

// --- #1546: a judge that was never asked is neither a bug nor an empty step ---

describe('a judge at proposed whose reason did not come up', () => {
  const JUDGE = 'send findings back to the writer'

  function landedWithJudge(): Envelope[] {
    seq = 0n
    return [
      at('2026-09-15T17:12:30Z', 'RunStarted', {
        ticketId: 'ticket-lingtai-55',
        invocation: { command: 'claude', args: [], limits: { turns: 150, wallMs: 3_600_000 } },
      }),
      at('2026-09-15T17:12:30Z', 'StepsResolved', {
        runId: 'pass-170',
        configHash: 'abc',
        steps: STEPS.map((step) => ({ step, actions: step === 'proposed' ? [JUDGE] : [] })),
        recipe: { steps: { proposed: [{ name: JUDGE, judge: 'claude-code', when: 'findings' }] } },
      }),
    ]
  }

  it('draws the segment skipped, with its normal label, and says why on hover', () => {
    const html = renderToStaticMarkup(
      <LandedRow card={card({ state: 'landed' }, landedWithJudge(), PLAN, true)} showProject={false} issue={null} />,
    )

    expect(segments(html)[STEPS.indexOf('proposed')]).toBe('skipped')
    expect(cellsAt(html, 'proposed')).toEqual(['t-skipped'])
    const label = labels(html).find(([, name]) => name === 'proposed')
    expect(label?.[0]).not.toBe('l-bad')
    expect(label?.[0]).not.toBe('l-off')

    const title = new RegExp(`<li class="seg s-skipped" title="([^"]*${JUDGE}[^"]*)"`).exec(html)?.[1] ?? ''
    expect(title).toContain(JUDGE)
    expect(title).toContain('findings')
    expect(title).not.toContain("Lingtai's bug")
    expect(title).not.toContain('Lingtai&#x27;s bug')
  })
})

describe('segTitle on an asked step (#1572)', () => {
  const seg = (step: Step, actions: StepProgress['actions'], planned: string[] = []): StepProgress =>
    ({ step, planned, state: 'asked', actions }) as StepProgress

  it('says a proposed step is held for you, with its question', () => {
    const p = seg('proposed', [{ name: 'conductor:judge', state: 'asked', question: 'approve?' }], ['judge-x'])
    expect(segTitle(p)).toBe('proposed: held for you — approve?')
  })
  it('says the same at merge for conductor:unfixed', () => {
    const p = seg('merge', [{ name: 'conductor:unfixed', state: 'asked', question: 'unfixed findings' }])
    expect(segTitle(p)).toBe('merge: held for you — unfixed findings')
  })
  it('clips a long question to 120 characters', () => {
    const p = seg('proposed', [{ name: 'a', state: 'asked', question: 'q'.repeat(300) }])
    expect(segTitle(p)).toBe(`proposed: held for you — ${'q'.repeat(119)}…`)
  })
  it('says only held for you when no question is on hand', () => {
    expect(segTitle(seg('proposed', [{ name: 'a', state: 'asked' }]))).toBe('proposed: held for you')
  })
  it('keeps the agent sentence at design and implement', () => {
    for (const step of ['design', 'implement'] as const) {
      const t = segTitle(seg(step, [{ name: 'agent', state: 'asked', question: 'which base?' }], ['agent']))
      expect(t).toContain('its agent stopped and asked something (0058 §3c)')
    }
  })
})
