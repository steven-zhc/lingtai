/**
 * #1763, 0108 §5, §9, §22: a person siding with a disputing fixer voids the findings it named. What the domain decides:
 * the dispute keeps its row when triage asks questions, the void is one event the ticket folds, and what is left of a
 * refusal is the one function `voidedLeaves`.
 */
import { describe, expect, it } from 'vitest'

import { disputedFindingsOf } from '../src/attempt-next.ts'
import { reduceTicket, ticketStream, voidedOn } from '../src/index.ts'
import {
  allowedResolutions,
  answerStepOf,
  fixerDisputeOf,
  grantCriterion,
  isPersonAsk,
  limitedReason,
  recommendedResolution,
  voidedLeaves,
  WaitReason as WaitReasonSchema,
  type TriageResult,
  type WaitReason,
} from '../src/wait.ts'
import { makeStream } from '../test/support.ts'

const run = { runId: 'pass-1' }
const unpushedRun = { runId: 'pass-1', unpushed: { branch: 'agent/run-1', said: 'nothing to push' } }

const finding = (claim: string, severity: 'blocker' | 'major' | 'minor' = 'major') => ({
  file: 'src/a.ts',
  line: 3,
  claim,
  failureScenario: `${claim} breaks`,
  severity,
})
const seed = finding('a seed with needs cannot take a trial')
const other = finding('another one', 'blocker')
const minor = finding('a nit', 'minor')

const triaged: TriageResult = {
  _tag: 'TriageAnswered',
  cause: {
    _tag: 'UndecidedQuestion',
    questions: [
      {
        id: 'q1',
        text: 'Should the finding stand for this ticket?',
        answers: [
          { id: 'a', text: 'out of scope', target: null },
          { id: 'b', text: 'in scope', target: null },
        ],
        recommended: 'a',
      },
    ],
  },
  summary: 's',
  want: null,
}

const direct = (extra: object = {}): WaitReason =>
  WaitReasonSchema.parse({ _tag: 'FixerDisagrees', run, said: 'finding 1: out of scope', ...extra })
const escalated = (extra: object = {}, at: object = run): WaitReason =>
  WaitReasonSchema.parse({
    _tag: 'ProposedEscalated',
    run: at,
    proposal: { _tag: 'FixerDisagrees', said: 'finding 1: out of scope', ...extra },
    because: { _tag: 'NotAsked' },
  })

const NOT_QUESTIONS = ['Approve', 'StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close', 'FixRefusal']

describe('a fixer’s dispute that triage answered with questions keeps its row', () => {
  for (const [name, make] of [
    ['FixerDisagrees', direct],
    ['ProposedEscalated over FixerDisagrees', escalated],
  ] as const) {
    it(`${name}: Approve and FixRefusal are offered, AnswerQuestions is not`, () => {
      const reason = make({ disputed: [{ finding: seed, why: 'out of scope' }] })
      const offered = allowedResolutions(reason, triaged)
      expect(offered).toEqual(NOT_QUESTIONS)
      expect(offered).not.toContain('AnswerQuestions')
      // An old row, with no `disputed`, is the row it was.
      expect(allowedResolutions(make(), triaged)).toEqual(NOT_QUESTIONS)
    })

    it(`${name}: no question is asked, so no answer step and no person-ask is spent`, () => {
      const reason = make()
      expect(answerStepOf(reason, triaged)).toBeNull()
      expect(isPersonAsk(reason, triaged)).toBe(false)
      // A sixth dispute is still a dispute, never an `AskLimit` with no `Approve`.
      expect(limitedReason(reason, triaged, 5)).toBe(reason)
      // Picking a side is a person's call: triage's question is not turned into a recommendation.
      expect(recommendedResolution(reason, { _tag: 'Done', result: triaged })).not.toBe('AnswerQuestions')
    })

    it(`${name}: unpushed work still drops Approve`, () => {
      const reason = name === 'FixerDisagrees' ? direct({}) : escalated({}, unpushedRun)
      const unpushed =
        name === 'FixerDisagrees' ? WaitReasonSchema.parse({ ...(reason as object), run: unpushedRun }) : reason
      expect(allowedResolutions(unpushed, triaged)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })
  }

  it('a dispute the cases agent answered (#1714) is still replaced by triage’s questions', () => {
    const reason = escalated({ cases: 'the cases stand' })
    expect(fixerDisputeOf(reason)).toBeNull()
    expect(allowedResolutions(reason, triaged)).toEqual([
      'AnswerQuestions',
      'EditBodyAndStartNewAttempt',
      'StartNewAttempt',
      'Close',
    ])
    expect(isPersonAsk(reason, triaged)).toBe(true)
  })

  it('fixerDisputeOf says what was disputed, and null for any other wait', () => {
    expect(fixerDisputeOf(direct({ disputed: [{ finding: seed, why: 'x' }] }))?.disputed).toEqual([
      { finding: seed, why: 'x' },
    ])
    expect(fixerDisputeOf(escalated())?.disputed).toBeUndefined()
    expect(fixerDisputeOf(WaitReasonSchema.parse({ _tag: 'NothingProduced', run, said: null }))).toBeNull()
  })
})

describe('what a void leaves standing', () => {
  it('voidedLeaves matches a finding by file, line, claim and failure scenario', () => {
    expect(voidedLeaves([seed, other, minor], [{ finding: seed }])).toEqual([other, minor])
    expect(voidedLeaves([seed, other], [{ finding: { ...seed, line: 4 } }])).toEqual([seed, other])
    expect(voidedLeaves([seed], [])).toEqual([seed])
    expect(voidedLeaves([seed, other], [{ finding: seed }, { finding: other }])).toEqual([])
  })

  it('a grant over a dispute briefs the undisputed rest and does not say the fixer declined over the voided', () => {
    const reason = direct()
    const refusal = { key: 'review:review', findings: [seed, other] }
    const whole = grantCriterion(reason, refusal)
    expect(whole?.findings).toEqual([seed, other])
    expect(whole?.declined).toBe('finding 1: out of scope')
    const rest = grantCriterion(reason, refusal, [{ finding: seed }])
    expect(rest?.findings).toEqual([other])
    expect(rest?.declined).toBeUndefined()
  })

  it('a crash over the dispute is granted the same rest: the void follows the grant through the standing reason', () => {
    const crashed = WaitReasonSchema.parse({
      _tag: 'AgentCrashed',
      run,
      step: 'implement',
      cause: 'crash',
      detail: 'the fixer died',
      standing: {
        waitId: 'w-1',
        reason: {
          _tag: 'FixerDisagrees',
          run,
          said: 'finding 1: out of scope',
          disputed: [{ finding: seed, why: 'x' }],
        },
      },
    })
    const refusal = { key: 'review:review', findings: [seed, other] }
    expect(grantCriterion(crashed, refusal, [{ finding: seed }])?.findings).toEqual([other])
    expect(grantCriterion(crashed, refusal, [{ finding: seed }])?.declined).toBeUndefined()
  })

  it('disputedFindingsOf carries the findings only when every number named one', () => {
    expect(disputedFindingsOf([{ why: 'w', finding: seed }])).toEqual({ disputed: [{ finding: seed, why: 'w' }] })
    expect(disputedFindingsOf([{ why: 'w', finding: seed }, { why: 'v' }])).toEqual({})
    expect(disputedFindingsOf([])).toEqual({})
  })
})

describe('the ticket folds FindingsVoided', () => {
  const t = makeStream(ticketStream('lingtai', 1760))
  const voided = (runId: string, waitId: string) =>
    t('FindingsVoided', {
      waitId,
      runId,
      by: 'human:steven',
      step: 'review',
      action: 'review',
      onSha: 'a'.repeat(40),
      findings: [{ finding: seed, why: 'out of scope' }],
    })

  it('voidedOn collects every finding voided on one run and nothing of another', () => {
    const state = reduceTicket([voided('run-1', 'w-1'), voided('run-2', 'w-2')])
    expect(state.voided).toHaveLength(2)
    expect(voidedOn(state, 'run-1')).toEqual([{ finding: seed, why: 'out of scope' }])
    expect(voidedOn(state, 'run-3')).toEqual([])
    expect(voidedOn(state, null)).toEqual([])
  })
})
