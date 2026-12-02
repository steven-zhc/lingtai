import type { TicketClaim } from '@lingtai/domain'
import type { Action, Envelope, Finding, Step } from '@lingtai/domain'
import { aWaitId } from '@lingtai/domain/test/events'
import { recommendedResolution } from '@lingtai/domain/wait'
import { Children, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
/**
 * The page says why a task is not moving, and says it first.
 *
 * The failure this is written against is a reading failure: the state had to be
 * inferred by reading to the bottom of a 30–80 row history, and on 2026-09-08
 * that produced a wrong reading four times (#80, #87, #89, #94). So the
 * assertions are about the two halves that were absent — *what state, for how
 * long, from which attempt*, and *one line of evidence with a pointer to the
 * whole of it* — and about the degradation #83 requires: a block with no
 * diagnosis renders as it does today rather than breaking.
 *
 * The reducer is settled by envelopes, the way every reduce in `task.ts` is. The
 * rendering is asserted on the markup, for the reason #101 established: the
 * question was never a fact about the payload, it appears in the render.
 */
import { describe, expect, it, vi } from 'vitest'

import { Close, EditBodyAndRequeue } from '../src/app/decide.tsx'
import { FollowedLog, LiveLog } from '../src/app/run-log.tsx'
import { Standing, soWhat, ticketOpening } from '../src/app/standing.tsx'
import { sinceText } from '../src/lib/progress.ts'
import type { OutgoingView } from '../src/lib/prompt.ts'
import type { RunningPanelView } from '../src/lib/running.ts'

// Records what `Standing` hands `FollowedLog`, and renders the real one (#1543).
const followed = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }))
vi.mock('../src/app/run-log.tsx', async (original) => {
  const actual = await original<typeof import('../src/app/run-log.tsx')>()
  return {
    ...actual,
    FollowedLog: (props: Parameters<typeof actual.FollowedLog>[0]) => {
      followed.props.push(props)
      return actual.FollowedLog(props)
    },
  }
})

const NOW = Date.parse('2026-11-05T00:00:13.000Z')
import {
  currentTriageStatus,
  currentWaitWant,
  presentAttemptEvents,
  savedFixWork,
  standingOf,
  type StandingView,
} from '../src/lib/task.ts'

let seq = 0n

function e(streamId: string, type: string, data: unknown, at = '2026-09-08T04:12:15Z'): Envelope {
  seq += 1n
  return {
    seq,
    streamId,
    version: 1,
    type,
    schemaVer: 1,
    data,
    actor: 'conductor',
    causation: null,
    at: new Date(at),
  }
}

const ITEM = 'ticket-lingtai-89'
const RUN_1 = 'pass-11111111-0000-0000-0000-000000000000'
const RUN_2 = 'pass-22222222-0000-0000-0000-000000000000'
const SHA = 'a'.repeat(40)

it('exposes unpushed work only while its wait is current', () => {
  const unpushed = {
    branch: 'agent/89',
    said: 'remote rejected the push',
    keptAt: { _tag: 'Mirror' as const, ref: 'refs/lingtai/unpushed/89/pass-1', sha: SHA, arm: 'agent/89-arm' },
  }
  const own = [
    e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
    e(ITEM, 'WaitStarted', {
      waitId: 'wait-unpushed',
      reason: {
        _tag: 'SignoffRequired',
        run: { runId: RUN_1, unpushed },
        step: 'merge',
        action: 'human',
        question: 'review?',
      },
    }),
  ]

  expect(standingOf(own, []).unpushed).toEqual(unpushed)
  expect(
    standingOf(
      [...own, e(ITEM, 'WaitResolved', { waitId: 'wait-unpushed', resolution: { _tag: 'StartNewAttempt' } })],
      [],
    ).unpushed,
  ).toBeNull()
})

const claim = (runId: string, at: string): TicketClaim => ({ runId, at: new Date(at), ended: null })

/** A `verdict`-yield action, the shape a gate's own check or review declares. */
function verdictAction(
  name: string,
  evidence: string,
  verdict: 'accepted' | 'refused' = 'refused',
  onSha = SHA,
  findings: Finding[] = [],
): Action {
  return {
    plugin: 'run',
    name,
    onSha,
    evidence,
    yields: 'verdict',
    result: { _tag: 'Completed', assessment: { verdict, findings } },
  }
}

/** A point reached and its agent never started — `#133`. */
function neverRanAction(name: string, evidence: string, onSha = SHA): Action {
  return {
    plugin: 'agent',
    name,
    onSha,
    evidence,
    yields: 'verdict',
    result: { _tag: 'NeverStarted', scope: 'work-item' },
  }
}

/** A `signoff`-yield action with a live `requested`, the shape a `human:`/`watch:` asks a person through. */
function signoffAction(name: string, question: string, onSha = SHA): Action {
  return {
    plugin: 'human',
    name,
    onSha,
    evidence: '',
    yields: 'signoff',
    result: { _tag: 'Completed', requested: { question } },
  }
}

/** A point reached, its agent started, and it ended with no receipt (0057 §1). */
function didNotFinishAction(
  name: string,
  evidence: string,
  onSha = SHA,
  cause: 'crash' | 'timeout' | 'aborted' | 'out-of-turns' | 'out-of-usd' = 'crash',
): Action {
  return { plugin: 'agent', name, onSha, evidence, yields: 'verdict', result: { _tag: 'Interrupted', cause } }
}

/** `StepStarted{round}` then `StepEnded{outcome}` — the pair a real `runStep` writes for one visit. */
function stepEnded(runId: string, step: Step, round: number, actions: Action[], at?: string): Envelope[] {
  return [
    e(runId, 'StepStarted', { runId, step, round }, at),
    e(runId, 'StepEnded', { runId, outcome: { step, round, actions } }, at),
  ]
}

/** The failure as a gate hands it over: a tail, not a line. */
const TAIL = [
  'packages/actions typecheck: test/agent-step.test.ts(36,5): error TS2741:',
  "  Property 'enforcesLimits' is missing in type '{ id: \"claude-code\"; … }'",
  'Exit code 2',
].join('\n')

describe('the state, and how long it has held', () => {
  it('states the block and dates it from the block, not from the last event', () => {
    // The clock is on *how long you have been the bottleneck*. A link filed
    // against the item while the hold stands is not the hold starting again.
    const standing = standingOf(
      [
        e(ITEM, 'TicketDiscovered', { project: 'lingtai', externalRef: '89' }, '2026-09-06T09:00:00Z'),
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }, '2026-09-08T03:00:00Z'),
        e(
          ITEM,
          'WaitStarted',
          {
            waitId: 'wait-1',
            reason: {
              _tag: 'SignoffRequired',
              run: { runId: RUN_1 },
              step: 'proposed',
              action: 'human',
              question: 'approve the diff for #89?',
            },
          },
          '2026-09-08T04:12:15Z',
        ),
        e(ITEM, 'TicketLinked', { relation: 'follows-up', otherRef: '58' }, '2026-09-08T08:24:00Z'),
      ],
      [],
    )

    expect(standing.state).toBe('blocked')
    expect(standing.since).toBe('2026-09-08T04:12:15.000Z')
    expect(standing.onYou).toBe(true)
    expect(standing.who).toBe('waiting on you')
    expect(standing.question).toBe('ready to land — approve the diff for #89?')
  })

  it('opens an escalated wait on its branch even when no event recorded the issue', () => {
    // A ticket whose `TicketDiscovered` predates `externalRef` (or a log that
    // starts after it) still has its issue in the stream id; the sentence
    // reads "agent/89 is waiting on you", never "is waiting on you".
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-escalated',
          reason: {
            _tag: 'ProposedEscalated',
            run: { runId: RUN_1 },
            proposal: { _tag: 'BuildRed', output: 'apps/web/page.tsx' },
            because: { _tag: 'NotAsked' },
          },
        }),
      ],
      [],
    )

    expect(standing.question).toMatch(/^agent\/89 is waiting on you\./)
  })

  /**
   * #94's reading: the item was not stuck at all and would have returned on its
   * own. The absence of the word "blocked" was the only thing saying so, at the
   * bottom of an 80-row list.
   */
  it('says an item nobody is holding is queued, and that nobody is waiting on you', () => {
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }, '2026-09-08T03:00:00Z'),
        e(ITEM, 'TicketReleased', { runId: RUN_1, reason: 'timeout' }, '2026-09-08T04:00:00Z'),
      ],
      [],
    )

    expect(standing.state).toBe('queued')
    expect(standing.onYou).toBe(false)
    expect(standing.who).toBe('queued')
    expect(standing.since).toBe('2026-09-08T04:00:00.000Z')
  })

  it('reads a run in flight as running rather than as an absence', () => {
    const standing = standingOf(
      [e(ITEM, 'TicketClaimed', { runId: RUN_1, worker: 'daemon' }, '2026-09-08T03:00:00Z')],
      [],
    )

    expect(standing.state).toBe('running')
    expect(standing.onYou).toBe(false)
    expect(standing.who).toBe('an agent is working')
  })

  it('names the attempt that produced the state, and how many there have been', () => {
    const runs = [
      presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, []),
      presentAttemptEvents(claim(RUN_2, '2026-09-08T06:00:00.000Z'), 2, []),
    ]
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'TicketReleased', { runId: RUN_1, reason: 'repair' }),
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
        e(ITEM, 'WorkItemBlocked', {
          hold: {
            _tag: 'MergeRefused',
            run: { runId: RUN_2 },
            reason: 'conflict',
            why: 'agent/89 does not merge into main',
            raw: 'agent/89 does not merge into main',
            paths: null,
            baseSha: null,
            headSha: null,
            afterApproval: false,
          },
        }),
      ],
      runs,
    )

    expect(standing.attempt).toBe(2)
    expect(standing.attempts).toBe(2)
    expect(standing.runId).toBe(RUN_2)
  })
})

describe('the evidence', () => {
  it('carries one line and names the attempt that holds the whole of it', () => {
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_1, 'proposed', 0, [verdictAction('build', TAIL, 'refused')]),
      e(RUN_1, 'RunFinished', { turns: 41, durationMs: 600_000, exitCode: 2 }),
    ])
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'CheckRefused',
            run: { runId: RUN_1 },
            step: 'proposed',
            action: 'build',
            evidence: 'the build refused it',
            findings: [],
          },
        }),
      ],
      [run],
    )

    expect(standing.deciding).toEqual({
      attempt: 1,
      source: 'proposed / build',
      line: 'packages/actions typecheck: test/agent-step.test.ts(36,5): error TS2741:',
      evidence: TAIL,
      fromStep: true,
    })
    // A pointer, and not a copy. Printing the failing gate twice — at the top
    // and inside its attempt — is how two copies of one fact come to disagree.
    expect(standing.deciding?.line).not.toContain('Exit code 2')
    expect(standing.failed).toEqual(['proposed:build'])
  })

  /**
   * The attempt a quota stopped, named as itself (#133).
   *
   * The run *finished* — exit 0, turns taken, money spent — so nothing about its
   * own outcome says why the pass ended, and without this the page reaches back
   * to attempt 1's genuine refusal and puts an old red line at the top of a page
   * whose actual answer is that the account ran out. What it says instead names
   * the gate, says nothing judged the diff, and calls nothing a refusal.
   */
  it("names a step that never ran, rather than an earlier attempt's refusal", () => {
    const one = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_1, 'proposed', 0, [verdictAction('build', TAIL, 'refused')]),
      e(RUN_1, 'RunFinished', { turns: 41, durationMs: 600_000, exitCode: 2 }),
    ])
    const two = presentAttemptEvents(claim(RUN_2, '2026-09-08T04:00:00.000Z'), 2, [
      e(RUN_2, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_2, 'proposed', 0, [
        verdictAction('build', 'ok', 'accepted'),
        neverRanAction('review', "You've hit your session limit · resets 2pm (America/Chicago)"),
      ]),
      e(RUN_2, 'RunFinished', { turns: 3, durationMs: 60_000, exitCode: 0 }),
    ])

    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'TicketReleased', { runId: RUN_1, reason: 'the proposed:build step refused it', cause: null }),
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
      ],
      [one, two],
    )

    expect(standing.deciding?.attempt).toBe(2)
    expect(standing.deciding?.source).toBe('proposed / review')
    expect(standing.deciding?.line).toContain('never ran')
    expect(standing.deciding?.line).toContain("You've hit your session limit")
    expect(standing.deciding?.line).not.toContain('refused')
    expect(standing.deciding?.line).not.toContain('TS2741')
  })

  /**
   * The neighbouring ending, and the same trap
   * ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md), `#196`).
   *
   * The reviewer started and crashed — and this run also *finished*, exit 0,
   * three turns, forty-two cents. Looking for a refusal first would put attempt
   * 1's build failure at the top of a page whose actual answer is that the
   * reviewer never produced a verdict. And the line must not call it a refusal:
   * nothing judged the diff.
   *
   * One `StepDidNotFinish`, because the action is run once (`#234`).
   */
  it("names a step that did not finish, rather than an earlier attempt's refusal", () => {
    const one = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_1, 'proposed', 0, [verdictAction('build', TAIL, 'refused')]),
      e(RUN_1, 'RunFinished', { turns: 41, durationMs: 600_000, exitCode: 2 }),
    ])
    const two = presentAttemptEvents(claim(RUN_2, '2026-09-08T04:00:00.000Z'), 2, [
      e(RUN_2, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_2, 'proposed', 0, [
        verdictAction('build', 'ok', 'accepted'),
        didNotFinishAction('review', 'the reviewer did not finish (crash): Error: Session ID 0f1e is already in use.'),
      ]),
      e(RUN_2, 'RunFinished', { turns: 3, durationMs: 60_000, exitCode: 0 }),
    ])

    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'TicketReleased', { runId: RUN_1, reason: 'the proposed:build step refused it', cause: null }),
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
      ],
      [one, two],
    )

    expect(standing.deciding?.attempt).toBe(2)
    expect(standing.deciding?.source).toBe('proposed / review')
    expect(standing.deciding?.line).toContain('did not finish')
    expect(standing.deciding?.line).toContain('already in use')
    // Not a refusal, and not the stale build from attempt 1.
    expect(standing.deciding?.line).not.toContain('refused')
    expect(standing.deciding?.line).not.toContain('TS2741')
    // And not 0041's sentence either: nothing here says the account is walled.
    expect(standing.deciding?.line).not.toContain('never ran')
  })

  /**
   * The same attempt, two rounds: a refusal the fixer answered, then the quota.
   *
   * `presentAttemptEvents` keeps one entry per gate for the whole attempt, so round 1's
   * `proposed:test` refusal is still there when round 2's review never runs —
   * and `test` never runs again to replace it. Looking for a refusal first put
   * that stale line, about a commit that is no longer the head, where the quota
   * that actually ended the pass should be.
   */
  it("names the step that never ran over an earlier round's refusal in the same attempt", () => {
    const FIXED = 'c'.repeat(40)
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_1, 'proposed', 0, [
        verdictAction('review', 'ok', 'accepted'),
        verdictAction('test', TAIL, 'refused'),
      ]),
      e(RUN_1, 'RunProposedCompletion', { headSha: FIXED }),
      ...stepEnded(RUN_1, 'proposed', 1, [
        neverRanAction('review', "You've hit your session limit · resets 2pm (America/Chicago)", FIXED),
      ]),
      e(RUN_1, 'RunFinished', { turns: 3, durationMs: 60_000, exitCode: 0 }),
    ])

    const standing = standingOf([e(ITEM, 'TicketClaimed', { runId: RUN_1 })], [run])

    expect(standing.deciding?.source).toBe('proposed / review')
    expect(standing.deciding?.line).toContain('never ran')
    expect(standing.deciding?.line).not.toContain('TS2741')
  })

  /**
   * The case a gate-shaped summary could never name: a run that died before any
   * verdict landed. `#89`'s `error_max_turns` is exactly this.
   */
  it("falls back to the attempt's own outcome when no step ever reported", () => {
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunStarted', { baseSha: SHA }),
      e(RUN_1, 'RunFailed', { kind: 'error_max_turns' }),
    ])
    const standing = standingOf([e(ITEM, 'TicketClaimed', { runId: RUN_1 })], [run])

    expect(standing.deciding).toEqual({
      attempt: 1,
      source: 'failed',
      line: 'error_max_turns',
      evidence: 'error_max_turns',
      fromStep: false,
    })
  })

  it('steps at nothing when there is nothing that went wrong to step at', () => {
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunStarted', { baseSha: SHA }),
      e(RUN_1, 'RunFinished', { turns: 12, durationMs: 60_000, costUsd: 1, exitCode: 0 }),
    ])
    expect(standingOf([e(ITEM, 'TicketClaimed', { runId: RUN_1 })], [run]).deciding).toBeNull()
  })

  /**
   * `ticket-lingtai-89`, and the reason the block had no pointer at all on
   * 2026-09-09 (#111). The repair is the named attempt and it ended *well* — exit
   * 0, no commits, no gate ever reported — so it refused nothing; the failure
   * everybody is looking at is attempt 1's. A pointer that only ever looked at
   * the named run found nothing, and the flattened `question` became the only
   * evidence on screen.
   *
   * The design's own example reads exactly this way: *from Attempt 2 of 2* at the
   * top, *in Attempt 1 ↓* on the evidence.
   */
  it('walks back to the attempt that refused when the named one refused nothing', () => {
    const first = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunProposedCompletion', { headSha: SHA }),
      ...stepEnded(RUN_1, 'proposed', 0, [verdictAction('build', TAIL, 'refused')]),
      e(RUN_1, 'RunFinished', { turns: 41, durationMs: 600_000, exitCode: 2 }),
    ])
    // The repair, from a log written before `#143` retired the purchase: it
    // finished, cleanly, and produced nothing.
    const repair = presentAttemptEvents({ runId: RUN_2, at: new Date('2026-09-08T06:00:00.000Z'), ended: null }, 2, [
      e(RUN_2, 'RunStarted', { baseSha: SHA }),
      e(RUN_2, 'RunFinished', { turns: 5, durationMs: 60_000, exitCode: 0 }),
    ])

    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'TicketReleased', { runId: RUN_1, reason: 'repair', cause: null }),
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'CheckRefused',
            run: { runId: RUN_2 },
            step: 'proposed',
            action: 'build',
            evidence: 'the repair could not fix it',
            findings: [],
          },
        }),
      ],
      [first, repair],
    )

    expect(standing.attempt).toBe(2)
    expect(standing.deciding?.attempt).toBe(1)
    expect(standing.deciding?.source).toBe('proposed / build')
  })
})

/**
 * **No log is ever rendered as prose** (#106's rule, #111's instance).
 *
 * `WorkItemBlocked.question` is a sentence with a gate's tail appended to it, and
 * a `<p>` collapses its newlines: the block opened with `pnpm -r typecheck` and
 * fifteen workspace projects announcing themselves, flattened into one
 * paragraph. The clip is in the reducer rather than in CSS, because a log shortened
 * by a rule is still a log rendered as prose.
 */
describe('the question', () => {
  const LOG = [
    'the repair could not fix it — verify-failed: build: pnpm typecheck && pnpm test exited 2',
    '$ pnpm -r --if-present typecheck',
    'Scope: 15 of 16 workspace projects',
    'packages/domain typecheck$ tsc --noEmit',
    'packages/env typecheck: Done',
  ].join('\n')

  it('carries its deciding line and leaves the tail where the tail is', () => {
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'CheckRefused',
            run: { runId: RUN_1 },
            step: 'proposed',
            action: 'build',
            evidence: LOG,
            findings: [],
          },
        }),
      ],
      [],
    )

    expect(standing.question).toBe(
      'the `proposed` step refused: the repair could not fix it — verify-failed: build: pnpm typecheck && pnpm test exited 2',
    )
    expect(standing.question).not.toContain('Scope: 15 of 16')
    expect(standing.question).not.toContain('tsc --noEmit')
  })

  it('clips a single line that is a log all by itself', () => {
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'CheckRefused',
            run: { runId: RUN_1 },
            step: 'proposed',
            action: 'build',
            evidence: `x${'y'.repeat(400)}`,
            findings: [],
          },
        }),
      ],
      [],
    )

    expect(standing.question?.length).toBe(140)
    expect(standing.question?.endsWith('…')).toBe(true)
  })
})

describe('the move the block ends in', () => {
  const blocked = (runId: string) =>
    e(ITEM, 'WaitStarted', {
      waitId: 'wait-1',
      reason: {
        _tag: 'SignoffRequired',
        run: { runId },
        step: 'merge',
        action: 'no-merge',
        question: 'approve?',
      },
    })

  it('sends the sha the run is asking about, not the one it produced', () => {
    // #92: they differ the moment a branch is repaired and approval re-requested
    // on a new head, and sending the wrong one refuses what the CLI accepts.
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      ...stepEnded(RUN_1, 'proposed', 0, [signoffAction('human', 'approve?', 'b'.repeat(40))]),
      e(RUN_1, 'RunProducedDiff', { headSha: SHA, branch: 'agent/89', files: 2, insertions: 9, deletions: 1 }),
    ])
    const standing = standingOf([e(ITEM, 'TicketClaimed', { runId: RUN_1 }), blocked(RUN_1)], [run])

    expect(standing.awaitingSha).toBe('b'.repeat(40))
    expect(standing.headSha).toBe(SHA)
  })

  /**
   * #84: an item whose approved merge hit a conflict has no open question, and
   * Approve refuses every click. The block must not offer one.
   */
  it('has nothing to approve once the approval was spent', () => {
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'ApprovalRequested', { step: 'merge', action: 'human', onSha: SHA }),
      e(RUN_1, 'ApprovalGranted', { step: 'merge', action: 'human', onSha: SHA, by: 'human:steven' }),
    ])
    const standing = standingOf([e(ITEM, 'TicketClaimed', { runId: RUN_1 }), blocked(RUN_1)], [run])

    expect(standing.awaitingSha).toBeNull()
  })

  it('approves the head commit for a wait that comes with no signoff, and draws no refusal', () => {
    // #920: a fixer's decline offers Approve and opens no signoff.
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'RunProducedDiff', { headSha: SHA, branch: 'agent/911', files: 2, insertions: 9, deletions: 1 }),
    ])
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_1 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: { _tag: 'FixerDisagrees', run: { runId: RUN_1 }, said: null },
        }),
      ],
      [run],
    )

    expect(standing.awaitingSha).toBe(SHA)
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={standing}
        project="lingtai"
        issue={911}
        taskId="ticket-lingtai-911"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('<button class="btn">Approve</button>')
    expect(html).not.toContain('nothing to approve')
  })

  it('asks nothing of anybody while a run is still in flight', () => {
    const run = presentAttemptEvents(claim(RUN_1, '2026-09-08T03:00:00.000Z'), 1, [
      e(RUN_1, 'ApprovalRequested', { step: 'proposed', action: 'human', onSha: SHA }),
    ])
    const standing = standingOf([e(ITEM, 'TicketClaimed', { runId: RUN_1 })], [run])

    expect(standing.state).toBe('running')
    expect(standing.awaitingSha).toBeNull()
  })
})

// --------------------------------------------------------------- rendered ----

const HELD: StandingView = {
  state: 'blocked',
  triageStatus: null,
  since: '2026-09-08T04:12:15.000Z',
  onYou: true,
  who: 'waiting on you',
  question: 'conflict: agent/112 does not merge into develop: apps/web/page.tsx',
  needs: null,
  diagnosis: null,
  attempt: 2,
  attempts: 2,
  runId: RUN_2,
  awaitingSha: null,
  asked: false,
  askedQuestion: null,
  headSha: SHA,
  failed: [],
  saidBy: null,
  deciding: { attempt: 1, source: 'proposed / build', line: 'error TS2741: …', evidence: null, fromStep: true },
  newAttempts: 0,
  newAttemptsOf: 0,
  waitId: aWaitId(),
  // A red build: `allowedResolutions` offers no `Approve` for it
  // (`wait.ts`'s `BuildRed` row), which is what keeps `awaitingSha: null`
  // above from ever being asked to back a button (#442).
  reason: {
    _tag: 'ProposedEscalated',
    run: { runId: RUN_2 },
    proposal: { _tag: 'BuildRed', output: 'apps/web/page.tsx' },
    because: { _tag: 'NotAsked' },
  },
  unpushed: null,
  approvedSha: null,
}

describe('the block, rendered', () => {
  /**
   * #83's own requirement, and the reason this is one component rather than
   * two: the fields it fills are absent on every block written before it, and
   * those have to keep rendering.
   */
  it('degrades to the state, the age, the question and the move when nothing is diagnosed', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={HELD}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    expect(html).toContain('waiting on you')
    expect(html).not.toMatch(/>blocked</)
    expect(html).toContain('onyou')
    // The coordinate is in the facts line (#1500), and still says which attempt.
    expect(html).toContain('from Attempt 2 of 2')
    expect(html).toContain('conflict: agent/112 does not merge into develop')
    // The move that is left when there is no diff to approve (#84).
    expect(html).toContain('Start a new attempt from base')
    // Nothing pretends to a diagnosis nobody wrote.
    expect(html).not.toContain('class="diag"')
    expect(html).not.toContain('class="rec"')
  })

  /**
   * #510: a `waitId` of null is "this read failed", not "no id to show" —
   * `Decide`/`StartNewAttempt`/`Close` all need one to send back, and a button bound
   * to resolve whatever wait is open now is the `#84` complaint this file's
   * own header states as a rule.
   */
  it('offers no Decide/Requeue/Close when the wait could not be read', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{ ...HELD, waitId: null }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    expect(html).toContain('the decision on this card could not be read')
    const moves = /<div class="btnrow smoves"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(moves).not.toContain('<button')
  })

  /**
   * The four ranks (#132), on the block that has all of them.
   *
   * Two things this asserts that the block used to get wrong: the refusal is
   * quoted rather than named — *the review gate refused it* on `#121` was every
   * word true and said a reviewer had read the diff, when the reviewer had
   * never run — and the question is not printed beside a diagnosis that says
   * the same thing better.
   */
  it('quotes what refused, and drops the question the diagnosis supersedes', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{
          ...HELD,
          needs: 'acknowledgement',
          diagnosis: {
            what: 'the branch does not merge into develop',
            done: 'a repair for conflict produced this diff',
            raw: 'CONFLICT (content): Merge conflict in apps/web/page.tsx',
            recommendation: { action: 'requeue', why: 'develop has moved; a fresh branch should merge' },
          },
        }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    // Rank 3, as the one sentence it now is (#152): what the diagnosis
    // recommends. What was done is the record's, not the block's.
    expect(html).toContain('recommends requeue, because develop has moved; a fresh branch should merge')
    expect(html).not.toContain('needs acknowledging')
    expect(html).not.toContain('a repair for conflict produced this diff')
    expect(html).toContain('the branch does not merge into develop')
    // The holder's concise diagnosis remains here; its verbatim evidence is
    // rendered by the record, after the available decisions.
    expect(html).not.toContain('CONFLICT (content)')
    expect(html).not.toContain('<details class="sreason" open=""')
    // And the question is gone, because `what`, `did` and `rec` say what it
    // said: three sentences overlapping was the defect, not a feature.
    expect(html).not.toContain('conflict: agent/112 does not merge into develop')
  })

  /**
   * The merge lane's words under a gate's name. `proposed:build` failed, a
   * person merged over it, and the lane then refused with a conflict: `failed`
   * still names the build, and `raw` is git's. Heading the one with the other
   * is the mislabelled cause #132 is about.
   */
  it('does not name a step as the source of words that step never said', () => {
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'MergeRefused',
            run: { runId: RUN_2 },
            reason: 'conflict',
            raw: 'CONFLICT (content): Merge conflict in apps/web/page.tsx',
          },
        }),
      ],
      [
        presentAttemptEvents(claim(RUN_2, '2026-09-08T03:00:00.000Z'), 1, [
          e(RUN_2, 'RunStarted', { baseSha: SHA }),
          ...stepEnded(RUN_2, 'proposed', 0, [verdictAction('build', TAIL, 'refused')]),
        ]),
      ],
    )
    expect(standing.failed).toEqual(['proposed:build'])
    expect(standing.saidBy).toBeNull()

    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={standing}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).not.toContain('CONFLICT (content)')
    expect(html).not.toContain('what refused, verbatim')
    expect(html).not.toContain('proposed / build')
  })

  it('names the step whose own evidence is the quote', () => {
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'CheckRefused',
            run: { runId: RUN_2 },
            step: 'proposed',
            action: 'build',
            evidence: TAIL,
            findings: [],
          },
        }),
      ],
      [
        presentAttemptEvents(claim(RUN_2, '2026-09-08T03:00:00.000Z'), 1, [
          e(RUN_2, 'RunStarted', { baseSha: SHA }),
          ...stepEnded(RUN_2, 'proposed', 0, [verdictAction('build', TAIL, 'refused')]),
        ]),
      ],
    )
    expect(standing.saidBy).toBe('proposed:build')
  })

  /**
   * The disagreement hold, which is the commonest gate hold there is. Its `raw`
   * is `quoteFindings` — a bracketed severity and the scenario — and the review
   * gate's evidence is its own summary with a turns line, so the evidence is in
   * no quote and the gate has to be recognised by its findings.
   */
  it('names the reviewer whose findings a disagreement quotes', () => {
    const finding: Finding = {
      severity: 'major',
      file: 'src/x.ts',
      line: 4,
      claim: 'claim',
      failureScenario: 'scenario',
    }
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          reason: {
            _tag: 'ProposedEscalated',
            run: { runId: RUN_2 },
            proposal: { _tag: 'ReviewFindings', findings: [finding] },
            // `quoteFindings([finding])`, carried verbatim through `because`'s
            // own `why` so `diagnosis.raw` ends up the bracketed text `quotes`
            // (`task.ts`) matches against, the way `Routed`'s own `raw` did.
            because: { _tag: 'JudgeHandedOver', why: '[major] src/x.ts:4 — claim\n\nscenario' },
          },
        }),
      ],
      [
        presentAttemptEvents(claim(RUN_2, '2026-09-08T03:00:00.000Z'), 1, [
          e(RUN_2, 'RunStarted', { baseSha: SHA }),
          ...stepEnded(RUN_2, 'proposed', 0, [
            // `agent-gate.ts`'s `summarise` and its turns line.
            verdictAction('review', 'major src/x.ts:4 — claim\n\n(12 turns · $0.40)', 'refused', SHA, [finding]),
          ]),
        ]),
      ],
    )
    expect(standing.saidBy).toBe('proposed:review')

    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={standing}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).not.toContain('proposed / review')
    expect(html).not.toContain('what refused, verbatim')
  })

  /**
   * A command that printed nothing and stayed red. `diagnoseUnfixed` writes
   * `raw: null` for blank evidence — not `""` — so a block that read null as
   * *nothing refused* left rank 2 empty under *`test` still refuses*.
   */
  it('still gives a refusal whose diagnosis quoted nothing a second rank', () => {
    const standing = standingOf(
      [
        e(ITEM, 'TicketClaimed', { runId: RUN_2 }),
        e(ITEM, 'WaitStarted', {
          waitId: 'wait-1',
          // `CheckRefused.evidence` is a required string, with no room for the
          // `raw: null` `diagnoseUnfixed` used to write for "printed nothing and
          // stayed red" — `FixerDisagrees.said` is nullable, so this reaches
          // `Evidence`'s own `raw === null` branch the same way. `standing.deciding`
          // (below, off `run.steps` directly) is what still names `proposed / test`.
          reason: { _tag: 'FixerDisagrees', run: { runId: RUN_2 }, said: null },
        }),
      ],
      [
        presentAttemptEvents(claim(RUN_2, '2026-09-08T03:00:00.000Z'), 1, [
          e(RUN_2, 'RunStarted', { baseSha: SHA }),
          ...stepEnded(RUN_2, 'proposed', 0, [verdictAction('test', '', 'refused')]),
        ]),
      ],
    )

    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={standing}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('sevidence')
    expect(html).toContain('proposed / test')
    expect(html).toContain('refused, and said nothing')
  })

  it('states the absence where the refusal is known and no line of it is', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{
          ...HELD,
          failed: ['proposed:review'],
          deciding: null,
          diagnosis: { what: 'Two agents disagreed.', done: null, raw: null, recommendation: null },
        }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('The proposed / review step refused, and nothing it said was recorded here to quote.')
  })

  /**
   * 0016 §4, one page along: a rank that renders empty looks exactly like a
   * rank that failed to render, and only one of those is our bug.
   */
  it('states an absence where a step refused and recorded nothing', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{
          ...HELD,
          failed: ['proposed:review'],
          saidBy: 'proposed:review',
          diagnosis: { what: 'the review step refused it', done: null, raw: '', recommendation: null },
        }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('The proposed / review step recorded no output')
    expect(html).not.toContain('class="sreason"')
  })

  /** Nothing refused, so there is nothing to quote — and no hole where one would be. */
  it('leaves no second rank at all when every step passed', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{
          ...HELD,
          failed: [],
          deciding: null,
          diagnosis: {
            what: 'agent/112 is at 293fe3a and every step passed. The merge step holds for no-merge.',
            done: null,
            raw: null,
            recommendation: { action: 'approve', why: 'every step passed on this diff' },
          },
        }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('every step passed')
    expect(html).not.toContain('class="sreason"')
    expect(html).not.toContain('sevidence')
  })

  /**
   * The same block with `deciding` filled, which is the ordinary shape of it.
   *
   * `decidingOf` is a *search*: it takes the named attempt's refusal and, where
   * there is none, walks back through the earlier ones — so a block whose own
   * gates all passed routinely carries attempt 1's build failure in that field.
   * Rank 2 is *why this task stopped*, and `proposed / build · error TS2741`
   * printed there under a sentence that says every gate passed is a cause this
   * hold does not have — which is the whole of what #132 is about, made worse.
   *
   * So a diagnosis answers rank 2 or nothing does. The way to attempt 1 is rank
   * 4's, and it is a coordinate rather than a reason.
   */
  it("does not print an earlier attempt's refusal as this hold's reason", () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{
          ...HELD,
          failed: [],
          // Attempt 1's, while the block is attempt 2's. See `HELD`.
          deciding: { attempt: 1, source: 'proposed / build', line: 'error TS2741: …', evidence: null, fromStep: true },
          diagnosis: {
            what: 'agent/112 is at 293fe3a and every step passed. The merge step holds for no-merge.',
            done: null,
            raw: null,
            recommendation: { action: 'approve', why: 'every step passed on this diff' },
          },
        }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('every step passed')
    expect(html).not.toContain('error TS2741')
    expect(html).not.toContain('proposed / build')
  })

  /**
   * The block used to print `pass-5cb24ac5` twice — once as a coordinate and
   * once inside the sentence about the repair that produced the diff. The
   * conductor's sentence no longer names it and the block names it once.
   */
  it('prints no identifier twice', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{
          ...HELD,
          failed: ['proposed:review'],
          diagnosis: {
            what: 'agent/112 is at 293fe3a and the review step refused it.',
            done: 'a repair for verify-failed produced this diff',
            raw: "the reviewer's answer was not readable as findings",
            recommendation: null,
          },
        }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    // What a reader sees, with the markup taken out: an id in a `title` is a
    // tooltip on the one place it is printed, not a second printing of it. The
    // block prints none — they are the bar's, and the attempt row's (#152).
    const read = html.replace(/<[^>]*>/g, ' ')
    expect(read.split(RUN_2.slice(0, 12)).length - 1).toBe(0)
  })

  it('steps at the attempt rather than reprinting it', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={HELD}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('href="/p/lingtai/ticket/112/attempt/1"')
    expect(html).toContain('in Attempt 1')
  })

  /**
   * Amber means *a human is being waited on* and nothing else in this palette
   * does, so the rule that states the block's extent is amber on exactly one
   * kind of item — and the block itself is drawn for all of them.
   */
  it('spends its amber only when a person is the thing being waited on', () => {
    const on = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={HELD}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(on).toContain('class="standing onyou"')

    const off = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{ ...HELD, state: 'running', onYou: false, who: 'an agent is working', question: null }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    // Not the bare class: a running item paints teal, and the rule the
    // component states is that `live` paints only when nothing is on you. The
    // claim here is that the amber is unspent, which is what these two say.
    expect(off).toContain('class="standing live"')
    expect(off).not.toContain('onyou')
    expect(off).not.toContain('an agent is working')
    // Nothing is being asked, so nothing offers to answer it.
    expect(off).not.toContain('Start a new attempt from base')
  })

  it('draws a running ticket as a panel that holds Discussion, and not twice', () => {
    const running: RunningPanelView = {
      head: { label: 'Running', step: 'build', round: null },
      line: { kind: 'step', step: 'build', actions: ['pnpm test'] },
      stepTimes: {},
      said: [],
      watch: null,
      meters: {
        runId: 'r1',
        round: { since: '2026-11-05T00:00:00.000Z', budget: '1h' },
        attempt: {
          since: '2026-11-05T00:00:00.000Z',
          turns: '0 turns in agent runs that have ended',
          ceiling: 'at most 150 turns a run',
          usdCeiling: 'at most $5.00 a run',
          behind: null,
        },
      },
    }
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{ ...HELD, state: 'running', onYou: false, who: 'an agent is working', question: null, running }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
        now={NOW}
      />,
    )
    const panel = html.slice(html.indexOf('data-rank="running"'))
    expect(html).toContain('<div class="sreading sreading--advised">')
    expect(panel).not.toContain('Nothing is needed from you.')
    expect(panel).not.toContain('unless a step sends it back')
    expect(panel).not.toContain('no limit')
    expect(panel.indexOf('data-rank="discussion"')).toBeGreaterThan(0)
    expect(panel).toContain('this step')
    expect(panel).toContain('at most 150 turns a run')
    expect(panel).toContain('at most $5.00 a run')
    expect(panel).not.toContain('$0.00')
    // The server's markup is `sinceText(iso, serverNow)` — no clock read.
    expect(panel).toContain(`>${sinceText('2026-11-05T00:00:00.000Z', NOW)}</span>`)
    expect(html).not.toContain('an agent is working')
    expect(html.match(/data-rank="discussion"/g)).toHaveLength(1)
    expect(html).not.toContain('data-rank="so-what"')
  })

  it('draws the last event in the running panel, and says possibly stuck when the props make it hold', () => {
    const at = '2026-11-05T00:00:00.000Z'
    const running: RunningPanelView = {
      head: { label: 'Running', step: 'implement', round: null },
      line: { kind: 'step', step: 'implement', actions: ['agent'] },
      stepTimes: {},
      said: [null],
      meters: null,
      watch: {
        runId: 'r1',
        lastEvent: { at, sentence: 'wrote a.ts' },
        phase: { since: at, budgetMs: null },
        step: 'implement',
      },
    }
    const draw = (now: number) =>
      renderToStaticMarkup(
        <Standing
          subject={null}
          standing={{ ...HELD, state: 'running', onYou: false, who: 'an agent is working', question: null, running }}
          project="lingtai"
          issue={112}
          taskId="ticket-lingtai-112"
          discussions={[]}
          outgoing={null}
          queued={null}
          now={now}
        />,
      )
    const fresh = draw(Date.parse(at) + 5000)
    expect(fresh).toContain('Last event')
    expect(fresh).toContain('wrote a.ts')
    expect(fresh).not.toContain('Possibly stuck:')
    expect(draw(Date.parse(at) + 30 * 60_000)).toContain('Possibly stuck:')
  })

  it('states the state with no move at all when the id is not a work item', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={HELD}
        project={null}
        issue={null}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html).toContain('waiting on you')
    expect(html).not.toContain('Start a new attempt from base')
  })

  /**
   * #111 §2: the block opened with an entire build log flattened into a
   * sentence, because `<p>` collapses newlines and the question was handed over
   * verbatim. The reducer clips it; this is the assertion that the render does not
   * put it back.
   */
  it('never renders a log as prose', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={{ ...HELD, question: 'verify-failed: build exited 2\nScope: 15 of 16 workspace projects' }}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    // The view is what clips; a component that re-expanded it would be the
    // second copy of one fact design §2 is about.
    expect(html).toContain('verify-failed: build exited 2')
  })
})

describe('the held run log on a ticket that landed (#1543)', () => {
  const page = (standing: StandingView) =>
    renderToStaticMarkup(
      <Standing
        subject={null}
        standing={standing}
        project="lingtai"
        issue={112}
        taskId="ticket-lingtai-112"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

  it('hands FollowedLog the ticket state and the newest run, so a held log can be let go', () => {
    followed.props.length = 0
    page({ ...HELD, state: 'landed', runId: RUN_1 } as unknown as StandingView)
    expect(followed.props.at(-1)).toMatchObject({ running: null, ticket: 'landed', newest: RUN_1 })
  })

  it('draws no run log section for a page that held the run it resumed, once it says landed', () => {
    // A static render seeds the hold from `running`, which is the one way into
    // "held run 1" this suite has (no effects, no DOM): the same run id, the
    // resumed one, with the ticket now landed.
    const html = (ticket?: string) =>
      renderToStaticMarkup(
        <FollowedLog running={RUN_1} ticket={ticket} newest={RUN_1}>
          <LiveLog />
        </FollowedLog>,
      )
    expect(html('running')).toContain('The run log')
    expect(html('landed')).not.toContain('The run log')
  })
})

// ------------------------------------------------------------------ moves ----

/**
 * The column ends in something that sends.
 *
 * `#104` put the composed prompt on the page and made it editable, and on
 * 2026-09-09 the whole interactive surface of a blocked task was `Edit`, `Ask`
 * and `Back to the queue` — a person could compose exactly the right instruction
 * and had nothing that committed it (#111 §1).
 */
const OUTGOING: OutgoingView = {
  text: '#111 — the ticket\n\nthe body\n',
  version: 'ticket@1924+failure@1c5708ba',
  basedOn: 'ticket@1924+failure@1c5708ba',
  attempt: 3,
  edit: null,
  delta: { added: 0, removed: 0 },
  problem: null,
}

/** Just the resolutions: the Ask button inside the discussion is amber too. */
const moves = (html: string) => html.slice(html.indexOf('class="sresolutiongrid"'), html.indexOf('data-rank="pair"'))

/**
 * `allowedResolutions` offers `Approve` for this one — `['Approve', 'StartNewAttempt',
 * 'EditBodyAndStartNewAttempt', 'Close']` (`wait.ts`'s `SignoffRequired` row) — so
 * tests below that want Approve on the row swap `HELD`'s own `BuildRed`
 * reason (which never offers it) for this one, alongside `awaitingSha` (#442:
 * the two now have to agree, where before only `awaitingSha` was read).
 */
const SIGNOFF_REASON = {
  _tag: 'SignoffRequired' as const,
  run: { runId: RUN_2 },
  step: 'merge' as const,
  action: 'human',
  question: 'merge this?',
}

/** `allowedResolutions` offers `['AnswerQuestion', 'StartNewAttempt', 'Close']` — no `Approve`, and `StartNewAttempt` draws as Answer/Withdraw. */
const OWN_QUESTION_REASON = { _tag: 'OwnQuestion' as const, question: 'which design?', by: 'steven' }

const render = (standing: StandingView, outgoing: OutgoingView | null) =>
  renderToStaticMarkup(
    <Standing
      subject={null}
      standing={standing}
      project="lingtai"
      issue={112}
      taskId="ticket-lingtai-112"
      discussions={[]}
      outgoing={outgoing}

      queued={null}
    />,
  )

const CONFLICT: StandingView = {
  ...HELD,
  reason: {
    _tag: 'ProposedEscalated',
    run: { runId: RUN_2 },
    proposal: {
      _tag: 'MergeConflict',
      output: 'agent/590 does not merge into main:\na.ts\nb/c.ts',
      paths: ['a.ts', 'b/c.ts'],
      baseSha: 'base1',
      headSha: 'head1',
    },
    because: { _tag: 'NotAsked' },
  },
}

const renderConflict = (compareUrl: string | null) =>
  renderToStaticMarkup(
    <Standing
      subject={null}
      standing={CONFLICT}
      project="lingtai"
      issue={590}
      taskId="ticket-lingtai-590"
      discussions={[]}
      outgoing={null}
      queued={null}
      compareUrl={compareUrl}
    />,
  )

it("lists a conflict wait's paths and links to the compare view", () => {
  const html = renderConflict('https://github.com/o/lingtai/compare/main...agent/590')
  expect(html).toContain('<code>a.ts</code>')
  expect(html).toContain('<code>b/c.ts</code>')
  expect(html).toContain('href="https://github.com/o/lingtai/compare/main...agent/590"')
  expect(html).not.toContain('sconflict-shas')
})

it('shows the paths and both shas, and no link, where there is no compare view', () => {
  const html = renderConflict(null)
  expect(html).toContain('<code>a.ts</code>')
  expect(html).toContain('<code>base1</code>')
  expect(html).toContain('<code>head1</code>')
  expect(html).not.toContain('/compare/')
})

const FIXABLE: StandingView = {
  ...HELD,
  reason: {
    _tag: 'ProposedEscalated',
    run: { runId: RUN_2 },
    proposal: { _tag: 'BuildRed', output: 'typecheck failed' },
    because: { _tag: 'NotAsked' },
  },
  fixWork: { head: SHA, ref: 'agent/112' },
}

it('offers distinct saved-head and base-starting actions without triage', () => {
  const html = render(FIXABLE, OUTGOING)
  expect(html).toContain('data-resolution="FixRefusal"')
  expect(html).toContain('Fix the refusal on the saved work')
  expect(html).toContain('saved branch and head')
  expect(html).toContain('Build and review run again')
  expect(html).toContain('Start a new attempt from base')
  expect(html).toContain('Send Attempt 3 from base')
  expect(html).not.toContain('Approve and continue')
})

it('does not offer a continuation button for missing or moved saved work', () => {
  for (const refusal of ['no published head', 'agent/112 is missing, not the saved head']) {
    const html = render({ ...FIXABLE, fixWork: { refusal } }, OUTGOING)
    expect(html).toContain(refusal)
    expect(html).not.toContain('>Fix the refusal on the saved work</button>')
    expect(html).toContain('Send Attempt 3 from base')
  }
  expect(savedFixWork(RUN_2, [])).toHaveProperty('refusal')
  expect(
    savedFixWork(RUN_2, [
      e(RUN_2, 'RunRefsPublished', {
        outcome: 'published',
        branch: 'agent/112',
        headSha: SHA,
        arm: 'agent/112-attempt-2',
        armSha: null,
        branchCarries: true,
      }),
    ]),
  ).toEqual({ head: SHA, ref: 'agent/112' })
})

it('uses triage advice to recommend a choice without granting it', () => {
  const advice = (
    cause: { _tag: 'FixableLines'; fixes: [] } | { _tag: 'WrongApproach' },
    resolution: 'GrantFixRound' | 'Requeue' | 'Approve',
  ) => ({
    _tag: 'Done' as const,
    result: {
      _tag: 'TriageAdvised' as const,
      cause,
      resolution,
      summary: 'Choose a start point',
      want: null,
    },
  })
  const fixable = moves(
    render({ ...FIXABLE, triageStatus: advice({ _tag: 'FixableLines', fixes: [] }, 'GrantFixRound') }, OUTGOING),
  )
  expect(fixable.indexOf('data-resolution="FixRefusal"')).toBeLessThan(
    fixable.indexOf('data-resolution="StartNewAttempt"'),
  )
  expect(fixable).toContain('Fix the refusal on the saved work')
  const wrong = moves(render({ ...FIXABLE, triageStatus: advice({ _tag: 'WrongApproach' }, 'Requeue') }, OUTGOING))
  expect(wrong.indexOf('data-resolution="StartNewAttempt"')).toBeLessThan(wrong.indexOf('data-resolution="FixRefusal"'))
  expect(wrong).toContain('Start a new attempt from base')
  // The board draws what `recommendedResolution` returns and nothing else
  // (#572): a diagnosis-contradicted advice is dropped, not swapped for Requeue.
  const contradicted = advice({ _tag: 'WrongApproach' }, 'GrantFixRound')
  expect(recommendedResolution(FIXABLE.reason!, contradicted)).toBeNull()
  const conflicting = render({ ...FIXABLE, triageStatus: contradicted }, OUTGOING)
  const conflictingMoves = moves(conflicting)
  expect(conflicting).toContain('The approach is wrong; start over from base instead of continuing saved work.')
  expect(conflicting).not.toContain('only your click grants the paid round')
  expect(conflictingMoves).not.toContain('sresolution--recommended')
  expect(conflictingMoves).not.toContain('Triage recommended')
  const reviewFindings = render(
    {
      ...FIXABLE,
      reason: {
        _tag: 'ProposedEscalated',
        run: { runId: RUN_2 },
        proposal: {
          _tag: 'ReviewFindings',
          findings: [
            { severity: 'major', file: 'src/x.ts', line: 4, claim: 'wrong approach', failureScenario: 'start over' },
          ],
        },
        because: { _tag: 'NotAsked' },
      },
      awaitingSha: SHA,
      triageStatus: advice({ _tag: 'WrongApproach' }, 'Approve'),
    },
    OUTGOING,
  )
  const reviewMoves = moves(reviewFindings)
  expect(reviewFindings).toContain('The approach is wrong; start over from base instead of continuing saved work.')
  expect(reviewMoves).not.toContain('sresolution--recommended')
  expect(reviewMoves).toContain('Send Attempt 3 from base')
  expect(reviewMoves).not.toContain('class="btn pri">Approve and continue')
  const waiver = render({ ...FIXABLE, triageStatus: advice({ _tag: 'FixableLines', fixes: [] }, 'Approve') }, OUTGOING)
  expect(waiver).toContain('approval, which waives the refusal')
  expect(waiver).not.toContain('sresolution--recommended')
  expect(recommendedResolution(FIXABLE.reason!, advice({ _tag: 'FixableLines', fixes: [] }, 'Approve'))).toBeNull()
  // No saved head: the domain does not recommend FixRefusal, so nothing is
  // drawn first and nothing else is recommended in its place.
  const headless = advice({ _tag: 'FixableLines', fixes: [] }, 'GrantFixRound')
  const noHeadHtml = render({ ...FIXABLE, fixWork: null, triageStatus: headless }, OUTGOING)
  const noHead = moves(noHeadHtml)
  expect(recommendedResolution(FIXABLE.reason!, headless, { savedHead: false })).toBeNull()
  expect(noHead).not.toContain('sresolution--recommended')
  expect(noHead).not.toContain('Triage recommended')
  expect(noHead).toContain('Cannot continue saved work')
})

function closeOn(standing: StandingView): { key: string | null; prefill: string | null | undefined } {
  const page = Standing({
    subject: null,
    standing,
    project: 'lingtai',
    issue: 112,
    taskId: 'ticket-lingtai-112',
    discussions: [],
    outgoing: OUTGOING,
    queued: null,
  })
  const find = (node: ReactNode): { key: string | null; prefill: string | null | undefined } | null => {
    let found: ReturnType<typeof find> = null
    Children.forEach(node, (child) => {
      if (found !== null || !isValidElement(child)) return
      if (child.type === Close) {
        found = { key: child.key, prefill: (child.props as { prefill?: string | null }).prefill }
      } else {
        found = find((child.props as { children?: ReactNode }).children)
      }
    })
    return found
  }
  const close = find(page)
  if (close === null) throw new Error('Close was not rendered')
  return close
}

it('says why a small conflict draws a refusal fix over what triage advised (#652)', () => {
  const triageStatus = {
    _tag: 'Done' as const,
    result: {
      _tag: 'TriageAdvised' as const,
      cause: { _tag: 'ConflictingHunks' as const, hunks: [], total: 2 },
      resolution: 'Requeue' as const,
      summary: 'Start from main again',
      want: null,
    },
  }
  const saved = { ...CONFLICT, fixWork: { head: SHA, ref: 'agent/590' } }
  const html = render({ ...saved, triageStatus }, OUTGOING)
  expect(html).toContain('Start from main again')
  expect(html).toContain(
    'Triage advised Start a new attempt from base. With 2 hunks to resolve, a refusal fix is drawn first instead',
  )
  expect(html).not.toContain('which this decision does not offer')
  expect(html).not.toContain('recommended answer goes to the fixer')
  const divergent = {
    _tag: 'Divergent' as const,
    path: 'a.ts',
    line: 1,
    question: {
      id: 'q',
      text: 'Where?',
      answers: [
        { id: 'port', text: 'Port it' },
        { id: 'requeue', text: 'Start over' },
      ],
      recommended: 'port',
    },
  }
  const withHunks = render(
    {
      ...saved,
      triageStatus: {
        ...triageStatus,
        result: { ...triageStatus.result, cause: { ...triageStatus.result.cause, hunks: [divergent] } },
      },
    },
    OUTGOING,
  )
  expect(withHunks).toContain('each divergent hunk’s recommended answer goes to the fixer')
  const large = render(
    {
      ...CONFLICT,
      triageStatus: {
        ...triageStatus,
        result: { ...triageStatus.result, cause: { ...triageStatus.result.cause, total: 8 } },
      },
    },
    OUTGOING,
  )
  expect(large).toContain('Recommends ')
  expect(large).not.toContain('a refusal fix is drawn first instead')
})

it('keeps the body editor at the same mount when a written wait moves out of blocked', () => {
  const editorOn = (standing: StandingView) => {
    const page = Standing({
      subject: null,
      standing,
      project: 'lingtai',
      issue: 112,
      taskId: 'ticket-lingtai-112',
      discussions: [],
      outgoing: OUTGOING,
      queued: null,
    })
    const find = (
      node: ReactNode,
      path: string,
      hidden = false,
    ): { path: string; waitId: unknown; hidden: boolean } | null => {
      let found: ReturnType<typeof find> = null
      Children.forEach(node, (child, index) => {
        if (found !== null || !isValidElement(child)) return
        const here = `${path}/${child.key ?? index}`
        const isHidden = hidden || (child.props as { hidden?: boolean }).hidden === true
        if (child.type === EditBodyAndRequeue) {
          found = { path: here, waitId: (child.props as { waitId: unknown }).waitId, hidden: isHidden }
        } else {
          found = find((child.props as { children?: ReactNode }).children, here, isHidden)
        }
      })
      return found
    }
    return find(page, '')
  }

  const offered = editorOn(HELD)
  const moved = editorOn({
    ...HELD,
    state: 'queued',
    onYou: false,
    reason: null,
    waitId: null,
    afterMove: {
      resolution: 'StartNewAttempt',
      by: 'steven',
      note: '',
      result: 'requeued',
      reason: 'returned to queue',
    },
  })
  const closed = editorOn({
    ...HELD,
    state: 'closed',
    onYou: false,
    reason: null,
    waitId: null,
    afterMove: { resolution: 'Close', by: 'steven', note: '', result: 'closed', reason: 'closed' },
  })
  expect(offered?.waitId).toBe(HELD.waitId)
  expect(moved?.waitId).toBeNull()
  expect(closed?.waitId).toBeNull()
  expect(moved?.path).toBe(offered?.path)
  expect(closed?.path).toBe(offered?.path)
  expect(offered?.hidden).toBe(false)
  expect(moved?.hidden).toBe(false)
  expect(closed?.hidden).toBe(false)
})

it('ignores triage facts for a wait that is no longer current', () => {
  const oldWait = aWaitId()
  const card = {
    wait: { waitId: oldWait, reason: HELD.reason! },
    triage: {
      started: null,
      result: {
        _tag: 'TriageAdvised' as const,
        cause: { _tag: 'WrongApproach' as const },
        resolution: 'Close' as const,
        summary: 'old advice',
        want: null,
      },
    },
    triageHeadSha: 'old-head',
  }
  const status = currentTriageStatus(HELD, card, { declared: true, daemonStartedAt: null })
  expect(status).toBeNull()
  expect(render({ ...HELD, triageStatus: status?.status ?? null }, OUTGOING)).not.toContain('old advice')
})

it('keeps the completed current triage with the head its attempt read', () => {
  const card = {
    wait: { waitId: HELD.waitId!, reason: HELD.reason! },
    triage: {
      started: null,
      result: {
        _tag: 'TriageAdvised' as const,
        cause: { _tag: 'WrongApproach' as const },
        resolution: 'Close' as const,
        summary: 'current advice',
        want: null,
      },
    },
    triageHeadSha: 'attempt-head',
  }
  expect(currentTriageStatus(HELD, card, { declared: true, daemonStartedAt: null })).toEqual({
    status: { _tag: 'Done', result: card.triage.result },
    headSha: 'attempt-head',
  })
})

it('draws triage’s advice as the recommendation where the judge handed the wait to a person', () => {
  // Triage's advice stands; the judge's routing is not a reading to pick against it.
  const handedOver: StandingView = {
    ...FIXABLE,
    reason: {
      _tag: 'ProposedEscalated',
      run: { runId: RUN_2 },
      proposal: { _tag: 'BuildRed', output: 'typecheck failed' },
      because: { _tag: 'JudgeHandedOver', why: 'needs a person' },
    },
    triageStatus: {
      _tag: 'Done',
      result: {
        _tag: 'TriageAdvised',
        cause: { _tag: 'FixableLines', fixes: [{ path: 'src/a.ts', line: 8, what: 'change this' }] },
        resolution: 'GrantFixRound',
        summary: 'triage advice',
        want: null,
      },
    },
  }
  const html = render(handedOver, OUTGOING)
  const grid = moves(html)

  expect(grid.indexOf('data-resolution="FixRefusal"')).toBeLessThan(grid.indexOf('data-resolution="StartNewAttempt"'))
  expect(grid).toMatch(/sresolution--recommended" data-resolution="FixRefusal"/)
  expect(grid).toContain('Fix the refusal on the saved work')
  expect(grid).toContain('Triage recommended')
  expect(html).toContain('class="triage-cause cause-chip cause-chip--lines">Lines to fix</p>')
  expect(html).toContain('Recommends Fix the refusal on the saved work')
  expect(html).not.toContain('Which reading is right?')
  expect(html).not.toContain('Chose hand-to-person')
  expect(html).not.toContain('needs a person')
  expect(html).not.toContain('triage-readings')
})

describe('the moves the column ends in', () => {
  it('offers Send, numbered the way the box above it is, and Leave it waiting beside it', () => {
    const html = render(HELD, OUTGOING)

    expect(html).toContain('Send Attempt 3')
    expect(html).toContain('Leave it waiting')
    // The box says `Attempt 3 only` and the button says `Send Attempt 3`: one
    // number, said twice, because that is how long the edit lasts (0032 §5).
    expect(html).toContain('Attempt 3 only')
    // The base-starting move is named in the card; Send remains the button.
    expect(html).toContain('<h3>Start a new attempt from base</h3>')
    expect(html).not.toContain('>Start a new attempt from base</button>')
  })

  /**
   * #150: two of the four buttons left the card where it was. Reject appended
   * `ApprovalRevoked` and the run asked again; Waive appended `StepWaived` and
   * nothing read it. Approve absorbs the waiver, and neither is offered —
   * including on a card whose refusal is exactly what a waiver was for.
   */
  it('offers Approve beside Send, and no Reject or Waive, wherever there is an approval open', () => {
    const html = render({ ...HELD, awaitingSha: SHA, failed: ['proposed:review'], reason: SIGNOFF_REASON }, OUTGOING)

    expect(html).toContain('Send Attempt 3')
    expect(html).toContain('Approve')
    expect(html).toContain('Leave it waiting')
    expect(html).not.toContain('Reject')
    expect(html).not.toContain('Waive')
  })

  /**
   * #150: Requeue was the else of *is there an approval open*, so the card
   * adjudicating a disagreement — where *I agree with the reviewer, run it
   * again* is the move — was the one card without it. A peer of Approve now,
   * and the amber is still spent once.
   */
  it('offers Back to the queue beside Approve on a card asking for approval', () => {
    const html = render(
      { ...HELD, awaitingSha: SHA, reason: SIGNOFF_REASON, triageStatus: { _tag: 'NotNeeded' } },
      { ...OUTGOING, problem: 'lingtai is not a registered project' },
    )

    expect(html).toContain('Approve')
    expect(html).toContain('Start a new attempt from base')
    expect(moves(html).match(/btn pri/g)).toHaveLength(1)
  })

  /**
   * A status with no recommended resolution leaves every control secondary;
   * SignoffRequired still recommends Approve by the wait's own default.
   */
  it('marks only a recommended control primary', () => {
    expect(moves(render(HELD, OUTGOING)).match(/btn pri/g)).toBeNull()

    const approving = moves(
      render({ ...HELD, awaitingSha: SHA, reason: SIGNOFF_REASON, triageStatus: { _tag: 'NotNeeded' } }, OUTGOING),
    )
    expect(approving.match(/btn pri/g)).toHaveLength(1)
    // Approve's, because that is the move a diff asks for.
    expect(approving).toContain('class="btn pri">Approve')
  })

  it('draws an advised Close first and primary', () => {
    const html = moves(
      render(
        {
          ...HELD,
          triageStatus: {
            _tag: 'Done',
            result: {
              _tag: 'TriageAdvised',
              cause: { _tag: 'WrongApproach' },
              resolution: 'Close',
              summary: 'stop this approach',
              want: null,
            },
          },
        },
        OUTGOING,
      ),
    )
    expect(html.indexOf('>Close</button>')).toBeLessThan(html.indexOf('>Send Attempt'))
    expect(html).toContain('class="btn pri">Close')
    expect(html).not.toContain('class="btn pri">Send')
  })

  it('remounts Close with triage summary when Follow refreshes a running triage', () => {
    const running = closeOn({ ...HELD, triageStatus: { _tag: 'Running' } })
    const advised = closeOn({
      ...HELD,
      triageStatus: {
        _tag: 'Done',
        result: {
          _tag: 'TriageAdvised',
          cause: { _tag: 'WrongApproach' },
          resolution: 'Close',
          summary: 'stop this approach',
          want: null,
        },
      },
    })
    expect(running.prefill).toBeNull()
    expect(advised.prefill).toBe('stop this approach')
    expect(advised.key).not.toBe(running.key)
  })

  it('starts the close box with triage summary whatever triage recommended (#572)', () => {
    const advised = closeOn({
      ...HELD,
      triageStatus: {
        _tag: 'Done',
        result: {
          _tag: 'TriageAdvised',
          cause: { _tag: 'WrongApproach' },
          resolution: 'Requeue',
          summary: 'start over, the approach is wrong',
          want: null,
        },
      },
    })
    expect(advised.prefill).toBe('start over, the approach is wrong')
  })

  it('leaves the existing order and no primary for disallowed advice', () => {
    const html = moves(
      render(
        {
          ...HELD,
          triageStatus: {
            _tag: 'Done',
            result: {
              _tag: 'TriageAdvised',
              cause: { _tag: 'WrongApproach' },
              resolution: 'Approve',
              summary: 'no approval offered',
              want: null,
            },
          },
        },
        OUTGOING,
      ),
    )
    expect(html).toContain('Send Attempt')
    expect(html).not.toContain('class="btn pri"')
  })

  it('keeps Back to the queue for the item whose prompt could not be composed', () => {
    const html = render(HELD, { ...OUTGOING, problem: 'lingtai is not a registered project' })

    expect(html).toContain('Start a new attempt from base')
    expect(html).not.toContain('Send Attempt')
  })

  /**
   * #147. A question asked before any run wants an answer, and Send would hand
   * it to `requeue()` — so the row offers Answer and Withdraw, and no Send
   * either here or in the editor above it.
   */
  it('offers Answer and Withdraw, and no Send, on a question asked before any run', () => {
    const html = render(
      {
        ...HELD,
        asked: true,
        askedQuestion: 'which design?',
        who: 'waiting for your answer',
        attempt: null,
        attempts: 0,
        runId: null,
        deciding: null,
        reason: OWN_QUESTION_REASON,
      },
      { ...OUTGOING, attempt: 1 },
    )

    expect(html).not.toContain('Send Attempt')
    expect(moves(html)).toContain('class="btn">Answer')
    expect(moves(html)).toContain('Withdraw')
    expect(moves(html).match(/btn pri/g)).toBeNull()
  })

  it('offers no move at all on an item nobody is being asked about', () => {
    const html = render({ ...HELD, state: 'queued', onYou: false, question: null }, OUTGOING)

    expect(html).not.toContain('Send Attempt')
    expect(html).not.toContain('Leave it waiting')
  })

  /**
   * **The board-recovery finding** (#465): an `approved` item that is owed a
   * continuation `resolveWaitHolding` could not schedule has no button at
   * all before this — `Decide` is gated on `blocked`, which this is not,
   * and `whoWaits` only ever told the operator to "approve again", with no
   * Approve anywhere on the page to click. `ScheduleContinuation` is the
   * one move an `approved` row offers, and the ordinary case it is also
   * offered.
   */
  it('offers Schedule it, and nothing else, on an approved item', () => {
    const html = render({ ...HELD, state: 'approved', onYou: false, approvedSha: SHA }, OUTGOING)

    expect(html).toContain('Schedule it')
    expect(html).not.toContain('Send Attempt')
    expect(html).not.toContain('Leave it waiting')
    expect(html).not.toContain('Approve')
  })

  it('puts advised evidence and Discussion before the resolution cards and outgoing prompt', () => {
    const html = render(
      {
        ...HELD,
        triageStatus: {
          _tag: 'Done',
          result: {
            _tag: 'TriageAdvised',
            cause: { _tag: 'FixableLines', fixes: [{ path: 'apps/web/page.tsx', line: 12, what: 'repair this line' }] },
            resolution: 'GrantFixRound',
            summary: 'A focused repair is possible',
            want: null,
          },
        },
      },
      OUTGOING,
    )

    expect(html).toContain('class="sreading sreading--advised"')
    expect(html.indexOf('repair this line')).toBeLessThan(html.indexOf('class="sresolutiongrid"'))
    expect(html.indexOf('class="sresolutiongrid"')).toBeLessThan(html.indexOf('next attempt from base'))
    // Discussion is the right column's last block, after the moves and the prompt (0118 §2).
    expect(html.indexOf('next attempt from base')).toBeLessThan(html.indexOf('data-column="right"'))
    expect(html.indexOf('data-column="right"')).toBeLessThan(html.indexOf('data-rank="discussion"'))
    expect(html.match(/class="chat /g)).toHaveLength(1)
  })

  it('keeps Discussion in the right column without inventing triage when none was declared', () => {
    const html = render({ ...HELD, triageStatus: { _tag: 'NotDeclared' } }, OUTGOING)

    expect(html).not.toContain('class="triage-band')
    expect(html).not.toContain('sreading--advised')
    expect(html).toContain('No triage analysis for this decision')
    expect(html.indexOf('class="sresolutiongrid"')).toBeLessThan(html.indexOf('data-rank="discussion"'))
  })
})

// -------------------------------------------------------------- rank 3 ----

/**
 * **Rank 3 is one sentence** (#152). It was `describeWaitLines`'s lines printed in a
 * row — *your judgement is needed*, the rounds and the decline (#142), the
 * recommendation with the restart refusal (0040) in its why — four tickets'
 * sentences and nobody's one. `soWhat` returns a string, and the block renders
 * that string in one element; these pin both halves.
 */
describe('what the refusal means for the decision', () => {
  const LONG_WHY = [
    '`review` is a check that stayed red rather than a judgement, and for one of those the work is still there.',
    '',
    '**Why:** starting over would throw away a branch whose remedy is mechanical (0039 §2). And no second approach.',
  ].join('\n')

  const diagnosed = (recommendation: { action: 'approve' | 'requeue' | 'reject'; why: string } | null) => ({
    ...HELD,
    needs: 'judgement' as const,
    failed: ['proposed:review'],
    saidBy: 'proposed:review',
    diagnosis: {
      what: '`review` still refuses agent/147 at a4e9df9.',
      done: '2 round(s) of fix-and-recheck ran, and the action refused what they produced.\n\nNo further agent was bought.',
      raw: 'the reviewer did not finish (crash)',
      recommendation,
    },
  })

  it('is one sentence on one line, whatever the diagnosis carries', () => {
    const cases: StandingView[] = [
      HELD,
      diagnosed(null),
      diagnosed({ action: 'requeue', why: LONG_WHY }),
      diagnosed({ action: 'approve', why: 'x'.repeat(900) }),
      diagnosed({ action: 'reject', why: '' }),
      { ...HELD, state: 'running', onYou: false, who: 'an agent is working', question: null },
      { ...HELD, state: 'queued', onYou: false, who: 'queued', question: null },
    ]
    for (const standing of cases) {
      const said = soWhat(standing)
      if (standing.state === 'blocked' && (standing.diagnosis?.recommendation ?? null) === null) {
        expect(said).toBeNull()
        continue
      }
      expect(said).not.toBe('')
      expect(said).not.toContain('\n')
      // One sentence: no full stop followed by another sentence inside it.
      expect(said).not.toMatch(/[.!?]\s+\S/)
      expect(said!.length).toBeLessThanOrEqual(240)
    }
    expect(soWhat(diagnosed({ action: 'requeue', why: LONG_WHY }))).toBe(
      'recommends requeue, because `review` is a check that stayed red rather than a judgement, and for one of those the work is still there',
    )
  })

  it('renders in one element, and no line of `describeWaitLines` beside it', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={diagnosed({ action: 'requeue', why: LONG_WHY })}
        project="lingtai"
        issue={147}
        taskId="ticket-lingtai-147"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html.split('data-rank="so-what"').length - 1).toBe(1)
    // The four sentences it replaces are not in the block at all.
    expect(html).not.toMatch(/class="(needs|did|rec)"/)
    expect(html).not.toContain('fix-and-recheck')
    expect(html).not.toContain('And no second approach')
    const sentence = html.match(/<p class="sowhat" data-rank="so-what">([^<]*)<\/p>/g) ?? []
    expect(sentence).toHaveLength(1)
    expect(sentence[0]).toBe(
      `<p class="sowhat" data-rank="so-what">${soWhat(diagnosed({ action: 'requeue', why: LONG_WHY }))}</p>`,
    )
  })
})

/**
 * **What is being decided about, on the screen the decision is made on.**
 *
 * #87 put the title, the body and the URL on this page and its comment in
 * `task.ts` still says the page "had no reference to a title, a body or a URL".
 * That was true when it was written. #152 then arranged the page into a
 * standing and a record, and the ticket went into the record's last row — a
 * closed `<details>` at the foot of the page, labelled `prompt` after the
 * document that comes second inside it. Measured on `ticket-lingtai-159`: the
 * GitHub link rendered at y=1103 of an 1126px page, and the title's `innerText`
 * came back empty because a closed `<details>` renders none of it. The page
 * opened on *Approve / Send Attempt 3 / Leave it waiting / Close* and named the
 * thing it was asking about `ticket-lingtai-159`.
 *
 * So these assert the subject is in the standing block, not that it exists
 * somewhere in the markup — which was already true and was not the point.
 */
describe('the subject, at the top', () => {
  it('shows compact state and title before the ticket context', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={{ ref: '159', title: 'A ticket', url: 'https://github.com/example/issues/159', askedGitHub: true }}
        body={'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n<script>alert(1)</script>'}
        want={'**bold** <b>literal</b>'}
        standing={HELD}
        project="lingtai"
        issue={159}
        taskId="ticket-lingtai-159"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html.indexOf('data-rank="state"')).toBeLessThan(html.indexOf('data-rank="subject"'))
    expect(html.indexOf('data-rank="subject"')).toBeLessThan(html.indexOf('Triage’s reading:'))
    expect(html.indexOf('Triage’s reading:')).toBeLessThan(html.indexOf('data-rank="where"'))
    expect(html).toContain('**bold** &lt;b&gt;literal&lt;/b&gt;')
    // No table to promote: the link alone, not a sentence saying so.
    expect(html).not.toContain('The ticket’s context is in the complete issue.')
    expect(html).toContain('href="/p/lingtai/ticket/159/history"')
    expect(html).not.toContain('alert(1)')
    expect(ticketOpening('one\ntwo')).toBeNull()
  })

  it('reads only the documented opening table, with Watch out optional', () => {
    const table = [
      '| | |',
      '|---|---|',
      '| **Problem** | The **rail** hides the reason. |',
      '| **Want** | Show the reason. |',
      '| **Fix** | Read the opening table. |',
      '| **Watch out** | Keep the full issue. |',
      '',
      '## Evidence',
      'Long evidence follows.',
    ].join('\n')
    expect(ticketOpening(table)).toEqual({
      problem: 'The **rail** hides the reason.',
      want: 'Show the reason.',
      watchOut: 'Keep the full issue.',
    })
    expect(ticketOpening(table.replace('| **Watch out** | Keep the full issue. |\n', ''))?.watchOut).toBeNull()
    const html = renderToStaticMarkup(
      <Standing
        subject={{ ref: '159', title: 'A ticket', url: null, askedGitHub: false }}
        body={table}
        want="Triage thinks something else"
        standing={HELD}
        project="lingtai"
        issue={159}
        taskId="ticket-lingtai-159"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(html.indexOf('>Problem</h2>')).toBeLessThan(html.indexOf('>Want</h2>'))
    expect(html.indexOf('>Want</h2>')).toBeLessThan(html.indexOf('>Watch out</h2>'))
    expect(html.indexOf('>Watch out</h2>')).toBeLessThan(html.indexOf('data-rank="where"'))
    expect(html).toContain('href="/p/lingtai/ticket/159/history"')
    const withoutWatch = renderToStaticMarkup(
      <Standing
        subject={{ ref: '159', title: 'A ticket', url: null, askedGitHub: false }}
        body={table.replace('| **Watch out** | Keep the full issue. |\n', '')}
        standing={HELD}
        project="lingtai"
        issue={159}
        taskId="ticket-lingtai-159"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    expect(withoutWatch).not.toContain('>Watch out</h2>')
  })

  it('keeps the context panel and resolves references when a row has trailing whitespace', () => {
    const body = [
      '| | |',
      '|---|---|',
      '| **Problem** | A problem |',
      '| **Want** | A want |',
      '| **Fix** | A fix |',
      '| **Watch out** | Read [the API][api] | ',
      '',
      '[api]: https://example.com/api',
    ].join('\n')
    expect(ticketOpening(body)).toEqual({ problem: 'A problem', want: 'A want', watchOut: 'Read [the API][api]' })
    const html = renderToStaticMarkup(
      <Standing
        subject={{ ref: '159', title: 'A ticket', url: null, askedGitHub: false }}
        body={body}
        standing={HELD}
        project="lingtai"
        issue={159}
        taskId="ticket-lingtai-159"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )
    const context = html.slice(html.indexOf('class="tcontext"'), html.indexOf('href="/p/lingtai/ticket/159/history"'))
    expect(context).toContain('>Problem</h2>')
    expect(context).toContain('>Want</h2>')
    expect(context).toContain('>Watch out</h2>')
    expect(context).toContain('href="https://example.com/api"')
    expect(context).not.toContain('[the API][api]')
  })

  it('draws the ticket panel the same way in a landed and a blocked state, the link last inside it', () => {
    const base = '| | |\n|---|---|\n| **Problem** | A problem |\n| **Want** | A want |\n| **Fix** | A fix |'
    const draw = (body: string, standing: typeof HELD) =>
      renderToStaticMarkup(
        <Standing
          subject={{ ref: '159', title: 'A ticket', url: null, askedGitHub: false }}
          body={body}
          standing={standing}
          project="lingtai"
          issue={159}
          taskId="ticket-lingtai-159"
          discussions={[]}
          outgoing={null}
          queued={null}
        />,
      )
    const classes = (html: string) => [...html.matchAll(/class="(tcontext[^"]*)"/g)].map((m) => m[1])
    const withWatch = `${base}\n| **Watch out** | A trap |`
    const landed = { ...HELD, state: 'landed' } as unknown as typeof HELD
    const a = draw(withWatch, HELD)
    const b = draw(withWatch, landed)
    expect(classes(a)).toEqual(classes(b))
    for (const html of [a, b]) {
      const panel = html.slice(html.indexOf('class="tcontext"'))
      expect(panel.indexOf('tcontext-more')).toBeGreaterThan(panel.indexOf('>Watch out</h2>'))
      expect(panel.indexOf('tcontext-more')).toBeLessThan(panel.indexOf('href="/p/lingtai/ticket/159/history"'))
    }
    expect(classes(draw(base, HELD)).join(' ')).not.toContain('tcontext-field--watch')
    const none = draw('no table here', HELD)
    expect(none).not.toContain('class="tcontext"')
    expect(none).toContain('href="/p/lingtai/ticket/159/history"')
  })

  it('does not promote malformed, hostile, or long cells into facts', () => {
    const base = '| | |\n|---|---|\n| **Problem** | A problem |\n| **Want** | A want |\n| **Fix** | A fix |'
    expect(ticketOpening(`${base}\n| **Watch out** | <script>alert(1)</script> |`)).toBeNull()
    expect(ticketOpening(`${base}\n| **Watch out** | An extra | pipe |`)).toBeNull()
    expect(ticketOpening(`${base}\n| **Other** | Not a field |`)).toBeNull()
    expect(ticketOpening(base.replace('A problem', 'x'.repeat(601)))).toBeNull()
    expect(ticketOpening(base.replace('**Want**', '**Problem**'))).toBeNull()
  })

  it('reads a want only from the current blocked wait’s completed advice', () => {
    const current = HELD.waitId!
    const older = aWaitId()
    const advised = (want: string | null) => ({
      _tag: 'TriageAdvised',
      cause: { _tag: 'WrongApproach' },
      resolution: { _tag: 'StartNewAttempt' },
      summary: 'Try again',
      want,
    })
    const reason = { _tag: 'OwnQuestion', question: 'why?', by: 'user' }
    const waits = [
      e(ITEM, 'WaitStarted', { waitId: older, reason }),
      e(ITEM, 'WaitStarted', { waitId: current, reason }),
    ]
    const events = [
      ...waits,
      e(ITEM, 'TriageStarted', { waitId: older, attempt: 1 }),
      e(ITEM, 'WaitTriaged', { waitId: older, attempt: 1, result: advised('old') }),
      e(ITEM, 'TriageStarted', { waitId: current, attempt: 1 }),
      e(ITEM, 'WaitTriaged', { waitId: current, attempt: 1, result: advised('current') }),
    ]
    expect(currentWaitWant(events, HELD)).toBe('current')
    expect(currentWaitWant(events.slice(0, 4), HELD)).toBeNull()
    expect(currentWaitWant(events, { ...HELD, state: 'landed' })).toBeNull()
    expect(currentWaitWant(events.slice(0, 5), HELD)).toBeNull()
    expect(
      currentWaitWant(
        events.slice(0, 5).concat(
          e(ITEM, 'WaitTriaged', {
            waitId: current,
            attempt: 1,
            result: { _tag: 'TriageFailed', why: 'unreadable' },
          }),
        ),
        HELD,
      ),
    ).toBeNull()
    expect(
      currentWaitWant(
        [
          ...events.slice(0, 5),
          e(ITEM, 'WaitTriaged', {
            waitId: current,
            attempt: 1,
            result: advised(null),
          }),
        ],
        HELD,
      ),
    ).toBeNull()
    expect(
      currentWaitWant(events, { ...HELD, reason: { _tag: 'OwnQuestion', question: 'why?', by: 'user' } }),
    ).toBeNull()
  })

  it('names the ticket and links out to it, above the reason it stopped', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={{
          ref: '159',
          title: 'Stopping the daemon should not make starting it a two-command job',
          url: 'https://github.com/steven-zhc/lingtai/issues/159',
          askedGitHub: true,
        }}
        standing={HELD}
        project="lingtai"
        issue={159}
        taskId="ticket-lingtai-159"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    expect(html).toContain('Stopping the daemon should not make starting it a two-command job')
    expect(html).toContain('href="https://github.com/steven-zhc/lingtai/issues/159"')
    // Above rank 2. A subject under the refusal is a subject you find after
    // you have already read what you could not identify.
    expect(html.indexOf('data-rank="subject"')).toBeGreaterThan(-1)
    expect(html.indexOf('data-rank="subject"')).toBeLessThan(html.indexOf('data-rank="why"'))
  })

  /**
   * The title and the URL are GitHub's; the ref is the log's (`task.ts`'s two
   * sources, in that order). A GitHub that will not answer costs the page its
   * sentence and not its identity — the same distinction #113 drew between *it
   * does not exist* and *I could not ask*.
   */
  it('still says which ticket this is when GitHub could not be asked', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={{ ref: '159', title: null, url: null, askedGitHub: true }}
        standing={HELD}
        project="lingtai"
        issue={159}
        taskId="ticket-lingtai-159"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    expect(html).toContain('#159')
    expect(html).toContain('GitHub did not answer')
    // No link, rather than a link that goes nowhere.
    expect(html).not.toMatch(/<a[^>]*class="sref"/)
  })

  /**
   * A `db` project's tickets were never asked about on GitHub (#384), so the
   * fallback must not claim GitHub was asked and did not answer.
   */
  it('does not blame GitHub for a title it was never going to be asked about', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={{ ref: '7', title: null, url: null, askedGitHub: false }}
        standing={HELD}
        project="demo"
        issue={7}
        taskId="ticket-demo-7"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    expect(html).toContain('#7')
    expect(html).not.toContain('GitHub')
  })

  /** An id that is not `ticket-<p>-<n>` has no ticket, and the line is simply absent. */
  it('draws no subject line where there is no ticket', () => {
    const html = renderToStaticMarkup(
      <Standing
        subject={null}
        standing={HELD}
        project={null}
        issue={null}
        taskId="not-a-work-item"
        discussions={[]}
        outgoing={null}
        queued={null}
      />,
    )

    expect(html).not.toContain('data-rank="subject"')
  })
})

it('draws a split plan as cards in waves, and nothing where triage proposed none', () => {
  const view = (split?: object): StandingView => ({
    ...HELD,
    triageStatus: {
      _tag: 'Done',
      result: {
        _tag: 'TriageAdvised',
        cause: { _tag: 'TicketTooBig', ...(split ? { split } : {}) },
        resolution: split ? 'Split' : 'Close',
        summary: 'triage advice',
        want: null,
      } as never,
    },
  })
  const plan = {
    children: [
      { key: 'first', title: 'Lay the groundwork', body: 'b', kind: 'feature' },
      { key: 'second', title: 'Build on it', body: 'b', kind: 'feature' },
    ],
    blockedBy: [{ ticket: 'second', blockedBy: 'first' }],
  }
  const drawn = render(view(plan), OUTGOING)
  expect(drawn).toContain('Lay the groundwork')
  expect(drawn).toContain('Build on it')
  expect(drawn).toContain('wave 2')
  const bare = render(view(), OUTGOING)
  expect(bare).not.toContain('Lay the groundwork')
  expect(bare).not.toContain('wave 2')
})

describe('Approve on a DiffTooLarge wait (#892)', () => {
  it('says it reviews the clipped diff, and never merging', () => {
    const html = render(
      {
        ...HELD,
        awaitingSha: SHA,
        failed: ['review'],
        reason: {
          _tag: 'ProposedEscalated',
          run: { runId: RUN_2 },
          proposal: { _tag: 'DiffTooLarge', from: 'review', size: 938_000, limit: 400_000 },
          because: { _tag: 'NotAsked' },
        },
      },
      null,
    )
    expect(html).toContain('>Review the first 400000 anyway</button>')
    expect(html).not.toContain('>Approve</button>')
    expect(html).not.toContain('merging…')
  })
})

const CRASHED: StandingView = {
  ...HELD,
  reason: { _tag: 'AgentCrashed', run: { runId: RUN_2 }, step: 'review', cause: 'crash', detail: 'killed' },
}

it('offers the rerun on a crash with a saved head, after the grant would sit and before starting over', () => {
  const html = render({ ...CRASHED, rerunWork: { head: SHA, ref: null } }, OUTGOING)
  expect(html).toContain('data-resolution="RedoStep"')
  expect(html).toContain(`Redo this step on ${SHA.slice(0, 7)}</button>`)
  expect(html).not.toContain('Cannot redo on saved work')
  expect(html.indexOf('data-resolution="RedoStep"')).toBeLessThan(html.indexOf('data-resolution="StartNewAttempt"'))
})

it('shows the refusal and no button where the rerun has no usable head', () => {
  const html = render({ ...CRASHED, rerunWork: { refusal: 'no head here' } }, OUTGOING)
  expect(html).toContain('Cannot redo on saved work')
  expect(html).toContain('no head here')
  expect(html).not.toContain('Redo this step on')
})
