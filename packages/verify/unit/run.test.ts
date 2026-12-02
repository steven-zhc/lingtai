import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type Boxes,
  type Browser,
  type Model,
  type ModelAnswer,
  type Page,
  type StyleRead,
  PageError,
  SeedFailed,
  type UseCase,
  type UseCaseOutcome,
  exitCodeOf,
  parseScript,
  runScript,
} from '../src/index.ts'

const SNAP = '- heading "Merged" [ref=e1]\n- link "PR 2" [ref=e2]\n- link "PR 1" [ref=e3]'

interface PageOpts {
  elements?: Record<string, { text: string; href?: string }>
  url?: string
  gotoFails?: string
  style?: StyleRead
  boxes?: Boxes
}

function fakePage(opts: PageOpts = {}) {
  const log: string[] = []
  const page: Page = {
    goto: (u) => {
      log.push(`goto ${u}`)
      return opts.gotoFails === undefined ? Effect.void : Effect.fail(new PageError({ message: opts.gotoFails }))
    },
    snapshot: () => Effect.succeed(SNAP),
    url: () => opts.url ?? 'http://x/p/demo/pr',
    textContent: (ref) => {
      const el = opts.elements?.[ref]
      return el === undefined
        ? Effect.fail(new PageError({ message: 'no such element' }))
        : Effect.succeed({ text: el.text, href: el.href ?? '' })
    },
    styleOf: (ref, property, expected) => {
      log.push(`styleOf ${ref} ${property} ${expected}`)
      return Effect.succeed(opts.style ?? { kind: 'computed', actual: 'rgb(0, 187, 85)', expected: 'rgb(0, 187, 85)' })
    },
    boxesOf: (ref) => {
      log.push(`boxesOf ${ref}`)
      return opts.boxes === undefined ? Effect.fail(new PageError({ message: 'no boxes' })) : Effect.succeed(opts.boxes)
    },
    act: (ref, action, value) => {
      log.push(`act ${action} ${ref} ${value}`)
      return Effect.void
    },
    screenshot: () => Effect.succeed(new Uint8Array([1])),
  }
  return { page, log }
}

const browserOf = (make: () => Page): Browser => ({
  useCase: (_n, body) =>
    body(make()).pipe(Effect.map((value) => ({ value, trace: new Uint8Array([9]), traceError: null }))),
})

const answer = (a: unknown): ModelAnswer => ({ answer: a, costUsd: 0.01, failure: null })
const none: ModelAnswer = { answer: null, costUsd: 0.02, failure: 'no structured output' }

function modelOf(answers: ModelAnswer[]) {
  const prompts: string[] = []
  const model: Model = {
    ask: (q) => {
      prompts.push(q.prompt)
      return Effect.succeed(answers.shift() ?? none)
    },
  }
  return { model, prompts }
}

const useCases = (script: string): UseCase[] => {
  const r = parseScript(script)
  if (!r.ok) throw new Error('bad script')
  return r.useCases
}

function run(
  script: string,
  o: { page?: PageOpts; answers?: ModelAnswer[]; seed?: Parameters<typeof runScript>[1]['seed']; pages?: Page[] },
) {
  const written: UseCaseOutcome[] = []
  const receipts: unknown[] = []
  const { model, prompts } = modelOf(o.answers ?? [])
  const pages = o.pages ?? []
  const fake = fakePage(o.page)
  const ctl = new AbortController()
  const deps = {
    browser: browserOf(() => pages.shift() ?? fake.page),
    model,
    ...(o.seed === undefined ? {} : { seed: o.seed }),
    spent: (r: unknown) => Effect.sync(() => void receipts.push(r)),
    write: (r: UseCaseOutcome) => Effect.sync(() => void written.push(r)),
    base: 'http://x',
    signal: ctl.signal,
    runStamp: 't',
  }
  return Effect.runPromise(runScript(useCases(script), deps)).then((summary) => ({
    summary,
    written,
    receipts,
    prompts,
    log: fake.log,
  }))
}

const MERGED = answer({ found: true, value: 'Merged', ref: 'e1', reason: '' })

describe('given:', () => {
  const script = '## a\n- given: prHistory { "project": "demo" }\n- do: open /x'
  it('calls the seed port with the name and the parsed args', async () => {
    const calls: unknown[] = []
    const r = await run(script, { seed: (n, a) => Effect.sync(() => void calls.push([n, a])) })
    expect(calls).toEqual([['prHistory', { project: 'demo' }]])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a failing seed is broken, names it, and ends the use case', async () => {
    const r = await run(script, { seed: () => Effect.fail(new SeedFailed({ message: 'seed prHistory exited 1' })) })
    const uc = r.summary.results[0]!
    expect(uc.status).toBe('broken')
    expect(uc.steps[0]).toMatchObject({ status: 'broken', message: 'seed prHistory exited 1' })
    expect(uc.steps[1]!.status).toBe('skipped')
    expect(r.log).toEqual([])
  })
  it('with no port is broken: no seed declared', async () => {
    const r = await run(script, {})
    expect(r.summary.results[0]!.steps[0]).toMatchObject({ status: 'broken', message: 'no seed declared' })
    expect(exitCodeOf(r.summary)).toBe(1)
  })
})

describe('check:', () => {
  const one = '## a\n- do: open /x\n- check: the title = "Merged"'
  const elements = { e1: { text: 'Merged' } }

  it('passes when the value is in the element and equals the expectation', async () => {
    const r = await run(one, { page: { elements }, answers: [MERGED] })
    expect(r.summary.results[0]!.status).toBe('passed')
    expect(exitCodeOf(r.summary)).toBe(0)
  })

  it('never shows the model the expected value', async () => {
    const r = await run(one.replace('"Merged"', '"SECRET-EXPECTED"'), { page: { elements }, answers: [MERGED, MERGED] })
    expect(r.prompts.length).toBeGreaterThan(0)
    for (const p of r.prompts) expect(p).not.toContain('SECRET-EXPECTED')
  })

  it('a value not in the named element fails as provenance', async () => {
    const lie = answer({ found: true, value: 'Merged', ref: 'e1', reason: '' })
    const r = await run(one, { page: { elements: { e1: { text: 'Open' } } }, answers: [lie, lie] })
    const step = r.summary.results[0]!.steps[1]!
    expect(step.status).toBe('failed')
    expect(step.message).toMatch(/^provenance:/)
  })

  it('a value in the element but different from the expectation fails with got/want', async () => {
    const a = answer({ found: true, value: 'Merged', ref: 'e1', reason: '' })
    const r = await run(one.replace('"Merged"', '"Closed"'), { page: { elements }, answers: [a, a] })
    expect(r.summary.results[0]!.steps[1]!.message).toBe('got "Merged", want = "Closed"')
  })

  it('a misread is read once more on a fresh snapshot, and the second result is final', async () => {
    const bad = answer({ found: true, value: 'Merged', ref: 'e1', reason: '' })
    const r = await run(one, {
      page: { elements: { e1: { text: 'Merged' } } },
      answers: [answer({ found: true, value: 'Open', ref: 'e1', reason: '' }), bad],
    })
    expect(r.summary.results[0]!.status).toBe('passed')
    expect(r.prompts).toHaveLength(2)
    expect(r.receipts).toHaveLength(2)
  })

  it('a ref that is not in the snapshot fails naming it, without touching the page', async () => {
    const ghost = answer({ found: true, value: 'Merged', ref: 'e99', reason: '' })
    const r = await run(one, { page: { elements }, answers: [ghost, ghost] })
    expect(r.summary.results[0]!.steps[1]!.message).toBe('ref e99 is not in the snapshot')
  })

  it('ref "url" is checked against the address', async () => {
    const u = answer({ found: true, value: '/p/demo/card/2', ref: 'url', reason: '' })
    const script = '## a\n- check: the address of the page now open matches /card/2$'
    const ok = await run(script, { page: { url: 'http://x/p/demo/card/2' }, answers: [u] })
    expect(ok.summary.results[0]!.status).toBe('passed')
    const bad = await run(script, { page: { url: 'http://x/p/demo/pr' }, answers: [u, u] })
    expect(bad.summary.results[0]!.steps[0]!.message).toMatch(/^provenance:/)
  })

  it('a failed check does not end its use case', async () => {
    const script = '## a\n- do: open /x\n- check: t = "Closed"\n- check: t = "Merged"'
    const r = await run(script, { page: { elements }, answers: [MERGED, MERGED, MERGED] })
    const uc = r.summary.results[0]!
    expect(uc.steps.map((s) => s.status)).toEqual(['passed', 'failed', 'passed'])
    expect(uc.status).toBe('failed')
    expect(exitCodeOf(r.summary)).toBe(1)
  })

  it('an unanswered call is retried once, its spend reported both times', async () => {
    const r = await run(one, { page: { elements }, answers: [none, none] })
    expect(r.summary.results[0]!.steps[1]!.message).toMatch(/^the model did not answer/)
    expect(r.receipts).toHaveLength(2)
    expect(r.receipts[0]).toMatchObject({ costUsd: 0.02 })
  })

  it('an answer that is not the schema is a no-answer', async () => {
    const r = await run(one, { page: { elements }, answers: [answer({ nonsense: 1 }), answer('x')] })
    expect(r.summary.results[0]!.steps[1]!.message).toMatch(/^the model did not answer/)
  })
})

describe('provenance is whole', () => {
  const list = '## a\n- do: open /x\n- check: the list in order = "PR 2, PR 1"'
  it('a list in the wrong order is not in the element', async () => {
    const a = answer({ found: true, value: 'PR 2, PR 1', ref: 'e1', reason: '' })
    const r = await run(list, { page: { elements: { e1: { text: 'PR 1 PR 2' } } }, answers: [a, a] })
    expect(r.summary.results[0]!.steps[1]!.message).toMatch(/^provenance:/)
  })
  it('a fragment of the address is not the address', async () => {
    const u = answer({ found: true, value: '/card/2', ref: 'url', reason: '' })
    const r = await run('## a\n- check: the address matches /card/2$', {
      page: { url: 'http://x/card/2/other' },
      answers: [u, u],
    })
    expect(r.summary.results[0]!.steps[0]!.message).toMatch(/^provenance:/)
  })
  it('an answer off the schema is not coerced', async () => {
    const bad = answer({ ref: 'e1', action: 'fill', value: 42, reason: '' })
    const r = await run('## a\n- do: fill Quantity with 42', { answers: [bad, bad] })
    expect(r.log).toEqual([])
    expect(r.summary.results[0]!.steps[0]!.message).toMatch(/^the model did not answer/)
  })
})

describe('evidence', () => {
  it('a screenshot that fails breaks the step', async () => {
    const f = fakePage()
    f.page.screenshot = () => Effect.fail(new PageError({ message: 'Target crashed' }))
    const r = await run('## a\n- do: open /x', { pages: [f.page] })
    expect(r.summary.results[0]!.status).toBe('broken')
    expect(r.summary.results[0]!.message).toMatch(/screenshot failed/)
  })
  it('a trace that was not saved breaks a passing use case', async () => {
    const browser: Browser = {
      useCase: (_n, body) =>
        body(fakePage().page).pipe(Effect.map((value) => ({ value, trace: null, traceError: 'tracing.stop: boom' }))),
    }
    const summary = await Effect.runPromise(
      runScript(useCases('## a\n- do: open /x'), {
        browser,
        model: modelOf([]).model,
        spent: () => Effect.void,
        write: () => Effect.void,
        base: 'http://x',
        signal: new AbortController().signal,
        runStamp: 't',
      }),
    )
    expect(summary.results[0]).toMatchObject({ status: 'broken' })
    expect(summary.results[0]!.message).toMatch(/trace\.zip not saved/)
  })
  it('an abort interrupts a pending step and writes the use case', async () => {
    const ctl = new AbortController()
    const f = fakePage()
    f.page.goto = () => Effect.never
    const written: UseCaseOutcome[] = []
    const p = Effect.runPromise(
      runScript(useCases('## a\n- do: open /x\n- do: open /y'), {
        browser: browserOf(() => f.page),
        model: modelOf([]).model,
        spent: () => Effect.void,
        write: (u) => Effect.sync(() => void written.push(u)),
        base: 'http://x',
        signal: ctl.signal,
        runStamp: 't',
      }),
    )
    setTimeout(() => ctl.abort(), 20)
    const summary = await p
    expect(summary.end).toBe('interrupted')
    expect(written[0]!.steps.map((s) => s.status)).toEqual(['broken', 'skipped'])
    // The trace the browser saved on the way out is kept with the interrupted result.
    expect(written[0]!.trace).not.toBeNull()
  })
})

describe('do:', () => {
  const script = '## a\n- do: open /x\n- do: click the card\n- check: t = "Merged"\n## b\n- do: open /y'
  it('acts on the ref the model named', async () => {
    const r = await run('## a\n- do: click the card', { answers: [answer({ ref: 'e2', action: 'click', reason: '' })] })
    expect(r.log).toEqual(['act click e2 '])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a failed do skips the rest of its use case and the next use case still runs', async () => {
    const r = await run(script, { answers: [answer({ ref: 'e99', action: 'click', reason: '' })] })
    const [a, b] = r.summary.results
    expect(a!.steps.map((s) => s.status)).toEqual(['passed', 'failed', 'skipped'])
    expect(a!.steps[1]!.message).toBe('ref e99 is not in the snapshot')
    expect(r.log).not.toContain('act click e99 ')
    expect(b!.status).toBe('passed')
  })
  it('a do whose model answered nothing is retried once', async () => {
    const r = await run('## a\n- do: click the card', {
      answers: [none, answer({ ref: 'e2', action: 'click', reason: '' })],
    })
    expect(r.summary.results[0]!.status).toBe('passed')
    expect(r.receipts).toHaveLength(2)
  })
  it('a ref named and absent is not retried', async () => {
    const r = await run('## a\n- do: click the card', {
      answers: [answer({ ref: 'e99', action: 'click', reason: '' })],
    })
    expect(r.receipts).toHaveLength(1)
  })
  it('look: is skipped and does not change the result', async () => {
    const r = await run('## a\n- do: open /x\n- look: is it pretty', {})
    const uc = r.summary.results[0]!
    expect(uc.steps[1]).toMatchObject({ status: 'skipped', message: 'not run before #1643' })
    expect(uc.status).toBe('passed')
    expect(uc.steps[1]!.screenshot).toBeNull()
    expect(uc.steps[0]!.screenshot).not.toBeNull()
  })
})

describe('check: style', () => {
  const LOC = answer({ found: true, ref: 'e1', reason: '' })
  const style = '## a\n- do: open /x\n- check: style color of the heading = #0b5'
  const stepOf = (r: Awaited<ReturnType<typeof run>>) => r.summary.results[0]!.steps[1]!
  const box = (o: Partial<Boxes> = {}): Boxes => ({
    scrollWidth: 100,
    scrollHeight: 50,
    clientWidth: 100,
    clientHeight: 50,
    rect: { left: 0, top: 0, right: 100, bottom: 50 },
    parent: { left: 0, top: 0, right: 200, bottom: 100 },
    ...o,
  })
  it('passes when both sides compute to the same value, and the prompt carries neither property nor value', async () => {
    const r = await run(style, { answers: [LOC] })
    expect(stepOf(r)).toMatchObject({ status: 'passed', message: null })
    expect(r.log).toContain('styleOf e1 color #0b5')
    expect(r.prompts[0]).toContain('Describe: the heading')
    expect(r.prompts[0]).not.toContain('color')
    expect(r.prompts[0]).not.toContain('#0b5')
  })
  it('fails with both computed values, retried once on a fresh snapshot', async () => {
    const bad: StyleRead = { kind: 'computed', actual: 'rgb(1, 2, 3)', expected: 'rgb(0, 187, 85)' }
    const r = await run(style, { page: { style: bad }, answers: [LOC, LOC] })
    expect(stepOf(r).status).toBe('failed')
    expect(stepOf(r).message).toContain('rgb(1, 2, 3)')
    expect(stepOf(r).message).toContain('rgb(0, 187, 85)')
    expect(r.receipts).toHaveLength(2)
  })
  it('an undefined variable fails naming it, and is read twice', async () => {
    const r = await run('## a\n- do: open /x\n- check: style color of the heading = var(--nope)', {
      page: { style: { kind: 'undefined-vars', names: ['--nope'] } },
      answers: [LOC, LOC],
    })
    expect(stepOf(r)).toMatchObject({ status: 'failed', message: '--nope is not defined on the page' })
    expect(r.receipts).toHaveLength(2)
  })
  it('a value the browser rejects fails as not valid', async () => {
    const r = await run('## a\n- do: open /x\n- check: style font-weight of the heading = bold-ish', {
      page: { style: { kind: 'invalid', value: 'bold-ish' } },
      answers: [LOC, LOC],
    })
    expect(stepOf(r).message).toBe('`bold-ish` is not a valid font-weight value')
  })
  it('found false, and a ref not in the snapshot, fail', async () => {
    const a = await run(style, {
      answers: [
        answer({ found: false, ref: null, reason: 'none' }),
        answer({ found: false, ref: null, reason: 'none' }),
      ],
    })
    expect(stepOf(a).message).toBe('not found: none')
    const b = await run(style, { answers: [answer({ found: true, ref: 'e99' }), answer({ found: true, ref: 'e99' })] })
    expect(stepOf(b).message).toBe('ref e99 is not in the snapshot')
  })
  it('a failing style check does not end the use case', async () => {
    const bad: StyleRead = { kind: 'computed', actual: 'a', expected: 'b' }
    const r = await run(style + '\n- do: click the card', {
      page: { style: bad },
      answers: [LOC, LOC, answer({ ref: 'e2', action: 'click', reason: '' })],
    })
    expect(r.summary.results[0]!.steps[2]!.status).toBe('passed')
  })
  it('overflow = none compares boxes; any other overflow value is a computed style', async () => {
    const none = '## a\n- do: open /x\n- check: style overflow of the card = none'
    const fits = await run(none, { page: { boxes: box() }, answers: [LOC] })
    expect(stepOf(fits).status).toBe('passed')
    expect(fits.log).toContain('boxesOf e1')
    const spills = await run(none, { page: { boxes: box({ scrollWidth: 137 }) }, answers: [LOC, LOC] })
    expect(stepOf(spills).message).toBe('the card overflows its own box by 37px horizontally')
    const hidden = await run(none.replace('none', 'hidden'), { answers: [LOC] })
    expect(hidden.log).toContain('styleOf e1 overflow hidden')
    expect(hidden.log.some((l) => l.startsWith('boxesOf'))).toBe(false)
  })
})

describe('the base', () => {
  it('unreachable at the first open breaks every use case: exit 2', async () => {
    const r = await run('## a\n- do: open /x\n## b\n- do: open /y', {
      page: { gotoFails: 'page.goto: net::ERR_CONNECTION_REFUSED at http://x/x' },
    })
    expect(r.summary.end).toBe('unreachable')
    expect(r.summary.results.map((u) => u.status)).toEqual(['broken', 'broken'])
    expect(r.summary.results[1]!.message).toBe('base not reachable: http://x')
    expect(r.written).toHaveLength(2)
    expect(exitCodeOf(r.summary)).toBe(2)
  })
  it('a net failure after the base answered once is an ordinary broken use case', async () => {
    const good = fakePage().page
    const flaky = fakePage({ gotoFails: 'net::ERR_ABORTED' }).page
    const r = await run('## a\n- do: open /x\n## b\n- do: open /y\n## c\n- do: open /z', { pages: [good, flaky] })
    expect(r.summary.results.map((u) => u.status)).toEqual(['passed', 'broken', 'passed'])
    expect(exitCodeOf(r.summary)).toBe(1)
  })
})

describe('writing and stopping', () => {
  it('writes each use case as it ends, one step per line', async () => {
    const r = await run('## a\n- do: open /x\n## b\n- do: open /y', {})
    expect(r.written.map((u) => u.name)).toEqual(['a', 'b'])
    expect(r.written[0]!.steps).toHaveLength(1)
    expect(r.written[0]!.trace).not.toBeNull()
  })
  it('a browser that cannot open a context breaks that use case and the loop goes on', async () => {
    const written: UseCaseOutcome[] = []
    let n = 0
    const browser: Browser = {
      useCase: (_n, body) =>
        n++ === 0
          ? Effect.fail(new PageError({ message: 'browser crashed' }))
          : body(fakePage().page).pipe(Effect.map((value) => ({ value, trace: null, traceError: null }))),
    }
    const summary = await Effect.runPromise(
      runScript(useCases('## a\n- do: open /x\n## b\n- do: open /y'), {
        browser,
        model: modelOf([]).model,
        spent: () => Effect.void,
        write: (u) => Effect.sync(() => void written.push(u)),
        base: 'http://x',
        signal: new AbortController().signal,
        runStamp: 't',
      }),
    )
    expect(summary.results.map((u) => u.status)).toEqual(['broken', 'passed'])
  })
  it('an abort ends the run interrupted: exit 130', async () => {
    const ctl = new AbortController()
    ctl.abort()
    const summary = await Effect.runPromise(
      runScript(useCases('## a\n- do: open /x'), {
        browser: browserOf(() => fakePage().page),
        model: modelOf([]).model,
        spent: () => Effect.void,
        write: () => Effect.void,
        base: 'http://x',
        signal: ctl.signal,
        runStamp: 't',
      }),
    )
    expect(summary.end).toBe('interrupted')
    expect(exitCodeOf(summary)).toBe(130)
  })
})
