import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type Browser,
  type ComputedStyle,
  type Model,
  type ModelAnswer,
  type Page,
  type OverflowBoxes,
  PageError,
  type Stash,
  LOOK_MODEL,
  STEP_MODEL,
  WriteFailed,
  SeedFailed,
  type UseCase,
  type UseCaseOutcome,
  exitCodeOf,
  overflowOf,
  parseScript,
  runScript,
} from '../src/index.ts'

const SNAP = '- heading "Merged" [ref=e1]\n- link "PR 2" [ref=e2]\n- link "PR 1" [ref=e3]'

interface PageOpts {
  elements?: Record<string, { text: string; href?: string }>
  url?: string
  gotoFails?: string
  /** What `computedStyle` returns, one per call (the last repeats). */
  styles?: ComputedStyle[]
  boxes?: OverflowBoxes
}

function fakePage(opts: PageOpts = {}) {
  const log: string[] = []
  const styles = [...(opts.styles ?? [])]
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
    computedStyle: (ref, property, expected) => {
      log.push(`computedStyle ${ref} ${property} ${expected}`)
      const next = styles.length > 1 ? styles.shift() : styles[0]
      return next === undefined ? Effect.fail(new PageError({ message: 'no style' })) : Effect.succeed(next)
    },
    overflow: (ref) => {
      log.push(`overflow ${ref}`)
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

function modelOf(answers: ModelAnswer[], onAsk?: () => void) {
  const prompts: string[] = []
  const asks: Parameters<Model['ask']>[0][] = []
  const model: Model = {
    ask: (q) => {
      prompts.push(q.prompt)
      asks.push(q)
      onAsk?.()
      return Effect.succeed(answers.shift() ?? none)
    },
  }
  return { model, prompts, asks }
}

const useCases = (script: string): UseCase[] => {
  const r = parseScript(script)
  if (!r.ok) throw new Error('bad script')
  return r.useCases
}

function run(
  script: string,
  o: {
    page?: PageOpts
    answers?: ModelAnswer[]
    seed?: Parameters<typeof runScript>[1]['seed']
    pages?: Page[]
    stash?: Stash
    /** Aborts the run while the model call is in flight. */
    abortOnAsk?: boolean
  },
) {
  const written: UseCaseOutcome[] = []
  const receipts: unknown[] = []
  const ctl = new AbortController()
  const { model, prompts, asks } = modelOf(o.answers ?? [], o.abortOnAsk === true ? () => ctl.abort() : undefined)
  const pages = o.pages ?? []
  const fake = fakePage(o.page)
  const deps = {
    browser: browserOf(() => pages.shift() ?? fake.page),
    model,
    ...(o.seed === undefined ? {} : { seed: o.seed }),
    spent: (r: unknown) => Effect.sync(() => void receipts.push(r)),
    stash: o.stash ?? okStash,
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
    asks,
    log: fake.log,
  }))
}

const okStash: Stash = () => Effect.succeed({ source: 'shot-attachment.png', path: '/res/shot-attachment.png' })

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
        stash: okStash,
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
        stash: okStash,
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
})

describe('check: style', () => {
  const LOC = answer({ found: true, ref: 'e1', reason: '' })
  const style = (property: string, expected: string) =>
    `## a\n- do: open /x\n- check: style ${property} of the title = ${expected}`
  const read = (actual: string, expected: string): ComputedStyle => ({ kind: 'read', actual, expected })
  const fits: OverflowBoxes = {
    scrollWidth: 300,
    scrollHeight: 20,
    clientWidth: 300,
    clientHeight: 20,
    rect: { left: 10, top: 10, right: 310, bottom: 30 },
    parent: { left: 0, top: 0, right: 400, bottom: 100 },
  }

  it('passes when the browser resolves both sides to the same value', async () => {
    const r = await run(style('color', 'var(--accent)'), {
      page: { styles: [read('rgb(0, 170, 119)', 'rgb(0, 170, 119)')] },
      answers: [LOC],
    })
    expect(r.summary.results[0]!.steps[1]).toMatchObject({ status: 'passed', message: null })
    expect(r.log).toContain('computedStyle e1 color var(--accent)')
    expect(r.log).not.toContain('overflow e1')
    expect(r.receipts).toHaveLength(1)
  })

  it('a mismatch fails with both the value as written and as resolved', async () => {
    const r = await run(style('color', '#0a7'), {
      page: { styles: [read('rgb(255, 0, 0)', 'rgb(0, 170, 119)')] },
      answers: [LOC, LOC],
    })
    expect(r.summary.results[0]!.steps[1]).toMatchObject({
      status: 'failed',
      message: 'got "rgb(255, 0, 0)", want "#0a7" (= "rgb(0, 170, 119)")',
    })
  })

  it('an undefined variable fails naming it, and is asked twice', async () => {
    const r = await run(style('color', 'var(--nope, red)'), {
      page: { styles: [{ kind: 'missingVar', name: '--nope' }] },
      answers: [LOC, LOC],
    })
    expect(r.summary.results[0]!.steps[1]).toMatchObject({ status: 'failed', message: '--nope is not defined on e1' })
    expect(r.receipts).toHaveLength(2)
  })

  it('a value the browser rejects fails as not a value of the property', async () => {
    const r = await run(style('color', 'wide'), {
      page: { styles: [{ kind: 'invalid', value: 'wide' }] },
      answers: [LOC, LOC],
    })
    expect(r.summary.results[0]!.steps[1]).toMatchObject({
      status: 'failed',
      message: '"wide" is not a value of color',
    })
  })

  it('a second try can pass after a first that did not', async () => {
    const r = await run(style('font-weight', 'bold'), {
      page: { styles: [read('400', '700'), read('700', '700')] },
      answers: [LOC, LOC],
    })
    expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    expect(r.receipts).toHaveLength(2)
  })

  it('never shows the model the property or the expected value', async () => {
    const r = await run(style('letter-spacing', 'SECRET-EXPECTED'), {
      page: { styles: [read('a', 'b')] },
      answers: [LOC, LOC],
    })
    expect(r.prompts.length).toBeGreaterThan(0)
    for (const p of r.prompts) {
      expect(p).not.toContain('SECRET-EXPECTED')
      expect(p).not.toContain('letter-spacing')
    }
  })

  it('a ref that is not in the snapshot fails, and a page that throws is a failed try', async () => {
    const lie = answer({ found: true, ref: 'e99', reason: '' })
    const a = await run(style('color', 'red'), { page: { styles: [read('a', 'a')] }, answers: [lie, lie] })
    expect(a.summary.results[0]!.steps[1]).toMatchObject({
      status: 'failed',
      message: 'ref e99 is not in the snapshot',
    })
    const b = await run(style('color', 'red'), { answers: [LOC, LOC] })
    expect(b.summary.results[0]!.steps[1]).toMatchObject({ status: 'failed', message: 'ref e1: no style' })
  })

  it('a failed style check does not end the use case', async () => {
    const r = await run(`${style('color', 'red')}\n- check: the title = "Merged"`, {
      page: { styles: [read('a', 'b')], elements: { e1: { text: 'Merged' } } },
      answers: [LOC, LOC, MERGED],
    })
    expect(r.summary.results[0]!.steps.map((s) => s.status)).toEqual(['passed', 'failed', 'passed'])
  })

  it('overflow = none goes to the boxes, not to the computed style', async () => {
    const r = await run(style('overflow', 'none'), { page: { boxes: fits }, answers: [LOC] })
    expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    expect(r.log).toContain('overflow e1')
    expect(r.log.some((l) => l.startsWith('computedStyle'))).toBe(false)
  })

  it('overflow = hidden is an ordinary computed value', async () => {
    const r = await run(style('overflow', 'hidden'), {
      page: { styles: [read('hidden', 'hidden')], boxes: fits },
      answers: [LOC],
    })
    expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    expect(r.log).toContain('computedStyle e1 overflow hidden')
    expect(r.log).not.toContain('overflow e1')
  })

  it('text clipped by its own box fails, naming the sizes', async () => {
    const clipped = { ...fits, scrollWidth: 412 }
    const r = await run(style('overflow', 'none'), { page: { boxes: clipped }, answers: [LOC, LOC] })
    expect(r.summary.results[0]!.steps[1]).toMatchObject({
      status: 'failed',
      message: 'e1 overflows its own box: scroll 412×20 > client 300×20',
    })
  })

  it('a box past its parent fails, naming the side and the amount', async () => {
    const out = { ...fits, rect: { ...fits.rect, right: 412 } }
    const r = await run(style('overflow', 'none'), { page: { boxes: out }, answers: [LOC, LOC] })
    expect(r.summary.results[0]!.steps[1]!.message).toBe('e1 overflows its parent by 12px on the right')
  })

  it('one pixel of rounding is not overflow, two are', async () => {
    const one = { ...fits, scrollWidth: 301, rect: { ...fits.rect, right: 401 } }
    const a = await run(style('overflow', 'none'), { page: { boxes: one }, answers: [LOC] })
    expect(a.summary.results[0]!.steps[1]!.status).toBe('passed')
    const two = { ...fits, scrollWidth: 302 }
    const b = await run(style('overflow', 'none'), { page: { boxes: two }, answers: [LOC, LOC] })
    expect(b.summary.results[0]!.steps[1]!.status).toBe('failed')
  })

  it('the root, with no parent, is judged on its own box alone', () => {
    expect(overflowOf({ ...fits, parent: null, rect: { left: -50, top: 0, right: 900, bottom: 5 } })).toBeNull()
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
        stash: okStash,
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
        stash: okStash,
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

describe('look:', () => {
  const script = '## a\n- do: open /x\n- look: is the card like the others'
  const judged = (verdict: unknown, reason: unknown = 'because') => answer({ verdict, reason })

  it('a NO leaves the use case passed, with the verdict and reason recorded', async () => {
    const r = await run('## a\n- do: open /x\n- look: is it pretty', { answers: [judged('NO', 'it is plain')] })
    const uc = r.summary.results[0]!
    expect(uc.status).toBe('passed')
    expect(uc.steps[1]).toMatchObject({ status: 'passed', message: null })
    expect(uc.steps[1]!.look).toMatchObject({ verdict: 'NO', reason: 'it is plain', model: LOOK_MODEL })
    expect(exitCodeOf(r.summary)).toBe(0)
  })
  it('a NO as the only judged step still leaves a script of open and look passed', async () => {
    const r = await run(script, { answers: [judged('NO')] })
    expect(r.summary.results.map((u) => u.status)).toEqual(['passed'])
  })
  it('asks the look model with read set to the stashed path, and takes one screenshot of its own', async () => {
    const r = await run(script, { answers: [judged('YES')] })
    expect(r.asks).toHaveLength(1)
    expect(r.asks[0]).toMatchObject({ read: '/res/shot-attachment.png', model: LOOK_MODEL })
    expect(r.asks[0]!.prompt).toContain('/res/shot-attachment.png')
    expect(r.asks[0]!.callId).toBe('verify:t:1:3:look')
    const look = r.summary.results[0]!.steps[1]!
    expect(look.look).toMatchObject({
      screenshotPath: '/res/shot-attachment.png',
      screenshotSource: 'shot-attachment.png',
    })
    expect(look.screenshot).toBeNull()
  })
  it('records INVALID, passed, for each answer that is not a verdict', async () => {
    for (const a of [none, judged('MAYBE'), answer({ verdict: 'YES' }), answer('YES'), answer(null)]) {
      const r = await run(script, { answers: [a] })
      const uc = r.summary.results[0]!
      expect(uc.status).toBe('passed')
      expect(uc.steps[1]!.look).toMatchObject({ verdict: 'INVALID', model: LOOK_MODEL })
    }
    const r = await run(script, { answers: [none] })
    expect(r.summary.results[0]!.steps[1]!.look!.reason).toBe('the model did not answer: no structured output')
  })
  it('a screenshot that cannot be taken is INVALID, passed, and asks nothing', async () => {
    // The shots: the `open`'s own succeeds, the `look:`'s fails.
    let shots = 0
    const page: Page = {
      ...fakePage().page,
      screenshot: () =>
        ++shots === 1 ? Effect.succeed(new Uint8Array([1])) : Effect.fail(new PageError({ message: 'gone' })),
    }
    const r = await run(script, { pages: [page] })
    const uc = r.summary.results[0]!
    expect(r.asks).toHaveLength(0)
    expect(uc.status).toBe('passed')
    expect(uc.steps[1]!.look).toMatchObject({ verdict: 'INVALID', reason: 'no screenshot: gone', model: null })
  })
  it('a stash that fails is INVALID, passed, asks nothing, and keeps the picture for the report', async () => {
    const r = await run(script, { stash: () => Effect.fail(new WriteFailed({ message: 'disk full' })) })
    const step = r.summary.results[0]!.steps[1]!
    expect(r.asks).toHaveLength(0)
    expect(step.status).toBe('passed')
    expect(step.look).toMatchObject({ verdict: 'INVALID', reason: 'no screenshot: disk full' })
    expect(step.screenshot).not.toBeNull()
  })
  it('its receipt says which model it was, and a do: receipt says haiku', async () => {
    const r = await run('## a\n- do: open /x\n- do: click the card\n- look: ok', {
      answers: [answer({ ref: 'e2', action: 'click', reason: '' }), judged('YES')],
    })
    expect(r.receipts.map((x) => (x as { model: string }).model)).toEqual([STEP_MODEL, LOOK_MODEL])
  })
  it('being stopped during the call is broken and interrupted, not a verdict', async () => {
    const r = await run(script, { answers: [judged('YES')], abortOnAsk: true })
    const uc = r.summary.results[0]!
    expect(uc.steps[1]).toMatchObject({ status: 'broken', message: 'interrupted' })
    expect(uc.steps[1]!.look).toBeUndefined()
    expect(uc.status).toBe('broken')
  })
})
