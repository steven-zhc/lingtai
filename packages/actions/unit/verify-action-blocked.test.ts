/**
 * **A red whose every failing step is a blocked sentence passes, and says so** (#1826, 0108 §25): the line is the tooling's
 * and a ticket holds it; any other red keeps the run red. Matched by environment, use case, the case's own words and the
 * sentence — never by line number, which a cases round moves and which a same-titled case can slide onto.
 */
import { type BlockedLine, caseKeyOf } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import {
  makeVerifyAction,
  type VerifyPortDeps,
  type VerifyRunAnswer,
  type VerifyRunSpec,
  type VerifyUseCaseRead,
} from '../src/verify-action.ts'

const CASES = '# t\n\n## a\n- open the board\n- see "x"\n'
const step = (line: number, name: string, status: 'passed' | 'failed') => ({
  line,
  name,
  status,
  message: status === 'failed' ? 'the seed said no' : null,
  screenshot: null,
})
const useCase = (steps: ReturnType<typeof step>[]): VerifyUseCaseRead => ({
  name: 'a',
  line: 3,
  status: steps.some((s) => s.status === 'failed') ? 'failed' : 'passed',
  message: null,
  steps,
})

function build(answer: VerifyRunAnswer) {
  const ran: VerifyRunSpec[] = []
  const deps: VerifyPortDeps = {
    readCases: (path) =>
      Effect.succeed(path.endsWith('cases.steps.json') ? { _tag: 'Absent' } : { _tag: 'Text', text: CASES }),
    run: (spec) => {
      ran.push(spec)
      return Effect.succeed(answer)
    },
    brief: false,
    attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    issue: '1826',
    flaky: () => Effect.succeed({ passed: true, findings: [] }),
  }
  return { action: makeVerifyAction({ name: 'verify', environment: 'web' }, deps), ran, deps }
}

/** The case `read(step(4, 'open the board', 'failed'), step(5, 'see "x"', 'passed'))` is, unless the test says another. */
const THE_CASE = { name: 'a', steps: [{ name: 'open the board' }, { name: 'see "x"' }] }
const blocked = (sentence: string, over: Partial<BlockedLine> = {}): BlockedLine => ({
  line: 4,
  sentence,
  useCase: 'a',
  caseKey: caseKeyOf(THE_CASE),
  stepIndex: 0,
  environment: 'web',
  part: 'seed',
  quote: 'taken-if refused',
  ticket: '1830',
  url: null,
  lingtaiIssue: false,
  ...over,
})
const context = (extra: Partial<ActionContext> = {}) =>
  ({ runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2, ...extra }) as unknown as ActionContext
const read = (...steps: ReturnType<typeof step>[]): VerifyRunAnswer => ({ _tag: 'Read', useCases: [useCase(steps)] })

describe('a blocked line (#1826)', () => {
  it('passes when every failing step is blocked, with the record naming each, and runs once', async () => {
    const { action, ran } = build(read(step(4, 'open the board', 'failed'), step(5, 'see "x"', 'passed')))
    const result = await Effect.runPromise(action.run(context({ blocked: [blocked('open the board')] })))
    expect(result.verdict).toBe('passed')
    expect(ran).toHaveLength(1)
    expect(result.acceptance).toMatchObject({
      why: 'blocked',
      environment: 'web',
      useCases: [{ name: 'a', blocked: [{ line: 4, ticket: '1830' }] }],
    })
    expect(result.evidence).toContain(
      'line 4 was not checked: a seed of the project\'s failed: "taken-if refused" — #1830',
    )
  })

  it("matches a seed's step by its sentence, and a blocked sentence for a project that is not Lingtai's by its words", async () => {
    const { action } = build(read(step(4, 'given: users open the board', 'failed'), step(5, 'see "x"', 'passed')))
    const result = await Effect.runPromise(
      action.run(
        context({
          blocked: [
            blocked('open the board', {
              ticket: null,
              lingtaiIssue: true,
              part: 'runner',
              quote: 'q',
              caseKey: caseKeyOf({ name: 'a', steps: [{ name: 'given: users open the board' }, { name: 'see "x"' }] }),
            }),
          ],
        }),
      ),
    )
    expect(result.verdict).toBe('passed')
    expect(result.evidence).toContain('line 4 was not checked. This is a fault in Lingtai, not in your code: "q"')
  })

  it('is red when one failing step is not blocked, or only contains a blocked sentence', async () => {
    const mixed = build(read(step(4, 'open the board', 'failed'), step(5, 'see "x"', 'failed')))
    expect((await Effect.runPromise(mixed.action.run(context({ blocked: [blocked('open the board')] })))).verdict).toBe(
      'failed',
    )
    const longer = build(read(step(4, 'open the board now', 'failed'), step(5, 'see "x"', 'passed')))
    expect(
      (
        await Effect.runPromise(
          longer.action.run(
            context({
              blocked: [
                blocked('open the board', {
                  caseKey: caseKeyOf({ name: 'a', steps: [{ name: 'open the board now' }, { name: 'see "x"' }] }),
                }),
              ],
            }),
          ),
        )
      ).verdict,
    ).toBe('failed')
  })

  it('is red for the same sentence in another use case, or another environment (#1826)', async () => {
    const elsewhere = build(read(step(4, 'open the board', 'failed'), step(5, 'see "x"', 'passed')))
    const other = (over: Partial<BlockedLine>) => context({ blocked: [blocked('open the board', over)] })
    expect((await Effect.runPromise(elsewhere.action.run(other({ useCase: 'b' })))).verdict).toBe('failed')
    expect((await Effect.runPromise(elsewhere.action.run(other({ environment: 'ios' })))).verdict).toBe('failed')
    expect((await Effect.runPromise(elsewhere.action.run(other({})))).verdict).toBe('passed')
  })

  it('keeps two use cases that share a title apart: each names its own ticket (#1826)', async () => {
    const twin = (line: number, steps: string[]): VerifyUseCaseRead => ({
      name: 'a',
      line,
      status: 'failed',
      message: null,
      steps: steps.map((name, i) => step(line + 1 + i, name, i === 0 ? 'failed' : 'passed')),
    })
    const first = twin(3, ['open the board', 'see "x"'])
    const second = twin(9, ['see "y"', 'see "z"'])
    const result = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [first, second] }).action.run(
        context({
          blocked: [
            blocked('open the board', { ticket: '1830', caseKey: caseKeyOf(first) }),
            blocked('see "y"', { line: 10, ticket: '1831', caseKey: caseKeyOf(second) }),
          ],
        }),
      ),
    )
    expect(result.verdict).toBe('passed')
    expect(result.acceptance?.useCases.map((u) => u.blocked?.map((b) => b.ticket))).toEqual([['1830'], ['1831']])
  })

  it("is red for a same-titled case that took a deleted case's place, whatever line it now stands on (#1826)", async () => {
    // A (blocked, ticket #1830) stood on line 3 and has been deleted. B, the same title and the same sentence, used to
    // stand on line 9 and now stands on line 3: the line A's exemption was filed on.
    const a = { name: 'a', steps: [{ name: 'open the board' }, { name: 'see "x"' }] }
    const moved: VerifyUseCaseRead = {
      name: 'a',
      line: 3,
      status: 'failed',
      message: null,
      steps: [step(4, 'open the board', 'failed'), step(5, 'see "y"', 'passed')],
    }
    const held = blocked('open the board', { line: 4, ticket: '1830', caseKey: caseKeyOf(a) })
    const result = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [moved] }).action.run(context({ blocked: [held] })),
    )
    expect(result.verdict).toBe('failed')
  })

  it('still passes the blocked case after it moved to another line: a position decides nothing (#1826)', async () => {
    const moved: VerifyUseCaseRead = {
      name: 'a',
      line: 11,
      status: 'failed',
      message: null,
      steps: [step(12, 'open the board', 'failed'), step(13, 'see "x"', 'passed')],
    }
    const result = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [moved] }).action.run(context({ blocked: [blocked('open the board')] })),
    )
    expect(result.verdict).toBe('passed')
  })

  it('is one case with its twin and moves with no position: identity is the words (#1826)', async () => {
    const twin = (line: number): VerifyUseCaseRead => ({
      name: 'a',
      line,
      status: 'failed',
      message: null,
      steps: [step(line + 1, 'open the board', 'failed'), step(line + 2, 'see "x"', 'passed')],
    })
    // filed for one of two cases that agree in every word: both are that case
    const forFirst = blocked('open the board', { ticket: '1830', caseKey: caseKeyOf(THE_CASE) })
    const both = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [twin(3), twin(9)] }).action.run(context({ blocked: [forFirst] })),
    )
    expect(both.verdict).toBe('passed')
    // a case that agrees in every word is the same case: where it stands, and what became of its twin, decide nothing
    const reversed = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [twin(9), twin(3)] }).action.run(context({ blocked: [forFirst] })),
    )
    expect(reversed.verdict).toBe('passed')
    const survivor = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [twin(9)] }).action.run(context({ blocked: [forFirst] })),
    )
    expect(survivor.verdict).toBe('passed')
    // a case whose words changed is another case, and a tooling failure filed for the old words passes nothing of it
    const changed = await Effect.runPromise(
      build({ _tag: 'Read', useCases: [{ ...twin(9), name: 'another title' }] }).action.run(
        context({ blocked: [forFirst] }),
      ),
    )
    expect(changed.verdict).toBe('failed')
  })

  it('is red for the same sentence at another step of the case (#1826)', async () => {
    const twice: VerifyUseCaseRead = {
      name: 'a',
      line: 3,
      status: 'failed',
      message: null,
      steps: [step(4, 'see "saved"', 'passed'), step(5, 'edit', 'passed'), step(6, 'see "saved"', 'failed')],
    }
    const caseKey = caseKeyOf(twice)
    const first = blocked('see "saved"', { caseKey, stepIndex: 0 })
    const second = blocked('see "saved"', { caseKey, stepIndex: 2 })
    const run = (held: BlockedLine) =>
      Effect.runPromise(build({ _tag: 'Read', useCases: [twice] }).action.run(context({ blocked: [held] })))
    expect((await run(first)).verdict).toBe('failed')
    expect((await run(second)).verdict).toBe('passed')
  })

  it('judges a product failure beside a blocked line without the blocked one, and records it on a landed brief (#1826)', async () => {
    const mixed = useCase([step(4, 'open the board', 'failed'), step(5, 'see "x"', 'failed')])
    const held = context({ blocked: [blocked('open the board')] })
    const { action } = build({ _tag: 'Read', useCases: [mixed] })
    const refused = await Effect.runPromise(action.run(held))
    expect(refused.verdict).toBe('failed')
    expect(refused.evidence).toContain('see "x"')
    expect(refused.evidence).not.toContain('open the board')
    const brief = build({ _tag: 'Read', useCases: [mixed] })
    const landed = await Effect.runPromise(
      makeVerifyAction({ name: 'verify', environment: 'web' }, { ...brief.deps, brief: true }).run(
        context({ blocked: [blocked('open the board')], fixRoundsLeft: 0 }),
      ),
    )
    expect(landed.acceptance).toMatchObject({ why: 'red', useCases: [{ blocked: [{ ticket: '1830' }] }] })
  })

  it('names a blocked line either run met, on a brief that lands whichever run its cases are shown from (#1826)', async () => {
    const runs = (answers: VerifyUseCaseRead[]) => {
      let n = 0
      const { deps } = build({ _tag: 'Read', useCases: [] })
      return {
        ...deps,
        brief: true,
        run: () => Effect.succeed<VerifyRunAnswer>({ _tag: 'Read', useCases: [answers[n++]!] }),
      }
    }
    const held = context({ blocked: [blocked('open the board')], fixRoundsLeft: 0 })
    const landedWith = async (answers: VerifyUseCaseRead[], flaky: boolean) =>
      Effect.runPromise(
        makeVerifyAction(
          { name: 'verify', environment: 'web' },
          {
            ...runs(answers),
            flaky: () => Effect.succeed(flaky ? { passed: true, findings: [] } : { passed: false, why: 'in the diff' }),
          },
        ).run(held),
      )
    const toolingOnly = useCase([step(4, 'open the board', 'failed'), step(5, 'see "x"', 'passed')])
    const productOnly = useCase([step(4, 'open the board', 'passed'), step(5, 'see "x"', 'failed')])
    const both = useCase([step(4, 'open the board', 'failed'), step(5, 'see "x"', 'failed')])
    const green = useCase([step(4, 'open the board', 'passed'), step(5, 'see "x"', 'passed')])
    const ticket = { blocked: [{ ticket: '1830' }] }

    // The product line fails first, the tooling line second; the flaky port refuses, so the first run's cases are shown.
    const refused = await landedWith([productOnly, toolingOnly], false)
    expect(refused.acceptance).toMatchObject({ why: 'red', useCases: [ticket] })
    // The same runs with the flaky port letting it through: blocked, named.
    const let1 = await landedWith([productOnly, toolingOnly], true)
    expect(let1.acceptance).toMatchObject({ why: 'blocked', useCases: [ticket] })
    // Both lines fail in the first run and only the product line in the second: the red is the second run's, the ticket the first's.
    const redSecond = await landedWith([both, productOnly], true)
    expect(redSecond.acceptance).toMatchObject({ why: 'red', useCases: [ticket] })
    // Red then green, the first run's tooling line being the only blocked one.
    const letThrough = await landedWith([both, green], true)
    expect(letThrough.acceptance).toMatchObject({ why: 'blocked', useCases: [ticket] })
    // A line both runs met is listed once.
    const twice = await landedWith([both, both], true)
    expect(twice.acceptance).toMatchObject({ why: 'red' })
    expect((twice.acceptance as { useCases: { blocked: unknown[] }[] }).useCases[0]!.blocked).toHaveLength(1)
  })

  it('changes nothing when nothing is blocked', async () => {
    const { action } = build(read(step(4, 'open the board', 'failed')))
    expect((await Effect.runPromise(action.run(context()))).verdict).toBe('failed')
  })
})

describe('a build told to land (#1859)', () => {
  const failing = useCase([step(4, 'open the board', 'failed')])
  const landing = (brief: boolean | null | undefined, extra: Partial<ActionContext> = {}) => {
    const { deps } = build({ _tag: 'Read', useCases: [failing] })
    return Effect.runPromise(
      makeVerifyAction(
        { name: 'verify', environment: 'web' },
        { ...deps, ...(brief === undefined ? {} : { brief }) },
      ).run(context({ fixRoundsLeft: 2, ...extra })),
    )
  }

  it('lands a brief red with fix rounds left, as not passed, with the words for the PR', async () => {
    const result = await landing(true, { landing: 'the implementer disputed: wrong case' })
    expect(result.verdict).toBe('passed')
    expect(result.acceptance).toMatchObject({
      why: 'red',
      reason: 'the implementer disputed: wrong case',
      useCases: [{ name: 'a', status: 'failed' }],
    })
  })

  it('says no reason where there were no words', async () => {
    expect((await landing(true, { landing: '' })).acceptance).toMatchObject({ why: 'red', reason: null })
  })

  it('never lands a spec ticket or an unknown mode, whatever it was told', async () => {
    expect((await landing(false, { landing: 'x' })).verdict).toBe('failed')
    expect((await landing(null, { landing: 'x' })).verdict).toBe('failed')
    expect((await landing(undefined, { landing: 'x' })).verdict).toBe('failed')
  })

  it('lands a brief ticket whose every red line is blocked as not passed, with its words, not as a pass with blocked lines', async () => {
    const { deps } = build(read(step(4, 'open the board', 'failed'), step(5, 'see "x"', 'passed')))
    const result = await Effect.runPromise(
      makeVerifyAction({ name: 'verify', environment: 'web' }, { ...deps, brief: true }).run(
        context({
          fixRoundsLeft: 2,
          blocked: [blocked('open the board')],
          landing: 'ruling: line 4 is tooling: the page is down',
        }),
      ),
    )
    expect(result.verdict).toBe('passed')
    expect(result.acceptance).toMatchObject({
      why: 'red',
      reason: 'ruling: line 4 is tooling: the page is down',
      useCases: [{ blocked: [{ line: 4, ticket: '1830' }] }],
    })
  })

  it('is still red without the flag while rounds are left', async () => {
    expect((await landing(true)).verdict).toBe('failed')
  })
})
