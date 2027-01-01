import { type Browser, type Model, type ModelAnswer, type Page, PageError } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type Call, Fault, promptHashOf } from '../../define.ts'
import entry from '../entry.ts'
import type { Input } from '../grader.ts'

const SNAP = '- heading "Board" [level=1] [ref=e1]\n- img "Logo" [ref=e2]'
const rect = (left: number) => ({ left, top: 0, right: left + 40, bottom: 20 })

interface Opts {
  status?: number
  traceError?: string
  /** The measurement of `e2`, a try at a time; the last repeats. */
  e2?: ('fails' | number)[]
}

const browserOf = (o: Opts): Browser => {
  let n = 0
  const page = {
    goto: () => Effect.succeed({ note: null, status: o.status ?? 200 }),
    setViewport: () => Effect.void,
    unstyled: () => Effect.succeed(null),
    snapshot: () => Effect.succeed(SNAP),
    url: () => 'http://x/c/page.html',
    seen: (ref: string) => {
      if (ref === 'e1') return Effect.succeed(rect(16))
      const at = (o.e2 ?? [16])[Math.min(n++, (o.e2 ?? [16]).length - 1)]!
      return at === 'fails' ? Effect.fail(new PageError({ message: 'gone' })) : Effect.succeed(rect(at))
    },
    window: () => Effect.succeed({ width: 1280, height: 720 }),
    screenshot: () => Effect.succeed(new Uint8Array([1])),
    picture: () => Effect.fail(new PageError({ message: 'no picture' })),
  } as unknown as Page
  return {
    useCase: (_n, body) =>
      body(page).pipe(Effect.map((value) => ({ value, trace: null, traceError: o.traceError ?? null }))),
  }
}

const run = (answers: unknown[], o: Opts = {}) => {
  const calls: Call[] = []
  const model: Model = {
    ask: (q) => {
      const answer: ModelAnswer = {
        answer: answers[Math.min(calls.length, answers.length - 1)],
        costUsd: 0,
        failure: null,
      }
      calls.push({ prompt: q.prompt, answer, ms: 1 })
      return Effect.succeed(answer)
    },
  }
  return Effect.runPromise(
    entry
      .run({ step: 'check: align left of the heading "Board" and the logo' } as Input, {
        model,
        calls,
        browser: browserOf(o),
        base: 'http://x',
        page: '/c/page.html',
        signal: new AbortController().signal,
        stamp: 's',
      })
      .pipe(Effect.catch((f) => Effect.succeed(f))),
  )
}
const RIGHT = { a: 'e1', b: 'e2', reason: 'x' }

describe('one case of layout', () => {
  it('gives what the model named, what code measured, and the page as the prompt had it', async () => {
    expect(await run([RIGHT])).toEqual([{ snapshot: SNAP, named: RIGHT, result: 'pass' }])
    expect(await run([RIGHT], { e2: [40] })).toMatchObject([{ result: 'fail' }])
  })

  it('gives one result for each call where production asked again', async () => {
    const got = await run([{ a: 'e1', b: null, reason: 'x' }, RIGHT])
    expect(got).toMatchObject([
      { named: { b: null }, result: 'fail' },
      { named: RIGHT, result: 'pass' },
    ])
    expect(await run([{ nonsense: 1 }, RIGHT])).toMatchObject([
      { named: { unread: '格式不对：{"nonsense":1}' } },
      { named: RIGHT },
    ])
  })

  it('is a fault where a measurement failed, though production tried again and it then worked', async () => {
    for (const e2 of [['fails'], ['fails', 16], ['fails', 40]] as Opts['e2'][]) {
      const got = await run([RIGHT], { e2: e2! })
      expect(got).toBeInstanceOf(Fault)
      expect((got as Fault).message).toContain('量 e2 出错：gone')
    }
  })

  it('is a fault where the page did not open or the browser lost its trace', async () => {
    expect(await run([RIGHT], { status: 404 })).toBeInstanceOf(Fault)
    expect(await run([RIGHT], { traceError: 'disk full' })).toBeInstanceOf(Fault)
  })
})

describe('the form of a case', () => {
  const input = { step: 'check: align left of the heading "Board" and the logo' }
  const expected = { result: 'pass', a: 'heading "Board"', b: 'img "Logo"' }
  const window = { step: 'check: same space left and right of the heading "Card" in the window' }

  it('reads a case, and knows its scenario from its step', () => {
    expect(entry.parse(input, expected)).toEqual({ input, expected })
    expect(entry.scenario(input)).toBe('align')
    expect(entry.scenario(window)).toBe('space')
  })

  it.each([
    ['another field', { ...input, note: 1 }, expected],
    ['another field of the result', input, { ...expected, expect: 'pass' }],
    ['a step that is no layout check', { step: 'check: the page contains "x"' }, expected],
    ['no b', input, { result: 'pass', a: 'heading "Board"' }],
    ['b beside the window', window, expected],
    ['a null without absent', input, { ...expected, b: null }],
    ['absent without a null', input, { ...expected, absent: 'img' }],
    ['another result', input, { ...expected, result: 'red' }],
  ])('refuses %s', (_why, i, e) => expect(entry.parse(i, e)).toHaveProperty('refused'))
})

describe('which version the prompt is', () => {
  it('changes with any sample and with the form of the answer, and with nothing else', () => {
    const { prompt } = entry
    const was = promptHashOf(entry)
    expect(promptHashOf({ prompt: { ...prompt, file: 'x', function: 'y' } })).toBe(was)
    expect(promptHashOf({ prompt: { ...prompt, samples: prompt.samples.slice(0, 1) } })).not.toBe(was)
    expect(promptHashOf({ prompt: { ...prompt, answerForm: {} } })).not.toBe(was)
  })
})
