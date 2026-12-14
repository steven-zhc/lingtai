import type { StepPlan } from '@lingtai/conductor/filter'
import {
  decideRoute,
  offerFor,
  reduceAttempt,
  STEPS,
  type Action,
  type Envelope,
  type AttemptState,
  type JudgeReply,
  type Proposal,
  type Step,
} from '@lingtai/domain'
/**
 * What a running card says about *now*.
 *
 * Driven off the timeline #79 recorded against `ticket-lingtai-59`'s own log, which
 * is the whole of the complaint: at 17:23 the card read `1 passed · attempt 2`
 * while the truth was "the agent finished three minutes ago; the build gate is
 * 2m34s into a 20m budget". Every fact in that sentence is in the events below,
 * and none of it reached the card.
 *
 * **Since `#502`, `StepStarted` carries `{step, round}` alone** — 0120's own
 * Consequences: the board loses which action of a step is running, and with
 * it the per-action budget this file used to read while a point was still in
 * flight. What a `StepEnded` carries once the point is done is unchanged.
 */
import { lateHistories } from '@lingtai/domain/test/histories'
import { makeStream } from '@lingtai/domain/test/support'
import type { SpendRow } from '@lingtai/projector'
import { describe, expect, it } from 'vitest'

import { segTitle } from '../src/app/rail.tsx'
import {
  AGENT,
  describeHeld,
  elapsed,
  progressOf,
  RAIL_STEPS,
  spentOf,
  type StepProgress,
  type StepState,
} from '../src/lib/progress.ts'
import { grantedOf } from '../src/lib/spend.ts'

let seq = 0n

function at(time: string, type: string, data: unknown): Envelope {
  seq += 1n
  return {
    seq,
    streamId: 'pass-59',
    version: Number(seq),
    type,
    schemaVer: 2,
    data,
    actor: 'conductor',
    causation: null,
    at: new Date(time),
  }
}

/** A `verdict`-yield action, the shape a gate's own check declares. */
function verdictAction(name: string, verdict: 'accepted' | 'refused', evidence: string): Action {
  return {
    plugin: 'run',
    name,
    onSha: 'b1b8694',
    evidence,
    yields: 'verdict',
    result: { _tag: 'Completed', assessment: { verdict, findings: [] } },
  }
}

const started = (step: Step, round = 0) => ({ runId: 'pass-59', step, round })
const ended = (step: Step, actions: Action[], round = 0) => ({ runId: 'pass-59', outcome: { step, round, actions } })

/**
 * This repository's own recipe, as `stepPlan` reduces it — every point present
 * and every duration already a number. That reduction has its own test in
 * `packages/conductor/unit/filter.test.ts`; this one is about what the reducer
 * does with the answer.
 */
const PLAN: StepPlan = new Map([
  ['admit', []],
  ['prepared', [{ name: 'install', budgetMs: 10 * 60_000 }]],
  ['proposed', [{ name: 'build', budgetMs: 20 * 60_000 }]],
  ['merge', []],
  ['end', [{ name: 'close the ticket', budgetMs: null }]],
])

/** The run as the log recorded it, up to any point in that timeline. */
function timeline(): Envelope[] {
  seq = 0n
  return [
    at('2026-09-04T17:12:20Z', 'StepStarted', started('prepared')),
    at('2026-09-04T17:12:26Z', 'StepEnded', ended('prepared', [verdictAction('install', 'accepted', 'ok')])),
    at('2026-09-04T17:12:30Z', 'RunStarted', {
      ticketId: 'ticket-lingtai-59',
      invocation: { command: 'claude', args: [], tier: 'guarded', limits: { turns: 150, wallMs: 3_600_000 } },
    }),
    at('2026-09-04T17:12:30Z', 'StepsResolved', {
      runId: 'pass-59',
      configHash: 'abc',
      steps: STEPS.map((step) => ({
        step: step,
        actions: (PLAN.get(step) ?? []).map((a) => a.name),
      })),
    }),
    at('2026-09-04T17:20:42Z', 'RunProposedCompletion', { headSha: 'b1b8694' }),
    at('2026-09-04T17:20:42Z', 'RunFinished', {
      exitCode: 0,
      turns: 34,
      durationMs: 492_000,
      costUsd: 2.19,
    }),
    at('2026-09-04T17:20:43Z', 'StepStarted', started('proposed')),
  ]
}

const stateOf = (steps: readonly { step: string; state: StepState }[], step: string) =>
  steps.find((p) => p.step === step)?.state

describe('where a run has got to', () => {
  // #941: `claim` runs before the walk and has no step events, but an attempt
  // exists only after a claim passed.
  it('draws claim as passed with its default action, running or landed', () => {
    const running = progressOf(reduceAttempt(timeline()), PLAN)?.steps ?? []
    expect(stateOf(running, 'claim')).toBe('passed')
    expect(running.find((p) => p.step === 'claim')?.actions).toEqual([{ name: 'take the ticket', state: 'passed' }])

    const landed = progressOf(reduceAttempt(timeline()), PLAN, 'landed')?.steps ?? []
    expect(stateOf(landed, 'claim')).toBe('passed')
  })

  it('has one cell for a default action that did run, not a pending one beside it', () => {
    const events = [
      ...timeline(),
      at('2026-09-04T17:12:21Z', 'StepEnded', ended('admit', [verdictAction('cut the branch', 'accepted', 'ok')])),
    ]
    const admit = progressOf(reduceAttempt(events), PLAN)?.steps.find((p) => p.step === 'admit')
    expect(admit?.state).toBe('passed')
    expect(admit?.actions).toEqual([{ name: 'cut the branch', state: 'passed' }])
  })

  it('names the point it is at, with no per-action budget to show', () => {
    const progress = progressOf(reduceAttempt(timeline()), PLAN)

    // **Since `#502`**: `StepStarted` carries no action, so `now.label` is
    // the bare step — `stepOf` already reads a label's head rather than
    // assuming `point:action` — and there is no per-action budget to read
    // while the point is still in flight.
    expect(progress?.now?.label).toBe('proposed')
    expect(progress?.now?.since).toBe('2026-09-04T17:20:43.000Z')
    expect(progress?.now?.budgetMs).toBeNull()
  })

  it("measures elapsed from the run's first event, not from the agent's", () => {
    // The prepare gates run before `RunStarted`; a run that has spent six
    // minutes installing has spent six minutes.
    expect(progressOf(reduceAttempt(timeline()), PLAN)?.since).toBe('2026-09-04T17:12:20.000Z')
  })

  it('is at the agent, against the wall clock as applied, while the agent runs', () => {
    const upToAgent = timeline().slice(0, 4)
    const progress = progressOf(reduceAttempt(upToAgent), PLAN)

    expect(progress?.now?.label).toBe(AGENT)
    expect(progress?.now?.since).toBe('2026-09-04T17:12:30.000Z')
    // `RunStarted.invocation.limits`, which is the number the run will actually
    // be killed at — not a second reading of the recipe.
    expect(progress?.now?.budgetMs).toBe(3_600_000)
  })

  /**
   * The gap #79 measured: `RunFinished` at 17:20:42, `StepStarted` at 17:20:43.
   * Nothing is executing in between, and saying so beats saying the agent is.
   */
  it('says so when the agent has finished and no point has started', () => {
    const between = timeline().slice(0, 6)
    expect(progressOf(reduceAttempt(between), PLAN)?.now).toBeNull()
  })

  /**
   * ADR 0016 §4: a point nobody configured is `skipped` and the skip is shown,
   * so that a point which *was* configured and did not run — Lingtai's bug — is
   * the only other way a point can be silent.
   */
  it('shows all ten steps, and which are done', () => {
    const steps = progressOf(reduceAttempt(timeline()), PLAN)?.steps ?? []

    expect(steps.map((p) => p.step)).toEqual([...STEPS])
    // `admit` and `merge` are empty in the recipe but default-filled (#941), so
    // they are planned, not skipped; `design` has no default and is skipped.
    expect(stateOf(steps, 'admit')).toBe('pending')
    expect(stateOf(steps, 'design')).toBe('skipped')
    expect(stateOf(steps, 'prepared')).toBe('passed')
    expect(stateOf(steps, 'proposed')).toBe('running')
    expect(stateOf(steps, 'merge')).toBe('pending')
    // Configured, not reached. Not the same fact as nothing being there.
    expect(stateOf(steps, 'end')).toBe('pending')
  })

  /**
   * `StepsResolved` is appended after `RunStarted`, which is after the prepare
   * gates — so for the first seconds of a run the log has no plan, and the
   * recipe is the only thing that can say a point exists.
   */
  it('names a configured point before StepsResolved has landed', () => {
    const first = timeline().slice(0, 2)
    const steps = progressOf(reduceAttempt(first), PLAN)?.steps ?? []

    expect(stateOf(steps, 'proposed')).toBe('pending')
    expect(steps.find((p) => p.step === 'proposed')?.planned).toEqual(['build'])
    // Empty in the recipe, but `merge` has a default action (#941).
    expect(stateOf(steps, 'merge')).toBe('pending')
    expect(stateOf(steps, 'design')).toBe('skipped')
  })

  it('reads a failure at a point as failed, whatever else that point did', () => {
    const failed = [
      ...timeline(),
      at('2026-09-04T17:34:00Z', 'StepEnded', ended('proposed', [verdictAction('build', 'refused', '2 tests failed')])),
    ]
    const progress = progressOf(reduceAttempt(failed), PLAN)

    expect(stateOf(progress?.steps ?? [], 'proposed')).toBe('failed')
    // The verdict ended the phase; nothing is executing.
    expect(progress?.now).toBeNull()
  })

  it("reads a step in flight as running over an earlier round's failure, and as failed once it is not", () => {
    const failed = [
      ...timeline(),
      at('2026-09-04T17:34:00Z', 'StepEnded', ended('proposed', [verdictAction('build', 'refused', '2 tests failed')])),
    ]
    const again = [...failed, at('2026-09-04T17:40:00Z', 'StepStarted', started('proposed', 1))]

    const inFlight = progressOf(reduceAttempt(again), PLAN)?.steps ?? []
    expect(stateOf(inFlight, 'proposed')).toBe('running')
    // The title lists the planned action, never the unnamed in-flight entry.
    expect(inFlight.find((p) => p.step === 'proposed')?.actions.map((a) => a.name)).toContain('build')
    expect(stateOf(progressOf(reduceAttempt(failed), PLAN)?.steps ?? [], 'proposed')).toBe('failed')
  })

  /**
   * **A question and a crash are two states on this rail** (`#296`, 0058 §3c).
   *
   * They were one — both `did-not-finish`, told apart by a `because` this reduce
   * never sees — so a step waiting for an answer drew the hatch that means
   * *Lingtai's bug*. What a person does about the two is opposite: one is *look at
   * this, it broke* and the other is *answer this*.
   */
  it('reads a step that asked as asked, and a crash beside it as did-not-finish', () => {
    const askedAction: Action = {
      plugin: 'agent',
      name: 'build',
      onSha: 'b1b8694',
      evidence: '',
      yields: 'commit',
      result: { _tag: 'Completed', head: null, question: 'the ticket names two `base` values — which did you mean?' },
    }
    const asked = [...timeline(), at('2026-09-04T17:34:00Z', 'StepEnded', ended('proposed', [askedAction]))]
    expect(stateOf(progressOf(reduceAttempt(asked), PLAN)?.steps ?? [], 'proposed')).toBe('asked')

    const crashedAction: Action = {
      plugin: 'agent',
      name: 'build',
      onSha: 'b1b8694',
      evidence: 'the turn budget was spent',
      yields: 'verdict',
      result: { _tag: 'Interrupted', cause: 'out-of-turns' },
    }
    const crashed = [...timeline(), at('2026-09-04T17:34:00Z', 'StepEnded', ended('proposed', [crashedAction]))]
    expect(stateOf(progressOf(reduceAttempt(crashed), PLAN)?.steps ?? [], 'proposed')).toBe('did-not-finish')
  })

  /**
   * A person is not a timeout, and pretending otherwise answers both wrongly.
   *
   * `now.label` keeps `step:action` for a signoff — unlike a bare `StepStarted`,
   * a `SignoffRequested` fact carries its own action name off `StepEnded`'s
   * per-action breakdown, so there is a real action to name here.
   */
  it('puts no denominator on a point that is waiting for a person', () => {
    const signoffAction: Action = {
      plugin: 'human',
      name: 'read it',
      onSha: 'b1b8694',
      evidence: '',
      yields: 'signoff',
      result: { _tag: 'Completed', requested: { question: 'land this?' } },
    }
    const held = [...timeline().slice(0, 6), at('2026-09-04T17:21:00Z', 'StepEnded', ended('merge', [signoffAction]))]
    const progress = progressOf(reduceAttempt(held), PLAN)

    expect(progress?.now?.label).toBe('merge:read it')
    expect(progress?.now?.budgetMs).toBeNull()
  })

  it('has nothing to say about a run with no events', () => {
    expect(progressOf(reduceAttempt([]), PLAN)).toBeNull()
  })

  /**
   * A recipe that would not resolve costs the denominators and not the card —
   * the same rule the Queued column follows when GitHub will not answer (#76).
   */
  it('still says where a run is when no recipe could be read', () => {
    const progress = progressOf(reduceAttempt(timeline()))

    expect(progress?.now?.label).toBe('proposed')
    expect(progress?.now?.budgetMs).toBeNull()
    // The plan the log recorded is still the plan.
    expect(stateOf(progress?.steps ?? [], 'prepared')).toBe('passed')
  })
})

/**
 * What a held item's budget line reads off (`#415`): the highest round a
 * bought fix spent. `FixRequested`/`FixApplied`/`FixDeclined` are gone
 * (`#502`) — a round is bought by `PassRouted{decision: Selected{candidate:
 * 'fix-lines'}}`, read through `boardFactOf`'s own `RoundOpened` fact.
 *
 * **The ceiling (`of`) is gone from this reduce too** (0110-adjacent, `#502`):
 * `RouteOffer` never stored `policy.rounds`, only what it decided from it, so
 * there is nothing on the event for `roundsOf` to read — it stays `null`,
 * same as a caller with no recipe to fall back on.
 */
describe('rounds spent against the ceiling', () => {
  const roundOpened = (step: 'proposed' | 'merge', output: string) => {
    const proposal: Proposal = { _tag: 'CheckRefused', from: step, output }
    const offer = offerFor(
      proposal,
      { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 },
      { rounds: 0, newAttempts: 0 },
    )
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'fix-lines', why: 'the lines, not the approach' }
    return { runId: 'pass-59', offer, reply, decision: decideRoute(offer, reply) }
  }

  it('reads the round a PassRouted FixRound named, with no ceiling on the event', () => {
    const withRound = [
      ...timeline(),
      at('2026-09-04T17:34:00Z', 'StepEnded', ended('proposed', [verdictAction('build', 'refused', '2 tests failed')])),
      at('2026-09-04T17:34:01Z', 'PassRouted', roundOpened('proposed', '2 tests failed')),
    ]

    expect(spentOf(reduceAttempt(withRound).roundsOpened, [])).toBe(1)
  })

  it('stays at the round already spent when a later escalation buys no further round', () => {
    const escalated: Proposal = { _tag: 'FixerDisagrees', said: 'two agents disagreed' }
    const offer = offerFor(
      escalated,
      { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 },
      { rounds: 1, newAttempts: 0 },
    )
    const declined = [
      ...timeline(),
      at('2026-09-04T17:34:00Z', 'StepEnded', ended('proposed', [verdictAction('build', 'refused', '2 tests failed')])),
      at('2026-09-04T17:34:01Z', 'PassRouted', roundOpened('proposed', '2 tests failed')),
      at('2026-09-04T17:48:02Z', 'PassRouted', {
        runId: 'pass-59',
        offer,
        reply: { _tag: 'NotAsked' },
        decision: decideRoute(offer, { _tag: 'NotAsked' }),
      }),
    ]

    expect(spentOf(reduceAttempt(declined).roundsOpened, [])).toBe(1)
  })

  it('is zero and names no ceiling on a run that never bought a round', () => {
    expect(spentOf(reduceAttempt(timeline()).roundsOpened, [])).toBe(0)
  })
})

describe('describeHeld', () => {
  it('says the rounds spent against their ceiling, and the restarts left against theirs', () => {
    expect(describeHeld({ granted: [], spent: 2, roundsOf: 3, newAttempts: 1, newAttemptsOf: 2 })).toBe(
      '2 of 3 rounds · 1 restart left',
    )
  })

  /** A ceiling nothing bought and a ceiling nothing configured are one fact, and `0 of 0` reads as a typo of it. */
  it('reads a zero ceiling as none, never as 0 of 0', () => {
    expect(describeHeld({ granted: [], spent: 0, roundsOf: 0, newAttempts: 0, newAttemptsOf: 0 })).toBe('no rounds')
  })

  it('leaves out a restarts ceiling of 0 with none taken, and keeps the others', () => {
    expect(describeHeld({ granted: [], spent: 0, roundsOf: 2, newAttempts: 0, newAttemptsOf: 0 })).toBe('0 of 2 rounds')
    expect(describeHeld({ granted: [], spent: 0, roundsOf: 2, newAttempts: 0, newAttemptsOf: 2 })).toBe(
      '0 of 2 rounds · 2 restarts left',
    )
    expect(describeHeld({ granted: [], spent: 0, roundsOf: 2, newAttempts: 3, newAttemptsOf: 0 })).toBe(
      '0 of 2 rounds · no restarts left',
    )
  })

  it('never reads restarts left below zero', () => {
    expect(describeHeld({ granted: [], spent: 0, roundsOf: 0, newAttempts: 3, newAttemptsOf: 2 })).toBe(
      'no rounds · 0 restarts left',
    )
  })

  /**
   * A ceiling that could not be read (a recipe that will not resolve) is a
   * different fact from a ceiling that was read as zero, and the two must not
   * print the same sentence (`#415`): the first says nothing about what was
   * bought, the second says there was never anything to buy.
   */
  it('reads a null ceiling as unknown, never as zero', () => {
    expect(describeHeld({ granted: [], spent: 1, roundsOf: null, newAttempts: 1, newAttemptsOf: null })).toBe(
      '1 rounds · 1 restart',
    )
  })
})

/**
 * A round a person granted (#573) is named by its own `RunSpent`'s `for.grant`,
 * and is neither one of the automatic rounds nor matched to a `WaitResolved`.
 */
describe('human-granted rounds', () => {
  const opened = (spentRounds: number) => {
    const proposal: Proposal = { _tag: 'CheckRefused', from: 'proposed', output: 'red' }
    const offer = offerFor(
      proposal,
      { refusalFixes: 5, newAttempts: 1, conflictResolutions: 5 },
      { rounds: spentRounds, newAttempts: 0 },
    )
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'fix-lines', why: 'the lines' }
    return { runId: 'pass-59', offer, reply, decision: decideRoute(offer, reply) }
  }
  // What the `spend` projection holds for a `RunSpent` (#826): the grant is
  // `spent_for.grant`, read into the row.
  const spent = (round: number, costUsd: number | null, grant: string | null = null): SpendRow => ({
    seq: '1',
    at: new Date('2026-09-04T17:50:00Z'),
    streamId: 'pass-59',
    ticket: 'ticket-1',
    project: 'lingtai',
    pass: 'pass-59',
    purpose: 'Action',
    step: 'implement',
    action: 'agent',
    round,
    runtime: 'claude-code',
    turns: 1,
    durationMs: 1,
    costUsd,
    usage: [],
    estimatedUsd: null,
    estimateFetched: null,
    kind: null,
    grant,
  })
  const automatic = () => [
    ...timeline(),
    at('2026-09-04T17:34:01Z', 'PassRouted', opened(0)),
    at('2026-09-04T17:40:01Z', 'PassRouted', opened(1)),
  ]
  const automaticRows = () => [spent(1, 0.5), spent(2, 0.5)]

  it('takes a granted round out of the automatic count and bills it on its own', () => {
    // Both histories: the granted lap opened a round (3) or wrote none.
    for (const withOpened of [true, false]) {
      const events = [...automatic(), ...(withOpened ? [at('2026-09-04T17:55:00Z', 'PassRouted', opened(2))] : [])]
      const granted = grantedOf([...automaticRows(), spent(3, 1.416, 'wait-1')])
      const roundsSpent = spentOf(reduceAttempt(events).roundsOpened, granted)
      expect(roundsSpent).toBe(2)
      expect(granted).toEqual([{ round: 3, waitId: 'wait-1', costUsd: 1.416 }])
      expect(describeHeld({ spent: roundsSpent, granted, roundsOf: 2, newAttempts: 0, newAttemptsOf: 1 })).toBe(
        '2 of 2 rounds · round 3 granted, $1.42 · 1 restart left',
      )
    }
  })

  it('reads a granted round whose cost was not said as unknown, never $0.00', () => {
    const granted = grantedOf([...automaticRows(), spent(3, null, 'wait-1')])
    const roundsSpent = spentOf(reduceAttempt(automatic()).roundsOpened, granted)
    expect(describeHeld({ spent: roundsSpent, granted, roundsOf: 2, newAttempts: 1, newAttemptsOf: 1 })).toBe(
      '2 of 2 rounds · round 3 granted, unpriced · 0 restarts left',
    )
  })

  it("sums a grant's runs, and one null makes the total null", () => {
    expect(grantedOf([spent(3, 1, 'wait-1'), spent(3, 0.5, 'wait-1')])).toEqual([
      { round: 3, waitId: 'wait-1', costUsd: 1.5 },
    ])
    expect(grantedOf([spent(3, 1, 'wait-1'), spent(3, null, 'wait-1')])).toEqual([
      { round: 3, waitId: 'wait-1', costUsd: null },
    ])
  })

  it('has none where no RunSpent names a grant', () => {
    expect(grantedOf(automaticRows())).toEqual([])
  })
})

/**
 * The unit a live phase is read in. `inWords` answers *when* a countdown ends
 * and says "under a minute" for the first sixty seconds of a twenty-minute
 * gate, which is the one stretch where the seconds are all that is moving.
 */
describe('the stopwatch', () => {
  it('counts seconds, then minutes and seconds, then hours and minutes', () => {
    expect(elapsed(41_000)).toBe('41s')
    expect(elapsed(154_000)).toBe('2m34s')
    expect(elapsed(3_600_000 + 7 * 60_000)).toBe('1h07m')
  })

  it('never counts backwards past zero', () => {
    expect(elapsed(-5_000)).toBe('0s')
  })
})

/** `now`, drawn from `AttemptState`'s instants (#827). */
describe('progressOf: now', () => {
  const T = (n: number) => new Date(Date.UTC(2026, 8, 4, 12, 0, n))
  const runStarted = (e: ReturnType<typeof makeStream>, at: Date) =>
    e(
      'RunStarted',
      {
        ticketId: 't',
        runtime: 'claude-code',
        model: 'm',
        promptVersion: 'p',
        baseSha: 'b',
        configHash: 'c',
        worktree: '/w',
        invocation: { command: 'claude', args: [], tier: 'guarded', limits: { turns: 10, wallMs: 600_000 } },
      },
      { at },
    )
  const stepStarted = (e: ReturnType<typeof makeStream>, step: Step, round: number, at: Date) =>
    e('StepStarted', { runId: 'r', step, round }, { at })
  const finished = (e: ReturnType<typeof makeStream>, at: Date) =>
    e('RunFinished', { exitCode: 0, turns: 1, durationMs: 1 }, { at })
  const nowOf = (events: readonly Envelope[]) => progressOf(reduceAttempt(events))?.now

  it('D10: the lane wait ends with merge', () => {
    const events = lateHistories.attempt.laneWaited
    const before = events.slice(0, events.length - 1)
    expect(nowOf(before)?.label).toBe('waiting for the merge lane')
    expect(nowOf(events)).toBeNull()
  })

  it('is null between RunFinished and implement ending', () => {
    const e = makeStream('r')
    const events = [stepStarted(e, 'implement', 0, T(0)), runStarted(e, T(1)), finished(e, T(5))]
    expect(nowOf(events)).toBeNull()
  })

  it('reads the agent while it runs, against wallMs', () => {
    const e = makeStream('r')
    const now = nowOf([stepStarted(e, 'implement', 0, T(0)), runStarted(e, T(1))])
    expect(now).toEqual({ label: AGENT, since: T(1).toISOString(), budgetMs: 600_000 })
  })

  it('a fixing round reads fixing round 1 against wallMs', () => {
    const e = makeStream('r')
    const events = [runStarted(e, T(0)), finished(e, T(2)), stepStarted(e, 'implement', 1, T(3))]
    expect(nowOf(events)).toEqual({ label: 'fixing round 1', since: T(3).toISOString(), budgetMs: 600_000 })
  })

  it('an asked signoff reads its key from askedAt', () => {
    const asked = progressOf(reduceAttempt(signoffAsked(T(7))))
    expect(asked?.now).toEqual({ label: 'merge:read it', since: T(7).toISOString(), budgetMs: null })
  })

  it('a tie: StepStarted merge and MergeLaneWaited at one instant reads the lane', () => {
    const e = makeStream('r')
    const events = [
      stepStarted(e, 'merge', 0, T(4)),
      e('MergeLaneWaited', { behind: { runId: 'o', issue: '1' } }, { at: T(4) }),
    ]
    expect(nowOf(events)?.label).toBe('waiting for the merge lane')
  })

  it('a tie: StepStarted implement and RunStarted at one instant reads agent', () => {
    const e = makeStream('r')
    expect(nowOf([stepStarted(e, 'implement', 0, T(4)), runStarted(e, T(4))])?.label).toBe(AGENT)
  })

  it('a second RunStarted after a RunFinished reads agent again', () => {
    const e = makeStream('r')
    const events = [runStarted(e, T(0)), finished(e, T(2)), runStarted(e, T(4))]
    expect(nowOf(events)?.label).toBe(AGENT)
  })
})

function signoffAsked(at: Date): readonly Envelope[] {
  const e = makeStream('r')
  const action = {
    plugin: 'human',
    name: 'read it',
    onSha: 'sha-1',
    evidence: '',
    yields: 'signoff',
    result: { _tag: 'Completed', requested: { question: 'ship it?' } },
  } as unknown as Action
  return [
    e('StepStarted', { runId: 'r', step: 'merge', round: 0 }, { at: new Date(at.getTime() - 1000) }),
    e('StepEnded', { runId: 'r', outcome: { step: 'merge', round: 0, actions: [action] } }, { at }),
  ]
}

// --- #1546: a judge is a router entry, not an action -----------------------

describe('a judge at proposed that was never asked', () => {
  const JUDGE = 'send findings back to the writer'
  const judgeRecipe = {
    steps: { proposed: [{ name: JUDGE, judge: 'claude-code', when: 'findings' }] },
  }
  const humanRecipe = {
    steps: {
      proposed: [
        { name: 'approve', human: 'sign off' },
        { name: JUDGE, judge: 'claude-code', when: 'findings' },
      ],
    },
  }

  /** A landed attempt whose plan names `proposed: names`, with the recorded recipe as given. */
  function landed(names: string[], recipe: Record<string, unknown> | undefined, recorded: Action[] = []) {
    seq = 0n
    const events = [
      at('2026-09-04T17:12:30Z', 'RunStarted', {
        ticketId: 'ticket-lingtai-59',
        invocation: { command: 'claude', args: [], tier: 'guarded', limits: { turns: 150, wallMs: 3_600_000 } },
      }),
      at('2026-09-04T17:12:30Z', 'StepsResolved', {
        runId: 'pass-59',
        configHash: 'abc',
        steps: STEPS.map((step) => ({ step, actions: step === 'proposed' ? names : [] })),
        ...(recipe === undefined ? {} : { recipe }),
      }),
      ...(recorded.length === 0
        ? []
        : [
            at('2026-09-04T17:21:00Z', 'StepStarted', started('proposed')),
            at('2026-09-04T17:22:00Z', 'StepEnded', ended('proposed', recorded)),
          ]),
    ]
    return reduceAttempt(events)
  }
  const consulted = (
    state: ReturnType<typeof landed>,
    tag: string,
    reply = 'Selected',
    judged = true,
    why = 'the judge said so',
  ) =>
    ({
      ...state,
      route: {
        runId: 'pass-59',
        offer: { proposal: { _tag: tag } },
        reply: { _tag: reply, why, ...(reply === 'Selected' && judged ? { judged: true } : {}) },
        decision: {},
      },
    }) as unknown as ReturnType<typeof landed>
  const proposed = (state: ReturnType<typeof landed>) =>
    progressOf(state, new Map(), 'landed')?.steps.find((p) => p.step === 'proposed')

  it('draws the step and the judge skipped when its reason never came up', () => {
    const p = proposed(landed([JUDGE], judgeRecipe))
    expect(p?.state).toBe('skipped')
    expect(p?.actions).toEqual([{ name: JUDGE, state: 'skipped', judge: { when: 'findings' } }])
  })

  it('draws the judge and the step passed when the last route answered its reason', () => {
    const p = proposed(consulted(landed([JUDGE], judgeRecipe), 'ReviewFindings'))
    expect(p?.state).toBe('passed')
    expect(p?.actions[0]?.state).toBe('passed')
  })

  it('does not count a built-in own route, or a route nobody was asked about, as the judge', () => {
    expect(proposed(consulted(landed([JUDGE], judgeRecipe), 'BuildRed'))?.state).toBe('skipped')
    expect(proposed(consulted(landed([JUDGE], judgeRecipe), 'ReviewFindings', 'NotAsked'))?.state).toBe('skipped')
  })

  it('does not count a route a rule selected without consulting the judge', () => {
    // fix-lines after a refused check, a conflict round, a landing retry: `Selected`, never `judged`
    const rule =
      'the evidence did not satisfy every Done-when item: each unmet item is a finding, and the agent is sent to do it'
    expect(proposed(consulted(landed([JUDGE], judgeRecipe), 'ReviewFindings', 'Selected', false, rule))?.state).toBe(
      'skipped',
    )
  })

  it('still counts a reply recorded before judged existed: no marker is not evidence nobody was asked', () => {
    // a runtime judge's FixableLines answer, as it was written then: a recorded cause, no `judged`
    const state = consulted(landed([JUDGE], judgeRecipe), 'ReviewFindings', 'Selected', false)
    const reply = { ...state.route!.reply, cause: { _tag: 'FixableLines' } }
    const old = { ...state, route: { ...state.route!, reply } } as unknown as typeof state
    expect(proposed(old)?.state).toBe('passed')
    // and one with no cause and no rule's words, a built-in judge the recipe declared
    expect(proposed(consulted(landed([JUDGE], judgeRecipe), 'ReviewFindings', 'Selected', false))?.state).toBe('passed')
  })

  it('still draws a human that recorded nothing as never-ran', () => {
    const p = proposed(landed(['approve', JUDGE], humanRecipe))
    expect(p?.state).toBe('never-ran')
  })

  it('reads passed for a passed human beside an unconsulted judge', () => {
    const p = proposed(landed(['approve', JUDGE], humanRecipe, [verdictAction('approve', 'accepted', 'ok')]))
    expect(p?.state).toBe('passed')
    expect(p?.actions.map((a) => [a.name, a.state])).toEqual([
      ['approve', 'passed'],
      [JUDGE, 'skipped'],
    ])
  })

  it('keeps today answer, never-ran, when the StepsResolved carries no recipe', () => {
    expect(proposed(landed([JUDGE], undefined))?.state).toBe('never-ran')
  })
})

describe('a person-held step carries its question (#1572)', () => {
  it('names the question on the asked action, and never names a judge that did not run', () => {
    seq = 0n
    const hold: Action = {
      plugin: 'conductor',
      name: 'conductor:judge',
      onSha: 'b1b8694',
      evidence: 'approve the merge?',
      yields: 'signoff',
      result: { _tag: 'Completed', requested: { question: 'approve the merge?' } },
    } as unknown as Action
    const events = [
      at('2026-09-04T17:12:30Z', 'RunStarted', {
        ticketId: 'ticket-lingtai-59',
        invocation: { command: 'claude', args: [], tier: 'guarded', limits: { turns: 150, wallMs: 3_600_000 } },
      }),
      at('2026-09-04T17:12:30Z', 'StepsResolved', {
        runId: 'pass-59',
        configHash: 'abc',
        steps: STEPS.map((step) => ({
          step,
          actions: step === 'proposed' ? ['send findings back to the writer'] : [],
        })),
      }),
      at('2026-09-04T17:21:00Z', 'StepStarted', started('proposed')),
      at('2026-09-04T17:22:00Z', 'StepEnded', ended('proposed', [hold])),
    ]
    const step = progressOf(reduceAttempt(events), PLAN)?.steps.find((s) => s.step === 'proposed')
    const asked = step?.actions.find((a) => a.name === 'conductor:judge')
    expect(asked?.state).toBe('asked')
    expect(asked?.question).toBe('approve the merge?')
    expect(segTitle(step as StepProgress)).toBe('proposed: held for you — approve the merge?')
    expect(segTitle(step as StepProgress)).not.toContain('send findings')
  })
})

/**
 * The rail draws nine segments and the attempt's latest route under the step it left (#1810, 0103 §1). Built on
 * fixed `AttemptState`s: nothing here lays anything out.
 */
describe('the routing line under the step the attempt left', () => {
  const POLICY = { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 }
  const FRESH = { rounds: 0, newAttempts: 0 }

  /** A route whose judge picked the first candidate whose move satisfies `pick`; no pick is an unasked judge. */
  function routed(proposal: Proposal, pick: string | null, policy = POLICY, spent = FRESH) {
    const offer = offerFor(proposal, policy, spent)
    const chosen = pick === null ? undefined : offer.available.find((c) => c.next._tag === pick)
    const reply: JudgeReply =
      chosen === undefined ? { _tag: 'NotAsked' } : { _tag: 'Selected', candidate: chosen.id, why: 'because' }
    return { runId: 'pass-59', offer, reply, decision: decideRoute(offer, reply) }
  }

  const base = () => reduceAttempt(timeline())
  const withRoute = (route: ReturnType<typeof routed>, over: Partial<AttemptState> = {}): AttemptState =>
    ({ ...base(), route, ...over }) as AttemptState
  const lines = (state: AttemptState, ending: 'landed' | null = null, options = {}) =>
    progressOf(state, PLAN, ending, options)

  it('has no router among the names it draws, and no line on a ticket that went straight through', () => {
    expect(RAIL_STEPS).not.toContain('proposed')
    expect(RAIL_STEPS).toHaveLength(STEPS.length - 1)
    const progress = progressOf(base(), PLAN, 'landed')
    expect(progress?.routed).toBeNull()
    // The router stays in the data the step list reads.
    expect(progress?.steps.map((p) => p.step)).toContain('proposed')
  })

  it('says a red build was sent back to implement, under build', () => {
    const state = withRoute(routed({ _tag: 'BuildRed', output: '2 failed' }, 'FixRefusal'))
    expect(lines(state)?.routed).toMatchObject({ under: 'build', form: 'back', to: 'implement' })
  })

  it('says an agent that asked is waiting on a person, under implement, while nothing has started since', () => {
    const state = withRoute(
      routed({ _tag: 'InputNeeded', from: 'implement', questions: [], said: 'which one?' }, null),
      {
        step: null,
        steps: { ...base().steps, 'implement:agent': { verdict: 'asked', evidence: 'which one?' } },
      } as unknown as Partial<AttemptState>,
    )
    expect(lines(state)?.routed).toMatchObject({ under: 'implement', form: 'person' })
    expect(lines(state)?.marked).toBe('implement')
  })

  it('does not bring the wait back once the answered step has ended again, nor after landing', () => {
    const asked = routed({ _tag: 'InputNeeded', from: 'implement', questions: [], said: 'which one?' }, null)
    // The answer ran `implement` again: its verdict is no longer `asked`, and nothing is running now.
    const answered = withRoute(asked, {
      step: null,
      steps: { ...base().steps, 'implement:agent': { verdict: 'passed', evidence: null } },
    } as unknown as Partial<AttemptState>)
    expect(lines(answered)?.routed).toBeNull()
    expect(lines(answered, 'landed')?.routed).toBeNull()
  })

  it('says nothing of the wait once the answer has started the next step, nor on a superseded attempt', () => {
    const asked = routed({ _tag: 'InputNeeded', from: 'implement', questions: [], said: 'which one?' }, null)
    // `base()`'s own `proposed` step is in flight: something has started since the route.
    expect(lines(withRoute(asked))?.routed).toBeNull()
    expect(lines(withRoute(asked, { step: null }), null, { superseded: true })?.routed).toBeNull()
  })

  it('says a sign-off declared at proposed is waiting under review, and marks review', () => {
    const state = {
      ...base(),
      step: null,
      route: null,
      lifecycle: { status: 'awaiting-approval', step: 'proposed:human', onSha: 'a', question: 'land it?' },
      steps: {
        'review:agent': { verdict: 'passed', evidence: null },
        'proposed:human': { verdict: 'asked', evidence: 'land it?' },
      },
    } as unknown as AttemptState
    const plan: StepPlan = new Map([...PLAN, ['proposed', [{ name: 'human' }]]] as never)
    const progress = progressOf(state, plan)
    expect(progress?.routed).toMatchObject({ under: 'review', form: 'person' })
    expect(progress?.marked).toBe('review')
  })

  it('puts the sign-off under review when review had nothing configured and was skipped', () => {
    const state = {
      ...base(),
      step: null,
      route: null,
      lifecycle: { status: 'awaiting-approval', step: 'proposed:human', onSha: 'a', question: 'land it?' },
      steps: { 'proposed:human': { verdict: 'asked', evidence: 'land it?' } },
    } as unknown as AttemptState
    const plan: StepPlan = new Map([
      ['review', []],
      ['proposed', [{ name: 'human' }]],
    ] as never)
    const progress = progressOf(state, plan)
    expect(progress?.steps.find((p) => p.step === 'review')?.state).toBe('skipped')
    expect(progress?.routed).toMatchObject({ under: 'review', form: 'person' })
    expect(progress?.marked).toBe('review')
  })

  it('says a person is waited on when the source step failed or did not finish, with no asked verdict', () => {
    for (const verdict of ['failed', 'did-not-finish']) {
      const state = withRoute(
        routed({ _tag: 'InputNeeded', from: 'implement', questions: [], said: 'which one?' }, null),
        {
          step: null,
          // The interrupted work was published afterwards: the head moved past the verdict's commit.
          headSha: 'b'.repeat(40),
          steps: { ...base().steps, 'implement:agent': { verdict, evidence: null, onSha: 'a'.repeat(40) } },
        } as unknown as Partial<AttemptState>,
      )
      expect(lines(state)?.routed).toMatchObject({ under: 'implement', form: 'person' })
      expect(lines(state)?.marked).toBe('implement')
    }
  })

  it('does not bring back a synthetic sign-off once the step has passed on a newer commit, landed or not', () => {
    const A = 'a'.repeat(40)
    const B = 'b'.repeat(40)
    // A red build out of rounds waits on a person; the person grants another round and the rerun passes on B.
    const exhausted = routed({ _tag: 'BuildRed', output: '2 failed' }, null, POLICY, { rounds: 3, newAttempts: 1 })
    const waiting = withRoute(exhausted, {
      step: null,
      headSha: B,
      steps: {
        ...base().steps,
        'build:conductor:judge': { verdict: 'asked', evidence: 'out of rounds', onSha: A },
        'build:build': { verdict: 'passed', evidence: null, onSha: B },
      },
    } as unknown as Partial<AttemptState>)
    // Before the rerun passed, the same wait is current.
    const before = withRoute(exhausted, {
      step: null,
      headSha: A,
      steps: { ...base().steps, 'build:conductor:judge': { verdict: 'asked', evidence: 'x', onSha: A } },
    } as unknown as Partial<AttemptState>)
    expect(lines(before)?.routed).toMatchObject({ under: 'build', form: 'person' })
    expect(lines(waiting)?.routed).toBeNull()
    expect(lines(waiting, 'landed')?.routed).toBeNull()
    expect(lines(waiting)?.marked).not.toBe('build')
  })

  it('shows a new sign-off at proposed after a return from merge, though merge still has an old verdict', () => {
    const state = {
      ...base(),
      step: null,
      route: null,
      lifecycle: { status: 'awaiting-approval', step: 'proposed:human', onSha: 'new', question: 'land it?' },
      steps: {
        'review:agent': { verdict: 'passed', evidence: null, onSha: 'new' },
        'merge:merge': { verdict: 'failed', evidence: 'conflict', onSha: 'old' },
        'proposed:human': { verdict: 'asked', evidence: 'land it?', onSha: 'new' },
      },
    } as unknown as AttemptState
    const plan: StepPlan = new Map([...PLAN, ['proposed', [{ name: 'human' }]]] as never)
    const progress = progressOf(state, plan)
    expect(progress?.routed).toMatchObject({ under: 'review', form: 'person' })
    expect(progress?.marked).toBe('review')
  })

  it('moves a held sign-off to merge once it is approved and the attempt holds at merge', () => {
    const state = {
      ...base(),
      step: null,
      route: null,
      askedAt: new Date('2026-09-04T17:30:00Z'),
      lifecycle: { status: 'awaiting-approval', step: 'merge:merge', onSha: 'a', question: 'land it?' },
      steps: {
        'proposed:human': { verdict: 'asked', evidence: 'land it?' },
        'merge:merge': { verdict: 'asked', evidence: 'land it?' },
      },
    } as unknown as AttemptState
    const plan: StepPlan = new Map([...PLAN, ['proposed', [{ name: 'human' }]]] as never)
    const progress = progressOf(state, plan)
    expect(progress?.routed).toBeNull()
    expect(progress?.marked).toBe('merge')
  })

  it('keeps a hold at merge on merge', () => {
    const state = {
      ...base(),
      step: null,
      askedAt: new Date('2026-09-04T17:30:00Z'),
      lifecycle: { status: 'awaiting-approval', step: 'merge' },
    } as unknown as AttemptState
    expect(progressOf(state, PLAN)?.marked).toBe('merge')
  })

  it('says a new attempt ended this one, under the step it left', () => {
    // The offer is hand-made: `routeMove` reads only `available`, the reply and the decision.
    const offer = {
      ...offerFor({ _tag: 'BuildRed', output: '2 failed' }, POLICY, FRESH),
      available: [{ id: 'new-attempt', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } }],
    } as unknown as ReturnType<typeof offerFor>
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'new-attempt', why: 'start over' }
    const state = withRoute({ runId: 'pass-59', offer, reply, decision: decideRoute(offer, reply) })
    expect(lines(state)?.routed).toMatchObject({ under: 'build', form: 'new-attempt' })
  })
})
