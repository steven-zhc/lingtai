/**
 * **A layout check on a page whose stylesheet did not load is not tested, and that is neither red nor green** (#2001,
 * ADR 0134 §2): a red followed by *not tested* on the rerun stands and is not asked about as a flake, and a run that
 * passed says what it could not test.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import {
  makeVerifyAction,
  type VerifyPortDeps,
  type VerifyRunAnswer,
  type VerifyRunSpec,
  type VerifyStepRead,
  type VerifyUseCaseRead,
} from '../src/verify-action.ts'

const CASES = '# t\n\n## a\n- open the board\n'
const WHY = 'cannot be tested: the stylesheet https://cdn.example/bootstrap.css did not load'
const ALIGN = 'check: align left of the title and the logo'

const useCase = (status: 'passed' | 'failed', steps: VerifyStepRead[], title = 'a'): VerifyUseCaseRead => ({
  name: title,
  line: 3,
  status,
  message: null,
  steps,
})
const redStep: VerifyStepRead = {
  line: 5,
  name: ALIGN,
  status: 'failed',
  message: 'left of "the title" is 40, left of "the logo" is 16',
  screenshot: null,
}
const untested: VerifyStepRead = {
  line: 5,
  name: ALIGN,
  status: 'skipped',
  message: WHY,
  notTested: WHY,
  screenshot: null,
}
const open: VerifyStepRead = { line: 4, name: 'do: open /x', status: 'passed', message: null, screenshot: null }
const text: VerifyStepRead = {
  line: 6,
  name: 'check: the title = "x"',
  status: 'passed',
  message: null,
  screenshot: null,
}

function build(answers: VerifyRunAnswer[]) {
  const ran: VerifyRunSpec[] = []
  const asked: unknown[] = []
  const deps: VerifyPortDeps = {
    readCases: (path) =>
      Effect.succeed(path.endsWith('cases.steps.json') ? { _tag: 'Absent' } : { _tag: 'Text', text: CASES }),
    run: (spec) => {
      ran.push(spec)
      return Effect.succeed(answers[ran.length - 1] ?? answers.at(-1)!)
    },
    brief: false,
    attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    issue: '2001',
    flaky: (q) => {
      asked.push(q)
      return Effect.succeed({ passed: true, findings: [] })
    },
  }
  return { action: makeVerifyAction({ name: 'verify', environment: 'web' }, deps), ran, asked }
}

const context = () => ({ runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2 }) as unknown as ActionContext
const read = (...useCases: VerifyUseCaseRead[]): VerifyRunAnswer => ({ _tag: 'Read', useCases })

describe('a red, then not tested (#2001)', () => {
  it('stands as red and asks nothing about a flake', async () => {
    const { action, ran, asked } = build([
      read(useCase('failed', [open, redStep])),
      read(useCase('passed', [open, untested])),
    ])
    const result = await Effect.runPromise(action.run(context()))
    expect(ran).toHaveLength(2)
    expect(asked).toHaveLength(0)
    expect(result.verdict).toBe('failed')
    expect(result.evidence).toContain(`red, then not tested on the rerun: ${ALIGN}: ${WHY}`)
    expect(result.evidence).toContain('left of "the title" is 40')
  })

  it('is matched by the use case’s place, never its title: a red twin that is untested stands', async () => {
    const at = (uc: VerifyUseCaseRead, line: number): VerifyUseCaseRead => ({ ...uc, line })
    const green: VerifyStepRead = { ...redStep, status: 'passed', message: null }
    const { action, asked } = build([
      read(at(useCase('passed', [open, green], 'same'), 3), at(useCase('failed', [open, redStep], 'same'), 8)),
      read(at(useCase('passed', [open, green], 'same'), 3), at(useCase('passed', [open, untested], 'same'), 8)),
    ])
    const result = await Effect.runPromise(action.run(context()))
    expect(asked).toHaveLength(0)
    expect(result.verdict).toBe('failed')
  })

  it('a red twin whose own place is green on the rerun, beside an untested twin, is a flake question', async () => {
    const at = (uc: VerifyUseCaseRead, line: number): VerifyUseCaseRead => ({ ...uc, line })
    const green: VerifyStepRead = { ...redStep, status: 'passed', message: null }
    const { action, asked } = build([
      read(at(useCase('failed', [open, redStep], 'same'), 3), at(useCase('passed', [open, green], 'same'), 8)),
      read(at(useCase('passed', [open, green], 'same'), 3), at(useCase('passed', [open, untested], 'same'), 8)),
    ])
    await Effect.runPromise(action.run(context()))
    expect(asked).toHaveLength(1)
  })

  it('red then plainly green still asks the flaky question', async () => {
    const { action, asked } = build([
      read(useCase('failed', [open, redStep])),
      read(useCase('passed', [open, { ...redStep, status: 'passed', message: null }])),
    ])
    await Effect.runPromise(action.run(context()))
    expect(asked).toHaveLength(1)
  })
})

describe('the evidence of a pass (#2001)', () => {
  it('lists each untested step under its use case, and says so when every check was untested', async () => {
    const { action } = build([read(useCase('passed', [open, untested]))])
    const result = await Effect.runPromise(action.run(context()))
    expect(result.verdict).toBe('passed')
    const lines = result.evidence.split('\n')
    expect(lines[0]).toBe('nothing could be tested')
    expect(lines).toContain(`not tested  ${ALIGN}: ${WHY}`)
    expect(lines.indexOf('passed  a (line 3)')).toBeLessThan(lines.indexOf(`not tested  ${ALIGN}: ${WHY}`))
  })

  it('does not say nothing could be tested when another check ran', async () => {
    const { action } = build([read(useCase('passed', [open, untested, text]))])
    const result = await Effect.runPromise(action.run(context()))
    expect(result.evidence).not.toContain('nothing could be tested')
    expect(result.evidence).toContain('not tested  ')
  })

  it('is as before where nothing was untested', async () => {
    const { action } = build([read(useCase('passed', [open, text]))])
    const result = await Effect.runPromise(action.run(context()))
    expect(result.evidence).not.toContain('not tested')
    expect(result.evidence).not.toContain('nothing could be tested')
  })
})

describe('the acceptance record of a pass with untested lines (#2005)', () => {
  it('green with an untested line sets the record, with nothingTested where every check was', async () => {
    const { action } = build([read(useCase('passed', [open, untested]))])
    const a = (await Effect.runPromise(action.run(context()))).acceptance
    expect(a?.why).toBe('untested')
    expect(a?.environment).toBe('web')
    expect(a?.nothingTested).toBe(true)
    expect(a?.useCases[0]?.untested).toEqual([{ line: 5, step: ALIGN, reason: WHY }])
  })

  it('another check that ran leaves nothingTested off', async () => {
    const { action } = build([read(useCase('passed', [open, untested, text]))])
    const a = (await Effect.runPromise(action.run(context()))).acceptance
    expect(a?.why).toBe('untested')
    expect(a?.nothingTested).toBeUndefined()
  })

  it('a flake let through with an untested line sets it from the second run', async () => {
    const { action, asked } = build([
      read(useCase('failed', [open, redStep]), useCase('passed', [open, text], 'b')),
      read(
        useCase('passed', [open, { ...redStep, status: 'passed', message: null }]),
        useCase('passed', [open, untested], 'b'),
      ),
    ])
    const result = await Effect.runPromise(action.run(context()))
    expect(asked).toHaveLength(1)
    expect(result.acceptance?.why).toBe('untested')
    expect(result.acceptance?.useCases[1]?.untested).toHaveLength(1)
  })

  it('a green run with none sets nothing', async () => {
    const { action } = build([read(useCase('passed', [open, text]))])
    expect((await Effect.runPromise(action.run(context()))).acceptance).toBeUndefined()
  })
})
