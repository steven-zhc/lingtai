import { describe, expect, it } from 'vitest'

import {
  allowedResolutions,
  answerRefusedOf,
  answerTargetsOf,
  isPersonAsk,
  type TriageResult,
  type WaitReason,
} from '../src/wait.ts'

/** A triage result asking one question whose answers `a`, `b` and `c` carry the given targets (#1812). */
const triaged = (targets: Record<string, 'cases' | 'implement' | undefined>, recommended = 'a'): TriageResult =>
  ({
    _tag: 'Triaged',
    cause: {
      _tag: 'UndecidedQuestion',
      questions: [
        {
          id: 'q1',
          text: 'How should the cases reach the diagram?',
          answers: Object.entries(targets).map(([id, target]) => ({
            id,
            text: id,
            ...(target === undefined ? {} : { target }),
          })),
          recommended,
        },
      ],
    },
    summary: 's',
    want: null,
  }) as unknown as TriageResult

const REASON = { _tag: 'CheckRefused', step: 'proposed' } as unknown as WaitReason
const T = { a: 'implement', b: 'cases', c: undefined } as const

describe('who acts on a wait’s answers (#1812)', () => {
  it('an answer targeting the cases is the cases agent’s alone', () => {
    expect(answerTargetsOf(REASON, triaged(T), { '0': 'b' })).toEqual({ cases: true, implement: false })
  })
  it('an answer with no target, or targeting implement, is the implementer’s, as today', () => {
    expect(answerTargetsOf(REASON, triaged(T), { '0': 'c' })).toEqual({ cases: false, implement: true })
    expect(answerTargetsOf(REASON, triaged(T), { '0': 'a' })).toEqual({ cases: false, implement: true })
  })
  it('a missing index takes the recommended answer, and its target', () => {
    expect(answerTargetsOf(REASON, triaged(T, 'b'), {})).toEqual({ cases: true, implement: false })
  })
  it('an own-words pick has no answer and so no target', () => {
    expect(answerTargetsOf(REASON, triaged(T), { '0': { own: 'something else' } })).toEqual({
      cases: false,
      implement: true,
    })
  })
  it('an old result, or none, is the implementer’s', () => {
    expect(answerTargetsOf(REASON, null, { '0': 'b' })).toEqual({ cases: false, implement: true })
  })
  it('the wait’s own questions never carry a target', () => {
    const own = { _tag: 'AgentQuestion', step: 'implement', questions: [] } as unknown as WaitReason
    expect(answerTargetsOf(own, triaged(T), { '0': 'b' })).toEqual({ cases: false, implement: true })
  })
})

describe('a refused answer is told and not asked again (#1812)', () => {
  const refused = {
    _tag: 'ProposedEscalated',
    run: { runId: 'r' },
    proposal: { _tag: 'EnvironmentFailed', from: 'implement', said: 'not applied', answerRefused: true },
  } as unknown as WaitReason
  const plain = {
    ...refused,
    proposal: { _tag: 'EnvironmentFailed', from: 'implement', said: 'not applied' },
  } as unknown as WaitReason
  it('spends no personAsks and offers no AnswerQuestions, though triage asked a question', () => {
    expect(answerRefusedOf(refused)).toBe(true)
    expect(isPersonAsk(refused, triaged(T))).toBe(false)
    expect(allowedResolutions(refused, triaged(T))).not.toContain('AnswerQuestions')
  })
  it('an ordinary environment failure is unchanged', () => {
    expect(isPersonAsk(plain, triaged(T))).toBe(true)
    expect(allowedResolutions(plain, triaged(T))).toContain('AnswerQuestions')
  })
})
