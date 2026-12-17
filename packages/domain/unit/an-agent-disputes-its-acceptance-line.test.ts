/**
 * #1827, 0108 §18, §25: an agent given a line of a red acceptance that disputes it is `ImplementerDisagrees` or
 * `CasesDisagrees`, read from the visit's role as the log records it. The judge rules once more, and a line ruled twice is
 * never offered to a judge again.
 */
import { describe, expect, it } from 'vitest'

import { Action, StepOutcome } from '../src/action.ts'
import { disputeOf, nextOf, nextOfIn, type SplitVisit } from '../src/attempt-next.ts'
import { offerFor } from '../src/failure/respond.ts'
import { judgeWhenOfTag, Proposal } from '../src/proposal.ts'
import { redLineKey, ruledKeysOf } from '../src/verify-evidence.ts'
import { grantCriterion } from '../src/wait.ts'

const run = { runId: 'pass-1827' }
const policy = { refusalFixes: 3, newAttempts: 1, conflictResolutions: 3 }

/** What `evidenceOfRed` writes for two failing lines: the step's own line is the number a judge names. */
const RED = [
  'cases.md:3  the page says Hello  — expected "Hello", saw nothing',
  '  use case: Greeting (line 1)',
  'cases.md:7  the total is 12  — expected 12, saw 11',
  '  use case: Totals (line 5)',
].join('\n')

const visit = (role: 'code' | 'cases', lines: readonly (3 | 7)[]): SplitVisit => ({
  role,
  output: RED,
  lines: lines.map((line) => ({
    line,
    cause: role,
    why: line === 3 ? 'the sentence is right and the product does not do it' : 'the translation is wrong',
  })),
})

const base = { onSha: 'sha-1', evidence: '' }
/** The implementer's `Disputed`, naming the acceptance-file lines it disputes (a visit of a split round offers those). */
const disputing = (...indexes: number[]) =>
  Action.parse({
    ...base,
    plugin: 'agent',
    name: 'write the change',
    yields: 'commit',
    result: {
      _tag: 'Completed',
      head: null,
      question: null,
      outcome: { _tag: 'Disputed', findings: indexes.map((index) => ({ index, why: `line ${index} is not mine` })) },
    },
  })
const disputed = disputing(3)
const cases = (answer: unknown) =>
  Action.parse({
    ...base,
    plugin: 'acceptance',
    name: 'the cases',
    yields: 'design',
    result: { _tag: 'Drafted', design: { document: '' }, reviewed: { round: 1, answer } },
  })
const implementing = (actions: Action[]) => StepOutcome.parse({ step: 'implement', round: 1, actions })

describe('who disputes an acceptance line', () => {
  it("the implementer's Disputed in a split round's code visit is ImplementerDisagrees, with its lines and their first ruling", () => {
    const proposal = disputeOf(implementing([disputed]), visit('code', [3]))
    expect(proposal).toEqual({
      _tag: 'ImplementerDisagrees',
      output: RED,
      objection: 'line 3: line 3 is not mine',
      lines: [
        {
          line: 3,
          cause: 'code',
          why: 'the sentence is right and the product does not do it',
          sentence: 'the page says Hello',
          key: 'Greeting\nthe page says Hello',
        },
      ],
    })
    expect(Proposal.safeParse(proposal).success).toBe(true)
  })

  it('only the lines the implementer names are disputed: 3 and 7 given, 3 disputed, and 7 stays unspent', () => {
    const proposal = disputeOf(implementing([disputing(3)]), visit('code', [3, 7]))
    expect(proposal).toMatchObject({
      _tag: 'ImplementerDisagrees',
      objection: 'line 3: line 3 is not mine',
      lines: [{ line: 3, key: 'Greeting\nthe page says Hello' }],
    })
    expect(proposal !== null && 'lines' in proposal ? proposal.lines : []).toHaveLength(1)
    // Naming both disputes both, and naming only 7 disputes 7.
    expect(disputeOf(implementing([disputing(3, 7)]), visit('code', [3, 7]))).toMatchObject({
      lines: [{ line: 3 }, { line: 7 }],
    })
    expect(disputeOf(implementing([disputing(7)]), visit('code', [3, 7]))).toMatchObject({ lines: [{ line: 7 }] })
    // A number that is none of the visit's own lines disputes nothing.
    expect(disputeOf(implementing([disputing(1)]), visit('code', [3, 7]))).toBeNull()
  })

  it("only the visit's own lines are disputed: the other owner's stay with the judge's first ruling", () => {
    const both: SplitVisit = {
      role: 'code',
      output: RED,
      lines: [
        { line: 3, cause: 'code', why: 'a' },
        { line: 7, cause: 'cases', why: 'b' },
      ],
    }
    const proposal = disputeOf(implementing([disputed]), both)
    expect(proposal).toMatchObject({ _tag: 'ImplementerDisagrees', lines: [{ line: 3 }] })
  })

  it("the cases agent's own stand is CasesDisagrees, with its words", () => {
    const proposal = disputeOf(
      implementing([cases({ _tag: 'stand', why: 'the ticket says 12', disputed: true })]),
      visit('cases', [7]),
    )
    expect(proposal).toMatchObject({
      _tag: 'CasesDisagrees',
      objection: 'the ticket says 12',
      lines: [{ line: 7, sentence: 'the total is 12' }],
    })
  })

  it("a stand a person's cases, an unreadable reply or a refused change recorded is no dispute", () => {
    const stand = cases({ _tag: 'stand', why: 'a person committed cases meanwhile' })
    expect(disputeOf(implementing([stand]), visit('cases', [7]))).toBeNull()
    // The cases visit passes, and the round goes on as it did before this existed.
    expect(nextOfIn(implementing([stand]), run, visit('cases', [7]))).toEqual({ _tag: 'Advance', to: 'build' })
  })

  it('a change by the cases agent is no dispute', () => {
    const change = cases({ _tag: 'change', edits: [{ line: 7, now: 'the total is 11', quote: 'the total is 11' }] })
    expect(disputeOf(implementing([change]), visit('cases', [7]))).toBeNull()
  })

  it("a Disputed in the cases agent's visit, or a stand in the implementer's, is not that role's dispute", () => {
    expect(disputeOf(implementing([disputed]), visit('cases', [7]))).toBeNull()
    expect(disputeOf(implementing([cases({ _tag: 'stand', why: 'x', disputed: true })]), visit('code', [3]))).toBeNull()
  })

  it('with no split visit, an implementer disputing an acceptance red the cases agent stood by is ImplementerDisagrees, and a person answers it', () => {
    const o = implementing([disputed, cases({ _tag: 'stand', why: 'the ticket says Hello' })])
    const next = nextOfIn(o, run, null)
    expect(next).toMatchObject({ _tag: 'Propose', proposal: { _tag: 'ImplementerDisagrees', lines: [] } })
    const proposal = next._tag === 'Propose' ? next.proposal : null
    expect(proposal).not.toBeNull()
    expect(Proposal.safeParse(proposal).success).toBe(true)
    expect(judgeWhenOfTag('ImplementerDisagrees')).toBe('implementer-disagrees')
    // Nothing to rule on a second time: the offer is a person's, and no judge is paid.
    expect(offerFor(proposal!, policy, { rounds: 1, newAttempts: 0 }).available.map((c) => c.id)).toEqual([
      'hand-to-person',
    ])
  })

  it('with no split visit, the dispute keeps the red it was bought for, so a person may still grant a fix round on it', () => {
    const o = implementing([disputed, cases({ _tag: 'stand', why: 'the ticket says Hello' })])
    const next = nextOfIn(o, run, null, RED)
    expect(next).toMatchObject({ _tag: 'Propose', proposal: { _tag: 'ImplementerDisagrees', output: RED } })
    const proposal = next._tag === 'Propose' ? next.proposal : null
    const criterion = grantCriterion({ _tag: 'ProposedEscalated', proposal } as never)
    expect(criterion).not.toBeNull()
    expect(criterion!.printed.detail).toContain(RED)
    // A restart that lost the output still has the objection as the criterion.
    const lost = nextOfIn(o, run, null)
    expect(
      grantCriterion({ _tag: 'ProposedEscalated', proposal: lost._tag === 'Propose' ? lost.proposal : null } as never),
    ).not.toBeNull()
  })

  it('with no split visit, a cases agent that changed the cases is no dispute', () => {
    const change = cases({ _tag: 'change', edits: [{ line: 7, now: 'the total is 11', quote: 'the total is 11' }] })
    expect(disputeOf(implementing([disputed, change]), null)).toBeNull()
  })

  it('a Disputed outside a split round is still FixerDisagrees', () => {
    const o = implementing([disputed])
    expect(nextOfIn(o, run, null)).toEqual(nextOf(o, run))
    expect(nextOfIn(o, run, null)).toMatchObject({ _tag: 'Propose', proposal: { _tag: 'FixerDisagrees' } })
  })

  it('two use cases that share a sentence are told apart by the key their lines carry', () => {
    const twice = [
      'cases.md:3  check: no error is shown  — saw an error',
      '  use case: Saving (line 1)',
      'cases.md:9  check: no error is shown  — saw an error',
      '  use case: Deleting (line 7)',
    ].join('\n')
    const keys = ([3, 9] as const).map((line) => {
      const p = disputeOf(implementing([disputing(line)]), {
        role: 'code',
        output: twice,
        lines: [{ line, cause: 'code', why: 'w' }],
      })
      return p !== null && 'lines' in p ? p.lines[0]!.key : null
    })
    expect(keys[0]).not.toBeNull()
    expect(keys[0]).not.toBe(keys[1])
  })

  it('one use case and sentence at two line numbers is one key, however many lines it stands on (the operator, 2026-12-17)', () => {
    const same = [
      'cases.md:3  check: no error is shown  — saw an error',
      '  use case: Saving (line 1)',
      'cases.md:5  check: no error is shown  — saw an error',
      '  use case: Saving (line 1)',
      'cases.md:9  check: no error is shown  — saw an error',
      '  use case: Saving (line 7)',
    ].join('\n')
    const keys = ([3, 5, 9] as const).map((line) => {
      const p = disputeOf(implementing([disputing(line)]), {
        role: 'code',
        output: same,
        lines: [{ line, cause: 'code', why: 'w' }],
      })
      return p !== null && 'lines' in p ? p.lines[0]!.key : null
    })
    expect(keys[0]).not.toBeNull()
    expect(new Set(keys).size).toBe(1)
  })

  it('a line keeps its key when its twin stops failing or the cases agent renumbers it', () => {
    const keyIn = (output: string, line: number) => {
      const p = disputeOf(implementing([disputing(line)]), {
        role: 'code',
        output,
        lines: [{ line, cause: 'code', why: 'w' }],
      })
      return p !== null && 'lines' in p ? p.lines[0]!.key : null
    }
    const head = (line: number, uc: number) =>
      [`cases.md:${line}  check: no error is shown  — saw an error`, `  use case: Saving (line ${uc})`].join('\n')
    const both = [head(3, 1), head(9, 7)].join('\n')
    // The twin stops failing, or the lines above are deleted or inserted: the line is still its use case and its sentence.
    expect(keyIn(head(9, 7), 9)).toBe(keyIn(both, 9))
    expect(keyIn(head(3, 1), 3)).toBe(keyIn(both, 3))
    expect(keyIn(head(3, 1), 3)).toBe(keyIn(head(9, 7), 9))
    expect(keyIn(head(15, 13), 15)).toBe(keyIn(both, 3))
  })

  it('a dispute of a round at another step is not read as one', () => {
    const o = StepOutcome.parse({ step: 'review', round: 1, actions: [] })
    expect(disputeOf(o, visit('code', [3]))).toBeNull()
  })

  it('each is answered under its own reason, and by a person where no judge is declared', () => {
    expect(judgeWhenOfTag('ImplementerDisagrees')).toBe('implementer-disagrees')
    expect(judgeWhenOfTag('CasesDisagrees')).toBe('cases-disagrees')
  })
})

describe('a second ruling answers every failed line, so every failed line is spent by it (#1827)', () => {
  it('counts every line of the red it was about, and the disputed lines own keys', () => {
    expect(ruledKeysOf(RED, [])).toEqual(['Greeting\nthe page says Hello', 'Totals\nthe total is 12'])
    expect(ruledKeysOf(RED, [{ key: 'line 40' }])).toEqual([
      'Greeting\nthe page says Hello',
      'Totals\nthe total is 12',
      'line 40',
    ])
  })

  it("a dispute of line 3 spends line 7 too: a later dispute of line 7 is a person's", () => {
    const first = disputeOf(implementing([disputing(3)]), visit('code', [3, 7]))
    if (first?._tag !== 'ImplementerDisagrees') throw new Error('expected a dispute')
    const keys = ruledKeysOf(first.output, first.lines)
    expect(keys).toContain('Totals\nthe total is 12')
    const later = disputeOf(implementing([cases({ _tag: 'stand', why: 'x', disputed: true })]), visit('cases', [7]))!
    expect(offerFor(later, policy, { rounds: 1, newAttempts: 0, reRuled: keys }).available.map((c) => c.id)).toEqual([
      'hand-to-person',
    ])
  })

  it('redLineKey is a use case and a sentence: the same at two numbers is one, the same sentence in two use cases is two', () => {
    const at = (line: number, useCase: string) => ({ useCase, step: 'check: it is shown', stepLine: line }) as never
    expect(redLineKey(at(3, 'Saving'), 3)).toBe(redLineKey(at(9, 'Saving'), 9))
    expect(redLineKey(at(3, 'Saving'), 3)).not.toBe(redLineKey(at(3, 'Deleting'), 3))
    expect(redLineKey(undefined, 12)).toBe('line 12')
  })
})

describe('the offer for a dispute: once per line per attempt (#1827)', () => {
  const dispute = (keys: string[], tag: 'ImplementerDisagrees' | 'CasesDisagrees' = 'ImplementerDisagrees') =>
    Proposal.parse({
      _tag: tag,
      output: RED,
      objection: 'not mine',
      lines: keys.map((key, i) => ({ line: i + 1, cause: 'code', why: 'w', sentence: key, key })),
    })

  it('offers fix-lines and a person, and no rerun-cases, while every line is new', () => {
    for (const tag of ['ImplementerDisagrees', 'CasesDisagrees'] as const) {
      const offer = offerFor(dispute(['the page says Hello'], tag), policy, { rounds: 0, newAttempts: 0 })
      expect(offer.available.map((c) => c.id)).toEqual(['fix-lines', 'hand-to-person'])
    }
  })

  it('offers nothing but a person once any disputed line was already ruled a second time', () => {
    const spent = { rounds: 1, newAttempts: 0, reRuled: ['the page says Hello'] }
    expect(offerFor(dispute(['the page says Hello']), policy, spent).available.map((c) => c.id)).toEqual([
      'hand-to-person',
    ])
  })

  it('hands a dispute that mixes new and old lines to a person, as a whole', () => {
    const spent = { rounds: 1, newAttempts: 0, reRuled: ['the page says Hello'] }
    const offer = offerFor(dispute(['the page says Hello', 'the total is 12']), policy, spent)
    expect(offer.available.map((c) => c.id)).toEqual(['hand-to-person'])
  })

  it('is spent by a line, and not by another: a line renamed by the cases agent is a new one', () => {
    const spent = { rounds: 1, newAttempts: 0, reRuled: ['the page says Hello'] }
    expect(offerFor(dispute(['the page says Hello there']), policy, spent).available.map((c) => c.id)).toEqual([
      'fix-lines',
      'hand-to-person',
    ])
  })

  it('a sentence two use cases share is two lines: one ruled twice leaves the other its ruling', () => {
    const shared = 'check: no error is shown'
    const spent = { rounds: 1, newAttempts: 0, reRuled: [`Saving\n${shared}`] }
    expect(offerFor(dispute([`Deleting\n${shared}`]), policy, spent).available.map((c) => c.id)).toEqual([
      'fix-lines',
      'hand-to-person',
    ])
    expect(offerFor(dispute([`Saving\n${shared}`]), policy, spent).available.map((c) => c.id)).toEqual([
      'hand-to-person',
    ])
  })

  it('leaves a person where refusalFixes is spent', () => {
    const offer = offerFor(dispute(['the page says Hello']), policy, { rounds: 3, newAttempts: 0 })
    expect(offer.available.map((c) => c.id)).toEqual(['hand-to-person'])
    expect(offer.unavailable.map((c) => c.id)).toEqual(['fix-lines'])
  })

  it('offers nothing for a dispute that names no line', () => {
    expect(offerFor(dispute([]), policy, { rounds: 0, newAttempts: 0 }).available.map((c) => c.id)).toEqual([
      'hand-to-person',
    ])
  })
})
