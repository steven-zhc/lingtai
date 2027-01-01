import type { Model, ModelAnswer } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { Call } from '../../../evals/define.ts'
import entry from '../../../evals/layout/entry.ts'
import { SUMMARY_USD, newLedger, recorded, serviceFailed } from '../src/evals/ask.ts'
import { parseCase } from '../src/evals/cases.ts'
import { SUMMARY_ENV, parseArgs, runIdOf, summaryRuntime } from '../src/evals/run.ts'

describe('the command line', () => {
  it.each([
    [['layout'], { name: 'layout', part: null, mode: 'part' }],
    [['layout/align'], { name: 'layout', part: 'align', mode: 'part' }],
    [['--dry', 'layout/align/off-left-2px'], { part: 'align/off-left-2px', mode: 'dry' }],
    [['layout', '--full', '--model', 'claude-sonnet-5-6'], { mode: 'full', model: 'claude-sonnet-5-6' }],
    [['layout', '--adopt'], { mode: 'adopt', run: null }],
    [['--adopt', 'layout'], { name: 'layout', mode: 'adopt', run: null }],
    [['layout', '--adopt', '2027-01-05-0930'], { mode: 'adopt', run: '2027-01-05-0930' }],
    [['layout', '--against', '2027-01-05-0930'], { mode: 'against', run: '2027-01-05-0930' }],
  ])('%j', (args, want) => expect(parseArgs(args)).toMatchObject(want))

  it.each([
    [[]],
    [['layout', 'act']],
    [['layout/align', '--full']],
    [['layout', '--full', '--adopt']],
    [['layout', '--against']],
    [['layout', '--model']],
    [['layout', '--dry', '--model', 'x']],
    [['layout', '--held-out']],
  ])('refuses %j', (args) => expect(parseArgs(args)).toHaveProperty('refused'))

  it('names a run by its minute, in UTC', () => {
    expect(runIdOf(new Date('2027-01-05T09:30:12Z'))).toBe('2027-01-05-0930')
  })
})

it("starts the summary without Claude Code's own prompt, tools and cache, which cost more than the exam", () => {
  const { args } = summaryRuntime().invocation!({
    runId: 'r',
    cwd: '/',
    settingsPath: '/s.json',
    env: {},
    model: 'claude-sonnet-5-6',
    limits: { wallMs: 1 },
  })
  expect(args[args.indexOf('--tools') + 1]).toBe('')
  expect(args[args.indexOf('--system-prompt') + 1]).toMatch(/^You write a short text/)
  expect(SUMMARY_ENV).toEqual({ DISABLE_PROMPT_CACHING: '1' })
})

describe('a case on disk', () => {
  const good = {
    input: { step: 'check: align left of the heading "Board" and the logo' },
    expected: { result: 'pass', a: 'heading "Board"', b: 'img "Logo"' },
    why: 'both start at 16 px',
    heldOut: false,
  }
  const page = new TextEncoder().encode('<h1>Board</h1>')
  const read = (doc: unknown, name = 'align/x', files = [page]) => parseCase(entry, name, JSON.stringify(doc), files)
  const hash = (...a: Parameters<typeof read>) => (read(...a) as { hash: string }).hash

  it('is refused in another scenario, with a field it does not have, and without a reason', () => {
    expect(read(good)).toMatchObject({ name: 'align/x', heldOut: false })
    expect(read(good, 'space/x')).toMatchObject({ refused: 'space/x：这是 align 的题，放错在 space/ 里' })
    expect(read({ ...good, step: 'x' })).toHaveProperty('refused')
    expect(read({ ...good, why: '' })).toHaveProperty('refused')
    expect(read({ ...good, heldOut: undefined })).toHaveProperty('refused')
  })

  it('is the same question while its input, its expected result and its files are', () => {
    expect(hash({ ...good, why: 'another reason', heldOut: true, from: 'x' }, 'align/renamed')).toBe(hash(good))
    expect(hash({ ...good, expected: { ...good.expected, result: 'fail' } })).not.toBe(hash(good))
    expect(hash(good, 'align/x', [new TextEncoder().encode('<h1>Boards</h1>')])).not.toBe(hash(good))
  })
})

describe('the budget of a command', () => {
  const asking = (costUsd: number | null, aside = 0) => {
    const ledger = newLedger()
    const calls: Call[] = []
    const asked: string[] = []
    let aborted = 0
    const inner: Model = {
      ask: (q) => {
        asked.push(q.model)
        return Effect.succeed({ answer: {}, costUsd, failure: null })
      },
    }
    const model = recorded(inner, { model: 'm', ledger, aside, calls, abort: () => void aborted++ })
    const ask = () =>
      Effect.runPromise(
        model.ask({ prompt: 'p', schema: {}, model: 'x', signal: new AbortController().signal, callId: 'c' }),
      )
    return { ledger, calls, asked, ask, aborted: () => aborted }
  }

  it('makes no call that could pass $5, with the cost of the summary set aside', async () => {
    const a = asking(1)
    for (let i = 0; i < 6; i++) await a.ask()
    expect(a.asked).toHaveLength(5)
    expect(a.ledger.halt).toContain('$5')
    expect(a.aborted()).toBe(1)
    const b = asking(1.5, SUMMARY_USD)
    for (let i = 0; i < 6; i++) await b.ask()
    expect(b.asked).toHaveLength(3)
  })

  it('counts a call with no price as $0.10', async () => {
    const a = asking(null)
    for (let i = 0; i < 60; i++) await a.ask()
    expect(a.asked).toHaveLength(48)
    expect(a.ledger.unpriced).toBe(48)
  })

  it('asks the model it is told, and records what was sent and what came back', async () => {
    const a = asking(0.01)
    await a.ask()
    expect(a.asked).toEqual(['m'])
    expect(a.calls).toMatchObject([{ prompt: 'p', answer: { costUsd: 0.01 } }])
  })

  it("tells a service's failure from an answer that did not fit", () => {
    const answer = (over: Partial<ModelAnswer>): ModelAnswer => ({
      answer: null,
      costUsd: null,
      failure: null,
      ...over,
    })
    expect(serviceFailed(answer({ failure: null }))).toBeNull()
    expect(serviceFailed(answer({ failure: 'no-structured-answer: x', misfit: true }))).toBeNull()
    expect(serviceFailed(answer({ failure: 'timeout: no result within 120000ms' }))).toBe('timeout')
    expect(serviceFailed(answer({ failure: 'crash: 529' }))).toBe('error')
  })
})
