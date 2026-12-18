/**
 * 0120 §3's `offerFor`, `decideRoute` and `routeNext`, read back as tests.
 *
 * Fixtures are plain literals rather than `.parse()`'d, following
 * `pass-next.test.ts`'s own style for everything downstream of an outcome —
 * these three are pure functions over already-typed values, with no event to
 * parse first.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'

import { spentAfter, type Spent } from '../src/attempt-next.ts'
import { BOUNDS, BUILT_IN_FOR, offerFor } from '../src/failure/respond.ts'
import { judgeWhenOfTag, type Proposal } from '../src/proposal.ts'
import type { ExcludedCandidate } from '../src/route.ts'
import {
  type Candidate,
  decideRoute,
  ImpossibleRouteError,
  type JudgeReply,
  type RouteDecision,
  type RouteOffer,
  routeNext,
  type RoutingPolicy,
} from '../src/routing.ts'
import { Finding } from '../src/vocabulary.ts'
import type { EscalationBecause, AttemptRef } from '../src/wait.ts'

const run: AttemptRef = { runId: 'pass-1' }
const policy: RoutingPolicy = { refusalFixes: 2, newAttempts: 1, conflictResolutions: 2 }

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    file: 'a.ts',
    line: 1,
    claim: 'something is wrong',
    failureScenario: 'crashes on X',
    severity: 'major',
    ...overrides,
  }
}

const inputNeededDesign: Proposal = { _tag: 'InputNeeded', from: 'design', questions: [], said: 'which shape?' }
const inputNeededImplement: Proposal = {
  _tag: 'InputNeeded',
  from: 'implement',
  questions: [],
  said: 'rename to X or Y?',
}
const buildRed: Proposal = { _tag: 'BuildRed', output: 'pnpm test failed' }
const acceptanceRed: Proposal = { _tag: 'AcceptanceRed', output: 'case 2 failed' }
const buildRedEmpty: Proposal = { _tag: 'BuildRed', output: '' }
const reviewFindings: Proposal = { _tag: 'ReviewFindings', findings: [finding()] }
const reviewFindingsNoCriterion: Proposal = {
  _tag: 'ReviewFindings',
  findings: [finding({ failureScenario: '' })],
}
const reviewEmpty: Proposal = {
  _tag: 'ReviewEmpty',
  said: 'nothing actionable',
  findings: [finding({ failureScenario: '' })],
}
const mergeConflict: Proposal = {
  _tag: 'MergeConflict',
  output: 'conflict',
  paths: ['a.ts'],
  baseSha: 'base-1',
  headSha: 'head-1',
}
const verifyRed: Proposal = { _tag: 'VerifyRed', output: 'tsc failed on main' }
const verifyRedEmpty: Proposal = { _tag: 'VerifyRed', output: '' }

// #471's seven, each with the `from`/evidence shape the ADR gives it.
const setupRefusedAtPrepared: Proposal = { _tag: 'SetupRefused', from: 'prepared', output: 'pnpm install failed' }
const setupRefusedAtImplement: Proposal = { _tag: 'SetupRefused', from: 'implement', output: 'the hook was not wired' }
const setupRefusedEmpty: Proposal = { _tag: 'SetupRefused', from: 'implement', output: '' }
const checkRefused: Proposal = { _tag: 'CheckRefused', from: 'proposed', output: 'blocker found' }
const checkRefusedEmpty: Proposal = { _tag: 'CheckRefused', from: 'merge', output: '' }
const answerUnreadableAtDesign: Proposal = { _tag: 'AnswerUnreadable', from: 'design', raw: 'not JSON' }
const answerUnreadableAtReview: Proposal = { _tag: 'AnswerUnreadable', from: 'review', raw: 'not JSON' }
const answerUnreadableEmpty: Proposal = { _tag: 'AnswerUnreadable', from: 'review', raw: '' }
const nothingProduced: Proposal = { _tag: 'NothingProduced', said: 'nothing to say' }
const nothingProducedNull: Proposal = { _tag: 'NothingProduced', said: null }
const fixerDisagrees: Proposal = { _tag: 'FixerDisagrees', said: 'the approach cannot work' }
const fixerDisagreesNull: Proposal = { _tag: 'FixerDisagrees', said: null }
const fixerDisagreesBlank: Proposal = { _tag: 'FixerDisagrees', said: '   ' }
const mergeRefused: Proposal = { _tag: 'MergeRefused', reason: 'dirty-base', output: 'main moved' }
const mergeRefusedEmpty: Proposal = { _tag: 'MergeRefused', reason: 'dirty-base', output: '' }
const budgetExhaustedAtImplement: Proposal = {
  _tag: 'BudgetExhausted',
  from: 'implement',
  kind: 'out-of-turns',
  turns: 10,
  costUsd: null,
  detail: 'spent all 10 turns',
}
const budgetExhaustedAtDesign: Proposal = {
  _tag: 'BudgetExhausted',
  from: 'design',
  kind: 'out-of-usd',
  turns: null,
  costUsd: 5,
  detail: 'spent $5',
}

const ALL_PROPOSALS = [
  inputNeededDesign,
  inputNeededImplement,
  buildRed,
  buildRedEmpty,
  reviewFindings,
  reviewFindingsNoCriterion,
  reviewEmpty,
  mergeConflict,
  verifyRed,
  verifyRedEmpty,
  setupRefusedAtPrepared,
  setupRefusedAtImplement,
  setupRefusedEmpty,
  checkRefused,
  checkRefusedEmpty,
  answerUnreadableAtDesign,
  answerUnreadableAtReview,
  answerUnreadableEmpty,
  nothingProduced,
  nothingProducedNull,
  fixerDisagrees,
  fixerDisagreesNull,
  fixerDisagreesBlank,
  mergeRefused,
  mergeRefusedEmpty,
  budgetExhaustedAtImplement,
  budgetExhaustedAtDesign,
]

describe('offerFor: the landing a brief ticket is offered (#1859)', () => {
  const zero: Spent = { rounds: 0, newAttempts: 0 }
  const brief: RoutingPolicy = { ...policy, brief: true }
  const disputed = (_tag: 'ImplementerDisagrees' | 'CasesDisagrees'): Proposal => ({
    _tag,
    output: 'case 2 failed',
    lines: [{ key: 'k1', line: 3 }] as never,
    objection: 'the case is wrong',
  })
  const landing = {
    id: 'land-not-passed',
    next: { _tag: 'RerunStep', step: 'build', retry: 0, landing: true },
  }

  it.each([
    ['AcceptanceRed', acceptanceRed],
    ['ImplementerDisagrees', disputed('ImplementerDisagrees')],
    ['CasesDisagrees', disputed('CasesDisagrees')],
  ])('%s: the landing is on offer for a brief ticket, ahead of the person', (_name, proposal) => {
    const ids = offerFor(proposal, brief, zero).available.map((c) => c.id)
    expect(ids).toContain('land-not-passed')
    expect(ids.at(-1)).toBe('hand-to-person')
    expect(offerFor(proposal, brief, zero).available).toContainEqual(landing)
  })

  it.each([
    ['spec', { ...policy, brief: false }],
    ['unset', policy],
  ])('a %s ticket is never offered it, and it is absent rather than unavailable', (_name, p) => {
    const offer = offerFor(acceptanceRed, p, zero)
    expect(offer.available.map((c) => c.id)).not.toContain('land-not-passed')
    expect(offer.unavailable.map((c) => c.id)).not.toContain('land-not-passed')
  })

  it.each([
    ['BuildRed', buildRed],
    ['ReviewFindings', reviewFindings],
    ['VerifyRed', verifyRed],
    ['MergeConflict', mergeConflict],
  ])('%s is never offered it, brief or not', (_name, proposal) => {
    expect(offerFor(proposal, brief, zero).available.map((c) => c.id)).not.toContain('land-not-passed')
  })

  it('a landing spends nothing', () => {
    const next = { _tag: 'RerunStep', step: 'build', retry: 0, landing: true } as const
    expect(spentAfter({ rounds: 1, newAttempts: 0, stepRedos: 2, casesReruns: 1 }, next)).toEqual({
      rounds: 1,
      newAttempts: 0,
      stepRedos: 2,
      casesReruns: 1,
    })
  })
})

describe('offerFor: zero spent', () => {
  const zero: Spent = { rounds: 0, newAttempts: 0 }

  it.each([
    ['design', inputNeededDesign],
    ['implement', inputNeededImplement],
  ])('InputNeeded{%s}: only a person is on offer — no agent decides in their place (0108 §22)', (_from, proposal) => {
    expect(offerFor(proposal, policy, zero)).toEqual({
      proposal,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [],
    })
  })

  it('BuildRed with output: fix-lines{round 1} and hand-to-person', () => {
    expect(offerFor(buildRed, policy, zero)).toEqual({
      proposal: buildRed,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('AcceptanceRed buys the same fix-lines round as BuildRed, and may run the build again once (#1824, #1825)', () => {
    expect(offerFor(acceptanceRed, policy, zero)).toEqual({
      proposal: acceptanceRed,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'rerun-cases', next: { _tag: 'RerunStep', step: 'build', retry: 1 } },
        { id: 'rerun-blocked', next: { _tag: 'RerunStep', step: 'build', retry: 1, blocked: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
    expect(judgeWhenOfTag('AcceptanceRed')).toBe('acceptance-red')
    expect(BUILT_IN_FOR['acceptance-red']).toBe('same-worktree')
  })

  it('rerun-cases is offered once an attempt, and never when the step redos are spent (#1825)', () => {
    const ids = (spent: Spent) => offerFor(acceptanceRed, policy, spent).available.map((c) => c.id)
    // Taken once: the second red is not offered it, though a step redo is left.
    // `rerun-blocked` is the build again for lines a ticket holds (#1826): it is no flake, and `stepRedos` does not bound it.
    expect(ids({ ...zero, stepRedos: 1, casesReruns: 1 })).toEqual(['fix-lines', 'rerun-blocked', 'hand-to-person'])
    // Step redos spent by other reruns take the flaky run's offer away (it is bounded by `stepRedos`, as a crash's redo is) and
    // leave the blocked one's, which `stepRedos` does not bound.
    expect(ids({ ...zero, stepRedos: BOUNDS.stepRedos })).toEqual(['fix-lines', 'rerun-blocked', 'hand-to-person'])
    // A blocked rerun is bought by a line newly filed (#1826): one that filed nothing new is the last, however few were taken.
    expect(ids({ ...zero, blockedReruns: 1 })).toEqual(['fix-lines', 'rerun-cases', 'hand-to-person'])
    expect(ids({ ...zero, blockedReruns: 2, blockedHeld: 1 })).toEqual(['fix-lines', 'rerun-cases', 'hand-to-person'])
    // ...and as many as there are environments with a filed line are offered, with no constant in the way.
    for (const n of [1, 8, 9, 40]) {
      expect(ids({ ...zero, blockedReruns: n, blockedHeld: n })).toContain('rerun-blocked')
    }
    // A route taken folds into the count that makes the second offer absent.
    const taken = offerFor(acceptanceRed, policy, zero).available.find((c) => c.id === 'rerun-cases')!
    expect(taken.next).toEqual({ _tag: 'RerunStep', step: 'build', retry: 1 })
    const after = spentAfter(zero, { _tag: 'RerunStep', step: 'build', retry: 1 })
    expect(after).toMatchObject({ stepRedos: 1, casesReruns: 1 })
    expect(ids(after)).toEqual(['fix-lines', 'rerun-blocked', 'hand-to-person'])
    // And a rerun of another step does not count as one.
    expect(spentAfter(zero, { _tag: 'RerunStep', step: 'prepared', retry: 1 }).casesReruns).toBeUndefined()
  })

  it('BuildRed with empty output: fix-lines is unavailable{NoCriterion}', () => {
    expect(offerFor(buildRedEmpty, policy, zero)).toEqual({
      proposal: buildRedEmpty,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [{ id: 'fix-lines', because: { _tag: 'NoCriterion' } }],
    })
  })

  it('VerifyRed with output: fix-lines{round 1} and hand-to-person', () => {
    expect(offerFor(verifyRed, policy, zero)).toEqual({
      proposal: verifyRed,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('VerifyRed with empty output: fix-lines is unavailable{NoCriterion}, same rule as BuildRed', () => {
    expect(offerFor(verifyRedEmpty, policy, zero)).toEqual({
      proposal: verifyRedEmpty,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [{ id: 'fix-lines', because: { _tag: 'NoCriterion' } }],
    })
  })

  it('MergeConflict: fix-lines{conflict 1} and hand-to-person, never a candidate back to build', () => {
    expect(offerFor(mergeConflict, policy, zero)).toEqual({
      proposal: mergeConflict,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 0, conflict: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('ReviewFindings: fix-lines{round 1}, restart{restart 1} and hand-to-person', () => {
    expect(offerFor(reviewFindings, policy, zero)).toEqual({
      proposal: reviewFindings,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('ReviewFindings with no finding carrying a failure scenario: fix-lines and restart are both unavailable{NoCriterion}', () => {
    expect(offerFor(reviewFindingsNoCriterion, policy, zero)).toEqual({
      proposal: reviewFindingsNoCriterion,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
        { id: 'restart', because: { _tag: 'NoCriterion' } },
      ],
    })
  })

  it('ReviewEmpty: fix-lines and restart are both unavailable{NoCriterion}, leaving only hand-to-person', () => {
    expect(offerFor(reviewEmpty, policy, zero)).toEqual({
      proposal: reviewEmpty,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
        { id: 'restart', because: { _tag: 'NoCriterion' } },
      ],
    })
  })

  it('DiffTooLarge: only hand-to-person is on offer, so no judge is asked (0108 §14)', () => {
    const tooLarge: Proposal = { _tag: 'DiffTooLarge', from: 'review', size: 938_000, limit: 400_000 }
    const offer = offerFor(tooLarge, policy, zero)
    expect(offer.available).toEqual([{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }])
  })
})

describe("offerFor: #471's seven — a born-before-implement step leaves fix-lines out entirely, never unavailable", () => {
  const zero: Spent = { rounds: 0, newAttempts: 0 }

  it('SetupRefused{prepared} with output: fix-lines is not offered at all (born before implement), restart{1} and hand-to-person', () => {
    expect(offerFor(setupRefusedAtPrepared, policy, zero)).toEqual({
      proposal: setupRefusedAtPrepared,
      available: [
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('SetupRefused{implement} with empty output: fix-lines and restart are both unavailable{NoCriterion}', () => {
    expect(offerFor(setupRefusedEmpty, policy, zero)).toEqual({
      proposal: setupRefusedEmpty,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
        { id: 'restart', because: { _tag: 'NoCriterion' } },
      ],
    })
  })

  it('CheckRefused with output: fix-lines{round 1}, restart{restart 1} and hand-to-person', () => {
    expect(offerFor(checkRefused, policy, zero)).toEqual({
      proposal: checkRefused,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('CheckRefused with empty output: fix-lines and restart are both unavailable{NoCriterion}', () => {
    expect(offerFor(checkRefusedEmpty, policy, zero)).toEqual({
      proposal: checkRefusedEmpty,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
        { id: 'restart', because: { _tag: 'NoCriterion' } },
      ],
    })
  })

  it('AnswerUnreadable, empty raw or not, is asked again while stepRedos is left, then only a person (#1249)', () => {
    for (const raw of ['', 'not JSON']) {
      for (const from of ['design', 'review', 'proposed', 'merge'] as const) {
        const p: Proposal = { _tag: 'AnswerUnreadable', from, raw }
        expect(offerFor(p, policy, zero).available).toEqual([
          { id: 'ask-again', next: { _tag: 'RerunStep', step: from, retry: 1 } },
          { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
        ])
        expect(offerFor(p, policy, { ...zero, stepRedos: 2 }).available[0]).toMatchObject({ next: { retry: 3 } })
        const spent = offerFor(p, policy, { ...zero, stepRedos: BOUNDS.stepRedos })
        expect(spent.available).toEqual([{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }])
      }
    }
  })

  it('SetupRefused offers rerun-setup only for a registry row with retries left (#1224)', () => {
    const refused = (output: string): Proposal => ({ _tag: 'SetupRefused', from: 'prepared', output })
    const registry = refused('ERR_PNPM_FETCH_503  GET https://registry.npmjs.org/x: Service Unavailable')
    expect(offerFor(registry, policy, zero).available[0]).toEqual({
      id: 'rerun-setup',
      next: { _tag: 'RerunStep', step: 'prepared', retry: 1 },
    })
    expect(offerFor(registry, policy, { ...zero, stepRedos: 2 }).available[0]).toMatchObject({
      next: { retry: 3 },
    })
    const spent = offerFor(registry, policy, { ...zero, stepRedos: BOUNDS.stepRedos })
    expect(spent.available.map((c) => c.id)).not.toContain('rerun-setup')
    expect(spent.unavailable.map((c) => c.id)).not.toContain('rerun-setup')
    const other = offerFor(refused('ERR_PNPM_FETCH_404'), policy, zero)
    expect(other.available.map((c) => c.id)).not.toContain('rerun-setup')
  })

  it('NothingProduced, retired (#1250): hand-to-person alone, whatever it said — no round is offered', () => {
    expect(offerFor(nothingProduced, policy, zero)).toEqual({
      proposal: nothingProduced,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
        { id: 'restart', because: { _tag: 'NoCriterion' } },
      ],
    })
  })

  it('FixerDisagrees with a non-blank `said`: fix-lines{round 1} and hand-to-person, and no restart (0108 §7, #1199)', () => {
    expect(offerFor(fixerDisagrees, policy, zero)).toEqual({
      proposal: fixerDisagrees,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [{ id: 'restart', because: { _tag: 'NoCriterion' } }],
    })
  })

  it('FixerDisagrees with `said: null` or blank: fix-lines and restart are both unavailable{NoCriterion}', () => {
    for (const proposal of [fixerDisagreesNull, fixerDisagreesBlank]) {
      expect(offerFor(proposal, policy, zero)).toEqual({
        proposal,
        available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
        unavailable: [
          { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
          { id: 'restart', because: { _tag: 'NoCriterion' } },
        ],
      })
    }
  })

  it('MergeRefused with output: fix-lines{round 1}, restart{restart 1} and hand-to-person', () => {
    expect(offerFor(mergeRefused, policy, zero)).toEqual({
      proposal: mergeRefused,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('MergeRefused with empty output: fix-lines and restart are both unavailable{NoCriterion}', () => {
    expect(offerFor(mergeRefusedEmpty, policy, zero)).toEqual({
      proposal: mergeRefusedEmpty,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'NoCriterion' } },
        { id: 'restart', because: { _tag: 'NoCriterion' } },
      ],
    })
  })

  it('BudgetExhausted{implement}: always a criterion — fix-lines{round 1}, restart{restart 1} and hand-to-person', () => {
    expect(offerFor(budgetExhaustedAtImplement, policy, zero)).toEqual({
      proposal: budgetExhaustedAtImplement,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('BudgetExhausted{design}: fix-lines is not offered at all (born before implement), restart{1} and hand-to-person', () => {
    expect(offerFor(budgetExhaustedAtDesign, policy, zero)).toEqual({
      proposal: budgetExhaustedAtDesign,
      available: [
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [],
    })
  })

  it('MergeRefused: restart excluded by CeilingReached{restarts}, fix-lines still available', () => {
    const atRestarts: Spent = { rounds: 0, newAttempts: 1 }
    expect(offerFor(mergeRefused, policy, atRestarts)).toEqual({
      proposal: mergeRefused,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [{ id: 'restart', because: { _tag: 'CeilingReached', ceiling: 'newAttempts' } }],
    })
  })
})

describe('offerFor: at the rounds ceiling', () => {
  const atRounds: Spent = { rounds: 2, newAttempts: 0 }

  it('InputNeeded: a spent rounds ceiling changes nothing — a question never bought a round', () => {
    expect(offerFor(inputNeededDesign, policy, atRounds)).toEqual(
      offerFor(inputNeededDesign, policy, { rounds: 0, newAttempts: 0 }),
    )
  })

  it('BuildRed: fix-lines is unavailable{CeilingReached{rounds}}', () => {
    expect(offerFor(buildRed, policy, atRounds)).toEqual({
      proposal: buildRed,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [{ id: 'fix-lines', because: { _tag: 'CeilingReached', ceiling: 'refusalFixes' } }],
    })
  })

  it('ReviewFindings: fix-lines hits the rounds ceiling but restart is still available', () => {
    expect(offerFor(reviewFindings, policy, atRounds)).toEqual({
      proposal: reviewFindings,
      available: [
        { id: 'restart', next: { _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [{ id: 'fix-lines', because: { _tag: 'CeilingReached', ceiling: 'refusalFixes' } }],
    })
  })

  it('ReviewEmpty: unaffected — NoCriterion wins before the ceiling is even read', () => {
    expect(offerFor(reviewEmpty, policy, atRounds)).toEqual(
      offerFor(reviewEmpty, policy, { rounds: 0, newAttempts: 0 }),
    )
  })
})

describe('offerFor: at the restarts ceiling', () => {
  const atRestarts: Spent = { rounds: 0, newAttempts: 1 }

  it('ReviewFindings: restart is unavailable{CeilingReached{restarts}} but fix-lines is still available', () => {
    expect(offerFor(reviewFindings, policy, atRestarts)).toEqual({
      proposal: reviewFindings,
      available: [
        { id: 'fix-lines', next: { _tag: 'FixRefusal', to: 'implement', round: 1 } },
        { id: 'hand-to-person', next: { _tag: 'HandToPerson' } },
      ],
      unavailable: [{ id: 'restart', because: { _tag: 'CeilingReached', ceiling: 'newAttempts' } }],
    })
  })

  it('BuildRed: unaffected — it never offered a restart', () => {
    expect(offerFor(buildRed, policy, atRestarts)).toEqual(offerFor(buildRed, policy, { rounds: 0, newAttempts: 0 }))
  })
})

describe('offerFor: at both ceilings', () => {
  const both: Spent = { rounds: 2, newAttempts: 1 }

  it('ReviewFindings: fix-lines and restart both excluded, only hand-to-person left', () => {
    expect(offerFor(reviewFindings, policy, both)).toEqual({
      proposal: reviewFindings,
      available: [{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }],
      unavailable: [
        { id: 'fix-lines', because: { _tag: 'CeilingReached', ceiling: 'refusalFixes' } },
        { id: 'restart', because: { _tag: 'CeilingReached', ceiling: 'newAttempts' } },
      ],
    })
  })
})

describe('offerFor: policy{0,0} is the floor every proposal keeps', () => {
  const floor: RoutingPolicy = { refusalFixes: 0, newAttempts: 0, conflictResolutions: 0 }
  // The transient retries spent, so the free rule candidates (`land-again`, `ask-again`) are absent too.
  const zero: Spent = { rounds: 0, newAttempts: 0, stepRedos: BOUNDS.stepRedos, landingRetries: BOUNDS.landingRetries }

  // A merge conflict's round is not `rounds`' to withhold (#653), so a zero ceiling leaves it on offer.
  it.each(
    ALL_PROPOSALS.filter((p) => p._tag !== 'MergeConflict').map((proposal) => [proposal._tag, proposal] as const),
  )('%s: available is exactly [hand-to-person]', (_tag, proposal) => {
    const offer = offerFor(proposal, floor, zero)
    expect(offer.available).toEqual([{ id: 'hand-to-person', next: { _tag: 'HandToPerson' } }])
  })
})

describe('offerFor: no candidate ever sends merge back to build', () => {
  it.each([mergeConflict, verifyRed, verifyRedEmpty])('%j', (proposal) => {
    const offer = offerFor(proposal, policy, { rounds: 0, newAttempts: 0 })
    for (const candidate of offer.available) {
      expect(candidate.next).not.toMatchObject({ to: 'build' })
      expect(candidate.id).not.toContain('build')
    }
    for (const excluded of offer.unavailable) {
      expect(excluded.id).not.toContain('build')
    }
  })
})

describe('decideRoute', () => {
  const reviewFindingsOffer = offerFor(reviewFindings, policy, { rounds: 0, newAttempts: 0 })
  const reviewEmptyOffer = offerFor(reviewEmpty, policy, { rounds: 0, newAttempts: 0 })

  it('NotAsked: Escalated{NotAsked}', () => {
    expect(decideRoute(reviewFindingsOffer, { _tag: 'NotAsked' })).toEqual({
      _tag: 'Escalated',
      because: { _tag: 'NotAsked' },
    })
  })

  it('Unreadable{raw}: Escalated{UnreadableReply{raw}}', () => {
    expect(decideRoute(reviewFindingsOffer, { _tag: 'Unreadable', raw: 'garbled' })).toEqual({
      _tag: 'Escalated',
      because: { _tag: 'UnreadableReply', raw: 'garbled' },
    })
  })

  it('Selected an available candidate: Selected{candidate}', () => {
    expect(
      decideRoute(reviewFindingsOffer, { _tag: 'Selected', candidate: 'fix-lines', why: 'line is wrong' }),
    ).toEqual({
      _tag: 'Selected',
      candidate: 'fix-lines',
    })
  })

  it('Selected an available restart candidate: Selected{candidate}', () => {
    expect(
      decideRoute(reviewFindingsOffer, { _tag: 'Selected', candidate: 'restart', why: 'approach is wrong' }),
    ).toEqual({ _tag: 'Selected', candidate: 'restart' })
  })

  it('Selected hand-to-person: Selected{candidate} — a legitimate pick, not an escalation', () => {
    expect(
      decideRoute(reviewFindingsOffer, { _tag: 'Selected', candidate: 'hand-to-person', why: 'none of these fit' }),
    ).toEqual({ _tag: 'Selected', candidate: 'hand-to-person' })
  })

  it('Selected an unavailable candidate: Escalated{CandidateUnavailable{excluded}}', () => {
    const excluded: ExcludedCandidate = { id: 'fix-lines', because: { _tag: 'NoCriterion' } }
    expect(decideRoute(reviewEmptyOffer, { _tag: 'Selected', candidate: 'fix-lines', why: 'fix it anyway' })).toEqual({
      _tag: 'Escalated',
      because: { _tag: 'CandidateUnavailable', excluded },
    })
  })

  it('Selected an id in neither set: Escalated{UnknownCandidate{candidate}}', () => {
    expect(decideRoute(reviewFindingsOffer, { _tag: 'Selected', candidate: 'nope', why: 'made this up' })).toEqual({
      _tag: 'Escalated',
      because: { _tag: 'UnknownCandidate', candidate: 'nope' },
    })
  })

  it('type: RouteDecision.Escalated.because is assignable to wait.ts EscalationBecause', () => {
    expectTypeOf<Extract<RouteDecision, { _tag: 'Escalated' }>['because']>().toMatchTypeOf<EscalationBecause>()
  })
})

describe('routeNext', () => {
  it('Selected fix-lines: returns the stored FixRound exactly, without recomputing the round', () => {
    const offer = offerFor(buildRed, policy, { rounds: 1, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Selected', candidate: 'fix-lines' }
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'fix-lines', why: 'line is wrong' }
    expect(routeNext(offer, reply, decision, run)).toEqual({ _tag: 'FixRefusal', to: 'implement', round: 2 })
  })

  it('Selected restart: returns the stored Requeued{Restart} exactly', () => {
    const offer = offerFor(reviewFindings, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Selected', candidate: 'restart' }
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'restart', why: 'approach is wrong' }
    expect(routeNext(offer, reply, decision, run)).toEqual({
      _tag: 'Requeued',
      cause: { _tag: 'NewAttempt', newAttempt: 1 },
    })
  })

  it('Selected hand-to-person: WaitOnPerson{ProposedEscalated{because: JudgeHandedOver{why}}}', () => {
    const offer = offerFor(reviewFindings, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Selected', candidate: 'hand-to-person' }
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'hand-to-person', why: 'none of these fit' }
    expect(routeNext(offer, reply, decision, run)).toEqual({
      _tag: 'WaitOnPerson',
      reason: {
        _tag: 'ProposedEscalated',
        run,
        proposal: reviewFindings,
        because: { _tag: 'JudgeHandedOver', why: 'none of these fit' },
      },
    })
  })

  it('Escalated{NotAsked} with an InputNeeded proposal: WaitOnPerson{AgentQuestion}', () => {
    const offer = offerFor(inputNeededDesign, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Escalated', because: { _tag: 'NotAsked' } }
    const reply: JudgeReply = { _tag: 'NotAsked' }
    expect(routeNext(offer, reply, decision, run)).toEqual({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentQuestion', run, step: 'design', questions: [], said: 'which shape?' },
    })
  })

  it('Escalated{NotAsked} with an InputNeeded{implement} proposal asked in prose: AgentQuestion with `said`', () => {
    const offer = offerFor(inputNeededImplement, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Escalated', because: { _tag: 'NotAsked' } }
    expect(routeNext(offer, { _tag: 'NotAsked' }, decision, run)).toEqual({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentQuestion', run, step: 'implement', questions: [], said: 'rename to X or Y?' },
    })
  })

  it('Escalated{NotAsked} with a non-InputNeeded proposal: WaitOnPerson{ProposedEscalated}, not AgentQuestion', () => {
    const offer = offerFor(buildRed, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Escalated', because: { _tag: 'NotAsked' } }
    const reply: JudgeReply = { _tag: 'NotAsked' }
    expect(routeNext(offer, reply, decision, run)).toEqual({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', run, proposal: buildRed, because: { _tag: 'NotAsked' } },
    })
  })

  it('Escalated{UnreadableReply} on an InputNeeded proposal: still ProposedEscalated, never AgentQuestion', () => {
    const offer = offerFor(inputNeededImplement, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Escalated', because: { _tag: 'UnreadableReply', raw: 'garbled' } }
    const reply: JudgeReply = { _tag: 'Unreadable', raw: 'garbled' }
    expect(routeNext(offer, reply, decision, run)).toEqual({
      _tag: 'WaitOnPerson',
      reason: {
        _tag: 'ProposedEscalated',
        run,
        proposal: inputNeededImplement,
        because: { _tag: 'UnreadableReply', raw: 'garbled' },
      },
    })
  })

  it('throws ImpossibleRouteError when a Selected decision is paired with a non-Selected reply', () => {
    const offer = offerFor(buildRed, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Selected', candidate: 'fix-lines' }
    const reply: JudgeReply = { _tag: 'NotAsked' }
    expect(() => routeNext(offer, reply, decision, run)).toThrow(ImpossibleRouteError)
  })

  it('throws ImpossibleRouteError when a Selected decision names an id not in available', () => {
    const offer = offerFor(buildRedEmpty, policy, { rounds: 0, newAttempts: 0 })
    const decision: RouteDecision = { _tag: 'Selected', candidate: 'fix-lines' }
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'fix-lines', why: 'fix it anyway' }
    expect(() => routeNext(offer, reply, decision, run)).toThrow(ImpossibleRouteError)
  })

  it('cross product: HandToPerson never escapes, and AgentQuestion is exactly NotAsked × InputNeeded', () => {
    const spentPoints: Spent[] = [
      { rounds: 0, newAttempts: 0 },
      { rounds: 2, newAttempts: 0 },
      { rounds: 0, newAttempts: 1 },
      { rounds: 2, newAttempts: 1 },
    ]
    for (const proposal of ALL_PROPOSALS) {
      for (const spent of spentPoints) {
        const offer = offerFor(proposal, policy, spent)
        const ids = [...offer.available.map((c) => c.id), ...offer.unavailable.map((c) => c.id)]
        const replies: JudgeReply[] = [
          { _tag: 'NotAsked' },
          { _tag: 'Unreadable', raw: 'garbled' },
          ...ids.map((candidate): JudgeReply => ({ _tag: 'Selected', candidate, why: 'because' })),
          { _tag: 'Selected', candidate: 'nope', why: 'made up' },
        ]
        for (const reply of replies) {
          const decision = decideRoute(offer, reply)
          const next = routeNext(offer, reply, decision, run)
          expect(next._tag).not.toBe('HandToPerson')
          const isAgentQuestion = next._tag === 'WaitOnPerson' && next.reason._tag === 'AgentQuestion'
          const unjudgedInputNeeded = proposal._tag === 'InputNeeded' && reply._tag === 'NotAsked'
          expect(isAgentQuestion).toBe(unjudgedInputNeeded)
        }
      }
    }
  })
})

describe('offerFor: a base that moved on the branch’s own files (#593)', () => {
  const baseMoved: Proposal = { _tag: 'BaseMoved', paths: ['a.ts'], fromSha: 'fork-1', toSha: 'base-1' }
  const mergeBase = (merge: number): Candidate => ({
    id: 'merge-base',
    next: { _tag: 'MergeBaseBranch', toSha: 'base-1', merge },
  })
  const person: Candidate = { id: 'hand-to-person', next: { _tag: 'HandToPerson' } }

  it.each([
    [0, 1],
    [1, 2],
  ])('with %i merges spent, merge-base is on offer as merge %i', (baseMerges, merge) => {
    expect(offerFor(baseMoved, policy, { rounds: 0, newAttempts: 0, baseMerges })).toEqual({
      proposal: baseMoved,
      available: [mergeBase(merge), person],
      unavailable: [],
    })
  })

  it('treats an absent count as none', () => {
    expect(offerFor(baseMoved, policy, { rounds: 0, newAttempts: 0 }).available).toEqual([mergeBase(1), person])
  })

  it('with 10 merges spent, merge-base is excluded by the base-merges ceiling and only a person is left', () => {
    expect(offerFor(baseMoved, policy, { rounds: 0, newAttempts: 0, baseMerges: 10 })).toEqual({
      proposal: baseMoved,
      available: [person],
      unavailable: [{ id: 'merge-base', because: { _tag: 'CeilingReached', ceiling: 'baseBranchMerges' } }],
    })
  })

  it('spends no round: a spent rounds ceiling does not take it off', () => {
    const offer = offerFor(
      baseMoved,
      { refusalFixes: 0, newAttempts: 0, conflictResolutions: 0 },
      { rounds: 5, newAttempts: 5, baseMerges: 0 },
    )
    expect(offer.available.map((c) => c.id)).toEqual(['merge-base', 'hand-to-person'])
  })

  it('has nothing to merge without a toSha', () => {
    const offer = offerFor({ _tag: 'BaseMoved', paths: null, fromSha: null, toSha: null }, policy, {
      rounds: 0,
      newAttempts: 0,
    })
    expect(offer.unavailable).toEqual([{ id: 'merge-base', because: { _tag: 'NoCriterion' } }])
  })

  it('routeNext hands the merge back as MergeBase when it is chosen', () => {
    const offer = offerFor(baseMoved, policy, { rounds: 0, newAttempts: 0 })
    const reply: JudgeReply = { _tag: 'Selected', candidate: 'merge-base', why: 'free' }
    expect(routeNext(offer, reply, decideRoute(offer, reply), run)).toEqual({
      _tag: 'MergeBaseBranch',
      toSha: 'base-1',
      merge: 1,
    })
  })
})

describe('offerFor: a merge conflict buys its own round (#653)', () => {
  it('is offered as a FixRound to implement though rounds are spent, leaving round where it was', () => {
    const offer = offerFor(
      mergeConflict,
      { refusalFixes: 4, newAttempts: 2, conflictResolutions: 4 },
      { rounds: 4, newAttempts: 0 },
    )
    expect(offer.available.find((c) => c.id === 'fix-lines')?.next).toEqual({
      _tag: 'FixRefusal',
      to: 'implement',
      round: 4,
      conflict: 1,
    })
  })

  it('counts on from the conflict rounds already spent', () => {
    const offer = offerFor(
      mergeConflict,
      { refusalFixes: 4, newAttempts: 2, conflictResolutions: 4 },
      { rounds: 4, newAttempts: 0, conflictRounds: 1 },
    )
    expect(offer.available.find((c) => c.id === 'fix-lines')?.next).toMatchObject({ conflict: 2 })
  })

  it('is unavailable at the conflict-rounds ceiling', () => {
    const offer = offerFor(
      mergeConflict,
      { refusalFixes: 4, newAttempts: 2, conflictResolutions: 2 },
      { rounds: 0, newAttempts: 0, conflictRounds: 2 },
    )
    expect(offer.available.some((c) => c.id === 'fix-lines')).toBe(false)
    expect(offer.unavailable).toContainEqual({
      id: 'fix-lines',
      because: { _tag: 'CeilingReached', ceiling: 'conflictResolutions' },
    })
  })

  it('offers none under rounds: 0, and a third under rounds: 3 (#1200)', () => {
    const at = (rounds: number, spent: number) =>
      offerFor(
        mergeConflict,
        { refusalFixes: rounds, newAttempts: 0, conflictResolutions: rounds },
        { rounds: 0, newAttempts: 0, conflictRounds: spent },
      )
    expect(at(0, 0).available.some((c) => c.id === 'fix-lines')).toBe(false)
    expect(at(3, 2).available.find((c) => c.id === 'fix-lines')?.next).toMatchObject({ conflict: 3 })
    expect(at(3, 3).available.some((c) => c.id === 'fix-lines')).toBe(false)
  })

  it('is still offered after a grant capped the round limit, up to the recipe’s rounds (#1200)', () => {
    const offer = offerFor(
      mergeConflict,
      { refusalFixes: 1, newAttempts: 0, conflictResolutions: 2 },
      { rounds: 1, newAttempts: 0, conflictRounds: 1 },
    )
    expect(offer.available.find((c) => c.id === 'fix-lines')?.next).toMatchObject({ conflict: 2 })
  })

  it('does not lend review findings a round once rounds are spent', () => {
    const offer = offerFor(
      reviewFindings,
      { refusalFixes: 4, newAttempts: 2, conflictResolutions: 4 },
      { rounds: 4, newAttempts: 0, conflictRounds: 0 },
    )
    expect(offer.available.some((c) => c.id === 'fix-lines')).toBe(false)
    expect(offer.unavailable).toContainEqual({
      id: 'fix-lines',
      because: { _tag: 'CeilingReached', ceiling: 'refusalFixes' },
    })
  })
})

// `Candidate` and `RouteOffer` are exercised through `offerFor`'s return
// value above; this pins their shape against a literal so a field added to
// either silently fails to compile here rather than only downstream.
const _candidateShape: Candidate = { id: 'fix-lines', next: { _tag: 'HandToPerson' } }
const _offerShape: RouteOffer = { proposal: buildRed, available: [], unavailable: [] }
void _candidateShape
void _offerShape
