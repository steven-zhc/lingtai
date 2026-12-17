/**
 * **A red whose every failing step is a blocked sentence passes, and says so** (#1826, 0108 §25): the line is the tooling's
 * and a ticket holds it; any other red keeps the run red. Matched by sentence, never by line number.
 */
import type { BlockedLine } from '@lingtai/domain'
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
  return { action: makeVerifyAction({ name: 'verify', environment: 'web' }, deps), ran }
}

const blocked = (sentence: string, over: Partial<BlockedLine> = {}): BlockedLine => ({
  line: 4,
  sentence,
  useCase: 'a',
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
    expect(result.evidence).toContain('line 4 blocked by tooling — #1830')
  })

  it("matches a seed's step by its sentence, and a blocked sentence for a project that is not Lingtai's by its words", async () => {
    const { action } = build(read(step(4, 'given: users open the board', 'failed')))
    const result = await Effect.runPromise(
      action.run(
        context({
          blocked: [blocked('open the board', { ticket: null, lingtaiIssue: true, part: 'runner', quote: 'q' })],
        }),
      ),
    )
    expect(result.verdict).toBe('passed')
    expect(result.evidence).toContain('a Lingtai issue: runner, "q"')
  })

  it('is red when one failing step is not blocked, or only contains a blocked sentence', async () => {
    const mixed = build(read(step(4, 'open the board', 'failed'), step(5, 'see "x"', 'failed')))
    expect((await Effect.runPromise(mixed.action.run(context({ blocked: [blocked('open the board')] })))).verdict).toBe(
      'failed',
    )
    const longer = build(read(step(4, 'open the board now', 'failed')))
    expect(
      (await Effect.runPromise(longer.action.run(context({ blocked: [blocked('open the board')] })))).verdict,
    ).toBe('failed')
  })

  it('is red for the same sentence in another use case, or another environment (#1826)', async () => {
    const elsewhere = build(read(step(4, 'open the board', 'failed')))
    const other = (over: Partial<BlockedLine>) => context({ blocked: [blocked('open the board', over)] })
    expect((await Effect.runPromise(elsewhere.action.run(other({ useCase: 'b' })))).verdict).toBe('failed')
    expect((await Effect.runPromise(elsewhere.action.run(other({ environment: 'ios' })))).verdict).toBe('failed')
    expect((await Effect.runPromise(elsewhere.action.run(other({})))).verdict).toBe('passed')
  })

  it('keeps two use cases that share a title apart: each names its own ticket, and a line that is not its own is red (#1826)', async () => {
    const twin = (line: number, sentence: string): VerifyUseCaseRead => ({
      name: 'a',
      line,
      status: 'failed',
      message: null,
      steps: [step(line + 1, sentence, 'failed')],
    })
    const both = (blockedLines: BlockedLine[], second = 'see "x"') =>
      build({ _tag: 'Read', useCases: [twin(3, 'open the board'), twin(9, second)] }).action.run(
        context({ blocked: blockedLines }),
      )
    const result = await Effect.runPromise(
      both([
        blocked('open the board', { line: 4, ticket: '1830' }),
        blocked('see "x"', { line: 10, ticket: '1831' }),
      ]),
    )
    expect(result.verdict).toBe('passed')
    expect(result.acceptance?.useCases.map((u) => u.blocked?.map((b) => b.ticket))).toEqual([['1830'], ['1831']])
    // the second twin fails on the first one's blocked sentence, on a line nobody filed: a product regression
    const regression = await Effect.runPromise(both([blocked('open the board', { line: 4 })], 'open the board'))
    expect(regression.verdict).toBe('failed')
  })

  it('changes nothing when nothing is blocked', async () => {
    const { action } = build(read(step(4, 'open the board', 'failed')))
    expect((await Effect.runPromise(action.run(context()))).verdict).toBe('failed')
  })
})
