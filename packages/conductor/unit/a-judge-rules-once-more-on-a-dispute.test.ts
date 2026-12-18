/**
 * **An agent that disputes the line a judge gave it is answered by the same judge, once more** (#1827, 0108 §25): the
 * prompt holds every failed line, with the disputed lines' first ruling and the objection beside them; the count of lines
 * ruled twice (every line the second ruling answered) is read off the log and survives a snapshot; and a line already ruled twice is never offered to a judge, whatever it
 * would have said.
 */
import {
  attemptReducer,
  decideRoute,
  offerFor,
  Proposal,
  reduceAttempt,
  type JudgeReply,
  type Spent,
} from '@lingtai/domain'
import { makeStream } from '@lingtai/domain/test/support'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { AcceptanceMaterial, Judging } from '../src/attempt-steps.ts'
import { continuationSpent } from '../src/conduct.ts'
import { judgePrompt, linesIn } from '../src/judge-agent.ts'
import { replyFor } from '../src/proposed-route.ts'

const policy = { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 }
const OUTPUT = 'cases/1.md:12  the column is Merged  — it said Open\n  use case: A closed PR (line 10)'

const RED_KEY = 'A closed PR\nthe column is Merged'

const dispute = (tag: 'ImplementerDisagrees' | 'CasesDisagrees', sentence = 'the column is Merged') =>
  Proposal.parse({
    _tag: tag,
    output: OUTPUT,
    objection: 'OBJECTION-IN-ITS-OWN-WORDS',
    lines: [
      {
        line: 12,
        cause: tag === 'CasesDisagrees' ? 'cases' : 'code',
        why: 'FIRST-RULING-WHY',
        sentence,
        key: sentence,
      },
    ],
  })

const material: AcceptanceMaterial = {
  observedOn: [],
  header: '',
  environment: null,
  lines: [
    {
      line: 12,
      useCase: 'A closed PR',
      caseKey: '',
      stepIndex: -1,
      step: 'the column is Merged',
      translation: 'check: text "Merged"',
      message: 'it said Open',
      screenshot: null,
      seedLog: null,
      seedLogUnread: null,
    },
  ],
  body: 'THE-TICKET-BODY',
  diff: 'THE-DIFF-LINE',
}

describe('the prompt a judge is given to rule once more (#1827)', () => {
  const on = (when: 'implementer-disagrees' | 'cases-disagrees'): Judging => ({
    when,
    offering: ['implement', 'waiting'],
    findings: [],
    evidence: OUTPUT,
    questions: [],
    acceptance: material,
    dispute: {
      by: when === 'cases-disagrees' ? 'cases-agent' : 'implementer',
      lines: [{ line: 12, cause: 'code', why: 'FIRST-RULING-WHY' }],
      objection: 'OBJECTION-IN-ITS-OWN-WORDS',
    },
  })

  it.each(['implementer-disagrees', 'cases-disagrees'] as const)(
    '%s holds the disputed line, the first ruling and the objection, and says it is the last',
    (when) => {
      const prompt = judgePrompt(on(when))
      expect(prompt).toContain('the column is Merged')
      expect(prompt).toContain('FIRST-RULING-WHY')
      expect(prompt).toContain('OBJECTION-IN-ITS-OWN-WORDS')
      expect(prompt).toContain('THE-TICKET-BODY')
      expect(prompt).toContain('last ruling')
      expect(prompt).toContain(when === 'cases-disagrees' ? 'cases agent' : 'implementer')
    },
  )

  it('offers no `flaky`, since no rerun of the build is on offer to a second ruling', () => {
    expect(judgePrompt(on('implementer-disagrees'))).not.toContain('`flaky`')
  })

  it('holds an answer to every failed line, as the first ruling was', () => {
    const moved = { lines: [{ line: 12, cause: 'cases', why: 'the sentence is wrong', tooling: null }] }
    expect(linesIn(null, moved, [12], ['code', 'cases', 'tooling'], material.lines)).toMatchObject({
      lines: [{ line: 12, cause: 'cases' }],
    })
    expect(linesIn(null, moved, [12, 15], ['code', 'cases', 'tooling'], material.lines)).toMatchObject({
      unreadable: {},
    })
  })
})

describe('a line is ruled a second time once, and never offered a third (#1827)', () => {
  const stub = (calls: Judging[]) => (on: Judging) =>
    Effect.sync(() => {
      calls.push(on)
      return { lines: [{ line: 12, cause: 'code' as const, why: 'kept' }], named: 'x', why: 'w' }
    })

  it('asks the judge for a line disputed for the first time, with the objection in front of it', () => {
    const calls: Judging[] = []
    const offer = offerFor(dispute('ImplementerDisagrees'), policy, { rounds: 1, newAttempts: 0 })
    const reply = Effect.runSync(replyFor(offer, { findings: [], evidence: OUTPUT }, stub(calls)))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      when: 'implementer-disagrees',
      dispute: { by: 'implementer', objection: 'OBJECTION-IN-ITS-OWN-WORDS' },
    })
    expect(calls[0]!.offering).not.toContain('build')
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'fix-lines', judged: true })
  })

  it('pays no judge for a line already ruled a second time, whatever it would have said', () => {
    const calls: Judging[] = []
    const spent: Spent = { rounds: 2, newAttempts: 0, reRuled: ['the column is Merged'] }
    for (const tag of ['ImplementerDisagrees', 'CasesDisagrees'] as const) {
      const offer = offerFor(dispute(tag), policy, spent)
      const reply = Effect.runSync(replyFor(offer, { findings: [], evidence: OUTPUT }, stub(calls)))
      expect(reply).toEqual({ _tag: 'NotAsked' })
    }
    expect(calls).toEqual([])
  })

  it('goes to a person where the judge answers tooling, whoever disputed', () => {
    const offer = offerFor(dispute('CasesDisagrees'), policy, { rounds: 1, newAttempts: 0 })
    const reply = Effect.runSync(
      replyFor(offer, { findings: [], evidence: OUTPUT }, () =>
        Effect.succeed({
          lines: [{ line: 12, cause: 'tooling' as const, why: 'the seed refused' }],
          named: 'x',
          why: 'w',
        }),
      ),
    )
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'hand-to-person' })
  })

  it('with no judge declared for it, is a person, as a `fixer-disagrees` is', () => {
    const offer = offerFor(dispute('ImplementerDisagrees'), policy, { rounds: 1, newAttempts: 0 })
    const reply: JudgeReply | unknown = Effect.runSync(
      replyFor(offer, { findings: [], evidence: OUTPUT }, () => Effect.succeed({ noJudge: true as const })),
    )
    expect(reply).toEqual({ _tag: 'NotAsked' })
  })
})

describe('the lines ruled twice are read off the log, and survive a snapshot (#1827)', () => {
  const routed = (event: ReturnType<typeof makeStream>, proposal: Proposal, spent: Spent) => {
    const offer = offerFor(proposal, policy, spent)
    const reply = { _tag: 'Selected', candidate: 'fix-lines', why: 'w' } as const
    return event('ProposalRouted', {
      runId: 'pass-1827',
      offer: { ...offer, ended: null },
      reply,
      decision: decideRoute(offer, reply),
    })
  }

  it('folds the sentences of every route whose proposal is a dispute, once each', () => {
    const event = makeStream('pass-1827')
    const run = reduceAttempt([
      routed(event, dispute('ImplementerDisagrees'), { rounds: 1, newAttempts: 0 }),
      routed(event, dispute('CasesDisagrees', 'another sentence'), { rounds: 2, newAttempts: 0 }),
      routed(event, dispute('ImplementerDisagrees'), { rounds: 3, newAttempts: 0 }),
    ])
    // Every failed line of the red the second judge answered is spent, and the disputed lines' own keys with them.
    const spent = [RED_KEY, 'the column is Merged', 'another sentence']
    expect(run.reRuled).toEqual(spent)
    expect(continuationSpent(run).reRuled).toEqual(spent)
  })

  it('is kept from the visit that was started when the route that ruled it was never appended', () => {
    // The route is the best-effort append, made after the walk; a visit's own `StepStarted` is durable before the agent runs.
    // The second ruling's route is lost and the cases agent hits its account limit: the log holds only the visit.
    const event = makeStream('pass-1827')
    const run = reduceAttempt([
      event('StepStarted', {
        runId: 'pass-1827',
        step: 'implement',
        round: 2,
        lineRound: {
          role: 'cases',
          lines: [{ line: 12, cause: 'cases', why: 'second ruling' }],
          ruled: ['the column is Merged'],
        },
      }),
    ])
    expect(run.reRuled).toEqual(['the column is Merged'])
    const offer = offerFor(dispute('ImplementerDisagrees'), policy, {
      rounds: 2,
      newAttempts: 0,
      reRuled: continuationSpent(run).reRuled,
    })
    expect(offer.available.map((c) => c.id)).toEqual(['hand-to-person'])
  })

  it('a visit of a first ruling records no line as ruled twice', () => {
    const event = makeStream('pass-1827')
    const run = reduceAttempt([
      event('StepStarted', {
        runId: 'pass-1827',
        step: 'implement',
        round: 1,
        lineRound: { role: 'code', lines: [{ line: 12, cause: 'code', why: 'first ruling' }] },
      }),
    ])
    expect(run.reRuled).toBeUndefined()
  })

  it('is absent where no route was a dispute', () => {
    const event = makeStream('pass-1827')
    const run = reduceAttempt([
      routed(event, Proposal.parse({ _tag: 'AcceptanceRed', output: OUTPUT }), { rounds: 0, newAttempts: 0 }),
    ])
    expect(run.reRuled).toBeUndefined()
    expect(continuationSpent(run).reRuled).toEqual([])
  })

  it('is kept by a snapshot at version 23, and a version-22 snapshot is void', () => {
    const event = makeStream('pass-1827')
    const run = reduceAttempt([routed(event, dispute('ImplementerDisagrees'), { rounds: 1, newAttempts: 0 })])
    expect(attemptReducer.version).toBe(23)
    expect(attemptReducer.decode(attemptReducer.encode(run)).reRuled).toEqual([RED_KEY, 'the column is Merged'])
  })
})
