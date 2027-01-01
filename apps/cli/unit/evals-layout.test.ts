import { type Browser, type Model, type ModelAnswer, type Page, PageError, placePrompt } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type CaseFile,
  type Call,
  dryModel,
  gradeCalls,
  parseCaseFile,
  resolveLabel,
  runCase,
} from '../src/evals/layout.ts'
import { chromiumReady, evalsMain } from '../src/evals/run.ts'

const SNAP = '- heading "Board" [level=1] [ref=e1]\n- img "Logo" [ref=e2]'
const rect = (left: number) => ({ left, top: 0, right: left + 40, bottom: 20 })

interface Opts {
  snapshot?: string
  snapshotFails?: boolean
  status?: number
  traceError?: string
  places?: Record<string, { left: number; top: number; right: number; bottom: number }>
  /** Which read of the page fails (#2010). */
  breaks?: 'seen' | 'window' | 'unstyled'
  /** The failing read fails once per `useCase` invocation, and answers after. */
  breaksOnce?: boolean
  /** The failing read starts from this `useCase` invocation (1 is the first). */
  breaksFrom?: number
  /** Refs whose element is on the page but hidden: `seen` answers `{ hidden: true }`. */
  hidden?: string[]
}

const browserOf = (o: Opts = {}): Browser => {
  let invocation = 0
  const makePage = (): Page => {
    const n = ++invocation
    let failed = 0
    const fails = (call: string): boolean => {
      if (o.breaks !== call || n < (o.breaksFrom ?? 1)) return false
      if (o.breaksOnce === true && failed++ > 0) return false
      return true
    }
    const broke = (call: string) => Effect.fail(new PageError({ message: `${call} broke` }))
    return pageOf(fails, broke)
  }
  const pageOf = (fails: (c: string) => boolean, broke: (c: string) => Effect.Effect<never, PageError>): Page =>
    ({
      goto: () => Effect.succeed({ note: null, status: o.status ?? 200 }),
      setViewport: () => Effect.void,
      unstyled: () => (fails('unstyled') ? broke('unstyled') : Effect.succeed(null)),
      snapshot: () =>
        o.snapshotFails === true ? Effect.fail(new PageError({ message: 'gone' })) : Effect.succeed(o.snapshot ?? SNAP),
      url: () => 'http://x/c/page.html',
      seen: (ref: string) => {
        if (fails('seen')) return broke('seen')
        if (o.hidden?.includes(ref) === true) return Effect.succeed({ hidden: true })
        const at = (o.places ?? { e1: rect(16), e2: rect(16) })[ref]
        return at === undefined ? Effect.fail(new PageError({ message: 'no such element' })) : Effect.succeed(at)
      },
      window: () => (fails('window') ? broke('window') : Effect.succeed({ width: 1280, height: 720 })),
      screenshot: () => Effect.succeed(new Uint8Array([1])),
      picture: (targets: ReadonlyArray<{ ref: string }>) =>
        Effect.succeed({
          png: new Uint8Array([2]),
          width: 1280,
          height: 720,
          window: { left: 0, top: 0, right: 1280, bottom: 720 },
          boxes: targets.map((t) => (o.places ?? { e1: rect(16), e2: rect(16) })[t.ref] ?? null),
        }),
    }) as unknown as Page
  return {
    useCase: (_n, body) =>
      body(makePage()).pipe(Effect.map((value) => ({ value, trace: null, traceError: o.traceError ?? null }))),
  }
}

const answer = (a: unknown): ModelAnswer => ({ answer: a, costUsd: 0, failure: null })

/** A model that answers from a script, one entry per call (the last repeats), and counts its calls. */
const scripted = (...answers: ModelAnswer[]) => {
  const calls: string[] = []
  const model: Model = {
    ask: (q) => {
      calls.push(q.prompt)
      return Effect.succeed(answers[Math.min(calls.length, answers.length) - 1]!)
    },
  }
  return { model, calls }
}

const aligned: CaseFile = {
  name: 'c',
  step: 'check: align left of the heading "Board" and the logo',
  expect: 'pass',
  a: 'heading "Board"',
  b: 'img "Logo"',
  absent: undefined,
  why: '',
  heldOut: false,
  from: undefined,
}

const run = (c: CaseFile, model: Model, o: Opts = {}) => {
  const controller = new AbortController()
  return Effect.runPromise(
    runCase(c, {
      browser: browserOf(o),
      model,
      base: 'http://x',
      signal: controller.signal,
      abort: () => controller.abort(),
    }),
  )
}

const gradeOf = (r: Awaited<ReturnType<typeof run>>) => ('graded' in r ? r.graded : r)

describe('the grade of one run', () => {
  it('is right when the right elements were measured and the step went as expected', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    expect(gradeOf(await run(aligned, model))).toEqual({ grade: 'right', recovered: null })
  })

  it('is a false alarm when pass was expected, the right elements were measured, and the step is red', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    const r = await run(aligned, model, { places: { e1: rect(16), e2: rect(40) } })
    expect(gradeOf(r)).toMatchObject({ grade: 'false alarm' })
  })

  it('is a wrong element where pass was expected and other elements were measured, whether red or not', async () => {
    const same = scripted(answer({ a: 'e1', b: 'e1' }))
    expect(gradeOf(await run(aligned, same.model))).toMatchObject({ grade: 'wrong element' })
    const red = scripted(answer({ a: 'e1', b: 'e3' }))
    const snap = `${SNAP}\n- img "Other" [ref=e3]`
    const r = await run(aligned, red.model, { snapshot: snap, places: { e1: rect(16), e3: rect(40) } })
    expect(gradeOf(r)).toMatchObject({ grade: 'wrong element' })
  })

  it('is a miss where fail was expected and the step passed', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    expect(gradeOf(await run({ ...aligned, expect: 'fail' }, model))).toMatchObject({ grade: 'miss' })
  })

  it('is a miss where fail was expected and the step was red over other elements: a red for the wrong reason', async () => {
    const snap = `${SNAP}\n- img "Other" [ref=e3]`
    const { model } = scripted(answer({ a: 'e1', b: 'e3' }))
    const r = await run({ ...aligned, expect: 'fail' }, model, {
      snapshot: snap,
      places: { e1: rect(16), e3: rect(40) },
    })
    expect(gradeOf(r)).toMatchObject({ grade: 'miss' })
  })

  it('is right where fail was expected, the labelled elements were measured and the step is red', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    const r = await run({ ...aligned, expect: 'fail' }, model, { places: { e1: rect(16), e2: rect(40) } })
    expect(gradeOf(r)).toMatchObject({ grade: 'right' })
  })

  it('counts one ref for both as other elements, even where both labels name the same element', async () => {
    const c: CaseFile = { ...aligned, expect: 'fail', b: 'heading "Board"' }
    const r = await run(c, dryModel(c), { places: { e1: rect(16), e2: rect(40) } })
    expect(gradeOf(r)).toMatchObject({ grade: 'miss' })
    expect(gradeOf(r)).not.toMatchObject({ grade: 'right' })
  })

  it('counts a swapped pair as other elements', async () => {
    const { model } = scripted(answer({ a: 'e2', b: 'e1' }))
    expect(gradeOf(await run(aligned, model))).toMatchObject({ grade: 'wrong element' })
  })

  it('is not found where the model answered null for an element the page has', async () => {
    const { model } = scripted(answer({ a: 'e1', b: null }), answer({ a: 'e1', b: null }))
    expect(gradeOf(await run(aligned, model))).toMatchObject({ grade: 'not found' })
  })

  it('is right where the element is absent, the model answered null, and the step is red', async () => {
    const c: CaseFile = { ...aligned, expect: 'fail', b: null, absent: 'img' }
    const { model } = scripted(answer({ a: 'e1', b: null }))
    expect(gradeOf(await run(c, model, { snapshot: '- heading "Board" [level=1] [ref=e1]' }))).toMatchObject({
      grade: 'right',
    })
  })

  it('is no answer where the call failed or the answer cannot be read', async () => {
    const failed = scripted({ answer: null, costUsd: 0, failure: 'timeout' })
    expect(gradeOf(await run(aligned, failed.model))).toMatchObject({ grade: 'no answer' })
    const unreadable = scripted(answer({ a: 7 }))
    expect(gradeOf(await run(aligned, unreadable.model))).toMatchObject({ grade: 'no answer' })
  })

  it('grades the first of two answers and reports whether the second named the labelled elements', async () => {
    const bad = scripted(answer({ a: 'e1', b: 'e1' }), answer({ a: 'e1', b: 'e2' }))
    const first = gradeOf(await run(aligned, bad.model))
    expect(first).toEqual({ grade: 'wrong element', recovered: true })
    const none = scripted(answer({ a: 'e1', b: null }), answer({ a: 'e1', b: 'e2' }))
    expect(gradeOf(await run(aligned, none.model))).toEqual({ grade: 'not found', recovered: true })
    const still = scripted(answer({ a: 'e1', b: null }), answer({ a: 'e1', b: null }))
    expect(gradeOf(await run(aligned, still.model))).toEqual({ grade: 'not found', recovered: false })
    expect(none.calls).toHaveLength(2)
  })

  it('reads the grade off the calls alone', () => {
    const call: Call = {
      snapshot: SNAP,
      answer: answer({ a: 'e1', b: 'e2' }),
      labels: { a: 'e1', b: 'e2' },
    }
    expect(gradeCalls('pass', 'passed', [call])).toEqual({ grade: 'right', recovered: null })
    expect(gradeCalls('fail', 'passed', [call])).toEqual({ grade: 'miss', recovered: null })
  })
})

describe('a run with no score', () => {
  it('stops where the page answers 404', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    const r = await run(aligned, model, { status: 404 })
    expect(r).toMatchObject({ stop: expect.stringContaining('did not open') })
    expect(r).not.toHaveProperty('graded')
  })

  it('stops where the layout step is broken', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    const r = await run(aligned, model, { snapshotFails: true })
    expect(r).toMatchObject({ stop: expect.stringContaining('broken') })
  })

  it('stops where the use case is broken, as a lost trace makes it', async () => {
    const { model } = scripted(answer({ a: 'e1', b: 'e2' }))
    const r = await run(aligned, model, { traceError: 'disk full' })
    expect(r).toMatchObject({ stop: expect.stringContaining('use case is broken') })
  })

  it('names the case and fails where a refusal comes while the browser is still cleaning up', async () => {
    const slow = browserOf()
    const browser: Browser = {
      useCase: (n, body) =>
        slow.useCase(n, body).pipe(Effect.tap(() => Effect.promise(() => new Promise((r) => setTimeout(r, 20))))),
    }
    const out: string[] = []
    const host = new AbortController()
    const c: CaseFile = { ...aligned, a: 'link "Nope"' }
    const code = await Effect.runPromiseExit(
      evalsMain(['layout', '--dry'], {
        casesDir: '/x',
        read: () => Effect.succeed({ cases: [c], refused: [] }),
        launch: () => Effect.succeed(browser),
        serve: () => Effect.succeed('http://x'),
        installed: () => Effect.succeed(true),
        out: (l) => void out.push(l),
        signal: host.signal,
      }),
      { signal: host.signal },
    )
    expect(code).toMatchObject({ _tag: 'Success', value: 1 })
    expect(out.join('\n')).toMatch(/^STOP {3}c: case c: .*matches no line/m)
    expect(host.signal.aborted).toBe(false)
  })

  it.each([
    ['an absent that matches a line', { ...aligned, b: null, absent: 'img' }, 'matches a line'],
    ['a label that matches no line', { ...aligned, a: 'link "Nope"' }, 'matches no line'],
    ['two lines with no number', { ...aligned, a: 'img' }, 'matches 2 lines'],
  ])('stops before the first call on %s', async (_n, c, why) => {
    const { model, calls } = scripted(answer({ a: 'e1', b: 'e2' }))
    const snapshot = `${SNAP}\n- img "Second" [ref=e3]`
    const r = await run(c, model, { snapshot })
    expect(r).toMatchObject({ stop: expect.stringContaining(why) })
    expect((r as { stop: string }).stop).toContain('case c')
    expect(calls).toHaveLength(0)
  })
})

describe('labels', () => {
  const snap = '- img "A" [ref=e1]\n- img "B" [ref=e2]\n- text: img "x" [ref=e9]'
  it('counts lines down the page with #N, and reads refs from the metadata only', () => {
    expect(resolveLabel(snap, 'img #2')).toEqual({ ref: 'e2' })
    expect(resolveLabel(snap, 'img "A"')).toEqual({ ref: 'e1' })
    expect(resolveLabel(snap, 'img #3')).toMatchObject({ refused: expect.any(String) })
  })

  it('finds the snapshot in a prompt placePrompt wrote', async () => {
    const prompts: string[] = []
    const model: Model = {
      ask: (q) => {
        prompts.push(q.prompt)
        return Effect.succeed(answer({ a: 'e1', b: 'e2' }))
      },
    }
    // The prompt the production runner writes is what the wrapper reads; the test builds it the same way.
    expect(placePrompt({ a: 'x', b: 'y', snapshot: SNAP }).endsWith(`\nSnapshot:\n${SNAP}`)).toBe(true)
    await run(aligned, model)
    expect(prompts[0]!.endsWith(SNAP)).toBe(true)
  })
})

describe('the case form', () => {
  const ok = JSON.stringify({
    step: aligned.step,
    expect: 'pass',
    a: aligned.a,
    b: aligned.b,
    why: 'w',
    heldOut: false,
  })
  it('reads a case, and refuses a field it does not have by name', () => {
    expect(parseCaseFile('c', ok)).toMatchObject({ name: 'c', expect: 'pass' })
    expect(parseCaseFile('c', ok.replace('"why"', '"nope":1,"why"'))).toEqual({
      refused: expect.stringContaining('no field "nope"'),
    })
  })
  it('wants b exactly where the step is not in the window, and absent exactly with a null label', () => {
    const win = JSON.stringify({
      step: 'check: same space left and right of the heading "Card" in the window',
      expect: 'fail',
      a: 'heading "Card"',
      why: 'w',
      heldOut: false,
    })
    expect(parseCaseFile('c', win)).toMatchObject({ name: 'c' })
    expect(parseCaseFile('c', win.replace('"a"', '"b":"x","a"'))).toHaveProperty('refused')
    expect(parseCaseFile('c', ok.replace(',"b":"img \\"Logo\\""', ''))).toHaveProperty('refused')
    expect(parseCaseFile('c', ok.replace('"why"', '"absent":"img","why"'))).toHaveProperty('refused')
    expect(parseCaseFile('c', ok.replace('"img \\"Logo\\""', 'null'))).toHaveProperty('refused')
  })
})

describe('evalsMain', () => {
  const deps = (over: Partial<Parameters<typeof evalsMain>[1]> = {}) => {
    const out: string[] = []
    const launched = { n: 0 }
    const controller = new AbortController()
    return {
      out,
      launched,
      deps: {
        casesDir: '/x',
        read: () => Effect.succeed({ cases: [aligned], refused: [] }),
        launch: () => {
          launched.n++
          return Effect.succeed(browserOf())
        },
        serve: () => Effect.succeed('http://x'),
        installed: () => Effect.succeed(true),
        out: (l: string) => void out.push(l),
        signal: controller.signal,
        ...over,
      },
    }
  }

  it('lists the evals there are for an unknown name', async () => {
    const { out, deps: d } = deps()
    expect(await Effect.runPromise(evalsMain(['nope', '--dry'], d))).not.toBe(0)
    expect(out.join('\n')).toContain('layout')
  })

  it('does not start anything without --dry', async () => {
    const { out, launched, deps: d } = deps()
    expect(await Effect.runPromise(evalsMain(['layout'], d))).toBe(1)
    expect(launched.n).toBe(0)
    expect(out.join('\n')).toContain('needs its dependencies')
  })

  it('refuses without launching or downloading where Chromium is not installed', async () => {
    const { out, launched, deps: d } = deps({ installed: () => Effect.succeed(false) })
    expect(await Effect.runPromise(evalsMain(['layout', '--dry'], d))).toBe(1)
    expect(launched.n).toBe(0)
    expect(out.join('\n')).toContain('Chromium is not installed')
  })

  it('exits non-zero with the browser failure as it is said when Chromium is missing', async () => {
    const { out, deps: d } = deps({ launch: () => Effect.fail({ message: 'run: npx playwright install chromium' }) })
    expect(await Effect.runPromise(evalsMain(['layout', '--dry'], d))).toBe(1)
    expect(out.join('\n')).toContain('playwright install chromium')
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

describe('evalsMain, the real run', () => {
  const setup = (
    over: { cases?: CaseFile[]; mkdirNew?: () => Effect.Effect<void, Error>; cost?: number; page?: Opts } = {},
  ) => {
    const out: string[] = []
    const ids: string[] = []
    const files = new Map<string, string>()
    const model: Model = {
      ask: (q) => {
        ids.push(q.callId)
        return Effect.succeed({ answer: { a: 'e1', b: 'e2', reason: 'x' }, costUsd: over.cost ?? 0.01, failure: null })
      },
    }
    const controller = new AbortController()
    const d = {
      casesDir: '/x',
      read: () => Effect.succeed({ cases: over.cases ?? [aligned], refused: [] }),
      launch: () => Effect.succeed(browserOf(over.page)),
      serve: () => Effect.succeed('http://x'),
      installed: () => Effect.succeed(true),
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
    return { d, out, ids, files }
  }

  it('asks each case three times, each under a call id of its own, and writes the summary', async () => {
    const { d, ids, files, out } = setup()
    expect(await Effect.runPromise(evalsMain(['layout'], d))).toBe(0)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
    expect(ids.map((i) => i.split(':')[1])).toEqual([
      'evals-layout-2026-12-29-0905-c-1',
      'evals-layout-2026-12-29-0905-c-2',
      'evals-layout-2026-12-29-0905-c-3',
    ])
    expect(files.get('/e/layout/results/2026-12-29-0905.md')).toMatch(/passes\n$/)
    expect(files.has('/e/layout/prompt.snapshot.md')).toBe(true)
    expect(files.has('/h/evals/layout/2026-12-29-0905/c/2/grade.json')).toBe(true)
    expect(out.join('\n')).toContain('passes')
  })

  it('is refused by name before any call where the run folder exists', async () => {
    const { d, ids, out } = setup({ mkdirNew: () => Effect.fail(new Error('EEXIST')) })
    expect(await Effect.runPromise(evalsMain(['layout'], d))).toBe(1)
    expect(ids).toHaveLength(0)
    expect(out.join('\n')).toContain('/h/evals/layout/2026-12-29-0905')
  })

  it('leaves the held-out cases out and counts them; --held-out runs only those', async () => {
    const held = { ...aligned, name: 'h', heldOut: true }
    const a = setup({ cases: [aligned, held] })
    await Effect.runPromise(evalsMain(['layout'], a.d))
    expect(a.ids).toHaveLength(3)
    expect([...a.files.values()].find((t) => t.startsWith('# layout'))).toContain('left out: 1 held-out case')
    const b = setup({ cases: [aligned, held] })
    await Effect.runPromise(evalsMain(['layout', '--held-out'], b.d))
    expect(b.ids).toHaveLength(3)
    expect(b.ids[0]).toContain('-h-1')
  })

  it('writes an incomplete summary and exits 1 when one call costs over $0.30', async () => {
    const { d, ids, files } = setup({ cost: 0.5 })
    expect(await Effect.runPromise(evalsMain(['layout'], d))).toBe(1)
    expect(ids).toHaveLength(1)
    const text = files.get('/e/layout/results/2026-12-29-0905.md')!
    expect(text).toContain('one call cost $0.50 in case c')
    expect(text).toMatch(/incomplete\n$/)
  })

  it('is incomplete and exits 1 where the run folder cannot be written but the results can', async () => {
    const { d, files, out } = setup()
    const write = d.real.fs.write
    d.real.fs.write = (p, t) => (p.startsWith('/h/') ? Effect.fail(new Error('ENOSPC')) : write(p, t))
    expect(await Effect.runPromise(evalsMain(['layout'], d))).toBe(1)
    const text = files.get('/e/layout/results/2026-12-29-0905.md')!
    expect(text).toMatch(/incomplete\n$/)
    expect(text).toContain('ENOSPC')
    expect(out.join('\n')).toContain('could not write /h/')
  })

  it('refuses --model with --dry', async () => {
    const { d, out } = setup()
    expect(await Effect.runPromise(evalsMain(['layout', '--dry', '--model', 'x'], d))).toBe(2)
    expect(out.join('\n')).toContain('--dry')
  })
})

describe('a failed measurement is never a grade (#2010)', () => {
  const both = answer({ a: 'e1', b: 'e2' })
  const windowCase: CaseFile = {
    ...aligned,
    step: 'check: same space left and right of the heading "Board" in the window',
    b: undefined,
  }
  const cases: [string, CaseFile, 'seen' | 'window' | 'unstyled', string][] = [
    ['seen', aligned, 'seen', 'the page broke: seen(e1) failed: seen broke'],
    ['window', windowCase, 'window', 'the page broke: window() failed: window broke'],
    ['unstyled', aligned, 'unstyled', 'the page broke: unstyled() failed: unstyled broke'],
  ]

  it.each(cases)("stops where %s fails, naming the call and the browser's words", async (_n, c, breaks, why) => {
    for (const expectation of ['pass', 'fail'] as const) {
      const r = await run({ ...c, expect: expectation }, scripted(both).model, { breaks })
      expect(r).toMatchObject({ stop: why })
      expect(r).not.toHaveProperty('graded')
    }
  })

  it('stops where a seen failed once and the second try answered, for a case that expects pass', async () => {
    const { model } = scripted(both)
    const r = await run(aligned, model, { breaks: 'seen', breaksOnce: true })
    expect(r).toMatchObject({ stop: expect.stringContaining('seen(e1) failed') })
  })

  it('keeps the first failure, not a later one', async () => {
    const r = await run(aligned, scripted(both).model, { breaks: 'seen' })
    expect((r as { stop: string }).stop).toContain('seen(e1)')
    expect((r as { stop: string }).stop).not.toContain('e2')
  })

  it('still grades a hidden element that was found and read', async () => {
    const c: CaseFile = { ...aligned, expect: 'fail' }
    const r = await run(c, scripted(both).model, { hidden: ['e2'] })
    expect(gradeOf(r)).toMatchObject({ grade: 'right' })
  })

  it('still grades right an absent element the model did not name', async () => {
    const c: CaseFile = { ...aligned, expect: 'fail', b: null, absent: 'img' }
    const r = await run(c, scripted(answer({ a: 'e1', b: null })).model, {
      snapshot: '- heading "Board" [level=1] [ref=e1]',
      breaks: 'seen',
      breaksFrom: 99,
    })
    expect(gradeOf(r)).toMatchObject({ grade: 'right' })
  })

  const stopped = async (page: Opts, args: string[]) => {
    const { d, out, files } = mainSetup(page)
    const code = await Effect.runPromise(evalsMain(args, d))
    return { code, out: out.join('\n'), files }
  }
  const mainSetup = (page: Opts) => {
    const out: string[] = []
    const files = new Map<string, string>()
    const model: Model = {
      ask: () => Effect.succeed({ answer: { a: 'e1', b: 'e2', reason: 'x' }, costUsd: 0.01, failure: null }),
    }
    const controller = new AbortController()
    const d = {
      casesDir: '/x',
      read: () => Effect.succeed({ cases: [aligned], refused: [] }),
      launch: () => Effect.succeed(browserOf(page)),
      serve: () => Effect.succeed('http://x'),
      installed: () => Effect.succeed(true),
      out: (l: string) => void out.push(l),
      signal: controller.signal,
      real: {
        now: () => new Date('2026-12-29T09:05:00Z'),
        commit: () => Effect.succeed('abc1234'),
        evalsDir: '/e',
        home: '/h',
        fs: {
          mkdirp: () => Effect.void,
          mkdirNew: () => Effect.void,
          write: (p: string, t: string): Effect.Effect<void, Error> => Effect.sync(() => void files.set(p, t)),
        },
        makeModel: () => Effect.succeed(model),
      },
    }
    return { d, out, files }
  }

  it('stops --dry with exit 1 and names the case and the call', async () => {
    const r = await stopped({ breaks: 'seen', breaksOnce: true }, ['layout', '--dry'])
    expect(r.code).toBe(1)
    expect(r.out).toContain('STOP   c: the page broke: seen(e1) failed: seen broke')
  })

  it('stops a paid run whose free check was clean, where the read fails only from the second run', async () => {
    const r = await stopped({ breaks: 'seen', breaksOnce: true, breaksFrom: 2 }, ['layout'])
    expect(r.code).toBe(1)
    expect(r.out).toContain('STOP   c: the page broke: seen(e1) failed: seen broke')
    expect([...r.files.keys()].filter((p) => p.startsWith('/e/layout/results'))).toEqual([])
  })

  it('writes nothing under results/ for a stopped paid run', async () => {
    for (const breaks of ['seen', 'unstyled'] as const) {
      const r = await stopped({ breaks }, ['layout'])
      expect(r.code).toBe(1)
      expect([...r.files.keys()].filter((p) => p.startsWith('/e/layout/results'))).toEqual([])
    }
  })
})
