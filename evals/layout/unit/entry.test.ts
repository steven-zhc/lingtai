import { type Browser, type Model, type ModelAnswer, type Page, PageError, STEP_MODEL } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type Call, Fault } from '../../define.ts'
import entry, { snapshotOf } from '../entry.ts'
import grader, { type Expected, type Input } from '../grader.ts'

const SNAP = '- heading "Board" [level=1] [ref=e1]\n- img "Logo" [ref=e2]'
const rect = (left: number) => ({ left, top: 0, right: left + 40, bottom: 20 })

interface Opts {
  status?: number
  traceError?: string
  /** The measurement of `e2`, a try at a time; the last repeats. */
  e2?: ('fails' | number)[]
  /** Which read of the page fails (#2010), and whether it fails only its first time. */
  breaks?: 'seen' | 'window' | 'unstyled'
  breaksOnce?: boolean
}

const browserOf = (o: Opts): Browser => {
  let n = 0
  let broke = 0
  const fails = (call: string) => o.breaks === call && (o.breaksOnce !== true || broke++ === 0)
  // `url` lives on the prototype: a page wrapped by spreading it would lose it.
  const page = Object.assign(Object.create({ url: () => 'http://x/c/page.html' }) as object, {
    goto: () => Effect.succeed({ note: null, status: o.status ?? 200 }),
    setViewport: () => Effect.void,
    unstyled: () =>
      fails('unstyled') ? Effect.fail(new PageError({ message: 'unstyled gone' })) : Effect.succeed(null),
    snapshot: () => Effect.succeed(SNAP),
    seen: (ref: string) => {
      if (fails('seen')) return Effect.fail(new PageError({ message: 'seen gone' }))
      if (ref === 'e1') return Effect.succeed(rect(16))
      const at = (o.e2 ?? [16])[Math.min(n++, (o.e2 ?? [16]).length - 1)]!
      return at === 'fails' ? Effect.fail(new PageError({ message: 'gone' })) : Effect.succeed(rect(at))
    },
    window: () =>
      fails('window')
        ? Effect.fail(new PageError({ message: 'window gone' }))
        : Effect.succeed({ width: 1280, height: 720 }),
    screenshot: () => Effect.succeed(new Uint8Array([1])),
    picture: () => Effect.fail(new PageError({ message: 'no picture' })),
  }) as unknown as Page
  return {
    useCase: (_n, body) =>
      body(page).pipe(Effect.map((value) => ({ value, trace: null, traceError: o.traceError ?? null }))),
  }
}

const STEP = 'check: align left of the heading "Board" and the logo'
const WINDOW_STEP = 'check: same space left and right of the heading "Board" in the window'

const run = (answers: unknown[], o: Opts = {}, step = STEP) => {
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
      .run({ step } as Input, {
        model,
        calls,
        browser: browserOf(o),
        base: 'http://x',
        page: '/align/c/page.html',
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

  it('gives one result for each call, and the step result belongs to the last call alone', async () => {
    // `placeChecked` asks again only after a nothing (`run.ts:935-954`): the call that was followed came to not found.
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

  it('is a page fault where a measurement failed, though production tried again and it then worked', async () => {
    for (const e2 of [['fails'], ['fails', 16], ['fails', 40]] as Opts['e2'][]) {
      const got = await run([RIGHT], { e2: e2! })
      expect(got).toBeInstanceOf(Fault)
      expect(got).toMatchObject({ kind: 'page', message: expect.stringContaining('量 e2 出错：gone') })
    }
  })

  it.each([
    ['seen', STEP, '量 e1 出错：seen gone'],
    ['window', WINDOW_STEP, '量窗口 出错：window gone'],
    ['unstyled', STEP, '读样式 出错：unstyled gone'],
  ] as const)('is a page fault where %s failed once and the second try answered (#2010)', async (breaks, step, why) => {
    const got = await run([RIGHT], { breaks, breaksOnce: true }, step)
    expect(got).toBeInstanceOf(Fault)
    expect(got).toMatchObject({ kind: 'page', message: expect.stringContaining(why) })
  })

  it('is a page fault where the page did not open or the browser lost its trace', async () => {
    expect(await run([RIGHT], { status: 404 })).toMatchObject({ kind: 'page' })
    expect(await run([RIGHT], { traceError: 'disk full' })).toMatchObject({ kind: 'page' })
  })

  it('still reads the page through its prototype', async () => {
    // The wrapped page answers `url` from the prototype chain; a spread copy would have dropped it.
    expect(await run([RIGHT])).toHaveLength(1)
  })

  it('is asked with the model the prompt is measured for', () => {
    expect(entry.runtime.model).toBe(STEP_MODEL)
  })
})

describe('the second answer after a right null', () => {
  // The page has a heading and a logo. The case says the element is absent, so a null is right; production asks
  // again after it, the second answer names the logo, and the step measures aligned and passes.
  const expected: Expected = { result: 'fail', a: 'heading "Board"', b: null, absent: 'link' }
  const grade = (actual: Parameters<typeof grader.grade>[0]['actual']) =>
    Effect.runPromise(Effect.result(grader.grade({ input: { step: STEP }, expected, actual })))

  it('grades the first answer right, and the second as not recovered, with no fault', async () => {
    const got = (await run([{ a: 'e1', b: null, reason: 'x' }, RIGHT])) as Awaited<ReturnType<typeof run>> & unknown[]
    expect(got).toHaveLength(2)
    const first = await grade(got[0] as never)
    expect(first).toMatchObject({
      _tag: 'Success',
      success: [
        { item: 'answer', result: 'pass' },
        { item: 'element', result: 'pass' },
      ],
    })
    const second = await grade(got[1] as never)
    expect(second).toMatchObject({
      _tag: 'Success',
      success: [{ result: 'pass' }, { item: 'element', result: 'fail' }],
    })
  })
})

describe('the form of a case', () => {
  const input = { step: STEP }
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

describe('the prompt', () => {
  it('has a sample for each branch, built from the snapshot it is given', () => {
    expect(entry.prompt.samples).toHaveLength(2)
    for (const s of entry.prompt.samples) expect(snapshotOf(s.text)).toContain('[ref=e1]')
  })
})
