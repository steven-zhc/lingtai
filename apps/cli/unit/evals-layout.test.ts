/**
 * The runner of `pnpm evals` (#2011) against the real `evals/` directory, a fake browser and a fake server: the eval is
 * loaded by the loader the command uses, so the entry loading and the twenty cases parsing are witnessed here. What no
 * unit can say is whether a label is true as Chromium draws it: `integration/evals-layout.test.ts` does.
 */
import { fileURLToPath } from 'node:url'

import { type Browser, type Model, type ModelAnswer, type Page, PageError } from '@lingtai/verify'
import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'

import { type Case, type Read, parseCase, readCases } from '../src/evals/cases.ts'
import { type EvalsDeps, type Loaded, chromiumReady, evalsMain, loadEval, listEvals } from '../src/evals/run.ts'

const evalsDir = fileURLToPath(new URL('../../../evals', import.meta.url))

type AnyCase = Case<unknown, unknown>
interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const SNAP = '- heading "Board" [level=1] [ref=e1]\n- img "Logo" [ref=e2]'
const rect = (left: number): Rect => ({ left, top: 0, right: left + 40, bottom: 20 })

let layout: Loaded
let real: Read<unknown, unknown>
beforeAll(async () => {
  layout = await Effect.runPromise(loadEval(evalsDir, 'layout'))
  real = await Effect.runPromise(readCases(layout.ev, `${evalsDir}/layout/cases`))
})

/** What a page of a real case would give, made from the case: each label one line, and boxes that make it pass or fail. */
function synthesized(c: AnyCase): { snapshot: string; rects: Record<string, Rect> } {
  const e = c.expected as { result: 'pass' | 'fail'; a: string | null; b?: string | null }
  const step = (c.input as { step: string }).step
  const refs: { a: string | null; b: string | null } = { a: null, b: null }
  const lines: string[] = []
  let n = 0
  for (const [key, label] of [
    ['a', e.a],
    ['b', e.b ?? null],
  ] as const) {
    if (label === null) continue
    const m = /^(.*\S)\s+#(\d+)$/.exec(label)
    const count = m === null ? 1 : Number(m[2])
    for (let i = 1; i <= count; i++) {
      const ref = `e${++n}`
      lines.push(`- ${m === null ? label : m[1]} [ref=${ref}]`)
      if (i === count) refs[key] = ref
    }
  }
  const ok = e.result === 'pass'
  const rects: Record<string, Rect> = {}
  const { a, b } = refs
  if (step.includes('same space') && step.endsWith('in the window')) {
    if (a !== null) rects[a] = { left: ok ? 540 : 500, top: 0, right: ok ? 740 : 700, bottom: 50 }
  } else if (step.includes('same space')) {
    if (a !== null) rects[a] = { left: 100, top: 0, right: ok ? 200 : 150, bottom: 50 }
    if (b !== null) rects[b] = { left: 0, top: 0, right: 300, bottom: 100 }
  } else {
    if (a !== null) rects[a] = { left: 100, top: 100, right: 200, bottom: 150 }
    if (b !== null)
      rects[b] = ok
        ? { left: 100, top: 100, right: 200, bottom: 150 }
        : { left: 110, top: 110, right: 210, bottom: 160 }
  }
  return { snapshot: lines.join('\n'), rects }
}

interface Opts {
  status?: number
  traceError?: string
  snapshot?: string
  /** The measurement of `e2`, a try at a time; the last repeats. */
  e2?: number[]
  /** Which read of the page fails (#2010). */
  breaks?: 'seen' | 'window' | 'unstyled'
  /** The failing read fails once per `useCase` invocation, and answers after. */
  breaksOnce?: boolean
  /** The failing read starts from this `useCase` invocation (1 is the first). */
  breaksFrom?: number
  /** The pages of the real cases: what each gives is made from the case (see `synthesized`). */
  byCase?: readonly AnyCase[]
}

const browserOf = (o: Opts = {}): Browser => {
  let invocation = 0
  let e2At = 0
  return {
    useCase: (_n, body) => {
      const n = ++invocation
      let failed = 0
      let at = '/'
      const fails = (call: string): boolean => {
        if (o.breaks !== call || n < (o.breaksFrom ?? 1)) return false
        return !(o.breaksOnce === true && failed++ > 0)
      }
      const broke = (call: string) => Effect.fail(new PageError({ message: `${call} broke` }))
      const made = () => {
        const c = o.byCase?.find((x) => `/${x.scenario}/${x.case}/page.html` === at)
        return c === undefined ? null : synthesized(c)
      }
      const page = {
        goto: (url: string) => {
          at = new URL(url).pathname
          return Effect.succeed({ note: null, status: o.status ?? 200 })
        },
        setViewport: () => Effect.void,
        unstyled: () => (fails('unstyled') ? broke('unstyled') : Effect.succeed(null)),
        snapshot: () => Effect.succeed(made()?.snapshot ?? o.snapshot ?? SNAP),
        url: () => 'http://x/c/page.html',
        seen: (ref: string) => {
          if (fails('seen')) return broke('seen')
          const byCase = made()
          if (byCase !== null) {
            const box = byCase.rects[ref]
            return box === undefined ? Effect.fail(new PageError({ message: 'no such element' })) : Effect.succeed(box)
          }
          if (ref === 'e1') return Effect.succeed(rect(16))
          const list = o.e2 ?? [16]
          return Effect.succeed(rect(list[Math.min(e2At++, list.length - 1)]!))
        },
        window: () => (fails('window') ? broke('window') : Effect.succeed({ width: 1280, height: 720 })),
        screenshot: () => Effect.succeed(new Uint8Array([1])),
        picture: () => Effect.fail(new PageError({ message: 'no picture' })),
      } as unknown as Page
      return body(page).pipe(Effect.map((value) => ({ value, trace: null, traceError: o.traceError ?? null })))
    },
  }
}

const answer = (a: unknown): ModelAnswer => ({ answer: a, costUsd: 0.01, failure: null })

const aligned = (over: Partial<AnyCase> = {}): AnyCase => ({
  scenario: 'align',
  case: 'c',
  name: 'align/c',
  input: { step: 'check: align left of the heading "Board" and the logo' },
  expected: { result: 'pass', a: 'heading "Board"', b: 'img "Logo"' },
  why: 'w',
  heldOut: false,
  from: undefined,
  ...over,
})

const readOf = (cases: AnyCase[], refused: string[] = []): Read<unknown, unknown> => ({
  cases,
  refused,
  found: cases.map((c) => c.name),
})

interface Setup {
  cases?: AnyCase[]
  refused?: string[]
  page?: Opts
  /** The model's answers, one for each call and then round again. */
  answers?: unknown[]
  cost?: number
  mkdirNew?: () => Effect.Effect<void, Error>
  installed?: boolean
  /** Leave the real read of `evals/` in place. */
  realCases?: boolean
  launch?: () => Effect.Effect<Browser, { message: string }>
}

const setup = (over: Setup = {}) => {
  const out: string[] = []
  const ids: string[] = []
  const files = new Map<string, string>()
  const launched = { n: 0 }
  const served: string[] = []
  let calls = 0
  const answers = over.answers ?? [{ a: 'e1', b: 'e2', reason: 'x' }]
  const model: Model = {
    ask: (q) => {
      ids.push(q.callId)
      return Effect.succeed({ ...answer(answers[calls++ % answers.length]), costUsd: over.cost ?? 0.01 })
    },
  }
  const controller = new AbortController()
  const d: EvalsDeps & { real: NonNullable<EvalsDeps['real']> } = {
    evalsDir,
    ...(over.realCases === true ? {} : { read: () => Effect.succeed(readOf(over.cases ?? [aligned()], over.refused)) }),
    launch:
      over.launch ??
      (() => {
        launched.n++
        return Effect.succeed(browserOf(over.page))
      }),
    serve: (dir: string) => Effect.sync(() => (served.push(dir), 'http://x')),
    installed: () => Effect.succeed(over.installed ?? true),
    out: (l: string) => void out.push(l),
    signal: controller.signal,
    real: {
      now: () => new Date('2026-12-29T09:05:00Z'),
      commit: () => Effect.succeed('abc1234'),
      evalsDir: '/e',
      home: '/h',
      fs: {
        mkdirp: () => Effect.void,
        mkdirNew: over.mkdirNew ?? (() => Effect.void),
        write: (p: string, t: string): Effect.Effect<void, Error> => Effect.sync(() => void files.set(p, t)),
      },
      makeModel: () => Effect.succeed(model),
    },
  }
  return { d, out, ids, files, launched, served }
}

const main = (args: string[], d: EvalsDeps) => Effect.runPromise(evalsMain(args, d))

describe('--dry, free, on what is there', () => {
  const dry = async (args: string[]) => {
    const s = setup({ realCases: true, page: {} })
    // The pages of the real cases are made from the cases: a fake browser has no Chromium to draw them.
    s.d.launch = () => Effect.succeed(browserOf({ byCase: real.cases }))
    const code = await main(args, s.d)
    return { code, ...s }
  }

  it('checks all twenty cases of every eval there is, with no name', async () => {
    const r = await dry(['--dry'])
    expect(r.out.filter((l) => l.startsWith('对  '))).toHaveLength(20)
    // 14 is the fake browser's number: it draws each page from its labels. Only `pnpm evals --dry layout` shows Chromium's.
    expect(r.out.at(-1)).toBe('对 20 / 共 20 · 14 个不同的问题')
    expect(r.code).toBe(0)
    expect(r.served).toEqual([`${evalsDir}/layout/cases`])
  })

  it('checks one eval, one scenario and one case by their names', async () => {
    const all = await dry(['--dry', 'layout'])
    expect(all.out.at(-1)).toBe('对 20 / 共 20 · 14 个不同的问题')
    const align = await dry(['--dry', 'layout/align'])
    expect(align.out.filter((l) => l.startsWith('对  align/'))).toHaveLength(16)
    expect(align.out.at(-1)).toMatch(/^对 16 \/ 共 16 · \d+ 个不同的问题$/)
    const space = await dry(['--dry', 'layout/space'])
    expect(space.out.at(-1)).toMatch(/^对 4 \/ 共 4 · \d+ 个不同的问题$/)
    const one = await dry(['--dry', 'layout/align/off-left-2px'])
    expect(one.out).toEqual(['对  align/off-left-2px', '对 1 / 共 1 · 1 个不同的问题'])
    expect(one.code).toBe(0)
  })

  it('counts the held-out cases under --dry, and only them with --held-out', async () => {
    expect((await dry(['--dry', '--held-out'])).out.at(-1)).toBe('对 6 / 共 6 · 6 个不同的问题')
  })
})

describe('--dry counts the different questions and refuses a held-out case that repeats an ordinary one', () => {
  const twins = (a: Partial<AnyCase>, b: Partial<AnyCase>) => [
    aligned({ case: 'a', name: 'align/a', ...a }),
    aligned({ case: 'b', name: 'align/b', ...b }),
  ]
  const run = async (cases: AnyCase[], args: string[]) => {
    const s = setup({ cases })
    const code = await main(args, s.d)
    return { code, out: s.out }
  }

  it('refuses a held-out case with the text of an ordinary one, and names both', async () => {
    const r = await run(twins({}, { heldOut: true }), ['--dry'])
    expect(r.code).toBe(1)
    expect(r.out).toContain('对 2 / 共 2 · 1 个不同的问题')
    expect(r.out.at(-1)).toContain('align/b')
    expect(r.out.at(-1)).toContain('align/a')
  })

  it('only counts two ordinary cases, or two held-out ones, that send the same text', async () => {
    for (const heldOut of [false, true]) {
      const r = await run(twins({ heldOut }, { heldOut }), ['--dry'])
      expect(r.code).toBe(0)
      expect(r.out.at(-1)).toBe('对 2 / 共 2 · 1 个不同的问题')
    }
  })

  it('compares only the cases it ran: --held-out over the same pair refuses nothing', async () => {
    const r = await run(twins({}, { heldOut: true }), ['--dry', '--held-out'])
    expect(r.code).toBe(0)
    expect(r.out.at(-1)).toBe('对 1 / 共 1 · 1 个不同的问题')
  })
})

describe('refusals', () => {
  const refused = async (args: string[], code = 2) => {
    const s = setup({ realCases: true })
    expect(await main(args, s.d)).toBe(code)
    expect(s.launched.n).toBe(0)
    expect(s.ids).toHaveLength(0)
    return s.out.join('\n')
  }

  it('shows the usage, made from the flags, on a second name, an unknown flag, and flags that exclude each other', async () => {
    for (const args of [
      ['--dry', 'layout', 'layout/align'],
      ['--dry', '--nope'],
      ['--dry', '--model', 'x'],
      ['--model'],
      [],
      ['--held-out'],
      ['layout//x'],
      ['layout/a/b/c'],
    ]) {
      const text = await refused(args)
      expect(text, args.join(' ')).toContain('用法')
      expect(text).toContain('--held-out')
    }
    expect(await refused(['--dry', '--model', 'x'])).toContain('--dry 和 --model 不能一起用')
  })

  it('lists the evals there are, for an unknown one, and exits 2', async () => {
    expect(await refused(['--dry', 'nope'])).toContain('有的是：layout')
  })

  it('names the scenarios, or the cases, there are for one that is not', async () => {
    expect(await refused(['--dry', 'layout/nope'])).toContain('有的是：align、space')
    const text = await refused(['--dry', 'layout/space/nope'])
    expect(text).toContain('space-equal-in-container')
    expect(text).not.toContain('off-left-2px')
  })

  it('takes no scenario or case without --dry: the paid run is layout and nothing narrower', async () => {
    expect(await refused(['layout/align'])).toContain('只能是 layout')
    expect(await refused(['layout/align/off-left-2px'])).toContain('只能是 layout')
    expect(await refused(['nope'])).toContain('有的是：layout')
  })

  it('refuses a case in the wrong folder by name before a browser starts, and one elsewhere when another is asked for', async () => {
    const space = real.cases.find((c) => c.scenario === 'space')!
    const text = JSON.stringify({ input: space.input, expected: space.expected, why: 'w', heldOut: false })
    const misfiled = parseCase(layout.ev, 'align', 'x', text)
    expect(misfiled).toHaveProperty('refused')
    const s = setup({ refused: [(misfiled as { refused: string }).refused], cases: real.cases })
    expect(await main(['--dry', 'layout/align/off-left-2px'], s.d)).toBe(1)
    expect(s.launched.n).toBe(0)
    expect(s.out.join('\n')).toMatch(/align\/x：这是 space 的题，放错在 align\/ 里/)
  })

  it('refuses a case of the real folders that has a field it does not have, by name', () => {
    const c = real.cases[0]!
    const text = JSON.stringify({ input: c.input, expected: c.expected, why: 'w', heldOut: false, note: 1 })
    expect(parseCase(layout.ev, c.scenario, c.case, text)).toEqual({
      refused: `${c.name}：case.json 没有 "note" 这个字段`,
    })
    const empty = JSON.stringify({ input: c.input, expected: c.expected, why: ' ', heldOut: false })
    expect(parseCase(layout.ev, c.scenario, c.case, empty)).toHaveProperty('refused')
  })

  it('does not start anything without --dry where it has no dependencies for a paid run', async () => {
    const s = setup({})
    const d = { ...s.d, real: undefined }
    expect(await main(['layout'], d)).toBe(1)
    expect(s.launched.n).toBe(0)
  })

  it('refuses without launching or downloading where Chromium is not installed', async () => {
    const s = setup({ installed: false })
    expect(await main(['layout', '--dry'], s.d)).toBe(1)
    expect(s.launched.n).toBe(0)
    expect(s.out.join('\n')).toContain('Chromium is not installed')
  })

  it('exits non-zero with the browser failure as it is said when Chromium is missing', async () => {
    const s = setup({ launch: () => Effect.fail({ message: 'run: npx playwright install chromium' }) })
    expect(await main(['layout', '--dry'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('playwright install chromium')
  })

  it('finds the evals by their entry.ts, and only those', async () => {
    expect(await Effect.runPromise(listEvals(evalsDir))).toEqual(['layout'])
  })
})

describe('a fault stops the run, and names the case', () => {
  it('stops on a label that matches no line, as a fault of the case, with the host still alive to print it', async () => {
    const slow = browserOf()
    const browser: Browser = {
      useCase: (n, body) =>
        slow.useCase(n, body).pipe(Effect.tap(() => Effect.promise(() => new Promise((r) => setTimeout(r, 20))))),
    }
    const host = new AbortController()
    const c = aligned({ expected: { result: 'pass', a: 'link "Nope"', b: 'img "Logo"' } })
    const s = setup({ cases: [c] })
    s.d.launch = () => Effect.succeed(browser)
    s.d.signal = host.signal
    const code = await Effect.runPromiseExit(evalsMain(['layout', '--dry'], s.d), { signal: host.signal })
    expect(code).toMatchObject({ _tag: 'Success', value: 1 })
    expect(s.out.join('\n')).toMatch(/^故障（case）align\/c：页面上没有 `link "Nope"`$/m)
    expect(host.signal.aborted).toBe(false)
  })

  it.each([
    [
      'an absent that a line starts',
      { result: 'fail', a: 'heading "Board"', b: null, absent: 'img' },
      '标准答案说没有',
    ],
    ['several lines and no #N', { result: 'pass', a: 'img', b: 'heading "Board"' }, '页面上有 2 个'],
    ['a #N past the count', { result: 'pass', a: 'img "Logo" #3', b: 'heading "Board"' }, '没有 #3'],
    ['both labels on one line', { result: 'pass', a: 'img "Logo"', b: 'img "Logo"' }, '同一个'],
  ])('is a case fault on %s, before the model is asked', async (_n, expected, why) => {
    const snapshot = `${SNAP}\n- img "Second" [ref=e3]`
    const s = setup({ cases: [aligned({ expected })], page: { snapshot } })
    expect(await main(['layout', '--dry'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain(`故障（case）align/c：`)
    expect(s.out.join('\n')).toContain(why)
    expect(s.ids).toHaveLength(0)
  })

  it('is a measurement fault where the elements are named rightly and the step comes to another result', async () => {
    const s = setup({ page: { e2: [40] } })
    expect(await main(['layout', '--dry'], s.d)).toBe(1)
    expect(s.out.join('\n')).toMatch(/故障（measurement）align\/c：元素都认对了/)
  })

  it.each([
    ['seen', 'check: align left of the heading "Board" and the logo', '量 e1 出错：seen broke'],
    ['window', 'check: same space left and right of the heading "Board" in the window', '量窗口 出错：window broke'],
    ['unstyled', 'check: align left of the heading "Board" and the logo', '读样式 出错：unstyled broke'],
  ] as const)('is a page fault where %s fails, though a second try answers (#2010)', async (breaks, step, why) => {
    const inWindow = step.endsWith('in the window')
    const c = aligned({
      input: { step },
      expected: inWindow
        ? { result: 'fail', a: 'heading "Board"' }
        : { result: 'pass', a: 'heading "Board"', b: 'img "Logo"' },
    })
    const s = setup({ cases: [c], page: { breaks, breaksOnce: true } })
    expect(await main(['layout', '--dry'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain(`故障（page）align/c：`)
    expect(s.out.join('\n')).toContain(why)
  })

  it('is a page fault where the page answers 404, or the browser loses its trace', async () => {
    for (const page of [{ status: 404 }, { traceError: 'disk full' }]) {
      const s = setup({ page })
      expect(await main(['layout', '--dry'], s.d)).toBe(1)
      expect(s.out.join('\n')).toContain('故障（page）')
    }
  })

  it('does not stop for a grader whose result breaks the form: that is a case fault, said once', async () => {
    for (const grade of [
      () => Effect.succeed([{ item: 'answer', reason: 'x', result: 'pass' as const }]),
      () =>
        Effect.succeed([
          { item: 'answer', reason: 'x', result: 'pass' as const },
          { item: 'answer', reason: 'x', result: 'pass' as const },
        ]),
      () =>
        Effect.succeed([
          { item: 'element', reason: 'x', result: 'pass' as const },
          { item: 'answer', reason: 'x', result: 'pass' as const },
        ]),
      () =>
        Effect.succeed([
          { item: 'answer', reason: 'x', result: 'pass' as const },
          { item: 'element', reason: '  ', result: 'pass' as const },
        ]),
      () => Effect.succeed([{ item: 'answer', reason: '', result: 'pass' as const }]),
    ]) {
      const s = setup({})
      s.d.load = () => Effect.succeed({ ...layout, grader: { ...layout.grader, grade } })
      expect(await main(['layout', '--dry'], s.d)).toBe(1)
      expect(s.out.join('\n')).toContain('故障（case）align/c：')
      expect(s.out.join('\n')).toContain('评分器的结果不合格式')
    }
  })

  it('is a case fault where the eval answers a dry run with a Fault, and the model is never asked', async () => {
    const s = setup({})
    s.d.load = () =>
      Effect.succeed({
        ...layout,
        ev: {
          ...layout.ev,
          dryAnswer: () => Object.assign(new Error('x'), { _tag: 'Fault', kind: 'case', message: '没有这个答案' }),
        },
      })
    expect(await main(['layout', '--dry'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('故障（case）align/c：没有这个答案')
  })
})

describe('what a line says', () => {
  it('names each failed item and its reason, and counts the right ones', async () => {
    const s = setup({ page: { e2: [16] }, answers: [{ a: 'e1', b: 'e1', reason: 'x' }] })
    // A dry run is always right; a wrong answer comes from a paid run, whose free pass came first.
    expect(await main(['layout'], s.d)).toBe(1)
    const lines = s.out.filter((l) => l.startsWith('错  '))
    expect(lines.length).toBeGreaterThan(0)
    expect(lines[0]).toMatch(/^错 {2}align\/c {2}元素：要的是 `img "Logo"`，给的是 `heading "Board"`/)
    expect(s.out.some((l) => l.startsWith('对 1 / 共 1'))).toBe(true)
  })
})

describe('the Chromium preflight', () => {
  it("runs after the browser path is set, so it reads Lingtai's directory and not the default cache", async () => {
    const before = process.env['PLAYWRIGHT_BROWSERS_PATH']
    delete process.env['PLAYWRIGHT_BROWSERS_PATH']
    try {
      await Effect.runPromise(chromiumReady())
      expect(process.env['PLAYWRIGHT_BROWSERS_PATH']).toMatch(/browsers$/)
    } finally {
      if (before === undefined) delete process.env['PLAYWRIGHT_BROWSERS_PATH']
      else process.env['PLAYWRIGHT_BROWSERS_PATH'] = before
    }
  })
})

describe('the second answer after a right null', () => {
  // The case says the logo is not there, so the right answer is a null, and production asks again. The second answer
  // names the logo, which the page has, so the step passes. The graded answer is the first, and it was right.
  const absent = aligned({ expected: { result: 'fail', a: 'heading "Board"', b: null, absent: 'link' } })

  it('asks twice under --dry, and is right', async () => {
    const s = setup({ cases: [absent] })
    expect(await main(['layout', '--dry'], s.d)).toBe(0)
    // Production asks again after a null, and the dry answer is the same right null both times.
    expect(s.out).toEqual(['对  align/c （第二次答对了）', '对 1 / 共 1 · 1 个不同的问题'])
  })

  it('is right, with no fault, and says the second answer did not recover', async () => {
    const s = setup({
      cases: [absent],
      answers: [
        { a: 'e1', b: null, reason: 'x' },
        { a: 'e1', b: 'e2', reason: 'x' },
      ],
    })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.out).toContain('对  align/c （第二次没答对）')
    expect(s.out.some((l) => l.startsWith('故障'))).toBe(false)
    expect(s.ids).toHaveLength(6)
  })

  it('says a fault of the second answer on the line, and goes on', async () => {
    // The first answer is unread, so the case is wrong; the second names the right elements, and they measure
    // misaligned where `pass` was expected: a measurement fault, of the second answer only.
    const c = aligned()
    const s = setup({
      cases: [c],
      page: { e2: [16, 40] },
      answers: [{ nonsense: 1 }, { a: 'e1', b: 'e2', reason: 'x' }],
    })
    expect(await main(['layout'], s.d)).toBe(1)
    const line = s.out.find((l) => l.startsWith('错  '))!
    expect(line).toContain('回答：')
    expect(line).toContain(' 第二次：元素都认对了')
    expect(s.out.some((l) => l.startsWith('故障'))).toBe(false)
    expect(s.files.get('/e/layout/results/2026-12-29-0905.md')).toMatch(/fails\n$/)
  })
})

describe('the paid run', () => {
  it('asks each case three times, each under a call id of its own, and writes the summary', async () => {
    const s = setup({})
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.ids).toHaveLength(3)
    expect(new Set(s.ids).size).toBe(3)
    expect(s.ids.map((i) => i.split(':')[1])).toEqual([
      'evals-layout-2026-12-29-0905-align-c-1',
      'evals-layout-2026-12-29-0905-align-c-2',
      'evals-layout-2026-12-29-0905-align-c-3',
    ])
    expect(s.files.get('/e/layout/results/2026-12-29-0905.md')).toMatch(/passes\n$/)
    expect(s.files.has('/e/layout/prompt.snapshot.md')).toBe(true)
    expect(JSON.parse(s.files.get('/h/evals/layout/2026-12-29-0905/align/c/2/grade.json')!)).toMatchObject([
      { item: 'answer', result: 'pass' },
      { item: 'element', result: 'pass' },
    ])
    expect(s.out.join('\n')).toContain('passes')
  })

  it('keeps two cases of one name in two scenarios apart, in the sessions and in the folders', async () => {
    const space = aligned({
      scenario: 'space',
      name: 'space/c',
      input: { step: 'check: same space left and right of the heading "Board" in the window' },
      expected: { result: 'fail', a: 'heading "Board"' },
    })
    const s = setup({ cases: [aligned(), space], page: { e2: [16] }, answers: [{ a: 'e1', b: null, reason: 'x' }] })
    await main(['layout'], s.d)
    const stamps = s.ids.map((i) => i.split(':')[1]!)
    expect(stamps).toContain('evals-layout-2026-12-29-0905-align-c-1')
    expect(stamps).toContain('evals-layout-2026-12-29-0905-space-c-1')
    expect([...s.files.keys()].some((p) => p.startsWith('/h/evals/layout/2026-12-29-0905/space/c/1/'))).toBe(true)
  })

  it('is refused by name before any call where the run folder exists', async () => {
    const s = setup({ mkdirNew: () => Effect.fail(new Error('EEXIST')) })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.ids).toHaveLength(0)
    expect(s.out.join('\n')).toContain('/h/evals/layout/2026-12-29-0905')
  })

  it('leaves the held-out cases out and counts them; --held-out runs only those', async () => {
    const held = aligned({ case: 'h', name: 'align/h', heldOut: true })
    const a = setup({ cases: [aligned(), held] })
    await main(['layout'], a.d)
    expect(a.ids).toHaveLength(3)
    expect([...a.files.values()].find((t) => t.startsWith('# layout'))).toContain('left out: 1 held-out case')
    const b = setup({ cases: [aligned(), held] })
    await main(['layout', '--held-out'], b.d)
    expect(b.ids).toHaveLength(3)
    expect(b.ids[0]).toContain('-align-h-1')
  })

  it('fails, and writes which item failed and why, where a run names the wrong element', async () => {
    const s = setup({ answers: [{ a: 'e2', b: 'e1', reason: 'x' }] })
    expect(await main(['layout'], s.d)).toBe(1)
    const text = s.files.get('/e/layout/results/2026-12-29-0905.md')!
    expect(text).toMatch(/fails\n$/)
    expect(text).toContain('- element (元素) failed: 1')
    expect(text).toContain('- align/c: run 1: 元素: 要的是')
    expect(text).not.toContain('false alarm')
  })

  it('writes an incomplete summary and exits 1 when one call costs over $0.30', async () => {
    const s = setup({ cost: 0.5 })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.ids).toHaveLength(1)
    const text = s.files.get('/e/layout/results/2026-12-29-0905.md')!
    expect(text).toContain('one call cost $0.50 in case align/c')
    expect(text).toMatch(/incomplete\n$/)
  })

  it('is incomplete and exits 1 where the run folder cannot be written but the results can', async () => {
    const s = setup({})
    const write = s.d.real.fs.write
    s.d.real.fs.write = (p, t) => (p.startsWith('/h/') ? Effect.fail(new Error('ENOSPC')) : write(p, t))
    expect(await main(['layout'], s.d)).toBe(1)
    const text = s.files.get('/e/layout/results/2026-12-29-0905.md')!
    expect(text).toMatch(/incomplete\n$/)
    expect(text).toContain('ENOSPC')
    expect(s.out.join('\n')).toContain('could not write /h/')
  })

  it('stops a paid run whose free check was clean, where the read fails only from the second run', async () => {
    const s = setup({ page: { breaks: 'seen', breaksOnce: true, breaksFrom: 2 } })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('故障（page）align/c：量 e1 出错：seen broke')
    expect([...s.files.keys()].filter((p) => p.startsWith('/e/layout/results'))).toEqual([])
  })
})
