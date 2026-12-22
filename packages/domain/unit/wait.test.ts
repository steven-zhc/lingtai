/**
 * 0118 §1's table, read back as tests: one `it` per `WaitReason` tag for
 * `allowedResolutions`, one per `Proposal` tag for `ProposedEscalated`, and
 * `recommendedResolution` against every default, an allowed advice and a
 * disallowed one.
 */
import { describe, expect, it } from 'vitest'

import type { StepOutcome, WaitId } from '../src/action.ts'
import { Proposal as ProposalSchema, type Proposal } from '../src/proposal.ts'
import { TRIAGE_TEXT_MAX } from '../src/triage.ts'
import {
  adviceResolution,
  allowedResolutions,
  answerStepOf,
  Resolution as ResolutionSchema,
  rerunStepOf,
  continuationOf,
  grantCriterion,
  recommendedResolution,
  standingFor,
  triageStatus,
  waivedActionsAt,
  TriageResult as TriageResultSchema,
  type Resolution,
  type AttemptRef,
  type TriageFacts,
  type TriageResult,
  type TriageStatus,
  type WaitReason,
} from '../src/wait.ts'
import { WaitReason as WaitReasonSchema, type AdvisedCause } from '../src/wait.ts'

const run: AttemptRef = { runId: 'pass-1' }
const unpushedRun: AttemptRef = { runId: 'pass-1', unpushed: { branch: 'agent/run-1', said: 'nothing to push' } }

// One set per union, populated by the parsers below, so "every tag is
// covered above" checks what the describes below actually exercised —
// never a literal copy of the tag list that could drift from it.
const waitReasonTags = new Set<string>()
const proposalTags = new Set<string>()

function parseReason(input: unknown): WaitReason {
  const reason = WaitReasonSchema.parse(input)
  waitReasonTags.add(reason._tag)
  return reason
}

describe('allowedResolutions', () => {
  it('OwnQuestion: AnswerQuestion, Requeue, Close', () => {
    const reason = parseReason({ _tag: 'OwnQuestion', question: 'which design?', by: 'steven' })
    expect(allowedResolutions(reason)).toEqual(['AnswerQuestion', 'StartNewAttempt', 'Close'])
  })

  it('AgentQuestion: EditBodyAndRequeue, Requeue, Close', () => {
    const reason = parseReason({
      _tag: 'AgentQuestion',
      run,
      step: 'implement',
      questions: [],
      said: 'rename to X or Y?',
    })
    expect(allowedResolutions(reason)).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close'])
  })

  it('SignoffRequired: Approve, Requeue, EditBodyAndRequeue, Close', () => {
    const reason = parseReason({
      _tag: 'SignoffRequired',
      run,
      step: 'proposed',
      action: 'human:ship',
      question: 'ship it?',
    })
    expect(allowedResolutions(reason)).toEqual(['Approve', 'StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
  })

  it('CheckRefused with evidence: also FixRefusal', () => {
    const reason = parseReason({
      _tag: 'CheckRefused',
      run,
      step: 'proposed',
      action: 'watch:ci',
      evidence: 'the check failed',
      findings: [],
    })
    expect(allowedResolutions(reason)).toEqual([
      'Approve',
      'StartNewAttempt',
      'EditBodyAndStartNewAttempt',
      'Close',
      'FixRefusal',
      'RedoStep',
    ])
  })

  it('CheckRefused with no evidence and no finding: no FixRefusal', () => {
    const reason = parseReason({
      _tag: 'CheckRefused',
      run,
      step: 'proposed',
      action: 'watch:ci',
      evidence: '  ',
      findings: [],
    })
    expect(allowedResolutions(reason)).toEqual([
      'Approve',
      'StartNewAttempt',
      'EditBodyAndStartNewAttempt',
      'Close',
      'RedoStep',
    ])
  })

  it('CheckRefused unpushed: neither Approve nor FixRefusal', () => {
    const reason = parseReason({
      _tag: 'CheckRefused',
      run: unpushedRun,
      step: 'proposed',
      action: 'watch:ci',
      evidence: 'the check failed',
      findings: [],
    })
    expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
  })

  it('FixerDisagrees with a last word: also FixRefusal', () => {
    const reason = parseReason({ _tag: 'FixerDisagrees', run, said: 'nothing here answers the finding' })
    expect(allowedResolutions(reason)).toEqual([
      'Approve',
      'StartNewAttempt',
      'EditBodyAndStartNewAttempt',
      'Close',
      'FixRefusal',
    ])
  })

  it('FixerDisagrees with nothing said, or unpushed: no FixRefusal', () => {
    expect(allowedResolutions(parseReason({ _tag: 'FixerDisagrees', run, said: null }))).toEqual([
      'Approve',
      'StartNewAttempt',
      'EditBodyAndStartNewAttempt',
      'Close',
    ])
    expect(allowedResolutions(parseReason({ _tag: 'FixerDisagrees', run: unpushedRun, said: 'no' }))).toEqual([
      'StartNewAttempt',
      'EditBodyAndStartNewAttempt',
      'Close',
    ])
  })

  it('grantCriterion: a check refused at merge never briefs step merge (fixRound reads that as a conflict)', () => {
    const criterion = grantCriterion(
      parseReason({
        _tag: 'ProposedEscalated',
        run,
        proposal: { _tag: 'CheckRefused', from: 'merge', output: 'lint failed', action: 'run:lint' },
        because: { _tag: 'NotAsked' },
      }),
    )
    expect(criterion?.printed.step).not.toBe('merge')
    expect(criterion?.printed.detail).toContain('lint failed')
  })

  it('grantCriterion: a merge conflict carries the base sha it was found on, and none when the wait has none (#1120)', () => {
    const wait = (baseSha: string | null) =>
      grantCriterion(
        parseReason({
          _tag: 'ProposedEscalated',
          run,
          proposal: { _tag: 'MergeConflict', output: 'x', paths: ['src/a.ts'], baseSha, headSha: null },
          because: { _tag: 'NotAsked' },
        }),
      )

    expect(wait('b'.repeat(40))?.conflict).toEqual({ baseSha: 'b'.repeat(40), paths: ['src/a.ts'] })
    expect(wait(null)).not.toHaveProperty('conflict')
    expect(wait(null)?.printed.because).toBe('conflict')
  })

  describe('ProposedEscalated, by Proposal tag', () => {
    const because = { _tag: 'NotAsked' as const }

    function parseProposed(proposal: Proposal): WaitReason {
      const reason = parseReason({ _tag: 'ProposedEscalated', run, proposal, because })
      proposalTags.add(proposal._tag)
      return reason
    }

    it('BuildRed: Requeue, EditBodyAndRequeue, Close — no Approve, a red build cannot be merged', () => {
      const reason = parseProposed({ _tag: 'BuildRed', output: 'FAIL ...' })
      expect(allowedResolutions(reason)).toEqual([
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
        'FixRefusal',
        'RedoStep',
      ])
    })

    it('ReviewFindings: Approve, Requeue, EditBodyAndRequeue, Close', () => {
      const reason = parseProposed({
        _tag: 'ReviewFindings',
        findings: [
          {
            file: 'src/index.ts',
            line: 1,
            claim: 'the fix fails',
            failureScenario: 'input is empty',
            severity: 'major',
          },
        ],
      })
      expect(allowedResolutions(reason)).toEqual([
        'Approve',
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
        'FixRefusal',
      ])
    })

    it('ReviewFindings held on an unreadable judge answer: no Approve, nothing was judged to merge (#1675)', () => {
      const reason = parseReason({
        _tag: 'ProposedEscalated',
        run,
        proposal: { _tag: 'ReviewFindings', findings: [] },
        because: { _tag: 'UnreadableReply', raw: 'the judge answered nothing readable' },
      })
      expect(allowedResolutions(reason)).not.toContain('Approve')
      expect(allowedResolutions(reason)).toContain('StartNewAttempt')
    })

    it('does not offer a grant without a recorded failure criterion', () => {
      expect(allowedResolutions(parseProposed({ _tag: 'ReviewFindings', findings: [] }))).not.toContain('FixRefusal')
      expect(allowedResolutions(parseProposed({ _tag: 'BuildRed', output: '  ' }))).not.toContain('FixRefusal')
    })

    it('does not offer a grant when the issue branch push failed, even if the arm was published', () => {
      const proposal = { _tag: 'BuildRed' as const, output: 'typecheck failed' }
      const base = { _tag: 'ProposedEscalated' as const, proposal, because }
      expect(
        allowedResolutions({
          ...base,
          run: { runId: 'pass-1', unpushed: { branch: 'agent/1', said: 'push failed' } },
        }),
      ).not.toContain('FixRefusal')
      expect(
        allowedResolutions({
          ...base,
          run: {
            runId: 'pass-1',
            unpushed: {
              branch: 'agent/1',
              said: 'branch push failed',
              keptAt: { _tag: 'Arm', ref: 'refs/heads/agent/1-attempt-1', sha: 'abc' },
            },
          },
        }),
      ).not.toContain('FixRefusal')
    })

    it('ReviewEmpty: Approve, Requeue, EditBodyAndRequeue, Close', () => {
      const reason = parseProposed({ _tag: 'ReviewEmpty', said: 'refused, no failure scenario', findings: [] })
      expect(allowedResolutions(reason)).toEqual(['Approve', 'StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('DiffTooLarge: Approve, Requeue, EditBodyAndRequeue, Close — and no FixRefusal', () => {
      const reason = parseProposed({ _tag: 'DiffTooLarge', from: 'review', size: 938_000, limit: 400_000 })
      expect(allowedResolutions(reason)).toEqual(['Approve', 'StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('DiffTooLarge: Approve continues at review, waives nothing, and reads the diff clipped (#892)', () => {
      const reason = parseProposed({ _tag: 'DiffTooLarge', from: 'review', size: 938_000, limit: 400_000 })
      expect(continuationOf(reason, [])).toEqual({ step: 'review', waive: null, readClipped: true })
    })

    it('InputNeeded: Requeue, EditBodyAndRequeue, Close — a question wants an answer', () => {
      const reason = parseProposed({ _tag: 'InputNeeded', from: 'implement', questions: [], said: 'rename to X or Y?' })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('MergeConflict with both shas: FixRefusal — a conflict is a refusal fix', () => {
      const reason = parseProposed({
        _tag: 'MergeConflict',
        output: 'conflict',
        paths: ['apps/web/foo.ts'],
        baseSha: 'abc',
        headSha: 'def',
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'Close', 'FixRefusal'])
    })

    it('MergeConflict with null shas: FixRefusal too', () => {
      const reason = parseProposed({
        _tag: 'MergeConflict',
        output: 'conflict',
        paths: ['a.ts'],
        baseSha: null,
        headSha: null,
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'Close', 'FixRefusal'])
    })

    it('MergeConflict unpushed: no FixRefusal', () => {
      const proposal = { _tag: 'MergeConflict', output: 'conflict', paths: ['a.ts'], baseSha: 'abc', headSha: 'def' }
      const reason = parseReason({
        _tag: 'ProposedEscalated',
        run: unpushedRun,
        proposal,
        because: { _tag: 'NotAsked' },
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'Close'])
    })

    it('grantCriterion: a MergeConflict briefs step merge with its paths', () => {
      const criterion = grantCriterion(
        parseProposed({
          _tag: 'MergeConflict',
          output: 'conflict',
          paths: ['a.ts', 'b.ts'],
          baseSha: null,
          headSha: null,
        }),
      )
      expect(criterion).toEqual({ printed: { step: 'merge', detail: 'a.ts\nb.ts', because: 'conflict' }, findings: [] })
    })

    it('VerifyRed: Requeue, EditBodyAndRequeue, Close', () => {
      const reason = parseProposed({ _tag: 'VerifyRed', output: 'FAIL ...' })
      expect(allowedResolutions(reason)).toEqual([
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
        'FixRefusal',
      ])
    })

    it('CheckRefused: Approve, Requeue, EditBodyAndRequeue, Close, and a grant when it has output', () => {
      const proposal = { _tag: 'CheckRefused', from: 'proposed', output: 'lint failed', action: 'run:lint' } as const
      expect(allowedResolutions(parseProposed(proposal))).toEqual([
        'Approve',
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
        'FixRefusal',
        'RedoStep',
      ])
      expect(allowedResolutions(parseProposed({ ...proposal, output: ' ' }))).toEqual([
        'Approve',
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
        'RedoStep',
      ])
      const unpushed = parseReason({ _tag: 'ProposedEscalated', run: unpushedRun, proposal, because })
      expect(allowedResolutions(unpushed)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('FixerDisagrees: Approve, Requeue, EditBodyAndRequeue, Close, and a grant when it said something', () => {
      const proposal = { _tag: 'FixerDisagrees', said: 'the finding is wrong' } as const
      expect(allowedResolutions(parseProposed(proposal))).toEqual([
        'Approve',
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
        'FixRefusal',
      ])
      expect(allowedResolutions(parseProposed({ _tag: 'FixerDisagrees', said: null }))).toEqual([
        'Approve',
        'StartNewAttempt',
        'EditBodyAndStartNewAttempt',
        'Close',
      ])
      const unpushed = parseReason({ _tag: 'ProposedEscalated', run: unpushedRun, proposal, because })
      expect(allowedResolutions(unpushed)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('MergeRefused: Approve, Requeue, Close', () => {
      const reason = parseProposed({ _tag: 'MergeRefused', reason: 'dirty-base', output: 'refused' })
      expect(allowedResolutions(reason)).toEqual(['Approve', 'StartNewAttempt', 'Close'])
    })

    it('BaseMoved: Approve, Requeue, Close — and approving continues at merge', () => {
      const reason = parseProposed({ _tag: 'BaseMoved', paths: ['a.ts'], fromSha: 'fork-1', toSha: 'base-1' })
      expect(allowedResolutions(reason)).toEqual(['Approve', 'StartNewAttempt', 'Close'])
      expect(continuationOf(reason, [])).toEqual({ step: 'merge', waive: null })
    })

    it('NothingProduced, BudgetExhausted, AnswerUnreadable: EditBodyAndRequeue, Requeue, Close', () => {
      const expected = ['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close']
      expect(allowedResolutions(parseProposed({ _tag: 'NothingProduced', said: null }))).toEqual(expected)
      // A run that met its limit also offers the step again (#1260): it is what triage answers with.
      const budget = (from: 'implement' | 'review' | 'build') =>
        parseProposed({
          _tag: 'BudgetExhausted',
          from,
          kind: 'out-of-turns',
          turns: null,
          costUsd: null,
          detail: 'ran out',
        })
      expect(allowedResolutions(budget('implement'))).toEqual([...expected, 'RedoStep'])
      expect(rerunStepOf(budget('review'))).toBe('review')
      expect(rerunStepOf(budget('build'))).toBeNull()
      expect(allowedResolutions(parseProposed({ _tag: 'AnswerUnreadable', from: 'review', raw: 'garbled' }))).toEqual(
        expected,
      )
    })

    it('EnvironmentFailed: Requeue, body edit, Close — the scope may be the way round it, and no round is on offer', () => {
      const reason = parseProposed({
        _tag: 'EnvironmentFailed',
        from: 'build',
        said: 'the dev server did not answer on the port',
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
      const refused = parseProposed({
        _tag: 'EnvironmentFailed',
        from: 'build',
        said: 'the answer was refused',
        answerRefused: true,
      })
      expect(allowedResolutions(refused)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('SandboxRefused: Requeue, Close — allow the host or install the sandbox, then requeue', () => {
      const reason = parseProposed({
        _tag: 'SandboxRefused',
        from: 'build',
        cause: 'connections',
        hosts: ['example.com:443'],
        said: null,
        output: 'red',
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'Close'])
    })

    it('AcceptanceRed: the same resolutions as BuildRed (#1824)', () => {
      expect(allowedResolutions(parseProposed({ _tag: 'AcceptanceRed', output: 'case 2 failed' }))).toEqual(
        allowedResolutions(parseProposed({ _tag: 'BuildRed', output: 'case 2 failed' })),
      )
    })

    it('an agent disputing its acceptance line twice: Requeue, EditBodyAndRequeue, Close, and a round a person may grant (#1827)', () => {
      const lines = [
        { line: 3, cause: 'code' as const, why: 'the cases are right', sentence: 'the page says Hello', key: 'k' },
      ]
      for (const _tag of ['ImplementerDisagrees', 'CasesDisagrees'] as const) {
        const reason = parseProposed({ _tag, output: 'case 2 failed', lines, objection: 'not my line' })
        expect(allowedResolutions(reason)).toEqual([
          'StartNewAttempt',
          'EditBodyAndStartNewAttempt',
          'Close',
          'FixRefusal',
        ])
      }
    })

    it('SetupRefused: Requeue, Close', () => {
      const reason = parseProposed({ _tag: 'SetupRefused', from: 'prepared', output: 'no network' })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'Close'])
    })

    it('AlreadyDone: Requeue, EditBodyAndRequeue, Close — nothing has checked it, so no Approve (#1251)', () => {
      const reason = parseProposed({
        _tag: 'AlreadyDone',
        items: [{ item: 'it works', evidence: 'src/a.ts:1' }],
        baseSha: 'a'.repeat(40),
        bodyVersion: 1,
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('every Proposal tag is covered above', () => {
      const tags = ProposalSchema.options.map((option) => option.shape._tag.value)
      expect(new Set(tags)).toEqual(proposalTags)
    })
  })

  it('MergeRefused: Approve, Requeue, Close', () => {
    const reason = parseReason({ _tag: 'MergeRefused', run, reason: 'dirty-base', raw: 'refused: dirty base' })
    expect(allowedResolutions(reason)).toEqual(['Approve', 'StartNewAttempt', 'Close'])
  })

  it('NothingProduced: EditBodyAndRequeue, Requeue, Close — no Approve, there is nothing on the branch', () => {
    const reason = parseReason({ _tag: 'NothingProduced', run, said: null })
    expect(allowedResolutions(reason)).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close'])
  })

  it('SatisfiedUnconfirmed: exactly ConfirmSatisfied, EditBodyAndStartNewAttempt, StartNewAttempt, Close (#1251)', () => {
    const reason = parseReason({
      _tag: 'SatisfiedUnconfirmed',
      run,
      baseSha: 'a'.repeat(40),
      bodyVersion: 3,
      items: [{ item: 'it works', evidence: 'src/a.ts:1' }],
      reading: 'every item is met',
    })
    expect(allowedResolutions(reason)).toEqual([
      'ConfirmSatisfied',
      'EditBodyAndStartNewAttempt',
      'StartNewAttempt',
      'Close',
    ])
    // `SignoffRequired` is not reused: `Approve` would waive a refusal that is not there.
    expect(allowedResolutions(reason)).not.toContain('Approve')
    // No triage runs on this wait, so its default is the recommendation (#1252).
    expect(recommendedResolution(reason, { _tag: 'NotNeeded' })).toBe('ConfirmSatisfied')
  })

  it('BudgetExhausted: EditBodyAndRequeue, Requeue, Close', () => {
    const reason = parseReason({
      _tag: 'BudgetExhausted',
      run,
      cause: 'out-of-turns',
      detail: 'ran out of turns',
    })
    expect(allowedResolutions(reason)).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close'])
  })

  it('AgentCrashed: EditBodyAndRequeue, Requeue, Close', () => {
    const reason = parseReason({
      _tag: 'AgentCrashed',
      run,
      step: 'implement',
      cause: 'crash',
      detail: 'the agent crashed',
    })
    expect(allowedResolutions(reason)).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close', 'RedoStep'])
  })

  describe('RedoStep (#1218)', () => {
    const crashAt = (step: string, extra: object = {}) =>
      parseReason({ _tag: 'AgentCrashed', run, step, cause: 'crash', detail: 'x', ...extra })
    const proposed = (proposal: unknown, r: unknown = run) =>
      parseReason({ _tag: 'ProposedEscalated', run: r, proposal, because: { _tag: 'NotAsked' } })

    it('a crash at design, implement or review reruns that step; at no other', () => {
      for (const step of ['design', 'implement', 'review'] as const) {
        expect(allowedResolutions(crashAt(step))).toContain('RedoStep')
        expect(rerunStepOf(crashAt(step))).toBe(step)
      }
      for (const step of ['admit', 'prepared', 'build', 'proposed', 'merge']) {
        expect(allowedResolutions(crashAt(step))).not.toContain('RedoStep')
      }
    })

    it('a red build reruns build', () => {
      const reason = proposed({ _tag: 'BuildRed', output: 'FAIL' })
      expect(allowedResolutions(reason)).toContain('RedoStep')
      expect(rerunStepOf(reason)).toBe('build')
    })

    it('a check that refused at proposed reruns proposed; one that refused at merge does not', () => {
      const direct = { _tag: 'CheckRefused', run, action: 'watch:ci', evidence: 'x', findings: [] }
      expect(rerunStepOf(parseReason({ ...direct, step: 'proposed' }))).toBe('proposed')
      expect(allowedResolutions(parseReason({ ...direct, step: 'merge' }))).not.toContain('RedoStep')
      const inner = { _tag: 'CheckRefused', output: 'x', action: 'run:lint' }
      expect(allowedResolutions(proposed({ ...inner, from: 'proposed' }))).toContain('RedoStep')
      expect(allowedResolutions(proposed({ ...inner, from: 'merge' }))).not.toContain('RedoStep')
    })

    it('not a red verify, a merge conflict, a refused setup, or an unpushed run', () => {
      expect(allowedResolutions(proposed({ _tag: 'VerifyRed', output: 'x' }))).not.toContain('RedoStep')
      expect(
        allowedResolutions(
          proposed({ _tag: 'MergeConflict', output: 'x', paths: ['a.ts'], baseSha: 'a', headSha: null }),
        ),
      ).not.toContain('RedoStep')
      expect(
        allowedResolutions(
          parseReason({ _tag: 'SetupRefused', run, step: 'prepared', action: 'run:install', why: 'x' }),
        ),
      ).not.toContain('RedoStep')
      const unpushed = { runId: 'pass-1', unpushed: { branch: 'agent/1', said: 'push failed' } }
      expect(allowedResolutions(proposed({ _tag: 'BuildRed', output: 'FAIL' }, unpushed))).not.toContain('RedoStep')
    })

    it('a standing crash offers what the stood wait offered, not a rerun', () => {
      const standing = {
        waitId: 'wait-1',
        reason: {
          _tag: 'ProposedEscalated',
          run,
          proposal: { _tag: 'BuildRed', output: 'FAIL' },
          because: { _tag: 'NotAsked' },
        },
      }
      expect(allowedResolutions(crashAt('implement', { standing }))).not.toContain('RedoStep')
    })
  })

  it('AnswerUnreadable: EditBodyAndRequeue, Requeue, Close', () => {
    const reason = parseReason({
      _tag: 'AnswerUnreadable',
      run,
      step: 'review',
      action: 'agent:review',
      raw: 'garbled',
    })
    expect(allowedResolutions(reason)).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close'])
  })

  it('SetupRefused: Requeue, Close', () => {
    const reason = parseReason({
      _tag: 'SetupRefused',
      run,
      step: 'prepared',
      action: 'run:pnpm install',
      why: 'no network',
    })
    expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'Close'])
  })

  describe('AnswerQuestions and the personAsks limit wait (#1254)', () => {
    const question = {
      id: 'q1',
      text: 'which?',
      answers: [
        { id: 'a', text: 'this' },
        { id: 'b', text: 'that' },
      ],
      recommended: 'a',
    }
    const asking = { _tag: 'AgentQuestion', run, step: 'design', questions: [question] }

    it('an AgentQuestion with questions offers AnswerQuestions first, and none where it asked in prose', () => {
      expect(allowedResolutions(parseReason(asking))).toEqual([
        'AnswerQuestions',
        'EditBodyAndStartNewAttempt',
        'StartNewAttempt',
        'Close',
      ])
      expect(allowedResolutions(parseReason({ ...asking, questions: [], said: 'which?' }))).not.toContain(
        'AnswerQuestions',
      )
    })

    it('an InputNeeded escalation offers AnswerQuestions where it carries questions', () => {
      const reason = parseReason({
        _tag: 'ProposedEscalated',
        run,
        proposal: { _tag: 'InputNeeded', from: 'implement', questions: [question] },
        because: { _tag: 'NotAsked' },
      })
      expect(allowedResolutions(reason)).toEqual([
        'AnswerQuestions',
        'EditBodyAndStartNewAttempt',
        'StartNewAttempt',
        'Close',
      ])
    })

    it('a wait triage answered UndecidedQuestion offers AnswerQuestions, whatever it began as', () => {
      const crashed = parseReason({ _tag: 'AgentCrashed', run, step: 'build', cause: 'crash', detail: 'x' })
      const triaged: TriageResult = {
        _tag: 'TriageAnswered',
        cause: {
          _tag: 'UndecidedQuestion',
          questions: [{ ...question, answers: question.answers.map((a) => ({ ...a, target: null })) }],
        },
        summary: 's',
        want: null,
      }
      expect(allowedResolutions(crashed)).not.toContain('AnswerQuestions')
      expect(allowedResolutions(crashed, triaged)).toEqual([
        'AnswerQuestions',
        'EditBodyAndStartNewAttempt',
        'StartNewAttempt',
        'Close',
      ])
      const merge = parseReason({ _tag: 'MergeRefused', run, reason: 'dirty-base', raw: 'refused' })
      expect(allowedResolutions(merge, triaged)).not.toContain('Approve')
      expect(allowedResolutions(merge, triaged)).toContain('EditBodyAndStartNewAttempt')
      expect(recommendedResolution(crashed, { _tag: 'Done', result: triaged })).toBe('AnswerQuestions')
    })

    it('answerStepOf: the step that asked, and implement where the wait names a step that reads no body', () => {
      const triaged: TriageResult = {
        _tag: 'TriageAnswered',
        cause: {
          _tag: 'UndecidedQuestion',
          questions: [{ ...question, answers: question.answers.map((a) => ({ ...a, target: null })) }],
        },
        summary: 's',
        want: null,
      }
      expect(answerStepOf(parseReason(asking))).toBe('design')
      expect(answerStepOf(parseReason({ ...asking, step: 'implement' }))).toBe('implement')
      const at = (step: string) => parseReason({ _tag: 'AgentCrashed', run, step, cause: 'crash', detail: 'x' })
      for (const step of ['design', 'implement', 'review'] as const) expect(answerStepOf(at(step), triaged)).toBe(step)
      for (const step of ['build', 'proposed', 'merge'] as const)
        expect(answerStepOf(at(step), triaged)).toBe('implement')
      // Nothing asked a question of this wait.
      expect(answerStepOf(at('implement'))).toBeNull()
    })

    it('an AskLimit offers exactly EditBodyAndStartNewAttempt, RedoStep and Close — never AnswerQuestions', () => {
      const limit = parseReason({ _tag: 'AskLimit', run, bound: 'personAsks', used: 5, allowed: 5, asked: asking })
      expect(allowedResolutions(limit)).toEqual(['EditBodyAndStartNewAttempt', 'Close', 'RedoStep'])
      expect(rerunStepOf(limit)).toBe('design')
      const triagedLimit = parseReason({
        _tag: 'AskLimit',
        run,
        bound: 'personAsks',
        used: 5,
        allowed: 5,
        asked: { _tag: 'AgentCrashed', run, step: 'merge', cause: 'crash', detail: 'x' },
      })
      expect(rerunStepOf(triagedLimit)).toBe('implement')
    })
  })

  it('every WaitReason tag is covered above', () => {
    const tags = WaitReasonSchema.options.map((option) => option.shape._tag.value)
    expect(new Set(tags)).toEqual(waitReasonTags)
  })

  describe("unpushed drops Approve, uniformly, over 0118 §1's own silence on it", () => {
    it('SignoffRequired: Approve disappears when the run is unpushed', () => {
      const reason = parseReason({
        _tag: 'SignoffRequired',
        run: unpushedRun,
        step: 'proposed',
        action: 'human:ship',
        question: 'ship it?',
      })
      expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
    })

    it('NothingProduced: unchanged — Approve was never there to drop', () => {
      const reason = parseReason({ _tag: 'NothingProduced', run: unpushedRun, said: null })
      expect(allowedResolutions(reason)).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close'])
    })

    /**
     * `keptAt` says *where* the unpushed commits are (`#421`) — it never
     * changes *whether* they are on origin. A mirror ref is not a sha
     * `Approve{onSha}` could ever name, so the drop reads `reason.run.unpushed`
     * alone, same as it did before `keptAt` existed.
     */
    it('SignoffRequired: Approve stays dropped with keptAt set, mirror or arm alike', () => {
      for (const keptAt of [
        {
          _tag: 'Mirror' as const,
          ref: 'refs/lingtai/unpushed/7/pass-1',
          sha: 'b'.repeat(40),
          arm: 'refs/heads/agent/7-attempt-1',
        },
        { _tag: 'Arm' as const, ref: 'refs/heads/agent/7-attempt-1', sha: 'b'.repeat(40) },
      ]) {
        const reason = parseReason({
          _tag: 'SignoffRequired',
          run: { runId: 'pass-1', unpushed: { branch: 'agent/run-1', said: 'nothing to push', keptAt } },
          step: 'proposed',
          action: 'human:ship',
          question: 'ship it?',
        })
        expect(allowedResolutions(reason)).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close'])
      }
    })
  })
})

describe('recommendedResolution', () => {
  it('draws triage’s advice where the judge handed the wait to a person', () => {
    // Triage's advice stands; the judge's routing is not a reading to weigh it against.
    const handedOver = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'CheckRefused', from: 'proposed', output: 'red', action: 'run:test' },
      because: { _tag: 'JudgeHandedOver', why: 'needs a person' },
    })
    const advised: TriageStatus = {
      _tag: 'Done',
      result: {
        _tag: 'TriageAdvised',
        cause: { _tag: 'FixableLines', fixes: [] },
        resolution: 'Close',
        summary: 'triage advice',
        want: null,
      },
    }
    expect(recommendedResolution(handedOver, advised)).toBe('Close')
  })

  describe('a small conflict (#652)', () => {
    const conflict = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: {
        _tag: 'MergeConflict',
        output: 'conflict',
        paths: ['a.ts'],
        baseSha: 'abc',
        headSha: 'def',
      },
      because: { _tag: 'NotAsked' },
    })
    const advising = (total: number, resolution: 'Requeue' | 'Close'): TriageStatus => ({
      _tag: 'Done',
      result: {
        _tag: 'TriageAdvised',
        cause: { _tag: 'ConflictingHunks', hunks: [], total },
        resolution,
        summary: 'triage advice',
        want: null,
      },
    })

    it('recommends a refusal fix at 5 hunks or fewer whatever triage chose', () => {
      expect(recommendedResolution(conflict, advising(2, 'Requeue'))).toBe('FixRefusal')
      expect(recommendedResolution(conflict, advising(5, 'Close'))).toBe('FixRefusal')
    })

    it('leaves triage’s resolution above 5 hunks', () => {
      expect(recommendedResolution(conflict, advising(6, 'Requeue'))).toBe('StartNewAttempt')
      expect(recommendedResolution(conflict, advising(10, 'Requeue'))).toBe('StartNewAttempt')
    })

    it('never recommends a refusal fix the wait does not offer', () => {
      expect(recommendedResolution(conflict, advising(2, 'Requeue'), { savedHead: false })).toBe('StartNewAttempt')
    })
  })

  describe('Split (#560)', () => {
    const plan = {
      children: [
        { key: 'a', title: 'a', body: 'a', kind: 'feature' },
        { key: 'b', title: 'b', body: 'b', kind: 'feature' },
      ],
      blockedBy: [{ ticket: 'b', blockedBy: 'a' }],
    }
    const advised: TriageResult = TriageResultSchema.parse({
      _tag: 'TriageAdvised',
      cause: { _tag: 'TicketTooBig', split: plan },
      resolution: 'Split',
      summary: 'too big',
      want: null,
    })

    it('is offered to no person, declared or not: a split is the system’s (0118 §12, #1262)', () => {
      const reason = parseReason({ _tag: 'NothingProduced', run, said: null })
      expect(allowedResolutions(reason)).not.toContain('Split')
      expect(recommendedResolution(reason, notDeclared)).toBe(recommendedResolution(reason, queued))
      expect(recommendedResolution(reason, notDeclared)).not.toBe('Split')
    })

    it('is not recommended even where an old triage advised it, because it is not offered', () => {
      const reason = parseReason({ _tag: 'NothingProduced', run, said: null })
      expect(recommendedResolution(reason, { _tag: 'Done', result: advised })).not.toBe('Split')
    })

    it('is not offered where 0118 §1 gives it no row', () => {
      for (const reason of [
        parseReason({ _tag: 'OwnQuestion', question: 'which design?', by: 'steven' }),
        parseReason({ _tag: 'AgentQuestion', run, step: 'implement', questions: [], said: 'X or Y?' }),
        parseReason({ _tag: 'MergeRefused', run, reason: 'dirty-base', raw: 'refused' }),
      ])
        expect(allowedResolutions(reason)).not.toContain('Split')
    })
  })
  const notDeclared: TriageStatus = { _tag: 'NotDeclared' }
  const queued: TriageStatus = { _tag: 'Queued' }
  const running: TriageStatus = { _tag: 'Running' }

  it('SignoffRequired, no advice: the default, Approve', () => {
    const reason = parseReason({
      _tag: 'SignoffRequired',
      run,
      step: 'proposed',
      action: 'human:ship',
      question: 'ship it?',
    })
    expect(recommendedResolution(reason, notDeclared)).toBe('Approve')
  })

  it('BudgetExhausted, no advice: the default, Requeue', () => {
    const reason = parseReason({
      _tag: 'BudgetExhausted',
      run,
      cause: 'out-of-turns',
      detail: 'ran out of turns',
    })
    expect(recommendedResolution(reason, queued)).toBe('StartNewAttempt')
  })

  it('AgentCrashed, no advice: the default, Requeue', () => {
    const reason = parseReason({
      _tag: 'AgentCrashed',
      run,
      step: 'implement',
      cause: 'crash',
      detail: 'the agent crashed',
    })
    expect(recommendedResolution(reason, running)).toBe('StartNewAttempt')
  })

  it('OwnQuestion, no advice: no default, null', () => {
    const reason = parseReason({ _tag: 'OwnQuestion', question: 'which design?', by: 'steven' })
    expect(recommendedResolution(reason, notDeclared)).toBeNull()
  })

  it('a failed triage falls back to the default, not to null', () => {
    const reason = parseReason({
      _tag: 'SignoffRequired',
      run,
      step: 'merge',
      action: 'human:land',
      question: 'land it?',
    })
    const failed: TriageStatus = { _tag: 'Done', result: { _tag: 'TriageFailed', why: 'could not parse an answer' } }
    expect(recommendedResolution(reason, failed)).toBe('Approve')
  })

  it('an allowed advice is drawn: FixerDisagrees advised Approve', () => {
    const reason = parseReason({ _tag: 'FixerDisagrees', run, said: 'nothing here answers the finding' })
    const advised: TriageResult = {
      _tag: 'TriageAdvised',
      cause: { _tag: 'SetupBroken' },
      resolution: 'Approve',
      summary: 'the fixer and the reviewer disagree',
      want: null,
    }
    expect(recommendedResolution(reason, { _tag: 'Done', result: advised })).toBe('Approve')
  })

  describe('an advice its own cause contradicts (#572)', () => {
    const reason = parseReason({ _tag: 'FixerDisagrees', run, said: 'nothing here answers the finding' })
    const advise = (cause: AdvisedCause, resolution: 'Approve' | 'GrantFixRound' | 'Requeue'): TriageStatus => ({
      _tag: 'Done',
      result: { _tag: 'TriageAdvised', cause, resolution, summary: 's', want: null } as TriageResult,
    })
    const wrong: AdvisedCause = { _tag: 'WrongApproach' }
    const fixable: AdvisedCause = { _tag: 'FixableLines', fixes: [] }

    it('WrongApproach advising Approve or FixRefusal is null, not a substitute', () => {
      expect(allowedResolutions(reason)).toContain('Approve')
      expect(recommendedResolution(reason, advise(wrong, 'Approve'))).toBeNull()
      expect(recommendedResolution(reason, advise(wrong, 'GrantFixRound'))).toBeNull()
    })

    it('WrongApproach advising Requeue is kept', () => {
      expect(recommendedResolution(reason, advise(wrong, 'Requeue'))).toBe('StartNewAttempt')
    })

    it('FixableLines advising Approve is null', () => {
      expect(recommendedResolution(reason, advise(fixable, 'Approve'))).toBeNull()
    })

    it('FixRefusal with no saved head is null whatever the cause', () => {
      const check = parseReason({
        _tag: 'CheckRefused',
        run,
        step: 'proposed',
        action: 'watch:ci',
        evidence: 'the check failed',
        findings: [],
      })
      expect(recommendedResolution(check, advise(fixable, 'GrantFixRound'), { savedHead: false })).toBeNull()
    })

    it('FixableLines advising FixRefusal is kept where it is allowed', () => {
      const check = parseReason({
        _tag: 'CheckRefused',
        run,
        step: 'proposed',
        action: 'watch:ci',
        evidence: 'the check failed',
        findings: [],
      })
      expect(allowedResolutions(check)).toContain('FixRefusal')
      expect(recommendedResolution(check, advise(fixable, 'GrantFixRound'))).toBe('FixRefusal')
    })
  })

  /**
   * **The case that tells "null" apart from "fell through to the default".**
   * `BudgetExhausted`'s own default is `StartNewAttempt`, not `Approve`, and `Approve`
   * is not in its allowed list (0118 §1's table) either — so a bug that fell
   * back to the default on a disallowed advice would read `StartNewAttempt` here,
   * not `null`, and this test would catch it.
   */
  it('a disallowed advice is null, not the default', () => {
    const reason = parseReason({
      _tag: 'BudgetExhausted',
      run,
      cause: 'out-of-turns',
      detail: 'ran out of turns',
    })
    const advised: TriageResult = {
      _tag: 'TriageAdvised',
      cause: { _tag: 'WrongApproach' },
      resolution: 'Approve',
      summary: 'this needs a sign-off, not a requeue',
      want: null,
    }
    expect(recommendedResolution(reason, { _tag: 'Done', result: advised })).toBeNull()
  })

  it('the default also goes through allowedResolutions: unpushed disallows Approve, so null', () => {
    const reason = parseReason({
      _tag: 'SignoffRequired',
      run: unpushedRun,
      step: 'proposed',
      action: 'human:ship',
      question: 'ship it?',
    })
    expect(recommendedResolution(reason, notDeclared)).toBeNull()
  })

  it('NotNeeded falls to the default, same as NotDeclared — OwnQuestion has none, so null', () => {
    const reason = parseReason({ _tag: 'OwnQuestion', question: 'which design?', by: 'steven' })
    expect(recommendedResolution(reason, { _tag: 'NotNeeded' })).toBe(recommendedResolution(reason, notDeclared))
  })

  it('NotNeeded falls to the default, same as NotDeclared — SignoffRequired defaults to Approve', () => {
    const reason = parseReason({
      _tag: 'SignoffRequired',
      run,
      step: 'proposed',
      action: 'human:ship',
      question: 'ship it?',
    })
    expect(recommendedResolution(reason, { _tag: 'NotNeeded' })).toBe(recommendedResolution(reason, notDeclared))
  })
})

describe('triageStatus', () => {
  const declaredTrue = { declared: true, daemonStartedAt: null }
  const declaredFalse = { declared: false, daemonStartedAt: null }
  const noFacts: TriageFacts = { started: null, result: null }
  const advised: TriageResult = {
    _tag: 'TriageAdvised',
    cause: { _tag: 'WrongApproach' },
    resolution: 'Requeue',
    summary: 'patching will not converge',
    want: null,
  }

  it("NotNeeded for OwnQuestion, SignoffRequired and SatisfiedUnconfirmed, whatever the facts or declared say — a WaitTriaged doesn't make it Done", () => {
    const reasons = [
      parseReason({
        _tag: 'SatisfiedUnconfirmed',
        run,
        baseSha: 'a'.repeat(40),
        bodyVersion: 1,
        items: [],
        reading: '',
      }),
      parseReason({
        _tag: 'AskLimit',
        run,
        bound: 'personAsks',
        used: 5,
        allowed: 5,
        asked: { _tag: 'AgentQuestion', run, step: 'design', questions: [], said: 'rename to X or Y?' },
      }),
      parseReason({ _tag: 'OwnQuestion', question: 'which design?', by: 'steven' }),
      parseReason({ _tag: 'SignoffRequired', run, step: 'proposed', action: 'human:ship', question: 'ship it?' }),
    ]
    const factsVariants: TriageFacts[] = [
      noFacts,
      { started: { attempt: 1, at: new Date('2026-09-01T00:00:00.000Z') }, result: null },
      { started: { attempt: 1, at: new Date('2026-09-01T00:00:00.000Z') }, result: advised },
    ]
    for (const reason of reasons) {
      for (const facts of factsVariants) {
        for (const declared of [true, false]) {
          for (const daemonStartedAt of [null, new Date('2026-09-02T00:00:00.000Z')]) {
            expect(triageStatus(reason, facts, { declared, daemonStartedAt })).toEqual({ _tag: 'NotNeeded' })
          }
        }
      }
    }
  })

  describe('every other WaitReason tag reads the facts', () => {
    const otherTags = new Set<string>()
    function parseOther(input: unknown): WaitReason {
      const reason = parseReason(input)
      otherTags.add(reason._tag)
      return reason
    }

    const reasons = [
      parseOther({ _tag: 'AgentQuestion', run, step: 'implement', questions: [], said: 'rename to X or Y?' }),
      parseOther({ _tag: 'FixerDisagrees', run, said: null }),
      parseOther({ _tag: 'NothingProduced', run, said: null }),
      parseOther({
        _tag: 'ProposedEscalated',
        run,
        proposal: { _tag: 'BuildRed', output: 'FAIL' },
        because: { _tag: 'NotAsked' },
      }),
      parseOther({ _tag: 'CheckRefused', run, step: 'proposed', action: 'watch:ci', evidence: 'no', findings: [] }),
      parseOther({ _tag: 'MergeRefused', run, reason: 'dirty-base', raw: 'refused' }),
      parseOther({ _tag: 'BudgetExhausted', run, cause: 'out-of-turns', detail: 'ran out' }),
      parseOther({ _tag: 'AgentCrashed', run, step: 'implement', cause: 'crash', detail: 'crashed' }),
      parseOther({ _tag: 'SetupRefused', run, step: 'prepared', action: 'run:pnpm install', why: 'no network' }),
      parseOther({ _tag: 'AnswerUnreadable', run, step: 'review', action: 'agent:review', raw: 'garbled' }),
    ]

    it('no facts: Queued when declared, NotDeclared otherwise', () => {
      for (const reason of reasons) {
        expect(triageStatus(reason, noFacts, declaredTrue)).toEqual({ _tag: 'Queued' })
        expect(triageStatus(reason, noFacts, declaredFalse)).toEqual({ _tag: 'NotDeclared' })
      }
    })

    it('every WaitReason tag but the two NotNeeded ones is covered above', () => {
      const allTags = WaitReasonSchema.options.map((option) => option.shape._tag.value)
      const expected = new Set(
        allTags.filter(
          (tag) =>
            tag !== 'OwnQuestion' && tag !== 'SignoffRequired' && tag !== 'SatisfiedUnconfirmed' && tag !== 'AskLimit',
        ),
      )
      expect(otherTags).toEqual(expected)
    })
  })

  it('a result is Done whatever declared says now — a recipe that stops declaring triage does not hide a result already paid for', () => {
    const reason = parseReason({ _tag: 'FixerDisagrees', run, said: null })
    const facts: TriageFacts = { started: { attempt: 1, at: new Date('2026-09-01T00:00:00.000Z') }, result: advised }
    expect(triageStatus(reason, facts, declaredFalse)).toEqual({ _tag: 'Done', result: advised })
  })

  it('a started attempt with no result is Running or Interrupted even when declared is false', () => {
    const reason = parseReason({ _tag: 'FixerDisagrees', run, said: null })
    const facts: TriageFacts = {
      started: { attempt: 1, at: new Date('2026-09-01T00:00:00.000Z') },
      result: null,
    }
    expect(triageStatus(reason, facts, { declared: false, daemonStartedAt: null })).toEqual({ _tag: 'Running' })
    expect(
      triageStatus(reason, facts, { declared: false, daemonStartedAt: new Date('2026-09-02T00:00:00.000Z') }),
    ).toEqual({ _tag: 'Interrupted' })
  })

  it('started before daemonStartedAt is Interrupted, at or after it is Running, and a null daemonStartedAt is Running', () => {
    const reason = parseReason({
      _tag: 'CheckRefused',
      run,
      step: 'proposed',
      action: 'watch:ci',
      evidence: 'no',
      findings: [],
    })
    const daemonStartedAt = new Date('2026-09-02T00:00:00.000Z')
    const before: TriageFacts = { started: { attempt: 1, at: new Date('2026-09-01T00:00:00.000Z') }, result: null }
    const atSameInstant: TriageFacts = {
      started: { attempt: 1, at: new Date(daemonStartedAt.getTime()) },
      result: null,
    }

    expect(triageStatus(reason, before, { declared: true, daemonStartedAt })).toEqual({ _tag: 'Interrupted' })
    expect(triageStatus(reason, atSameInstant, { declared: true, daemonStartedAt })).toEqual({ _tag: 'Running' })
    expect(triageStatus(reason, atSameInstant, { declared: true, daemonStartedAt: null })).toEqual({ _tag: 'Running' })
  })
})

describe('WaitReason refuses what 0118 §1 rules out', () => {
  it('refuses a run on OwnQuestion', () => {
    // @ts-expect-error an OwnQuestion carries no run: it is asked before any run claims the item
    const withRun: WaitReason = { _tag: 'OwnQuestion', question: 'which design?', by: 'steven', run }
    void withRun
  })

  it('refuses MergeRefused{reason: "conflict"} — a conflict routes through proposed as a Proposal', () => {
    // @ts-expect-error conflict and verify-failed are excluded from MergeRefused.reason
    const value: WaitReason = { _tag: 'MergeRefused', run, reason: 'conflict', raw: 'CONFLICT ...' }
    void value
  })
})

describe('TriageResult refuses what 0118 §1 rules out', () => {
  const base = { cause: { _tag: 'WrongApproach' }, summary: 'the approach will not converge', want: null }

  it("refuses AnswerQuestion as advice — that choice is the person's own", () => {
    expect(TriageResultSchema.safeParse({ _tag: 'TriageAdvised', ...base, resolution: 'AnswerQuestion' }).success).toBe(
      false,
    )
  })

  it('refuses ContinueConflict as advice — a conflict is answered by a granted refusal fix (#591)', () => {
    expect(
      TriageResultSchema.safeParse({ _tag: 'TriageAdvised', ...base, resolution: 'ContinueConflict' }).success,
    ).toBe(false)
  })

  it("refuses an Approve object as advice — onSha is the person's to supply, not triage's", () => {
    expect(
      TriageResultSchema.safeParse({
        _tag: 'TriageAdvised',
        ...base,
        resolution: { _tag: 'Approve', onSha: 'sha-1' },
      }).success,
    ).toBe(false)
  })

  it('refuses a want past TRIAGE_TEXT_MAX', () => {
    expect(
      TriageResultSchema.safeParse({
        _tag: 'TriageAdvised',
        ...base,
        resolution: 'Requeue',
        want: 'x'.repeat(TRIAGE_TEXT_MAX + 1),
      }).success,
    ).toBe(false)
  })

  it('refuses a why on TriageAdvised — that field belongs to TriageFailed', () => {
    const value: TriageResult = {
      _tag: 'TriageAdvised',
      cause: { _tag: 'WrongApproach' },
      resolution: 'Requeue',
      summary: 'the approach will not converge',
      want: null,
      // @ts-expect-error TriageAdvised carries no why
      why: 'nope',
    }
    void value
  })
})

describe('continuationOf', () => {
  it('SignoffRequired: continues at its own step, waiving its own action', () => {
    const reason = parseReason({
      _tag: 'SignoffRequired',
      run,
      step: 'merge',
      action: 'human:land',
      question: 'land it?',
    })
    expect(continuationOf(reason, [])).toEqual({ step: 'merge', waive: 'human:land' })
  })

  it('CheckRefused: continues at its own step, waiving its own action', () => {
    const reason = parseReason({
      _tag: 'CheckRefused',
      run,
      step: 'proposed',
      action: 'watch:ci',
      evidence: 'the check failed',
      findings: [],
    })
    expect(continuationOf(reason, [])).toEqual({ step: 'proposed', waive: 'watch:ci' })
  })

  it('FixerDisagrees: continues at proposed, nothing waived', () => {
    const reason = parseReason({ _tag: 'FixerDisagrees', run, said: 'nothing here answers the finding' })
    expect(continuationOf(reason, [])).toEqual({ step: 'proposed', waive: null })
  })

  it('MergeRefused: continues at merge, nothing waived — the lane runs again', () => {
    const reason = parseReason({ _tag: 'MergeRefused', run, reason: 'dirty-base', raw: 'refused: dirty base' })
    expect(continuationOf(reason, [])).toEqual({ step: 'merge', waive: null })
  })

  it('ProposedEscalated{ReviewFindings}: continues at proposed, nothing waived', () => {
    const reason = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'ReviewFindings', findings: [] },
      because: { _tag: 'NotAsked' },
    })
    expect(continuationOf(reason, [])).toEqual({ step: 'proposed', waive: null })
  })

  it('ProposedEscalated{MergeRefused}: continues at merge, nothing waived', () => {
    const reason = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'MergeRefused', reason: 'dirty-base', output: 'refused' },
      because: { _tag: 'NotAsked' },
    })
    expect(continuationOf(reason, [])).toEqual({ step: 'merge', waive: null })
  })

  it('ProposedEscalated{CheckRefused}: waives the name the proposal itself carries, reading nothing off the run', () => {
    const reason = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'CheckRefused', from: 'merge', output: 'refused', action: 'watch:ci' },
      because: { _tag: 'NotAsked' },
    })
    // Empty `runOutcomes` on purpose — the whole point of #465's own fix is
    // that a proposal carrying its own `action` needs no run read at all,
    // unlike the fallback below.
    expect(continuationOf(reason, [])).toEqual({ step: 'merge', waive: 'watch:ci' })
  })

  /**
   * **The fallback, for a proposal persisted before `action` existed**
   * (#465) — `proposal.action` is `undefined`, so `continuationOf` falls
   * back to the run's own last `StepEnded` at that step, same as before
   * this field was added.
   */
  it('ProposedEscalated{CheckRefused} with no action of its own: falls back to the name read off the run', () => {
    const reason = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'CheckRefused', from: 'merge', output: 'refused' },
      because: { _tag: 'NotAsked' },
    })
    const runOutcomes: (StepOutcome & { runId: string })[] = [
      {
        runId: 'pass-1',
        step: 'merge',
        round: 0,
        actions: [
          {
            plugin: 'watch',
            name: 'watch:ci',
            onSha: 'sha-1',
            evidence: 'refused',
            yields: 'verdict',
            result: { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } },
          },
        ],
      },
    ]
    expect(continuationOf(reason, runOutcomes)).toEqual({ step: 'merge', waive: 'watch:ci' })
  })

  it("ProposedEscalated{CheckRefused} with no action of its own: null when the run's own outcomes say nothing", () => {
    const reason = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'CheckRefused', from: 'merge', output: 'refused' },
      because: { _tag: 'NotAsked' },
    })
    expect(continuationOf(reason, [])).toEqual({ step: 'merge', waive: null })
  })

  /**
   * **The bug this fallback used to have** (#465's blocker finding, part
   * a): the run's own *last* `StepEnded` at a step can be the merge-anyway
   * signoff `conduct.ts` appends after the step's own, named
   * `conductor:judge`/`conductor:unfixed` — never the check a `CheckRefused`
   * is actually about. Excluded here so the fallback still finds the real
   * check, even with no `action` to read directly.
   */
  it('ProposedEscalated{CheckRefused} with no action of its own: skips the synthetic conductor: signoff appended after the real check', () => {
    const reason = parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'CheckRefused', from: 'proposed', output: 'refused' },
      because: { _tag: 'NotAsked' },
    })
    const runOutcomes: (StepOutcome & { runId: string })[] = [
      {
        runId: 'pass-1',
        step: 'proposed',
        round: 0,
        actions: [
          {
            plugin: 'watch',
            name: 'tamper',
            onSha: 'sha-1',
            evidence: 'refused',
            yields: 'verdict',
            result: { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } },
          },
        ],
      },
      {
        runId: 'pass-1',
        step: 'proposed',
        round: 0,
        actions: [
          {
            plugin: 'conductor',
            name: 'conductor:judge',
            onSha: 'sha-1',
            evidence: 'merge anyway?',
            yields: 'signoff',
            result: { _tag: 'Completed', requested: { question: 'merge anyway?' } },
          },
        ],
      },
    ]
    expect(continuationOf(reason, runOutcomes)).toEqual({ step: 'proposed', waive: 'tamper' })
  })

  it('null exactly where allowedResolutions does not offer Approve', () => {
    const samples: WaitReason[] = [
      parseReason({ _tag: 'OwnQuestion', question: 'which design?', by: 'steven' }),
      parseReason({ _tag: 'AgentQuestion', run, step: 'implement', questions: [], said: 'rename to X or Y?' }),
      parseReason({ _tag: 'SignoffRequired', run, step: 'merge', action: 'human:land', question: 'land it?' }),
      parseReason({ _tag: 'FixerDisagrees', run, said: null }),
      parseReason({ _tag: 'NothingProduced', run, said: null }),
      parseReason({
        _tag: 'ProposedEscalated',
        run,
        proposal: { _tag: 'BuildRed', output: 'FAIL' },
        because: { _tag: 'NotAsked' },
      }),
      parseReason({ _tag: 'CheckRefused', run, step: 'proposed', action: 'watch:ci', evidence: 'no', findings: [] }),
      parseReason({ _tag: 'MergeRefused', run, reason: 'dirty-base', raw: 'refused' }),
      parseReason({ _tag: 'BudgetExhausted', run, cause: 'out-of-turns', detail: 'ran out' }),
      parseReason({ _tag: 'AgentCrashed', run, step: 'implement', cause: 'crash', detail: 'crashed' }),
      parseReason({ _tag: 'SetupRefused', run, step: 'prepared', action: 'run:pnpm install', why: 'no network' }),
      parseReason({ _tag: 'AnswerUnreadable', run, step: 'review', action: 'agent:review', raw: 'garbled' }),
    ]
    for (const reason of samples) {
      const offersApprove = allowedResolutions(reason).includes('Approve')
      expect(continuationOf(reason, []) !== null).toBe(offersApprove)
    }
  })
})

describe('waivedActionsAt', () => {
  /**
   * **The blocker finding this function exists to close**: two approvals,
   * each against a different wait at the same step, each naming a
   * different action — both have to come back, not only the one the
   * lifecycle's own `waitId` currently names.
   */
  it('accumulates every approval at the step, not only the most recent', () => {
    const tamperWait = parseReason({
      _tag: 'CheckRefused',
      run,
      step: 'proposed',
      action: 'tamper',
      evidence: 'package.json changed',
      findings: [],
    })
    const approvalWait = parseReason({
      _tag: 'SignoffRequired',
      run,
      step: 'proposed',
      action: 'approval',
      question: 'merge this?',
    })
    const waits = [
      { waitId: 'wait-1' as WaitId, reason: tamperWait, resolution: { _tag: 'Approve', onSha: 'sha-1' } as Resolution },
      {
        waitId: 'wait-2' as WaitId,
        reason: approvalWait,
        resolution: { _tag: 'Approve', onSha: 'sha-1' } as Resolution,
      },
    ]
    expect(waivedActionsAt(waits, [], 'pass-1', 'proposed')).toEqual([
      { name: 'tamper', waitId: 'wait-1' },
      { name: 'approval', waitId: 'wait-2' },
    ])
  })

  it('excludes a wait on a different run', () => {
    const reason = parseReason({ _tag: 'SignoffRequired', run, step: 'merge', action: 'human:land', question: '?' })
    const waits = [
      {
        waitId: 'wait-1' as WaitId,
        reason,
        resolution: { _tag: 'Approve', onSha: 'sha-1' } as Resolution,
      },
    ]
    expect(waivedActionsAt(waits, [], 'pass-other', 'merge')).toEqual([])
  })

  it('excludes a wait resolved some other way than Approve', () => {
    const reason = parseReason({ _tag: 'SignoffRequired', run, step: 'merge', action: 'human:land', question: '?' })
    const waits = [{ waitId: 'wait-1' as WaitId, reason, resolution: { _tag: 'StartNewAttempt' } as Resolution }]
    expect(waivedActionsAt(waits, [], 'pass-1', 'merge')).toEqual([])
  })

  it('excludes an approved wait whose own continuation lands on a different step', () => {
    const reason = parseReason({ _tag: 'SignoffRequired', run, step: 'merge', action: 'human:land', question: '?' })
    const waits = [
      { waitId: 'wait-1' as WaitId, reason, resolution: { _tag: 'Approve', onSha: 'sha-1' } as Resolution },
    ]
    expect(waivedActionsAt(waits, [], 'pass-1', 'proposed')).toEqual([])
  })

  it('keeps only the first approval naming a given action, when two name the same one', () => {
    const reason = parseReason({ _tag: 'SignoffRequired', run, step: 'merge', action: 'human:land', question: '?' })
    const waits = [
      { waitId: 'wait-1' as WaitId, reason, resolution: { _tag: 'Approve', onSha: 'sha-1' } as Resolution },
      { waitId: 'wait-2' as WaitId, reason, resolution: { _tag: 'Approve', onSha: 'sha-2' } as Resolution },
    ]
    expect(waivedActionsAt(waits, [], 'pass-1', 'merge')).toEqual([{ name: 'human:land', waitId: 'wait-1' }])
  })
})

describe('AgentCrashed{standing} (#654)', () => {
  const standingReason = WaitReasonSchema.parse({
    _tag: 'ProposedEscalated',
    run,
    proposal: {
      _tag: 'ReviewFindings',
      findings: [{ file: 'src/a.ts', line: 1, claim: 'wrong', failureScenario: 'empty input', severity: 'major' }],
    },
    because: { _tag: 'NotAsked' },
  })
  if (standingReason._tag === 'AgentCrashed') throw new Error('unreachable')
  const crash = (standing?: unknown): WaitReason =>
    WaitReasonSchema.parse({
      _tag: 'AgentCrashed',
      run,
      step: 'implement',
      cause: 'crash',
      detail: 'spend limit',
      ...(standing === undefined ? {} : { standing }),
    })
  const standing = { waitId: 'wait-1', reason: standingReason }

  it('offers the standing wait’s resolutions, with Requeue and Close once', () => {
    expect(allowedResolutions(crash(standing))).toEqual(allowedResolutions(standingReason))
    expect(allowedResolutions(crash(standing))).toContain('Approve')
    expect(allowedResolutions(crash(standing))).toContain('FixRefusal')
  })

  it('continues and waives exactly what the standing wait does', () => {
    expect(continuationOf(crash(standing), [])).toEqual(continuationOf(standingReason, []))
    expect(continuationOf(crash(standing), [])).not.toBeNull()
  })

  it('prefills nothing, and recommends the standing wait’s advice', () => {
    expect(recommendedResolution(crash(standing), { _tag: 'NotNeeded' })).toBeNull()
    expect(grantCriterion(crash(standing))).toEqual(grantCriterion(standingReason))
  })

  it('without standing, today’s row', () => {
    expect(allowedResolutions(crash())).toEqual(['EditBodyAndStartNewAttempt', 'StartNewAttempt', 'Close', 'RedoStep'])
    expect(continuationOf(crash(), [])).toBeNull()
  })

  it('a standing reason that is itself a crash is refused', () => {
    expect(() => crash({ waitId: 'wait-1', reason: crash(standing) })).toThrow()
  })

  describe('standingFor', () => {
    const resumed = { waitId: 'wait-1' as WaitId, reason: standingReason }
    const base = {
      reason: crash(),
      granted: true,
      onSha: 'sha-1',
      resumed,
      head: 'sha-1',
      wip: null,
      unpushed: false,
    }
    it('head unmoved: the resumed wait stands', () => {
      expect(standingFor(base)).toEqual({ waitId: 'wait-1', reason: standingReason })
    })
    it('one new commit: nothing stands', () => {
      expect(standingFor({ ...base, head: 'sha-2' })).toBeNull()
    })
    it('kept uncommitted work: nothing stands', () => {
      expect(standingFor({ ...base, wip: { sha: 'w' } })).toBeNull()
    })
    it('unpushed: nothing stands', () => {
      expect(standingFor({ ...base, unpushed: true })).toBeNull()
    })
    it('not a granted round: nothing stands', () => {
      expect(standingFor({ ...base, granted: false })).toBeNull()
    })
    it('not a crash: nothing stands', () => {
      expect(standingFor({ ...base, reason: standingReason })).toBeNull()
    })
    it('a resumed standing crash hands its own standing on', () => {
      const again = { waitId: 'wait-2' as WaitId, reason: crash(standing) }
      expect(standingFor({ ...base, resumed: again })).toEqual(standing)
    })
  })
})

describe('grantCriterion on a declined refusal fix (#935)', () => {
  const said = 'I am declining this finding and changed nothing.'
  const finding = {
    file: 'a.ts',
    line: 1,
    claim: 'c',
    failureScenario: 'when X then Y',
    severity: 'blocker',
  } as never
  const blank = { ...(finding as object), failureScenario: '  ' } as never
  const direct = (s: string | null) => parseReason({ _tag: 'FixerDisagrees', run, said: s })
  const proposed = (s: string | null) =>
    parseReason({
      _tag: 'ProposedEscalated',
      run,
      proposal: { _tag: 'FixerDisagrees', said: s },
      because: { _tag: 'NotAsked' },
    })
  const shapes = [
    ['direct', direct],
    ['proposed', proposed],
  ] as const

  for (const [name, make] of shapes) {
    describe(name, () => {
      it('briefs a review refusal’s findings, with the answer apart', () => {
        const got = grantCriterion(make(said), { key: 'review:cold', findings: [finding] })!
        expect(got.findings).toEqual([finding])
        expect(got.printed.detail).not.toContain(said)
        expect(got.printed.step).toBe('review')
        expect(got.declined).toBe(said)
      })
      it.each([
        ['no refusal', undefined],
        ['a null refusal', null],
        ['a build refusal', { key: 'build:pnpm', findings: [finding] }],
        ['blank scenarios', { key: 'review:cold', findings: [blank] }],
      ])('%s: no findings invented, and the brief says so', (_n, refusal) => {
        const got = grantCriterion(make(said), refusal)!
        expect(got.findings).toEqual([])
        expect(got.printed.detail).toMatch(/no recorded review finding/)
        expect(got.printed.detail).not.toContain(said)
        expect(got.declined).toBe(said)
      })
      it('nothing said: no criterion, whatever the refusal', () => {
        expect(grantCriterion(make(null), { key: 'review:cold', findings: [finding] })).toBeNull()
        expect(grantCriterion(make(null))).toBeNull()
      })
      it('the offer is unchanged', () => {
        expect(allowedResolutions(make(said))).toContain('FixRefusal')
        expect(allowedResolutions(make(null))).not.toContain('FixRefusal')
      })
    })
  }
})

describe('adviceResolution', () => {
  const tags = ResolutionSchema.options.map((o) => o.shape._tag.value as string)

  it.each(['Approve', 'GrantFixRound', 'Requeue', 'EditBodyAndRequeue', 'Split', 'Close'] as const)(
    'maps %s to a member of Resolution',
    (advice) => {
      expect(tags).toContain(adviceResolution(advice))
    },
  )

  it('names the three advices whose resolution is spelled differently', () => {
    expect(adviceResolution('GrantFixRound')).toBe('FixRefusal')
    expect(adviceResolution('Requeue')).toBe('StartNewAttempt')
    expect(adviceResolution('EditBodyAndRequeue')).toBe('EditBodyAndStartNewAttempt')
  })

  it('maps an advice with no differently named resolution to the one of the same name', () => {
    for (const same of ['Approve', 'Split', 'Close'] as const) expect(adviceResolution(same)).toBe(same)
  })
})
