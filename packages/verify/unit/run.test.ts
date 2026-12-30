import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { EnvironmentFailed } from '../src/environment.ts'
import {
  type Browser,
  type Cookie,
  SeedNotTaken,
  type Model,
  type ModelAnswer,
  type Page,
  PageError,
  type Stash,
  LOOK_MODEL,
  STEP_MODEL,
  WriteFailed,
  SeedFailed,
  type UseCase,
  type UseCaseOutcome,
  exitCodeOf,
  parseCases,
  runCases,
} from '../src/index.ts'
import type { AriaState, Rect, Seen } from '../src/ports.ts'
import { ACT_SYSTEM, EXTRACT_SYSTEM, resolveOpen } from '../src/run.ts'

const SNAP = '- heading "Merged" [ref=e1]\n- link "PR 2" [ref=e2]\n- link "PR 1" [ref=e3]'

interface PageOpts {
  elements?: Record<string, { text: string; href?: string; state?: boolean; aria?: AriaState | null }>
  url?: string
  gotoFails?: string
  gotoUnsettled?: boolean
  gotoNote?: string
  gotoStatus?: number
  actFails?: string
  /** What the page's visible text reads; a page check compares against it. */
  text?: string
  textFails?: string
  /** The accessibility snapshot the page returns; the default has three refs. */
  snapshot?: string
  /** One snapshot per call, in order (the last repeats); calls are counted in `snapshotCalls`. */
  snapshots?: string[]
  /** Where each ref is (`seen`); a ref with no entry answers an error. */
  places?: Record<string, Seen>
  /** The window `window()` answers; default 1280×720. */
  window?: { width: number; height: number }
  /** `picture` fails with this message; the plain screenshot is then tried. */
  pictureFails?: string
  /** Where each ref is in the picture; a ref with no entry has no box there. */
  pictured?: Record<string, Rect>
  /** What `unstyled()` answers; `'fails'` makes it fail. Default: nothing failed to load. */
  unstyled?: { url: string; own: boolean } | 'fails'
  /** Every screenshot after the first fails with this message. */
  shotFails?: string
}

function fakePage(opts: PageOpts = {}) {
  const log: string[] = []
  const snapshotCalls = { n: 0 }
  const shots = { n: 0 }
  const cookies: (readonly Cookie[])[] = []
  const page: Page = {
    goto: (u) => {
      log.push(`goto ${u}`)
      return opts.gotoFails === undefined
        ? Effect.succeed({ note: opts.gotoNote ?? null, status: opts.gotoStatus ?? null })
        : Effect.fail(
            new PageError({
              message: opts.gotoFails,
              ...(opts.gotoUnsettled === true ? { unsettled: true as const } : {}),
            }),
          )
    },
    setViewport: (w, h) => Effect.sync(() => void log.push(`viewport ${w}×${h}`)),
    snapshot: () => {
      const n = ++snapshotCalls.n
      return Effect.succeed(opts.snapshots?.[Math.min(n, opts.snapshots.length) - 1] ?? opts.snapshot ?? SNAP)
    },
    url: () => opts.url ?? 'http://x/p/demo/pr',
    text: () => {
      log.push('text')
      return opts.textFails === undefined
        ? Effect.succeed(opts.text ?? '')
        : Effect.fail(new PageError({ message: opts.textFails }))
    },
    shown: (ref) => {
      const el = opts.elements?.[ref]
      return el === undefined
        ? Effect.fail(new PageError({ message: 'no such element' }))
        : Effect.succeed({
            text: el.text,
            href: el.href ?? '',
            state: el.state ?? false,
            aria: el.aria === undefined ? {} : el.aria,
          })
    },
    seen: (ref, box) => {
      log.push(box === true ? `seen ${ref} box` : `seen ${ref}`)
      const at = opts.places?.[ref]
      return at === undefined ? Effect.fail(new PageError({ message: 'no such element' })) : Effect.succeed(at)
    },
    window: () => Effect.succeed(opts.window ?? { width: 1280, height: 720 }),
    act: (ref, action, value) => {
      log.push(`act ${action} ${ref} ${value}`)
      return opts.actFails === undefined ? Effect.succeed(null) : Effect.fail(new PageError({ message: opts.actFails }))
    },
    screenshot: () =>
      opts.shotFails === undefined || ++shots.n === 1
        ? Effect.succeed(new Uint8Array([1]))
        : Effect.fail(new PageError({ message: opts.shotFails })),
    picture: (targets, how) => {
      if (opts.shotFails !== undefined) return Effect.fail(new PageError({ message: opts.shotFails }))
      log.push(`picture ${targets.map((t) => t.ref).join(',')}${how?.restore === false ? ' keep' : ''}`)
      return opts.pictureFails === undefined
        ? Effect.succeed({
            png: new Uint8Array([2]),
            width: 1280,
            height: 720,
            window: { left: 0, top: 0, right: 1280, bottom: 720 },
            boxes: targets.map((t) => opts.pictured?.[t.ref] ?? null),
          })
        : Effect.fail(new PageError({ message: opts.pictureFails }))
    },
    unstyled: () =>
      opts.unstyled === 'fails'
        ? Effect.fail(new PageError({ message: 'page closed' }))
        : Effect.succeed(opts.unstyled ?? null),
    addCookies: (c) => Effect.sync(() => void cookies.push(c)),
  }
  return { page, log, cookies, snapshotCalls }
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

const useCases = (cases: string): UseCase[] => {
  const r = parseCases(cases)
  if (!r.ok) throw new Error('bad cases')
  return r.useCases
}

function run(
  cases: string,
  o: {
    page?: PageOpts
    answers?: ModelAnswer[]
    seed?: Parameters<typeof runCases>[1]['seed']
    pages?: Page[]
    stash?: Stash
    /** Aborts the run while the model call is in flight. */
    abortOnAsk?: boolean
    /** Aborts the run as the first picture is taken. */
    abortOnPicture?: boolean
    /** Use cases already resolved, in place of parsing `cases`. */
    resolved?: UseCase[]
    /** The application's address; default `http://x`. */
    base?: string
  },
) {
  const written: UseCaseOutcome[] = []
  const receipts: unknown[] = []
  const ctl = new AbortController()
  const { model, prompts, asks } = modelOf(o.answers ?? [], o.abortOnAsk === true ? () => ctl.abort() : undefined)
  const pages = o.pages ?? []
  const fake = fakePage(o.page)
  if (o.abortOnPicture === true) {
    const inner = fake.page.picture
    fake.page.picture = (t, h) => inner(t, h).pipe(Effect.tap(() => Effect.sync(() => ctl.abort())))
  }
  const deps = {
    browser: browserOf(() => pages.shift() ?? fake.page),
    model,
    ...(o.seed === undefined ? {} : { seed: o.seed }),
    spent: (r: unknown) => Effect.sync(() => void receipts.push(r)),
    stash: o.stash ?? okStash,
    write: (r: UseCaseOutcome) => Effect.sync(() => void written.push(r)),
    base: o.base ?? 'http://x',
    signal: ctl.signal,
    runStamp: 't',
  }
  return Effect.runPromise(runCases(o.resolved ?? useCases(cases), deps)).then((summary) => ({
    summary,
    written,
    receipts,
    prompts,
    asks,
    log: fake.log,
    cookies: fake.cookies,
    snapshotCalls: fake.snapshotCalls.n,
  }))
}

const okStash: Stash = () => Effect.succeed({ source: 'shot-attachment.png', path: '/res/shot-attachment.png' })

const MERGED = answer({ found: true, value: 'Merged', ref: 'e1', reason: '' })

describe('given:', () => {
  const cases = '## a\n- given: prHistory —— a project demo with one merged PR\n- do: open /x'
  it('calls the seed port with the seed and the sentence', async () => {
    const calls: unknown[] = []
    const r = await run(cases, {
      seed: (n, a) =>
        Effect.sync(() => {
          calls.push([n, a])
          return { note: null, cookies: [], takenWhen: null }
        }),
    })
    expect(calls).toEqual([['prHistory', 'a project demo with one merged PR']])
    expect(r.summary.results[0]!.status).toBe('passed')
    expect(r.summary.results[0]!.steps[0]!.message).toBeNull()
  })
  it('a seed that took with a note carries it in the given: step’s message', async () => {
    const r = await run(cases, {
      seed: () => Effect.succeed({ note: 'every port on this machine was reachable', cookies: [], takenWhen: null }),
    })
    expect(r.summary.results[0]!.steps[0]).toMatchObject({
      status: 'passed',
      message: 'every port on this machine was reachable',
    })
  })
  it('a failing seed is broken, names it, and ends the use case', async () => {
    const r = await run(cases, { seed: () => Effect.fail(new SeedFailed({ message: 'seed prHistory exited 1' })) })
    const uc = r.summary.results[0]!
    expect(uc.status).toBe('broken')
    expect(uc.steps[0]).toMatchObject({ status: 'broken', message: 'seed prHistory exited 1' })
    expect(uc.steps[1]!.status).toBe('skipped')
    expect(r.log).toEqual([])
  })
  it('with no port is broken: no seed declared', async () => {
    const r = await run(cases, {})
    expect(r.summary.results[0]!.steps[0]).toMatchObject({ status: 'broken', message: 'no seed declared' })
    expect(exitCodeOf(r.summary)).toBe(1)
  })
})

const SID: Cookie = {
  name: 'sid',
  value: 'abc',
  domain: '127.0.0.1',
  path: '/',
  expires: -1,
  httpOnly: true,
  secure: false,
}

describe('given: lines already run in the use case (#1963)', () => {
  const two = (n: string) => `## ${n}\n- given: a —— one\n- given: b —— two\n- do: open /x`
  const ran = (sentence: string) => ({ seed: 'a', sentence, params: { a: { k: sentence } } })
  it('each line is handed the lines that took before it, and the next use case starts empty', async () => {
    const seen: unknown[] = []
    const r = await run(`${two('u1')}\n\n${two('u2')}`, {
      seed: (n, sentence, before) =>
        Effect.sync(() => {
          seen.push([n, before])
          return { note: null, cookies: [], takenWhen: null, ran: ran(sentence) }
        }),
    })
    expect(r.summary.results.map((x) => x.status)).toEqual(['passed', 'passed'])
    expect(seen).toEqual([
      ['a', []],
      ['b', [ran('one')]],
      ['a', []],
      ['b', [ran('one')]],
    ])
  })
  it('a line that did not take is not handed on', async () => {
    const seen: unknown[] = []
    let n = 0
    await run(`${two('u1')}\n\n${two('u2')}`, {
      seed: (_s, sentence, before) =>
        Effect.suspend(() => {
          seen.push(before)
          n += 1
          return n === 2
            ? Effect.fail(new SeedNotTaken({ message: 'the seed did not take' }))
            : Effect.succeed({ note: null, cookies: [], takenWhen: null, ran: ran(sentence) })
        }),
    })
    expect(seen[2]).toEqual([])
  })
})

describe('given: cookies and taken-when: (#1699)', () => {
  const cases = '## a\n- given: account —— a signed-in user\n- do: open /x'
  const took = (over: { cookies?: Cookie[]; takenWhen?: string | null; usd?: number; now?: () => number } = {}) => ({
    note: null,
    cookies: over.cookies ?? [],
    takenWhen:
      over.takenWhen == null
        ? null
        : {
            description: over.takenWhen,
            deadline: 1000,
            usd: over.usd ?? 0,
            maxUsd: 0.5,
            timeoutLabel: '10m',
            now: over.now ?? (() => 0),
            logPath: '/r/seeds.log',
            invocation: 'port-4',
          },
  })

  it('loads the seed’s cookies into the case’s page, after every seed, before the next step', async () => {
    const other = { ...SID, value: 'later' }
    const r = await run('## a\n- given: account —— one\n- given: account —— two\n- do: open /x', {
      seed: (() => {
        let n = 0
        return () => Effect.succeed(took({ cookies: [n++ === 0 ? SID : other] }))
      })(),
    })
    expect(r.cookies).toEqual([[SID], [other]])
    expect(r.summary.results[0]!.status).toBe('passed')
  })

  it('a seed that did not take is a failed step, red, and ends the case', async () => {
    const r = await run(cases, {
      seed: () => Effect.fail(new SeedNotTaken({ message: 'the seed did not take: 20 turns' })),
    })
    const uc = r.summary.results[0]!
    expect(uc.status).toBe('failed')
    expect(uc.steps[0]).toMatchObject({ status: 'failed', message: 'the seed did not take: 20 turns' })
    expect(uc.steps[1]!.status).toBe('skipped')
    expect(exitCodeOf(r.summary)).toBe(1)
  })

  it('a cookie load that fails is broken', async () => {
    const r = await run(cases, {
      seed: () => Effect.succeed(took({ cookies: [SID] })),
      pages: [{ ...fakePage().page, addCookies: () => Effect.fail(new PageError({ message: 'bad cookie' })) }],
    })
    expect(r.summary.results[0]!.steps[0]).toMatchObject({
      status: 'broken',
      message: expect.stringContaining('bad cookie'),
    })
  })

  const taken = (verdict: unknown) =>
    run(cases, {
      seed: () => Effect.succeed(took({ takenWhen: 'the page shows Ann' })),
      answers: [verdict as ModelAnswer],
    })

  it('taken-when: YES passes; the page was opened at the case’s open path and asked with the look: call', async () => {
    const r = await taken(answer({ verdict: 'YES', reason: 'Ann is there' }))
    expect(r.summary.results[0]!.steps[0]!.status).toBe('passed')
    expect(r.log[0]).toBe('goto http://x/x')
    expect(r.asks[0]).toMatchObject({ model: LOOK_MODEL, callId: expect.stringMatching(/:taken$/) })
    expect(r.receipts).toHaveLength(1)
  })

  it('taken-when: a YES that takes the seed to its dollar bound is red; so is one after the deadline', async () => {
    const yes = answer({ verdict: 'YES', reason: 'Ann' }) // costs $0.01
    const over = await run(cases, {
      seed: () => Effect.succeed(took({ takenWhen: 'x', usd: 0.49 })),
      answers: [yes],
    })
    expect(over.summary.results[0]!.steps[0]).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('$0.50'),
    })
    let t = 0
    const late = await run(cases, {
      seed: () => Effect.succeed(took({ takenWhen: 'x', now: () => (t += 600) })),
      answers: [yes],
    })
    expect(late.summary.results[0]!.steps[0]).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('10m'),
    })
    const under = await run(cases, {
      seed: () => Effect.succeed(took({ takenWhen: 'x', usd: 0.48 })),
      answers: [yes],
    })
    expect(under.summary.results[0]!.steps[0]!.status).toBe('passed')
  })

  it('taken-when: a NO names seeds.log', async () => {
    const r = await taken(answer({ verdict: 'NO', reason: 'login form' }))
    expect(r.summary.results[0]!.steps[0]!.message).toMatch(/\nseeds\.log: \/r\/seeds\.log\nseed invocation: port-4$/)
  })

  it('taken-when: NO is red, with the reason', async () => {
    const r = await taken(answer({ verdict: 'NO', reason: 'a login form' }))
    expect(r.summary.results[0]!.status).toBe('failed')
    expect(r.summary.results[0]!.steps[0]).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('a login form'),
    })
  })

  it('taken-when: INVALID, no answer and an answer outside the schema are broken, never red', async () => {
    for (const v of [answer({ verdict: 'INVALID', reason: 'blank' }), none, answer({ nope: 1 })]) {
      const r = await taken(v)
      expect(r.summary.results[0]!.steps[0]!.status).toBe('broken')
      expect(r.summary.results[0]!.status).toBe('broken')
    }
  })

  it('taken-when: with no open step goes to the base', async () => {
    const r = await run('## a\n- given: account —— a user\n- check: the title = "x"', {
      seed: () => Effect.succeed(took({ takenWhen: 'x' })),
      answers: [answer({ verdict: 'YES', reason: '' })],
    })
    expect(r.log[0]).toBe('goto http://x')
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
    const cases = '## a\n- check: the address of the page now open matches /card/2$'
    const ok = await run(cases, { page: { url: 'http://x/p/demo/card/2' }, answers: [u] })
    expect(ok.summary.results[0]!.status).toBe('passed')
    const bad = await run(cases, { page: { url: 'http://x/p/demo/pr' }, answers: [u, u] })
    expect(bad.summary.results[0]!.steps[0]!.message).toMatch(/^provenance:/)
  })

  describe('a check on the page', () => {
    const url = 'http://x/p/demo/Overdue'
    const text = 'Library\n  2 of 3\n copies   available\nthanks'

    it('contains: green when the line is in the page text, with no model call', async () => {
      const r = await run('## a\n- check: the page contains "2 of 3 copies available"', { page: { text, url } })
      expect(r.summary.results[0]!.status).toBe('passed')
      expect(r.prompts.length).toBe(0)
      expect(r.log).toContain('text')
    })

    it('contains: red when the page text lacks it', async () => {
      const r = await run('## a\n- check: the page contains "9 of 9 copies"', { page: { text, url } })
      const step = r.summary.results[0]!.steps[0]!
      expect(step.status).toBe('failed')
      expect(step.message).toContain('does not contain "9 of 9 copies"')
      expect(r.prompts.length).toBe(0)
    })

    it('does not contain: red when the text is there, though the address is not the text', async () => {
      const r = await run('## a\n- check: the page does not contain "Overdue"', {
        page: { text: 'Item 4 Overdue since May', url: 'http://x/p/demo/pr' },
      })
      const step = r.summary.results[0]!.steps[0]!
      expect(step.status).toBe('failed')
      expect(step.message).toContain('Overdue')
      expect(r.prompts.length).toBe(0)
    })

    it('does not contain: green when the text is absent, even if the address holds the word', async () => {
      const r = await run('## a\n- check: the page does not contain "Overdue"', { page: { text, url } })
      expect(r.summary.results[0]!.status).toBe('passed')
      expect(r.prompts.length).toBe(0)
    })

    it('a page that cannot be read is broken, not failed', async () => {
      const r = await run('## a\n- check: the page contains "x"', { page: { textFails: 'page closed' } })
      expect(r.summary.results[0]!.steps[0]!.status).toBe('broken')
    })
  })

  it('a url answer for a description that does not name the address is a misread', async () => {
    const u = answer({ found: true, value: 'http://x/p/demo/pr', ref: 'url', reason: '' })
    const r = await run('## a\n- check: the line of "X" contains "demo"', { answers: [u, u] })
    const step = r.summary.results[0]!.steps[0]!
    expect(step.status).toBe('failed')
    expect(step.message).toContain('misread')
    expect(r.prompts.length).toBe(2)
  })

  it('a url answer for a line labelled "URL" is a misread, not the address', async () => {
    const u = answer({ found: true, value: 'http://x/profile', ref: 'url', reason: '' })
    const r = await run('## a\n- check: the line of "URL" does not contain "Overdue"', {
      answers: [u, u],
      page: { url: 'http://x/profile' },
    })
    const step = r.summary.results[0]!.steps[0]!
    expect(step.status).toBe('failed')
    expect(step.message).toContain('misread')
    expect(r.prompts[0]).not.toContain('Page address:')
  })

  it.each(['the URL field', 'the label showing the URL of the page'])(
    'a url answer for "%s" is a misread',
    async (d) => {
      const u = answer({ found: true, value: 'http://x/profile', ref: 'url', reason: '' })
      const r = await run(`## a\n- check: ${d} does not contain "Overdue"`, {
        answers: [u, u],
        page: { url: 'http://x/profile' },
      })
      const step = r.summary.results[0]!.steps[0]!
      expect(step.status).toBe('failed')
      expect(step.message).toContain('misread')
    },
  )

  it('a url answer for "the current URL" is the address', async () => {
    const u = answer({ found: true, value: 'http://x/profile', ref: 'url', reason: '' })
    const r = await run('## a\n- check: the current URL contains "profile"', {
      answers: [u],
      page: { url: 'http://x/profile' },
    })
    expect(r.summary.results[0]!.status).toBe('passed')
  })

  it.each(['the URL in the address bar', 'the URL of the browser'])(
    'a url answer for "%s" is the address',
    async (d) => {
      const u = answer({ found: true, value: 'http://x/profile', ref: 'url', reason: '' })
      const r = await run(`## a\n- check: ${d} contains "profile"`, { answers: [u], page: { url: 'http://x/profile' } })
      expect(r.summary.results[0]!.status).toBe('passed')
      expect(r.prompts[0]).toContain('Page address:')
    },
  )

  it('the prompt carries the page address only when the description names it', async () => {
    const u = answer({ found: true, value: 'http://x/p/demo/pr', ref: 'url', reason: '' })
    const thing = await run('## a\n- check: the line of "X" contains "demo"', { answers: [u, u] })
    expect(thing.prompts[0]).not.toContain('Page address:')
    const addr = await run('## a\n- check: the address contains "demo"', { answers: [u] })
    expect(addr.prompts[0]).toContain('Page address:')
    expect(EXTRACT_SYSTEM).toContain('Only when the description names the address or the URL')
  })

  describe('align and same space (#1988)', () => {
    const SNAPSHOT = '- link "Logo" [ref=e1]\n- heading "Title" [ref=e2]\n- main "Content" [ref=e3]'
    const named = (a: string | null, b: string | null = null, reason = '') => answer({ a, b, reason })
    const rect = (left: number, top = 0, width = 100, height = 20) => ({
      left,
      top,
      right: left + width,
      bottom: top + height,
    })
    const alignCase = '## a\n- do: open /x\n- check: align left of the title and the logo'
    const spaceIn = (b: string) => `## a\n- do: open /x\n- check: same space left and right of the content in ${b}`
    const places = (e2: number, e1 = 16) => ({ e1: rect(e1), e2: rect(e2) })

    it('passes within 1 px, reads each element once and asks one question that names both', async () => {
      const r = await run(alignCase, {
        page: { snapshot: SNAPSHOT, places: places(17) },
        answers: [named('e2', 'e1')],
      })
      expect(r.summary.results[0]!.steps[1]).toMatchObject({ status: 'passed', message: null })
      expect(r.asks).toHaveLength(1)
      expect(r.log.filter((l) => l.startsWith('seen'))).toEqual(['seen e2', 'seen e1'])
      expect(r.prompts[0]).toContain('Description A: the title')
      expect(r.prompts[0]).toContain('Description B: the logo')
    })
    it('is red at 2 px, with both numbers and both elements’ own lines', async () => {
      const r = await run(alignCase, { page: { snapshot: SNAPSHOT, places: places(18) }, answers: [named('e2', 'e1')] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toBe('left of "the title" is 18, left of "the logo" is 16')
      expect(step.readFrom).toContain('heading "Title"')
      expect(step.readFrom).toContain('link "Logo"')
    })
    it('never shows the model the edge, a number or a pixel', async () => {
      const r = await run(alignCase, { page: { snapshot: SNAPSHOT, places: places(18) }, answers: [named('e2', 'e1')] })
      expect(r.prompts[0]).not.toMatch(/\bleft of\b|\d+ ?px/)
    })
    it('the same element for both fails the try, asks again, and is never a pass', async () => {
      const r = await run(alignCase, {
        page: { snapshot: SNAPSHOT, places: places(16) },
        answers: [named('e2', 'e2'), named('e2', 'e2')],
      })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toBe('the model named ref e2 for both "the title" and "the logo"')
      expect(r.asks).toHaveLength(2)
      expect(r.log.some((l) => l.startsWith('seen'))).toBe(false)
    })
    it('a second try can find them', async () => {
      const r = await run(alignCase, {
        page: { snapshot: SNAPSHOT, places: places(16) },
        answers: [named('e2', 'e2'), named('e2', 'e1')],
      })
      expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    })
    it('an element not found, or a ref not in the snapshot, is two tries and then red', async () => {
      const missing = await run(alignCase, {
        page: { snapshot: SNAPSHOT },
        answers: [named('e2', null, 'no logo'), named('e2', null, 'no logo')],
      })
      expect(missing.summary.results[0]!.steps[1]!.message).toContain('not found: no logo')
      expect(missing.summary.results[0]!.steps[1]!.message).toContain('(a title, a label)')
      expect(missing.asks).toHaveLength(2)
      const stray = await run(alignCase, {
        page: { snapshot: SNAPSHOT },
        answers: [named('e2', 'e99'), named('e2', 'e99')],
      })
      expect(stray.summary.results[0]!.steps[1]!.message).toBe('ref e99 is not in the snapshot')
    })
    it('a hidden element is red at once, naming its description and ref, with no second try', async () => {
      const r = await run(alignCase, {
        page: { snapshot: SNAPSHOT, places: { e1: rect(16), e2: { hidden: true } } },
        answers: [named('e2', 'e1')],
      })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toContain('"the title" (ref e2) is hidden')
      expect(r.asks).toHaveLength(1)
    })
    it('a read that errors fails the try', async () => {
      const r = await run(alignCase, { page: { snapshot: SNAPSHOT }, answers: [named('e2', 'e1'), named('e2', 'e1')] })
      expect(r.summary.results[0]!.steps[1]!.message).toBe('ref e2: no such element')
      expect(r.asks).toHaveLength(2)
    })
    it('the model did not answer: two tries, then red', async () => {
      const r = await run(alignCase, { page: { snapshot: SNAPSHOT }, answers: [none, none] })
      expect(r.summary.results[0]!.steps[1]!.message).toContain('the model did not answer')
    })

    it('same space in an element compares the gaps to its box', async () => {
      const places = { e3: rect(16, 0, 368), e1: rect(0, 0, 400) }
      const r = await run(spaceIn('the bar'), { page: { snapshot: SNAPSHOT, places }, answers: [named('e3', 'e1')] })
      expect(r.summary.results[0]!.steps[1]!).toMatchObject({ status: 'passed' })
      const red = await run(spaceIn('the bar'), {
        page: { snapshot: SNAPSHOT, places: { e3: rect(16, 0, 353), e1: rect(0, 0, 400) } },
        answers: [named('e3', 'e1')],
      })
      expect(red.summary.results[0]!.steps[1]!.message).toContain('left 16, right 31')
    })
    it('reads the container as its box, and the element as what a person sees', async () => {
      const places = { e3: rect(16, 0, 368), e1: rect(0, 0, 400) }
      const r = await run(spaceIn('the bar'), { page: { snapshot: SNAPSHOT, places }, answers: [named('e3', 'e1')] })
      expect(r.log.filter((l) => l.startsWith('seen'))).toEqual(['seen e3', 'seen e1 box'])
    })
    it('in the window it asks for A alone and measures from the width without the scrollbar', async () => {
      const content = { e3: rect(16, 0, 1265 - 32) }
      const r = await run(spaceIn('the window'), {
        page: { snapshot: SNAPSHOT, places: content, window: { width: 1265, height: 700 } },
        answers: [named('e3')],
      })
      expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
      expect(r.prompts[0]).not.toContain('Description B')
      expect(r.log.filter((l) => l.startsWith('seen'))).toEqual(['seen e3'])
      const crooked = await run(spaceIn('the window'), {
        page: { snapshot: SNAPSHOT, places: content, window: { width: 1280, height: 700 } },
        answers: [named('e3')],
      })
      expect(crooked.summary.results[0]!.steps[1]!.message).toContain('left 16, right 31')
    })
    it('a step is named by its line', async () => {
      const r = await run(spaceIn('the window'), { page: { snapshot: SNAPSHOT }, answers: [named(null)] })
      expect(r.summary.results[0]!.steps[1]!.name).toBe('check: same space left and right of the content in the window')
    })

    describe('a stylesheet that did not load (#2001)', () => {
      const other = { url: 'https://cdn.example/bootstrap.css', own: false }
      const mine = { url: 'http://x/app.css', own: true }
      const both = `## a\n- do: open /x\n- check: align left of the title and the logo\n- check: same space left and right of the content in the window\n- check: the title = "Merged"`
      it('ends both layout steps skipped, asks no model, keeps the picture, and runs the next step', async () => {
        const r = await run(both, {
          page: {
            snapshot: SNAPSHOT,
            places: places(40),
            unstyled: other,
            elements: { e1: { text: 'Merged' } },
          },
          answers: [MERGED],
        })
        const steps = r.summary.results[0]!.steps
        const why = 'cannot be tested: the stylesheet https://cdn.example/bootstrap.css did not load'
        expect(steps[1]).toMatchObject({ status: 'skipped', message: why, notTested: why })
        expect(steps[2]).toMatchObject({ status: 'skipped', notTested: why })
        expect(steps[1]!.screenshot).not.toBeNull()
        expect(steps[2]!.screenshot).not.toBeNull()
        expect(r.summary.results[0]!.status).toBe('passed')
        // The only question asked is the text check's own.
        expect(r.asks).toHaveLength(1)
        expect(steps[3]!.status).toBe('passed')
        expect(steps[3]!.notTested).toBeUndefined()
      })
      it('stays skipped with its reason when the screenshot cannot be taken, and the next step runs', async () => {
        const r = await run(both.replace(/\n- check: the title.*$/, ''), {
          page: { snapshot: SNAPSHOT, unstyled: other, shotFails: 'gone' },
        })
        const steps = r.summary.results[0]!.steps
        expect(steps[1]!.status).toBe('skipped')
        expect(steps[1]!.notTested).toContain('bootstrap.css')
        expect(steps[1]!.message).toContain('screenshot failed: gone')
        expect(steps[1]!.notTested).not.toContain('screenshot')
        expect(steps[2]!.status).toBe('skipped')
        expect(r.summary.results[0]!.status).not.toBe('broken')
      })
      it("runs the check when only the application's own stylesheet failed, and a red one says so", async () => {
        const r = await run(alignCase, {
          page: { snapshot: SNAPSHOT, places: places(18), unstyled: mine },
          answers: [named('e2', 'e1')],
        })
        const step = r.summary.results[0]!.steps[1]!
        expect(step.status).toBe('failed')
        expect(step.notTested).toBeUndefined()
        expect(step.message).toBe(
          'left of "the title" is 18, left of "the logo" is 16; the page\'s own stylesheet http://x/app.css did not load',
        )
        const green = await run(alignCase, {
          page: { snapshot: SNAPSHOT, places: places(17), unstyled: mine },
          answers: [named('e2', 'e1')],
        })
        expect(green.summary.results[0]!.steps[1]).toMatchObject({ status: 'passed', message: null })
      })
      it('runs as today when the page cannot be asked', async () => {
        const r = await run(alignCase, {
          page: { snapshot: SNAPSHOT, places: places(18), unstyled: 'fails' },
          answers: [named('e2', 'e1')],
        })
        expect(r.summary.results[0]!.steps[1]!.message).toBe('left of "the title" is 18, left of "the logo" is 16')
      })
    })
  })

  describe('count =', () => {
    const refs = (r: string[], reason = '') => answer({ refs: r, reason })
    const casesOf = (op: string) => `## a\n- do: open /x\n- check: the notices ${op}`
    const SQUARES = [
      '- generic [ref=e4]:',
      '  - \'generic "round 0: failed" [ref=e5]\'',
      '  - \'generic "round 1: passed" [ref=e6]\'',
      '  - \'generic "round 2: passed" [ref=e7]\'',
    ].join('\n')

    it('counts elements that have no text of their own', async () => {
      const r = await run(casesOf('count = "3"'), { page: { snapshot: SQUARES }, answers: [refs(['e5', 'e6', 'e7'])] })
      expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    })

    it('an item whose text holds a comma counts once', async () => {
      const snapshot = '- listitem "a, b" [ref=e1]\n- listitem "c" [ref=e2]'
      const r = await run(casesOf('count = "2"'), { page: { snapshot }, answers: [refs(['e1', 'e2'])] })
      expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    })

    it('an empty list passes count = 0 and carries the reason', async () => {
      const r = await run(casesOf('count = "0"'), { answers: [refs([], 'no such notice on the page')] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('passed')
      expect(step.message).toContain('no such notice on the page')
    })

    it('an empty list fails count = 1 with found 0', async () => {
      const r = await run(casesOf('count = "1"'), { answers: [refs([]), refs([])] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toContain('found 0, want count = 1')
      expect(step.message).toContain('text or a name')
    })

    it('a repeated ref is counted once', async () => {
      const r = await run(casesOf('count = "1"'), { answers: [refs(['e2', 'e2'])] })
      expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
    })

    it('a ref not in the snapshot fails the try', async () => {
      const r = await run(casesOf('count = "1"'), { answers: [refs(['e2', 'e99']), refs(['e2', 'e99'])] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toBe('ref e99 is not in the snapshot')
    })

    it('count = 0 with something found fails and names it', async () => {
      const r = await run(casesOf('count = "0"'), { answers: [refs(['e2']), refs(['e2'])] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toContain('found 1, want count = 0')
      expect(step.message).toContain('PR 2')
    })

    it('a second try reads a fresh snapshot, so a ref only it has is valid', async () => {
      const snapshots = ['- listitem "a" [ref=e1]', '- listitem "a" [ref=e1]\n- listitem "b" [ref=e8]']
      const r = await run(casesOf('count = "2"'), { page: { snapshots }, answers: [refs(['e1']), refs(['e1', 'e8'])] })
      expect(r.summary.results[0]!.steps[1]!.status).toBe('passed')
      expect(r.snapshotCalls).toBe(2)
    })

    it('a ref-like string inside an element name is page text, not a ref', async () => {
      const snapshot = '- heading "Example [ref=e99]" [ref=e1]'
      const r = await run(casesOf('count = "2"'), {
        page: { snapshot },
        answers: [refs(['e1', 'e99']), refs(['e1', 'e99'])],
      })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toBe('ref e99 is not in the snapshot')
    })

    it('a found element is named by its own line, not by ref-like text in another', async () => {
      const snapshot = '- heading "Example [ref=e99]" [ref=e1]\n- link "Other" [ref=e2]'
      const r = await run(casesOf('count = "2"'), { page: { snapshot }, answers: [refs(['e2']), refs(['e2'])] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.message).toContain('link "Other"')
      expect(step.message).not.toContain('Example')
    })

    it('never shows the model the expected number', async () => {
      const r = await run(casesOf('count = "7777"'), { answers: [refs([]), refs([])] })
      for (const p of r.prompts) expect(p).not.toContain('7777')
    })

    it.each(['= "Merged"', 'contains "Merged"', 'matches "Merged"'])('%s still fails on not found', async (op) => {
      const nf = answer({ found: false, value: '', ref: null, reason: 'no such notice on the page' })
      const r = await run(casesOf(op), { page: { elements }, answers: [nf, nf] })
      const step = r.summary.results[0]!.steps[1]!
      expect(step.status).toBe('failed')
      expect(step.message).toMatch(/^not found:/)
    })
  })

  it('a failed check does not end its use case', async () => {
    const cases = '## a\n- do: open /x\n- check: t = "Closed"\n- check: t = "Merged"'
    const r = await run(cases, { page: { elements }, answers: [MERGED, MERGED, MERGED] })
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
  it('whitespace the model left out does not fail provenance', async () => {
    const a = answer({ found: true, value: '本页尚未翻译，以下为英文原文。英文页面', ref: 'e1', reason: '' })
    const r = await run('## a\n- do: open /x\n- check: the notice contains "本页尚未翻译"', {
      page: { elements: { e1: { text: '本页尚未翻译，以下为英文原文。 英文页面' } } },
      answers: [a],
    })
    const step = r.summary.results[0]!.steps[1]!
    expect(step.status).toBe('passed')
    expect(step.message ?? '').not.toMatch(/^provenance:/)
  })
  it('an invented value still fails provenance', async () => {
    const a = answer({ found: true, value: '已翻译', ref: 'e1', reason: '' })
    const r = await run('## a\n- do: open /x\n- check: the notice contains "x"', {
      page: { elements: { e1: { text: '本页尚未翻译，以下为英文原文。 英文页面' } } },
      answers: [a, a],
    })
    expect(r.summary.results[0]!.steps[1]!.message).toMatch(/^provenance:/)
  })
  it('a value of only whitespace is not in the element', async () => {
    const a = answer({ found: true, value: '   ', ref: 'e1', reason: '' })
    const r = await run('## a\n- do: open /x\n- check: the notice contains "x"', {
      page: { elements: { e1: { text: 'PR 1 PR 2' } } },
      answers: [a, a],
    })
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
    expect(r.log).toEqual(['picture '])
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
      runCases(useCases('## a\n- do: open /x'), {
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
      runCases(useCases('## a\n- do: open /x\n- do: open /y'), {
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

describe('ACT_SYSTEM', () => {
  it('tells the model a tab step is the tab action with no ref, whatever the snapshot shows', () => {
    expect(ACT_SYSTEM).toContain('answer action `tab` and ref null, and nothing else')
  })
})

describe('do:', () => {
  const cases = '## a\n- do: open /x\n- do: click the card\n- check: t = "Merged"\n## b\n- do: open /y'
  it('acts on the ref the model named', async () => {
    const r = await run('## a\n- do: click the card', { answers: [answer({ ref: 'e2', action: 'click', reason: '' })] })
    expect(r.log).toEqual(['picture e2 keep', 'act click e2 '])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('leaves a before picture with one box and the act in its words, and none on the picture after', async () => {
    const r = await run('## a\n- do: click the card', {
      page: { pictured: { e2: { left: 1, top: 2, right: 30, bottom: 40 } } },
      answers: [answer({ ref: 'e2', action: 'click', reason: '' })],
    })
    const step = r.summary.results[0]!.steps[0]!
    expect(step.before?.screenshot).toEqual(new Uint8Array([2]))
    expect(step.before?.marks).toMatchObject({
      says: 'Clicked "the card".',
      boxes: [{ name: 'the card', left: 1, top: 2, right: 30, bottom: 40 }],
      expected: null,
      found: null,
      compared: null,
    })
    expect(step.marks).toBeUndefined()
    expect(step.screenshot).toEqual(new Uint8Array([1]))
  })
  it('a before picture that fails does not stop the act or change its status', async () => {
    const ans = () => [answer({ ref: 'e2', action: 'click', reason: '' })]
    const withFail = await run('## a\n- do: click the card', { page: { pictureFails: 'no room' }, answers: ans() })
    const without = await run('## a\n- do: click the card', { answers: ans() })
    expect(withFail.log).toEqual(['picture e2 keep', 'act click e2 '])
    expect(withFail.summary.results[0]!.steps[0]!.status).toBe(without.summary.results[0]!.steps[0]!.status)
    expect(withFail.summary.results[0]!.steps[0]!.before).toBeUndefined()
  })
  it('a failed act keeps its before picture, and the words say it failed', async () => {
    const r = await run('## a\n- do: click the card', {
      page: { actFails: 'covered' },
      answers: [answer({ ref: 'e2', action: 'click', reason: '' })],
    })
    const step = r.summary.results[0]!.steps[0]!
    expect(step.status).toBe('failed')
    expect(step.message).toBe('click on e2: covered')
    expect(step.before?.marks.says).toBe('Clicking "the card" failed.')
  })
  it('types a value into the element, in the words of the case', async () => {
    const r = await run('## a\n- do: type "Dune" into the title', {
      answers: [answer({ ref: 'e1', action: 'fill', value: 'Dune', reason: '' })],
    })
    expect(r.summary.results[0]!.steps[0]!.before?.marks.says).toBe('Typed "Dune" into "the title".')
  })
  it('a scroll takes no before picture', async () => {
    const r = await run('## a\n- do: scroll to the last card', {
      answers: [answer({ ref: 'e2', action: 'scroll', reason: '' })],
    })
    expect(r.summary.results[0]!.steps[0]!.before).toBeUndefined()
  })
  it('an interrupt between the before picture and the act makes no act', async () => {
    const r = await run('## a\n- do: click the card', {
      abortOnPicture: true,
      answers: [answer({ ref: 'e2', action: 'click', reason: '' })],
    })
    expect(r.log.some((l) => l.startsWith('act'))).toBe(false)
    expect(r.summary.results[0]!.steps[0]!.status).toBe('broken')
  })
  it('scrolls the element the model named', async () => {
    const r = await run('## a\n- do: scroll to the last card', {
      answers: [answer({ ref: 'e2', action: 'scroll', reason: '' })],
    })
    expect(r.log).toEqual(['act scroll e2 '])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('scrolls the page when the model named no element', async () => {
    const r = await run('## a\n- do: scroll down', {
      answers: [answer({ ref: null, action: 'scroll', value: 'down', reason: '' })],
    })
    expect(r.log).toEqual(['act scroll null down'])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('moves to a tab with no ref, and ignores a ref the model gave', async () => {
    const r = await run('## a\n- do: go to the new tab\n- do: go to the new tab', {
      answers: [answer({ ref: null, action: 'tab', reason: '' }), answer({ ref: 'e2', action: 'tab', reason: '' })],
    })
    expect(r.log).toEqual(['act tab null ', 'act tab null '])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a tab step that finds no tab fails with the page error', async () => {
    const r = await run('## a\n- do: go to the new tab', {
      page: { actFails: 'no tab was opened by the page' },
      answers: [answer({ ref: null, action: 'tab', reason: '' })],
    })
    expect(r.summary.results[0]!.steps[0]!.status).toBe('failed')
    expect(r.summary.results[0]!.steps[0]!.message).toBe('tab: no tab was opened by the page')
  })
  it('presses a key and hovers through the port', async () => {
    const r = await run('## a\n- do: press the chord\n- do: hover the card', {
      answers: [
        answer({ ref: 'e1', action: 'press', value: 'ControlOrMeta+K', reason: '' }),
        answer({ ref: 'e2', action: 'hover', reason: '' }),
      ],
    })
    expect(r.log).toEqual(['picture e1 keep', 'act press e1 ControlOrMeta+K', 'picture e2 keep', 'act hover e2 '])
  })
  it('presses a page-level key with no ref, sending it to the page', async () => {
    const r = await run('## a\n- do: Press ControlOrMeta+K.', {
      answers: [answer({ ref: null, action: 'press', value: 'ControlOrMeta+K', reason: 'a page-level key' })],
    })
    expect(r.log).toEqual(['act press null ControlOrMeta+K'])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a key press naming no element is a press on the page whatever action the model answered', async () => {
    const r = await run('## a\n- do: Press ControlOrMeta+K.', {
      answers: [answer({ ref: null, action: 'click', reason: 'a page-level key' })],
    })
    expect(r.log).toEqual(['act press null ControlOrMeta+K'])
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a tab switch is carried out as the tab action whatever the model would answer, and never asks it', async () => {
    const r = await run('## a\n- do: switch to the tab the page opened', {
      answers: [answer({ ref: null, action: 'click', reason: 'no tab in the snapshot' })],
    })
    expect(r.log).toEqual(['act tab null '])
    expect(r.asks).toHaveLength(0)
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a null ref on a click still fails no element', async () => {
    const r = await run('## a\n- do: click the card', {
      answers: [answer({ ref: null, action: 'click', reason: 'nothing matches' })],
    })
    expect(r.log).toEqual(['picture '])
    expect(r.summary.results[0]!.steps[0]!.message).toBe('no element: nothing matches')
  })
  it('a failed do skips the rest of its use case and the next use case still runs', async () => {
    const r = await run(cases, { answers: [answer({ ref: 'e99', action: 'click', reason: '' })] })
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
  it('style is skipped and does not change the result', async () => {
    const r = await run('## a\n- do: open /x\n- check: style color of the title = "red"', {})
    const uc = r.summary.results[0]!
    expect(uc.steps[1]).toMatchObject({ status: 'skipped', message: 'not run before #1642' })
    expect(uc.status).toBe('passed')
    expect(uc.steps[1]!.screenshot).toBeNull()
    expect(uc.steps[0]!.screenshot).not.toBeNull()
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
  it('an open whose page never settles is failed, not broken', async () => {
    const r = await run('## a\n- do: open /x', {
      page: { gotoFails: 'the page never settled in 10 s: 1 element still aria-busy', gotoUnsettled: true },
    })
    expect(r.summary.results.map((u) => u.status)).toEqual(['failed'])
    expect(r.summary.results[0]!.message).toMatch(/never settled/)
  })
  it('an open that goes on still aria-busy passes, and its step carries the note', async () => {
    const note = 'still aria-busy: 1 element (div.skeleton in dialog.palette)'
    const r = await run('## a\n- do: open /x', { page: { gotoNote: note } })
    expect(r.summary.results.map((u) => u.status)).toEqual(['passed'])
    expect(r.written[0]!.steps[0]!.message).toBe(note)
  })
  it.each([404, 500])('an open whose page answers %i is failed, naming the status and the URL', async (status) => {
    const r = await run('## a\n- do: open /x', { page: { gotoStatus: status } })
    expect(r.summary.results.map((u) => u.status)).toEqual(['failed'])
    const msg = r.written[0]!.steps[0]!.message
    expect(msg).toContain(String(status))
    expect(msg).toContain('http://x/x')
  })
  it('an open that answers 200 keeps its busy note and passes', async () => {
    const r = await run('## a\n- do: open /x', { page: { gotoStatus: 200, gotoNote: 'still aria-busy: 1' } })
    expect(r.summary.results.map((u) => u.status)).toEqual(['passed'])
    expect(r.written[0]!.steps[0]!.message).toBe('still aria-busy: 1')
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
      runCases(useCases('## a\n- do: open /x\n## b\n- do: open /y'), {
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
      runCases(useCases('## a\n- do: open /x'), {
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
  const cases = '## a\n- do: open /x\n- look: is the card like the others'
  const judged = (verdict: unknown, reason: unknown = 'because') => answer({ verdict, reason })

  it('a NO leaves the use case passed, with the verdict and reason recorded', async () => {
    const r = await run('## a\n- do: open /x\n- look: is it pretty', { answers: [judged('NO', 'it is plain')] })
    const uc = r.summary.results[0]!
    expect(uc.status).toBe('passed')
    expect(uc.steps[1]).toMatchObject({ status: 'passed', message: null })
    expect(uc.steps[1]!.look).toMatchObject({ verdict: 'NO', reason: 'it is plain', model: LOOK_MODEL })
    expect(exitCodeOf(r.summary)).toBe(0)
  })
  it('a NO as the only judged step still leaves cases of open and look passed', async () => {
    const r = await run(cases, { answers: [judged('NO')] })
    expect(r.summary.results.map((u) => u.status)).toEqual(['passed'])
  })
  it('the parts of one sentence ask under call ids of their own, so a runtime session id is never reused (#1834)', async () => {
    const base = useCases('## a\n- do: open /x\n- look: q')[0]!
    const look = base.steps[1]!
    const part = (index: number) =>
      ({ ...look, sentence: 'one sentence', part: { index, of: 3, text: `look: q${index}` } }) as typeof look
    const r = await run('', {
      resolved: [{ ...base, steps: [base.steps[0]!, part(1), part(2), part(3)] }],
      answers: [judged('YES'), judged('YES'), judged('YES')],
    })
    const ids = r.asks.map((a) => a.callId)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })
  it('asks the look model with read set to the stashed path, and takes one screenshot of its own', async () => {
    const r = await run(cases, { answers: [judged('YES')] })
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
      const r = await run(cases, { answers: [a] })
      const uc = r.summary.results[0]!
      expect(uc.status).toBe('passed')
      expect(uc.steps[1]!.look).toMatchObject({ verdict: 'INVALID', model: LOOK_MODEL })
    }
    const r = await run(cases, { answers: [none] })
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
    const r = await run(cases, { pages: [page] })
    const uc = r.summary.results[0]!
    expect(r.asks).toHaveLength(0)
    expect(uc.status).toBe('passed')
    expect(uc.steps[1]!.look).toMatchObject({ verdict: 'INVALID', reason: 'no screenshot: gone', model: null })
  })
  it('a stash that fails is INVALID, passed, asks nothing, and keeps the picture for the report', async () => {
    const r = await run(cases, { stash: () => Effect.fail(new WriteFailed({ message: 'disk full' })) })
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
    const r = await run(cases, { answers: [judged('YES')], abortOnAsk: true })
    const uc = r.summary.results[0]!
    expect(uc.steps[1]).toMatchObject({ status: 'broken', message: 'interrupted' })
    expect(uc.steps[1]!.look).toBeUndefined()
    expect(uc.status).toBe('broken')
  })
})

describe('do: open … at (#1751)', () => {
  it('sets the window before goto, a plain open keeps it, and the next case starts with no resize', async () => {
    const f1 = fakePage()
    const f2 = fakePage()
    const r = await run('## a\n- do: open /x at 600×800\n- do: open /y\n## b\n- do: open /z', {
      pages: [f1.page, f2.page],
    })
    expect(r.summary.end).toBe('finished')
    expect(f1.log).toEqual(['viewport 600×800', 'goto http://x/x', 'goto http://x/y'])
    expect(f2.log).toEqual(['goto http://x/z'])
  })

  it('a failed resize is broken, and does not navigate', async () => {
    const f = fakePage()
    f.page.setViewport = () => Effect.fail(new PageError({ message: 'no window' }))
    const r = await run('## a\n- do: open /x at 600', { pages: [f.page] })
    expect(f.log).toEqual([])
    expect(JSON.stringify(r.written)).toContain('no window')
  })
})

describe('between cases (#1696)', () => {
  const deps = (over: Partial<Parameters<typeof runCases>[1]>) => ({
    browser: browserOf(() => fakePage().page),
    model: modelOf([]).model,
    spent: () => Effect.void,
    stash: okStash,
    write: () => Effect.void,
    base: 'http://one',
    signal: new AbortController().signal,
    runStamp: 't',
    ...over,
  })
  const CASES = '## a\n- do: open /x\n## b\n- do: open /y\n## c\n- do: open /z'

  it('is asked before every case but the first, and the next case gets the base it answers', async () => {
    const asked: number[] = []
    const gotos: string[] = []
    const summary = await Effect.runPromise(
      runCases(
        useCases(CASES),
        deps({
          browser: browserOf(() => {
            const f = fakePage()
            f.page.goto = (url: string) =>
              Effect.sync(() => {
                gotos.push(url)
                return { note: null, status: null }
              })
            return f.page
          }),
          between: (next) =>
            Effect.sync(() => {
              asked.push(next)
              return { base: `http://base${next}` }
            }),
        }),
      ),
    )
    expect(summary.end).toBe('finished')
    expect(asked).toEqual([1, 2])
    expect(gotos).toEqual(['http://one/x', 'http://base1/y', 'http://base2/z'])
  })

  it('a failure ends the run as an environment failure and writes nothing for the cases after it', async () => {
    const written: string[] = []
    const failure = new EnvironmentFailed({ step: 'start', message: 'no', tail: '', interrupted: false })
    const summary = await Effect.runPromise(
      runCases(
        useCases(CASES),
        deps({
          write: (u) => Effect.sync(() => void written.push(u.name)),
          between: () => Effect.fail(failure),
        }),
      ),
    )
    expect(summary.end).toBe('environment')
    expect(summary.failure).toBe(failure)
    expect(written).toEqual(['a'])
  })

  it('a restart on the same base is reachable afresh too: the numbered port can come back unchanged', async () => {
    const summary = await Effect.runPromise(
      runCases(
        useCases('## a\n- do: open /x\n## b\n- do: open /y'),
        deps({
          browser: {
            useCase: (n, body) => {
              const f = fakePage()
              if (n === 'b') f.page.goto = () => Effect.fail(new PageError({ message: 'net::ERR_CONNECTION_REFUSED' }))
              return body(f.page).pipe(Effect.map((value) => ({ value, trace: null, traceError: null })))
            },
          },
          between: () => Effect.succeed({ base: 'http://one' }),
        }),
      ),
    )
    expect(summary.end).toBe('unreachable')
  })

  it('a new base is reachable afresh: the application not answering is unreachable, not one broken step', async () => {
    const summary = await Effect.runPromise(
      runCases(
        useCases('## a\n- do: open /x\n## b\n- do: open /y'),
        deps({
          browser: {
            useCase: (n, body) => {
              const f = fakePage()
              if (n === 'b') f.page.goto = () => Effect.fail(new PageError({ message: 'net::ERR_CONNECTION_REFUSED' }))
              return body(f.page).pipe(Effect.map((value) => ({ value, trace: null, traceError: null })))
            },
          },
          between: () => Effect.succeed({ base: 'http://two' }),
        }),
      ),
    )
    expect(summary.end).toBe('unreachable')
  })
})

describe('check: on a form field', () => {
  const eq = (v: string) => `## a\n- do: open /x\n- check: the field = "${v}"`
  const read = (value: string) => {
    const a = answer({ found: true, value, ref: 'e1', reason: '' })
    return [a, a]
  }
  it('passes on a field value, a chosen option and a ticked box', async () => {
    for (const [text, state] of [
      ['demo search', false],
      ['Blue', false],
      ['checked', true],
    ] as const) {
      const r = await run(eq(text), { page: { elements: { e1: { text, state } } }, answers: read(text) })
      expect(r.summary.results[0]!.status).toBe('passed')
    }
  })
  it('a field still satisfies contains on a part of its value', async () => {
    const r = await run('## a\n- do: open /x\n- check: the field contains "demo"', {
      page: { elements: { e1: { text: 'demo search' } } },
      answers: read('demo'),
    })
    expect(r.summary.results[0]!.status).toBe('passed')
  })
  it('a state is matched whole: checked is not in not checked', async () => {
    const el = { e1: { text: 'not checked', state: true } }
    const bad = await run(eq('checked'), { page: { elements: el }, answers: read('checked') })
    expect(bad.summary.results[0]!.steps[1]!.status).toBe('failed')
    expect(bad.summary.results[0]!.steps[1]!.message).toMatch(/^provenance:/)
    const good = await run(eq('not checked'), { page: { elements: el }, answers: read('not checked') })
    expect(good.summary.results[0]!.status).toBe('passed')
  })
  describe('a state the page declares (#1984)', () => {
    const state = (word: string, quoted = false) =>
      `## a\n- do: open /x\n- check: the chip = ${quoted ? `"${word}"` : word}`
    const chip = (aria: AriaState, text = 'Use cases') => ({ page: { elements: { e1: { text, aria } } } })
    const status = async (md: string, aria: AriaState, text?: string) =>
      (await run(md, { ...chip(aria, text), answers: read(text ?? 'Use cases') })).summary.results[0]!.steps[1]!
    it('= selected passes on a selected element and fails on an unselected one, whatever label the model read', async () => {
      expect((await status(state('selected'), { selected: 'selected' })).status).toBe('passed')
      expect((await status(state('selected'), { selected: 'not selected' })).status).toBe('failed')
    })
    it('= not selected is the reverse, and each fails against the other state', async () => {
      expect((await status(state('not selected'), { selected: 'not selected' })).status).toBe('passed')
      const s = await status(state('not selected'), { selected: 'selected' })
      expect(s.status).toBe('failed')
      expect(s.message).toMatch(/got "selected"/)
    })
    it('pressed and expanded are read the same way', async () => {
      expect((await status(state('pressed'), { pressed: 'pressed' })).status).toBe('passed')
      expect((await status(state('collapsed'), { expanded: 'expanded' })).status).toBe('failed')
      expect((await status(state('expanded'), { expanded: 'expanded' })).status).toBe('passed')
    })
    it('an element declaring none fails by name and is not read as not selected', async () => {
      const s = await status(state('not selected'), {})
      expect(s.status).toBe('failed')
      expect(s.message).toMatch(/declares no selected state/)
    })
    it('a native element (aria null) and an inherited key stay text checks', async () => {
      const md = (w: string) => `## a\n- do: open /x\n- check: the box = ${w}`
      const r = async (w: string, text: string) =>
        (
          await run(md(w), {
            page: { elements: { e1: { text, aria: null } } },
            answers: read(text),
          })
        ).summary.results[0]!.steps[1]!
      expect((await r('Selected', 'Selected')).status).toBe('passed')
      const c = await status(md('constructor').replace('the box', 'the chip'), {}, 'constructor')
      expect(c.status).toBe('passed')
      expect((await status(md('__proto__').replace('the box', 'the chip'), {}, '__proto__')).status).toBe('passed')
    })
    it('a quoted state word is page text', async () => {
      expect((await status(state('Selected', true), {}, 'Selected')).status).toBe('passed')
    })
  })
  it('the extract prompt names a checkbox or radio button as checked or not checked', () => {
    expect(EXTRACT_SYSTEM).toContain('`checked` or `not checked` for a checkbox or radio button')
  })
})

describe('a case path resolves against the base with URL rules (#1918)', () => {
  const CATALOG = 'http://h:1/catalog/'
  it('resolveOpen: a /path is on the origin, a relative path is under the base path', () => {
    expect(resolveOpen(CATALOG, '/catalog/books/')).toEqual({ url: 'http://h:1/catalog/books/' })
    expect(resolveOpen(CATALOG, 'books/')).toEqual({ url: 'http://h:1/catalog/books/' })
    expect(resolveOpen('http://h:1/catalog', 'books/')).toEqual({ url: 'http://h:1/books/' })
    expect(resolveOpen(CATALOG, '/x?y=1#z')).toEqual({ url: 'http://h:1/x?y=1#z' })
    expect(resolveOpen('http://x', '')).toEqual({ url: 'http://x' })
  })
  it('resolveOpen: another origin is refused, naming both URLs', () => {
    const r = resolveOpen(CATALOG, 'http://other:2/x')
    expect(r).toMatchObject({ broken: expect.stringContaining('http://other:2/x') })
    expect(r).toMatchObject({ broken: expect.stringContaining(CATALOG) })
  })
  it('resolveOpen: a base that is not a URL is broken, not thrown', () => {
    expect(resolveOpen('nope', '/x')).toHaveProperty('broken')
  })
  it('open /catalog/books/ under a base with a path goes to that path once', async () => {
    const r = await run('## a\n- do: open /catalog/books/', { base: CATALOG })
    expect(r.log[0]).toBe('goto http://h:1/catalog/books/')
  })
  it('open //h:2/x is broken, names both URLs, and never navigates', async () => {
    const r = await run('## a\n- do: open //h:2/x', { base: CATALOG })
    const step = r.summary.results[0]!.steps[0]!
    expect(step.status).toBe('broken')
    expect(step.message).toContain(CATALOG)
    expect(step.message).toContain('http://h:2/x')
    expect(r.log).toEqual([])
  })
  it('taken-when with no later open goes to the base itself', async () => {
    const r = await run('## a\n- given: prHistory —— a project demo', {
      base: CATALOG,
      seed: () =>
        Effect.succeed({
          note: null,
          cookies: [],
          takenWhen: {
            description: 'the page shows Ann',
            deadline: 1e12,
            now: () => 0,
            timeoutLabel: '1s',
            usd: 0,
            maxUsd: 1,
            logPath: null,
            invocation: '',
          },
        } as never),
      answers: [answer({ verdict: 'YES', reason: 'ok' })],
    })
    expect(r.log[0]).toBe(`goto ${CATALOG}`)
  })
})

describe('a call that ends at an answer that does not fit is asked once more (#2002)', () => {
  const cases = '## a\n- do: open /x\n- look: is it pretty'
  const judged = (verdict: unknown, reason: unknown = 'because') => answer({ verdict, reason })
  const misfit: ModelAnswer = { answer: null, costUsd: null, failure: 'no-structured-answer: ended', misfit: true }
  it('every call asks to end at a misfit', async () => {
    const r = await run(cases, { answers: [judged('YES')] })
    expect(r.asks.every((a) => a.misfit === 'end')).toBe(true)
  })
  it('a look: asked again after a misfit goes on with the answer, under two ids', async () => {
    const r = await run(cases, { answers: [misfit, judged('YES')] })
    expect(r.asks.map((a) => a.callId)).toEqual(['verify:t:1:3:look', 'verify:t:1:3:look:2'])
    expect(r.asks[0]!.read).toBe(r.asks[1]!.read)
    expect(r.summary.results[0]!.steps[1]!.look).toMatchObject({ verdict: 'YES' })
  })
  it('two misfits end as no answer', async () => {
    const r = await run(cases, { answers: [misfit, misfit] })
    expect(r.asks).toHaveLength(2)
    expect(r.summary.results[0]!.steps[1]!.look).toMatchObject({ verdict: 'INVALID' })
  })
  it('another failure is not asked again', async () => {
    const denied: ModelAnswer = { answer: null, costUsd: null, failure: 'permission-denied: the Read was refused' }
    const r = await run(cases, { answers: [denied, judged('YES')] })
    expect(r.asks).toHaveLength(1)
  })
})

describe('marks beside a step’s picture (#1998)', () => {
  const SNAPSHOT = '- link "Logo" [ref=e1]\n- heading "Title" [ref=e2]\n- main "Content" [ref=e3]'
  const rect = (left: number, top = 0, width = 100, height = 20) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
  })
  const named = (a: string | null, b: string | null = null) => answer({ a, b, reason: '' })
  const alignCase = '## a\n- do: open /x\n- check: align left of the title and the logo'
  const marksOfStep = (r: Awaited<ReturnType<typeof run>>, i: number) => r.summary.results[0]!.steps[i]!.marks

  it('an align leaves both boxes and the distance, and the picture is taken after every measurement', async () => {
    const r = await run(alignCase, {
      page: {
        snapshot: SNAPSHOT,
        places: { e1: rect(16), e2: rect(22) },
        pictured: { e1: rect(16, 40), e2: rect(22, 80) },
      },
      answers: [named('e2', 'e1')],
    })
    const step = r.summary.results[0]!.steps[1]!
    expect(step.status).toBe('failed')
    expect(step.marks).toMatchObject({
      picture: { width: 1280, height: 720 },
      compared: { kind: 'align', edge: 'left', by: 6 },
      expected: null,
      found: null,
      boxes: [
        { name: 'the title', left: 22, top: 80 },
        { name: 'the logo', left: 16, top: 40 },
      ],
    })
    expect(step.marks!.says).toBe('The left of "the title" is 6 px to the right of the left of "the logo".')
    // The verdict is decided before any scroll: every measurement precedes the picture.
    const at = r.log.findIndex((l) => l.startsWith('picture'))
    expect(at).toBeGreaterThan(-1)
    expect(r.log.map((l, i) => (/^(seen|window)/.test(l) ? i : -1)).filter((i) => i > at)).toEqual([])
    expect(r.log).toContain('picture e2,e1')
  })

  it('same space in the window measures the window as it stood and marks the window as compared', async () => {
    const r = await run('## a\n- do: open /x\n- check: same space left and right of the content in the window', {
      page: { snapshot: SNAPSHOT, places: { e3: rect(100, 0, 1080) }, pictured: { e3: rect(100, 0, 1080) } },
      answers: [named('e3')],
    })
    expect(marksOfStep(r, 1)).toMatchObject({
      compared: { kind: 'space', axis: 'horizontal', first: 100, second: 100, within: { left: 0, right: 1280 } },
    })
    expect(marksOfStep(r, 1)!.boxes).toHaveLength(1)
  })

  it('a value check marks the element read, with what was expected and what was found', async () => {
    const r = await run('## a\n- do: open /x\n- check: the title = "Merged"', {
      page: { elements: { e1: { text: 'Merged' } }, pictured: { e1: rect(1, 2) } },
      answers: [MERGED],
    })
    expect(marksOfStep(r, 1)).toMatchObject({
      expected: 'Merged',
      found: 'Merged',
      compared: null,
      boxes: [{ name: 'the title', left: 1, top: 2 }],
    })
    expect(marksOfStep(r, 1)!.says).toBe('"the title" reads "Merged".')
  })

  it('writes the operator where it is not =', async () => {
    const r = await run('## a\n- do: open /x\n- check: the title != "Open"', {
      page: { elements: { e1: { text: 'Merged' } }, pictured: { e1: rect(1, 2) } },
      answers: [MERGED],
    })
    expect(marksOfStep(r, 1)).toMatchObject({ expected: 'not "Open"', found: 'Merged' })
  })

  it('an element that is not visible in the picture has no box, and the says stands', async () => {
    const r = await run('## a\n- do: open /x\n- check: the title = "Merged"', {
      page: { elements: { e1: { text: 'Merged' } } },
      answers: [MERGED],
    })
    expect(marksOfStep(r, 1)!.boxes).toEqual([])
    expect(marksOfStep(r, 1)!.says).toBe('"the title" reads "Merged".')
  })

  it('a count’s boxes are in the snapshot’s order, not the model’s', async () => {
    const r = await run('## a\n- do: open /x\n- check: the links count = 2', {
      page: { snapshot: SNAPSHOT, pictured: { e1: rect(1), e2: rect(2), e3: rect(3) } },
      answers: [answer({ refs: ['e3', 'e1', 'e3'], reason: '' })],
    })
    expect(r.log).toContain('picture e1,e3')
    expect(marksOfStep(r, 1)).toMatchObject({ expected: '2', found: '2' })
    expect(marksOfStep(r, 1)!.boxes.map((b) => b.left)).toEqual([1, 3])
  })

  it('nothing found marks no element and keeps what was expected', async () => {
    const r = await run('## a\n- do: open /x\n- check: the title = "Merged"', {
      page: { elements: { e1: { text: 'Merged' } } },
      answers: [answer({ found: false, value: '', ref: null, reason: 'no title' })],
    })
    expect(marksOfStep(r, 1)).toMatchObject({ boxes: [], expected: 'Merged', found: null })
  })

  it('the plain picture is taken when the marked one fails, with no marks, and the step stands', async () => {
    const r = await run('## a\n- do: open /x\n- check: the title = "Merged"', {
      page: { elements: { e1: { text: 'Merged' } }, pictureFails: 'no room' },
      answers: [MERGED],
    })
    const step = r.summary.results[0]!.steps[1]!
    expect(step.status).toBe('passed')
    expect(step.marks).toBeUndefined()
    expect(step.screenshot).toEqual(new Uint8Array([1]))
  })

  it('a do: has no marks and its picture as it was; an address check has none either', async () => {
    const r = await run('## a\n- do: open /x\n- do: click the button\n- check: the address contains "x"', {
      page: { url: 'http://x/x' },
      answers: [
        answer({ ref: 'e1', action: 'click', value: '', reason: '' }),
        answer({ found: true, value: 'http://x/x', ref: 'url', reason: '' }),
      ],
    })
    expect(r.log.filter((l) => l.startsWith('picture'))).toEqual(['picture e1 keep'])
    expect(r.summary.results[0]!.steps.every((s) => s.marks === undefined)).toBe(true)
  })
  it('an address check the model could not answer has no marks and no picture call', async () => {
    const r = await run('## a\n- do: open /x\n- check: the address contains "x"', {
      page: { url: 'http://x/x' },
      answers: [
        answer({ found: false, value: '', ref: null, reason: 'none' }),
        answer({ found: false, value: '', ref: null, reason: 'none' }),
      ],
    })
    expect(r.summary.results[0]!.steps[1]!.status).toBe('failed')
    expect(r.summary.results[0]!.steps[1]!.marks).toBeUndefined()
    expect(r.log.some((l) => l.startsWith('picture'))).toBe(false)
  })
})
