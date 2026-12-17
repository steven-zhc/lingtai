/**
 * **A fix round a judge split by line is known again after an account limit cut its visit off** (#1825, 0108 §25): the
 * judge's answer is on the cut-off visit's own `StepStarted` and the refusal it read is the `build`'s `StepEnded`, so
 * neither depends on the route's best-effort append, and the cases agent's first place survives the stop.
 */
import { Action, StepOutcome, flakyOwedOf, type Envelope } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { continuationSpent, lineRoundOf, lineRoundResumedAt } from '../src/conduct.ts'

const build = (output: string): Envelope =>
  ({
    type: 'StepEnded',
    data: {
      runId: 'r',
      outcome: StepOutcome.parse({
        step: 'build',
        round: 0,
        actions: [
          Action.parse({
            plugin: 'verify',
            name: 'acceptance',
            onSha: 'sha',
            evidence: output,
            yields: 'verdict',
            result: { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } },
          }),
        ],
      }),
    },
  }) as unknown as Envelope
const started = (lineRound?: unknown): Envelope =>
  ({
    type: 'StepStarted',
    data: { runId: 'r', step: 'implement', round: 1, ...(lineRound ? { lineRound } : {}) },
  }) as unknown as Envelope

const lines = [
  { line: 12, cause: 'cases', why: 'the sentence is wrong' },
  { line: 15, cause: 'code', why: 'the pill is never muted' },
]

describe('the split round a stop cut off, read back off the log (#1825)', () => {
  it("is the cut-off visit's owner, the judge's whole answer and the refusal it read", () => {
    expect(lineRoundOf([build('cases/1.md:12  a  — b'), started({ role: 'cases', lines })], 'r')).toEqual({
      role: 'cases',
      lines,
      output: 'cases/1.md:12  a  — b',
    })
  })

  it('is null for a round that was not split, so the ordinary pipeline runs', () => {
    expect(lineRoundOf([build('x'), started()], 'r')).toBeNull()
  })

  it('is the latest visit of `implement`, never an earlier split round', () => {
    expect(lineRoundOf([build('x'), started({ role: 'cases', lines }), started()], 'r')).toBeNull()
  })

  it('is null where the refusal cannot be read back', () => {
    expect(lineRoundOf([started({ role: 'code', lines })], 'r')).toBeNull()
  })
})

describe('the flaky rerun an attempt has taken is carried into its continuation (#1825)', () => {
  it('reads it off the StepRedone alone, whether or not the route was appended', () => {
    const run = { implementRound: 1, casesReruns: 1, stepRedos: 1 } as Parameters<typeof continuationSpent>[0]
    expect(continuationSpent(run).casesReruns).toBe(1)
  })
})

describe('a rerun of the cut-off step carries the split round, whoever asked for it (#1825)', () => {
  const events = [build('cases/1.md:12  a  — b'), started({ role: 'cases', lines })]

  it('is the round where the step is `implement`', () => {
    expect(lineRoundResumedAt('implement', events, 'r')).toEqual({
      lineRound: { role: 'cases', lines, output: 'cases/1.md:12  a  — b' },
    })
  })

  it('is nothing for another step, or where no round was split', () => {
    expect(lineRoundResumedAt('review', events, 'r')).toEqual({})
    expect(lineRoundResumedAt('implement', [build('x'), started()], 'r')).toEqual({})
  })
})

describe('a flaky line is still owed across repeated questions (#1825)', () => {
  const flaky = { role: 'code', lines: [{ line: 3, cause: 'flaky', why: 'times out' }] }
  const buildStarted = { type: 'StepStarted', data: { runId: 'r', step: 'build', round: 1 } } as unknown as Envelope

  it('is read past the answered continuations, which carry no lineRound of their own', () => {
    expect(flakyOwedOf([build('x'), started(flaky), started(), started()])).toBe(true)
  })

  it('is owed where the release and RedoStep read the log, though they restore no split visit (#1830)', () => {
    const log = [build('x'), started(flaky), started()]
    expect(flakyOwedOf(log)).toBe(true)
    expect(lineRoundResumedAt('implement', log, 'r')).toEqual({})
  })

  it('is not owed once the build has begun, nor for a round with no flaky line', () => {
    expect(flakyOwedOf([build('x'), started(flaky), buildStarted, started()])).toBe(false)
    expect(flakyOwedOf([build('x'), started({ role: 'code', lines }), started()])).toBe(false)
  })
})
