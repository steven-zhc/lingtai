import { waitMoves, type WaitReason } from '@lingtai/domain/wait'
import { describe, expect, it } from 'vitest'

import { waitCommand, waitEntries } from '../src/wait-command.ts'

const at = (reason: unknown) => ({ project: 'p', issue: 3, reason: reason as WaitReason })

describe('waitEntries', () => {
  it('names no first command when the ranked move has none, never promoting an alternative', () => {
    const moves = { first: 'ConfirmSatisfied', rest: ['EditBodyAndStartNewAttempt', 'StartNewAttempt'] } as const
    const { first, entries } = waitEntries(
      { first: moves.first, rest: [...moves.rest] },
      at({ _tag: 'SatisfiedUnconfirmed' }),
    )
    expect(first).toBeNull()
    expect(entries.length).toBeGreaterThan(0)
  })

  it('names the ranked first command when it has one', () => {
    const { first } = waitEntries({ first: 'Approve', rest: ['StartNewAttempt'] }, at({ _tag: 'SignoffRequired' }))
    expect(first).toBe('lingtai approve p --issue 3')
  })
})

describe('waitCommand', () => {
  it('puts approve first, bare, for a signoff, and merges the requeue pair', () => {
    const line = waitCommand(
      { first: 'Approve', rest: ['StartNewAttempt', 'EditBodyAndStartNewAttempt'] },
      at({ _tag: 'SignoffRequired' }),
    )
    expect(line).toBe(
      'lingtai approve p --issue 3   (or lingtai start-new-attempt p --issue 3 [--into-body "<text>"], or the board)',
    )
  })

  it('asks for a note on every other approve, and starts an unranked line with one of', () => {
    const line = waitCommand({ first: null, rest: ['Approve', 'StartNewAttempt'] }, at({ _tag: 'MergeRefused' }))
    expect(line).toBe(
      'one of: lingtai approve p --issue 3 --note "<why>", or lingtai start-new-attempt p --issue 3   (or the board)',
    )
  })

  it('writes the answer unbracketed for a question', () => {
    const line = waitCommand(
      { first: null, rest: ['EditBodyAndStartNewAttempt', 'StartNewAttempt'] },
      at({ _tag: 'AgentQuestion' }),
    )
    expect(line).toContain('lingtai start-new-attempt p --issue 3 --into-body "<answer>"')
    expect(line).not.toContain('[')
  })

  it('names the answer command first for an own question, with a bare requeue', () => {
    const line = waitCommand({ first: 'AnswerQuestion', rest: ['StartNewAttempt'] }, at({ _tag: 'OwnQuestion' }))
    expect(line.startsWith('lingtai answer p --issue 3 "<choice>"')).toBe(true)
    expect(line).toContain('lingtai start-new-attempt p --issue 3,')
    expect(line).not.toContain('--into-body')
  })

  it('keeps the bare requeue visible when a body edit is recommended', () => {
    const line = waitCommand(
      { first: 'EditBodyAndStartNewAttempt', rest: ['StartNewAttempt'] },
      at({ _tag: 'BudgetExhausted' }),
    )
    expect(line).toBe('lingtai start-new-attempt p --issue 3 [--into-body "<text>"]   (or the board)')
  })

  it('makes the body mandatory only when no bare requeue is allowed', () => {
    const line = waitCommand({ first: 'EditBodyAndStartNewAttempt', rest: [] }, at({ _tag: 'BudgetExhausted' }))
    expect(line).toBe('lingtai start-new-attempt p --issue 3 --into-body "<text>"   (or the board)')
  })

  it('an environment stop reads start-new-attempt with an optional body, answerRefused or not (#1835)', () => {
    const proposal = { _tag: 'EnvironmentFailed', from: 'build', said: 'no server' }
    for (const extra of [{}, { answerRefused: true }]) {
      const reason = {
        _tag: 'ProposedEscalated',
        run: { runId: 'r' },
        proposal: { ...proposal, ...extra },
        because: { _tag: 'NotAsked' },
      } as unknown as WaitReason
      const moves = waitMoves(reason, { triage: null })
      expect(waitCommand(moves, at(reason))).toBe(
        'one of: lingtai start-new-attempt p --issue 3 [--into-body "<text>"]   (or the board)',
      )
    }
  })

  it('falls back to the board when nothing is left', () => {
    expect(waitCommand({ first: null, rest: [] }, at({ _tag: 'MergeRefused' }))).toBe('the board')
  })
})
