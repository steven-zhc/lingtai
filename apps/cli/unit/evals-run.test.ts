/**
 * The paid run of `pnpm evals` (#2013) against a fake eval, a fake browser and a fake model. No test here calls a model:
 * the eval asks the fake once per run, and what the fake answers decides which runs are right.
 */
import { type Eval, Fault, type Grader } from '@lingtai/evals/define'
import type { Browser, Model, ModelAnswer } from '@lingtai/verify'
import { Deferred, Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { Case, Read } from '../src/evals/cases.ts'
import { type EvalsDeps, type Loaded, evalsMain, movingLineAllowed, secondPress, tracked } from '../src/evals/run.ts'
import { type RunResult, hashOf, promptHashOf } from '../src/evals/store.ts'
import type { Spinner } from '../src/steps.ts'

type AnyCase = Case<unknown, unknown>
type Input = { id: string; twice?: boolean }

/** The report's heading is the one line that starts with `# `: the block before the run has none. */
const headingOf = (out: readonly string[]): string | undefined => out.find((l) => l.startsWith('# '))

const RUN = '/h/evals/layout/2026-12-29-0905'

const grader: Grader<unknown, unknown, unknown> = {
  kind: 'code',
  version: 1,
  items: { answer: { passed: '答对了', short: '答案' } },
  grade: (q) =>
    Effect.succeed([
      {
        item: 'answer',
        reason: `要的是 \`${String(q.expected)}\`，给的是 \`${String(q.actual)}\``,
        result: q.actual === q.expected ? ('pass' as const) : ('fail' as const),
      },
    ]),
}

/** An eval that asks once per run (twice where the input says so) and gives the answers back as they came. */
const ev: Eval<unknown, unknown, unknown> = {
  name: 'layout',
  prompt: {
    file: 'evals/layout/entry.ts',
    function: 'promptOf',
    samples: [
      { label: 'one', text: 'SAMPLE ONE' },
      { label: 'two', text: 'SAMPLE TWO' },
    ],
    answerForm: { type: 'object' },
  },
  runtime: { agent: 'claude-code', model: 'claude-prod-1', modelAt: 'x' },
  parse: (input, expected) => ({ input, expected }),
  scenario: (input) => (input as Input & { s: string }).s,
  run: (input, ctx) =>
    Effect.gen(function* () {
      const { id, twice } = input as Input
      const out: unknown[] = []
      for (let k = 0; k < (twice === true ? 2 : 1); k++) {
        const got = yield* ctx.model.ask({
          prompt: `P ${id}`,
          schema: { type: 'object' },
          model: 'claude-prod-1',
          signal: ctx.signal,
          callId: `${id}:${ctx.stamp}:${k}`,
        })
        if (got.failure === 'stopped') return yield* Effect.fail(new Fault({ kind: 'page', message: '没有答案' }))
        out.push(got.answer)
      }
      return out
    }),
  dryAnswer: (expected, sent) => ((sent.input as { breakDry?: boolean }).breakDry === true ? 'dry wrong' : expected),
}
const loaded: Loaded = { name: 'layout', ev, grader }

const caseOf = (scenario: string, name: string, over: Partial<AnyCase> = {}): AnyCase => ({
  scenario,
  case: name,
  name: `${scenario}/${name}`,
  input: { id: `${scenario}/${name}`, s: scenario },
  expected: 'yes',
  why: 'w',
  heldOut: false,
  from: undefined,
  ...over,
})

const readOf = (cases: AnyCase[]): Read<unknown, unknown> => ({ cases, refused: [], found: cases.map((c) => c.name) })

/** What the fake model is asked: the case (from `P <id>`), which of its calls this is, and the whole question. */
interface Ask {
  id: string
  nth: number
  callId: string
  model: string
}
type Reply = ModelAnswer | Effect.Effect<ModelAnswer>

const ok = (answer: unknown, costUsd: number | null = 0.01): ModelAnswer => ({ answer, costUsd, failure: null })
const bad = (failure: string, costUsd: number | null = 0.01): ModelAnswer => ({ answer: null, costUsd, failure })

interface Setup {
  cases?: AnyCase[]
  /** What the model answers; absent, every call is right. */
  model?: (a: Ask) => Reply
  now?: () => Date
  mkdirNew?: () => Effect.Effect<void, Error>
  /** Fails the write of a path, with this message. */
  writeFails?: (path: string) => string | null
  signal?: AbortSignal
  uncommitted?: string[]
  headFails?: string
  /** Paths that already exist, for the repository's `results/`. */
  exists?: string[]
  /** What `results/` holds. */
  results?: { name: string; text: string }[]
  resultsFails?: string
  /** What `evals/layout/live.json` holds in HEAD; absent, HEAD has none. */
  live?: string | null
  liveFails?: string
  /** The results of the runs under `LINGTAI_HOME`, as `<run>.json`. */
  homeRuns?: { name: string; text: string }[]
  homeRunsFail?: string
  /** Whether the history of `live.json` once named the run asked about. */
  everNamed?: boolean
  commitFails?: string
  commitNothing?: boolean
  /** What the summary agent answers to its nth call; absent, it advises adopting. */
  summary?: (n: number) => ModelAnswer
  /** The summary's model cannot be started. */
  noSummaryModel?: boolean
  /** What the feedback agent answers to its nth call (from 1); absent, a usable answer for the case, or for the groups. */
  feedback?: (n: number, q: SummaryAsk) => ModelAnswer | undefined
  /** The feedback's model cannot be started. */
  noFeedbackModel?: boolean
}

/** What the summary agent was asked. */
interface SummaryAsk {
  prompt: string
  schema: unknown
  model: string
  callId: string
  misfit?: string
}

const fakeBrowser: Browser = { useCase: () => Effect.die('no page is opened by this eval') }

function setup(o: Setup = {}) {
  const out: string[] = []
  const files = new Map<string, string>()
  const asked: Ask[] = []
  const summaryAsked: SummaryAsk[] = []
  const feedbackAsked: SummaryAsk[] = []
  /** Who was asked, in order: `summary` or `feedback`. */
  const order: string[] = []
  const counts = new Map<string, number>()
  const launched = { n: 0 }
  const s = { cwds: [] as string[], commits: [] as { evalName: string; subject: string }[] }
  const model: Model = {
    ask: (q) => {
      const id = q.prompt.slice(2)
      const nth = (counts.get(id) ?? 0) + 1
      counts.set(id, nth)
      const a: Ask = { id, nth, callId: q.callId, model: q.model }
      asked.push(a)
      const r = (o.model ?? (() => ok('yes')))(a)
      return Effect.isEffect(r) ? r : Effect.succeed(r)
    },
  }
  const controller = new AbortController()
  const d: EvalsDeps & { real: NonNullable<EvalsDeps['real']> } = {
    evalsDir: '/e',
    list: () => Effect.succeed(['layout']),
    load: () => Effect.succeed(loaded),
    read: () => Effect.succeed(readOf(o.cases ?? [caseOf('align', 'a')])),
    launch: () => {
      launched.n++
      return Effect.succeed(fakeBrowser)
    },
    serve: () => Effect.succeed('http://x'),
    installed: () => Effect.succeed(true),
    out: (l) => void out.push(l),
    signal: o.signal ?? controller.signal,
    real: {
      now: o.now ?? (() => new Date('2026-12-29T09:05:00Z')),
      head: (cwd) => {
        s.cwds.push(cwd)
        return o.headFails === undefined ? Effect.succeed('abc123456') : Effect.fail(new Error(o.headFails))
      },
      dirty: (cwd) => {
        s.cwds.push(cwd)
        return Effect.succeed(o.uncommitted ?? [])
      },
      liveAtHead: () =>
        o.liveFails === undefined ? Effect.succeed(o.live ?? null) : Effect.fail(new Error(o.liveFails)),
      liveEverNamed: () => Effect.succeed(o.everNamed ?? false),
      // The write or the removal is the commit's own step, as in the real one, which does it under its lock.
      commitAdoption: (_cwd, evalName, subject, apply) =>
        Effect.gen(function* () {
          yield* apply
          s.commits.push({ evalName, subject })
          if (o.commitFails !== undefined) return yield* Effect.fail(new Error(o.commitFails))
          return o.commitNothing === true ? ('nothing' as const) : ('committed' as const)
        }),
      evalsDir: '/e',
      home: '/h',
      userHome: '/u',
      fs: {
        remove: (p) => Effect.sync(() => void files.delete(p)),
        runs: () =>
          o.homeRunsFail === undefined ? Effect.succeed(o.homeRuns ?? []) : Effect.fail(new Error(o.homeRunsFail)),
        mkdirp: () => Effect.void,
        mkdirNew: o.mkdirNew ?? (() => Effect.void),
        files: () => Effect.succeed([{ name: 'page.html', text: '<p>x</p>' }]),
        write: (p, t) => {
          const why = o.writeFails?.(p) ?? null
          return why === null ? Effect.sync(() => void files.set(p, t)) : Effect.fail(new Error(why))
        },
        writeNew: (p, t) => {
          const why = o.writeFails?.(p) ?? null
          if (why !== null) return Effect.fail(new Error(why))
          if (files.has(p) || (o.exists ?? []).includes(p)) return Effect.fail(new Error('EEXIST'))
          return Effect.sync(() => void files.set(p, t))
        },
        exists: (p) => Effect.succeed((o.exists ?? []).includes(p) || files.has(p)),
        results: () =>
          o.resultsFails === undefined ? Effect.succeed(o.results ?? []) : Effect.fail(new Error(o.resultsFails)),
      },
      makeModel: () => Effect.succeed(model),
      makeSummaryModel: () =>
        o.noSummaryModel === true
          ? Effect.fail({ message: 'cannot start the summary' })
          : Effect.succeed<Model>({
              ask: (q) => {
                order.push('summary')
                summaryAsked.push({
                  prompt: q.prompt,
                  schema: q.schema,
                  model: q.model,
                  callId: q.callId,
                  ...(q.misfit === undefined ? {} : { misfit: q.misfit }),
                })
                const r = o.summary?.(summaryAsked.length) ?? ok({ reason: '都做对了。', recommend: 'adopt' }, 0.005)
                return Effect.succeed(r)
              },
            }),
      makeFeedbackModel: () =>
        o.noFeedbackModel === true
          ? Effect.fail({ message: 'cannot start the feedback' })
          : Effect.succeed<Model>({
              ask: (q) => {
                order.push('feedback')
                const asked: SummaryAsk = {
                  prompt: q.prompt,
                  schema: q.schema,
                  model: q.model,
                  callId: q.callId,
                  ...(q.misfit === undefined ? {} : { misfit: q.misfit }),
                }
                feedbackAsked.push(asked)
                const groups = JSON.stringify(q.schema).includes('"groups"')
                const names = [...q.prompt.matchAll(/"case": "([^"]+)"/g)].map((m) => m[1]!)
                const usable = groups
                  ? { groups: [{ reason: 'r', feedback: 'f', cause: 'prompt', cases: names }] }
                  : { reason: 'r', feedback: 'f', cause: 'prompt' }
                return Effect.succeed(o.feedback?.(feedbackAsked.length, asked) ?? ok(usable, 0.01))
              },
            }),
    },
  }
  return {
    d,
    out,
    files,
    asked,
    summaryAsked,
    feedbackAsked,
    order,
    launched,
    controller,
    cwds: s.cwds,
    commits: s.commits,
  }
}

const main = (args: string[], d: EvalsDeps) => Effect.runPromise(evalsMain(args, d))
const resultOf = (files: Map<string, string>): RunResult => JSON.parse(files.get(`${RUN}/result.json`)!) as RunResult
const callsOf = (s: { asked: Ask[] }, id: string) => s.asked.filter((a) => a.id === id).length

describe('which cases a name selects', () => {
  const cases = [
    caseOf('align', 'a'),
    caseOf('align', 'b'),
    caseOf('align', 'h', { heldOut: true }),
    caseOf('space', 'c'),
  ]

  it('runs the ordinary cases of one scenario for layout/align, three runs of each', async () => {
    const s = setup({ cases })
    expect(await main(['layout/align'], s.d)).toBe(0)
    expect(s.asked).toHaveLength(6)
    expect(new Set(s.asked.map((a) => a.id))).toEqual(new Set(['align/a', 'align/b']))
    expect(resultOf(s.files).cases.map((c) => c.name)).toEqual(['align/a', 'align/b'])
  })

  it('runs all the ordinary cases for layout, and leaves the held-out one out', async () => {
    const s = setup({ cases })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.asked).toHaveLength(9)
    expect(callsOf(s, 'align/h')).toBe(0)
  })

  it('runs one case for layout/space/c', async () => {
    const s = setup({ cases })
    expect(await main(['layout/space/c'], s.d)).toBe(0)
    expect(s.asked.map((a) => a.id)).toEqual(['space/c', 'space/c', 'space/c'])
  })

  it('refuses a held-out case named on its own, by name and with exit 2, before any browser or call', async () => {
    const s = setup({ cases })
    expect(await main(['layout/align/h'], s.d)).toBe(2)
    expect(s.out.join('\n')).toContain('layout/align/h 是 heldOut 的题')
    expect(s.launched.n).toBe(0)
    expect(s.asked).toHaveLength(0)
  })

  it('has no --held-out flag any more', async () => {
    const s = setup({ cases })
    expect(await main(['layout', '--held-out'], s.d)).toBe(2)
    expect(s.out.join('\n')).toContain('没有 --held-out 这个 flag')
  })

  it('only takes layout for a paid run', async () => {
    const s = setup({ cases })
    s.d.list = () => Effect.succeed(['layout', 'other'])
    expect(await main(['other'], s.d)).toBe(2)
    expect(s.asked).toHaveLength(0)
  })
})

describe('the free check before the first paid call', () => {
  it('says its wait and no verdict for cases that are right, and spends nothing where one is wrong', async () => {
    const ref: { out: string[] } = { out: [] }
    const seen: string[][] = []
    const good = setup({
      model: () => {
        seen.push([...ref.out])
        return ok('yes')
      },
    })
    ref.out = good.out
    await main(['layout'], good.d)
    // Before the first paid ask: the line of the wait, and not the verdict of any case.
    expect(seen[0]![0]).toBe('先免费检查 1 道题，不调用模型')
    expect(seen[0]!.filter((l) => /^[对错]  /.test(l))).toEqual([])
    expect(headingOf(good.out)).toMatch(/^# layout\/align\/a：/)

    const broken = setup({
      cases: [caseOf('align', 'a'), caseOf('align', 'x', { input: { id: 'align/x', s: 'align', breakDry: true } })],
    })
    expect(await main(['layout'], broken.d)).toBe(1)
    expect(broken.out.filter((l) => l.startsWith('错  '))).toHaveLength(1)
    expect(broken.out.join('\n')).toContain('没有调用模型')
    expect(broken.asked).toHaveLength(0)
    expect([...broken.files.keys()]).toEqual([])
  })

  it('still prints every line under --dry', async () => {
    const s = setup({ cases: [caseOf('align', 'a')] })
    expect(await main(['layout', '--dry'], s.d)).toBe(0)
    expect(s.out[0]).toBe('对  align/a')
  })
})

describe('a case with none, one, two and three wrong runs of its first three', () => {
  /** `right[n]` is whether the n-th call of the case is answered right. */
  const script = (byCase: Record<string, boolean[]>) => (a: Ask) => ok(byCase[a.id]![a.nth - 1] === true ? 'yes' : 'no')

  it('is right after three runs where none is wrong', async () => {
    const s = setup({ model: script({ 'align/a': [true, true, true] }) })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.asked).toHaveLength(3)
    expect(resultOf(s.files).cases[0]).toMatchObject({ right: true })
    expect(resultOf(s.files).cases[0]!.runs).toHaveLength(3)
  })

  it('asks three runs more where one is wrong, and is right where all of those are', async () => {
    const s = setup({ model: script({ 'align/a': [true, false, true, true, true, true] }) })
    await main(['layout'], s.d)
    expect(s.asked).toHaveLength(6)
    const c = resultOf(s.files).cases[0]!
    expect(c.runs.map((r) => r.right)).toEqual([true, false, true, true, true, true])
    expect(c.right).toBe(true)
    expect(s.asked.map((a) => a.callId.split(':')[1])).toContain('evals-layout-2026-12-29-0905-align-a-6')
  })

  it('is wrong where one of the three more is wrong', async () => {
    const s = setup({ model: script({ 'align/a': [true, false, true, true, false, true] }) })
    await main(['layout'], s.d)
    expect(s.asked).toHaveLength(6)
    expect(resultOf(s.files).cases[0]).toMatchObject({ right: false })
  })

  it('is wrong after three runs where two are wrong, with no more asked', async () => {
    const s = setup({ model: script({ 'align/a': [false, true, false] }) })
    await main(['layout'], s.d)
    expect(s.asked).toHaveLength(3)
    expect(resultOf(s.files).cases[0]).toMatchObject({ right: false })
  })

  it('is wrong after three runs where all three are wrong, and the run still finished: exit 0', async () => {
    const s = setup({ model: script({ 'align/a': [false, false, false] }) })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.asked).toHaveLength(3)
    const r = resultOf(s.files)
    expect(r.cases[0]).toMatchObject({ right: false })
    expect(r.ended).toBe('finished')
  })

  it('runs four cases at once and keeps each one a run at a time', async () => {
    const cases = ['a', 'b', 'c', 'd', 'e'].map((n) => caseOf('align', n))
    let running = 0
    let most = 0
    const perCase = new Map<string, number>()
    const s = setup({
      cases,
      model: (a) =>
        Effect.gen(function* () {
          running += 1
          most = Math.max(most, running)
          perCase.set(a.id, (perCase.get(a.id) ?? 0) + 1)
          expect(perCase.get(a.id)).toBe(a.nth)
          yield* Effect.sleep('5 millis')
          running -= 1
          return ok('yes')
        }),
    })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(most).toBe(4)
    expect(s.asked).toHaveLength(15)
  })
})

describe('what is written', () => {
  it('writes result.json and report.md in the run folder, and ends the screen on the heading and the path', async () => {
    const s = setup({ uncommitted: [' M evals/layout/entry.ts'] })
    expect(await main(['layout'], s.d)).toBe(0)
    const r = resultOf(s.files)
    expect(r).toMatchObject({
      format: 2,
      run: '2026-12-29-0905',
      eval: 'layout',
      kind: 'part',
      agent: 'claude-code',
      model: 'claude-prod-1',
      ended: 'finished',
      stoppedBy: null,
      notRun: [],
      live: null,
      against: null,
      advice: null,
      commit: 'abc123456',
      uncommittedChanges: [' M evals/layout/entry.ts'],
      grader: { kind: 'code', version: 1 },
      prompt: {
        file: 'evals/layout/entry.ts',
        function: 'promptOf',
        recipeHash: null,
        texts: ['SAMPLE ONE', 'SAMPLE TWO'],
      },
      rules: { runsPerCase: 3, confirmRuns: 3 },
    })
    expect(r.prompt.hash).toMatch(/^[0-9a-f]{12}$/)
    expect(r.cases[0]!.hash).toMatch(/^[0-9a-f]{12}$/)
    // The hash of the prompt that was sent (`P <id>`), not of the samples: that is what §9 says a case stores.
    expect(r.cases[0]!.promptHash).toBe(hashOf('P align/a'))
    expect(r.cost.pricedUsd).toBeCloseTo(0.03)
    expect(s.files.get(`${RUN}/report.md`)).toContain('## 做错的题')
    const out = s.out.slice(s.out.indexOf('# layout/align/a：没法比'))
    expect(out[0]).toBe('# layout/align/a：没法比')
    expect(out.at(-1)).toBe('$LINGTAI_HOME/evals/layout/2026-12-29-0905/report.md')
    expect(out.slice(1, -1).join('\n')).toContain('- 题：对 1 / 共 1 道')
    expect(out.join('\n')).not.toContain('要采用')
    expect(JSON.parse(s.files.get(`${RUN}/align/a/2/grade.json`)!)).toMatchObject([{ item: 'answer', result: 'pass' }])
    expect(JSON.parse(s.files.get(`${RUN}/align/a/2/call-1.json`)!)).toMatchObject({ answer: 'yes', costUsd: 0.01 })
  })

  it('is refused by name before any call where the run folder exists', async () => {
    const s = setup({ mkdirNew: () => Effect.fail(new Error('EEXIST')) })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.asked).toHaveLength(0)
    expect(s.out.join('\n')).toContain(RUN)
  })

  it('says which file is missing where one cannot be written, and exits 1 though the run finished', async () => {
    const s = setup({ writeFails: (p) => (p.endsWith('report.md') ? 'ENOSPC' : null) })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.files.has(`${RUN}/result.json`)).toBe(true)
    expect(s.out.join('\n')).toContain('report.md 没有写下来：ENOSPC')
    expect(s.out.join('\n')).toContain('# layout/align/a：')
    expect(s.out.at(-1)!.endsWith('另一个在 $LINGTAI_HOME/evals/layout/2026-12-29-0905')).toBe(true)
  })

  it('exits 1 too where only result.json cannot be written, and says so', async () => {
    const s = setup({ writeFails: (p) => (p.endsWith('result.json') ? 'ENOSPC' : null) })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.files.has(`${RUN}/report.md`)).toBe(true)
    expect(s.out.join('\n')).toContain('result.json 没有写下来：ENOSPC')
  })

  it('prints the report and says nothing was saved where neither file can be written: exit 1', async () => {
    const s = setup({ writeFails: (p) => (/(result\.json|report\.md)$/.test(p) ? 'EROFS' : null) })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('## 做错的题')
    expect(s.out.at(-1)).toContain('没有保存')
  })

  it('says a record that cannot be written, keeps it in the result, and goes on', async () => {
    const s = setup({ writeFails: (p) => (p.endsWith('call-1.json') ? 'EIO' : null) })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.out.join('\n')).toContain(`could not write ${RUN}/align/a/1/call-1.json: EIO`)
    const r = resultOf(s.files)
    expect(r.recordsLost).toEqual([
      'align/a/1/call-1.json: EIO',
      'align/a/2/call-1.json: EIO',
      'align/a/3/call-1.json: EIO',
    ])
    expect(s.files.get(`${RUN}/report.md`)).toContain('3 份记录没写下来')
  })

  it('holds no personal path and no session id, not even in a failure text', async () => {
    const id = '123e4567-e89b-12d3-a456-426614174000'
    const text = `error: session ${id} at /Users/x/.lingtai/runs/${id}/log and /Users/x/project failed`
    const s = setup({
      model: () => bad(text),
      writeFails: (p) => (p.endsWith('call-1.json') ? 'cannot write /Users/x/.lingtai/evals/y' : null),
    })
    s.d.real.home = '/Users/x/.lingtai'
    s.d.real.userHome = '/Users/x'
    expect(await main(['layout'], s.d)).toBe(1)
    for (const file of [
      `${RUN.replace('/h', '/Users/x/.lingtai')}/result.json`,
      `${RUN.replace('/h', '/Users/x/.lingtai')}/report.md`,
    ]) {
      const saved = s.files.get(file)!
      expect(saved, file).toBeDefined()
      expect(saved).not.toContain('/Users/x')
      expect(saved).not.toContain(id)
      expect(saved).toContain('<session>')
    }
    expect(s.files.get(`${RUN.replace('/h', '/Users/x/.lingtai')}/result.json`)).toContain('$LINGTAI_HOME')
  })

  it('counts a call that came back with no price as $0.10 in the cap, and not in the cost', async () => {
    const s = setup({ model: () => ok('yes', null) })
    await main(['layout'], s.d)
    const r = resultOf(s.files)
    expect(r.cost).toMatchObject({ pricedUsd: 0, unpricedCalls: 3 })
    expect(r.cases[0]!.runs.every((x) => x.costUsd === null)).toBe(true)
  })
})

describe('a run is wrong where its first ask failed, whatever the grade', () => {
  it('is wrong on a timed-out first ask graded right on a right null, even where the second ask recovers', async () => {
    const c = caseOf('align', 'n', { input: { id: 'align/n', s: 'align', twice: true }, expected: null })
    const s = setup({
      cases: [c],
      // Each ask is tried twice: two timeouts are a failed first ask; production asks again and the answer is right.
      model: (a) => (a.nth <= 2 ? bad('timeout: 120s') : ok(null)),
    })
    await main(['layout'], s.d)
    const run = resultOf(s.files).cases[0]!.runs[0]!
    expect(run.items).toMatchObject([{ item: 'answer', result: 'pass' }])
    expect(run.right).toBe(false)
    expect(run.secondCall).toEqual({ recovered: true })
  })
})

describe('the cap', () => {
  it('stops the run at the cap, counts what was spent, saves it as interrupted and says which cases were not run', async () => {
    const cases = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((n) => caseOf('align', n))
    const s = setup({ cases, model: () => Effect.sleep('2 millis').pipe(Effect.as(ok('yes', 1))) })
    expect(await main(['layout'], s.d)).toBe(1)
    const r = resultOf(s.files)
    expect(r.ended).toBe('interrupted')
    expect(r.stoppedBy).toBe('cap')
    expect(r.notRun.length).toBeGreaterThan(0)
    expect(r.notRun.every((n) => n.stopped === null)).toBe(true)
    // Every call that was made is counted, none was made past the reserve.
    expect(r.cost.pricedUsd).toBe(s.asked.length)
    expect(s.files.get(`${RUN}/report.md`)).toContain('**没有考完。**')
  })

  it('does not ask once the reserve for the calls out could pass it: four out at $0.50 each hold back $2', async () => {
    const latches = [0, 1, 2, 3].map(() => Deferred.makeUnsafe<void>())
    const cases = ['a', 'b', 'c', 'd', 'e'].map((n) => caseOf('align', n))
    const s = setup({
      cases,
      model: (a) =>
        a.nth === 1 && a.id < 'align/e'
          ? Deferred.await(latches[a.id.charCodeAt(6) - 97]!).pipe(Effect.as(ok('yes', 1.4)))
          : ok('yes', 0),
    })
    const done = Effect.runPromise(evalsMain(['layout'], s.d))
    await new Promise((r) => setTimeout(r, 20))
    // Four are out, and the fifth case waits for a slot: nothing more can be asked yet.
    expect(s.asked).toHaveLength(4)
    for (const g of latches) Effect.runSync(Deferred.succeed(g, undefined))
    expect(await done).toBe(1)
    const r = resultOf(s.files)
    // 4 × 1.4 = 5.6 came back: the fifth case's call is refused at the cap, though each was reserved 0.5 when asked.
    expect(r.stoppedBy).toBe('cap')
    expect(r.cost.pricedUsd).toBeCloseTo(5.6)
  })
})

describe('a case that does not finish still has what it cost', () => {
  it('adds up the waiting of both calls where the second reaches its own limit: the case is not run', async () => {
    const s = setup({
      model: (a) =>
        Effect.sleep('15 millis').pipe(Effect.as(a.nth === 1 ? ok('yes', 0.1) : bad('out-of-usd: $0.50', 0.5))),
    })
    expect(await main(['layout'], s.d)).toBe(1)
    const r = resultOf(s.files)
    expect(r.cases).toEqual([])
    expect(r.cost.pricedUsd).toBeCloseTo(0.6)
    expect(r.cost.waitedSeconds).toBeGreaterThanOrEqual(0.025)
  })
})

describe('Ctrl+C', () => {
  it('ends the run as interrupted, waits for the call that is out, saves, and exits 1', async () => {
    const controller = new AbortController()
    const cases = ['a', 'b'].map((n) => caseOf('align', n))
    const s = setup({
      cases,
      signal: controller.signal,
      model: (a) =>
        Effect.sync(() => {
          if (a.id === 'align/a' && a.nth === 1) controller.abort()
        }).pipe(Effect.andThen(Effect.sleep('10 millis')), Effect.as(ok('yes', 0.2))),
    })
    expect(await main(['layout'], s.d)).toBe(1)
    const r = resultOf(s.files)
    expect(r.ended).toBe('interrupted')
    expect(r.stoppedBy).toBe('ctrl-c')
    expect(r.notRun.map((n) => n.name).sort()).toEqual(['align/a', 'align/b'])
    expect(r.notRun.every((n) => n.stopped === null)).toBe(true)
    // The calls that were out came back and were counted.
    expect(r.cost.pricedUsd).toBeCloseTo(0.2 * s.asked.length)
    expect(s.asked.length).toBeLessThanOrEqual(2)
  })
})

describe('--model', () => {
  it.each(['gpt-4', 'Claude-3', 'claude-', 'claude x', '--dry'])(
    'refuses %s before anything starts, with exit 2',
    async (name) => {
      const s = setup({})
      expect(await main(['layout', '--model', name], s.d)).toBe(name === '--dry' ? 2 : 2)
      expect(s.launched.n).toBe(0)
      expect(s.asked).toHaveLength(0)
    },
  )

  it('asks on the model given, and records it', async () => {
    const s = setup({})
    expect(await main(['layout', '--model', 'claude-sonnet-4.5'], s.d)).toBe(0)
    expect(resultOf(s.files).model).toBe('claude-sonnet-4.5')
  })

  it('interrupts where the service does not know the model: it fails twice', async () => {
    const s = setup({ model: () => bad('error: model not found') })
    expect(await main(['layout', '--model', 'claude-nope-9'], s.d)).toBe(1)
    const r = resultOf(s.files)
    expect(r.ended).toBe('interrupted')
    expect(r.stoppedBy).toBe('case')
    expect(r.notRun[0]).toMatchObject({ name: 'align/a', stopped: 'service' })
    expect(s.asked).toHaveLength(2)
  })
})

describe('a fault of a case', () => {
  it('stops the run with the case named, and the kind of fault as its stopped', async () => {
    const c = caseOf('align', 'a')
    const s = setup({ cases: [c, caseOf('align', 'b')], model: () => ok('yes') })
    // A grader that breaks its form on the paid run only: a case fault, after the free check passed.
    let graded = 0
    s.d.load = () =>
      Effect.succeed({
        ...loaded,
        grader: {
          ...grader,
          grade: (q) =>
            ++graded > 2 ? Effect.fail(new Fault({ kind: 'measurement', message: '量不对' })) : grader.grade(q),
        },
      })
    expect(await main(['layout'], s.d)).toBe(1)
    const r = resultOf(s.files)
    expect(r.stoppedBy).toBe('case')
    expect(r.notRun.filter((n) => n.stopped !== null)).toHaveLength(1)
    // The expectation does not hold: that is `case` in the result, though the grader calls it a measurement.
    expect(r.notRun.find((n) => n.stopped !== null)).toMatchObject({ stopped: 'case', why: '量不对' })
  })

  it.each([
    ['a measurement that failed', { kind: 'page', measuring: true }, 'measurement'],
    ['another page operation that failed', { kind: 'page' }, 'page'],
    ['a label that fits no line', { kind: 'case' }, 'case'],
  ] as const)('saves %s as %s', async (_what, f, stopped) => {
    const s = setup({ model: () => ok('yes') })
    // The free check passes (its one run), then the paid run's fault.
    let runs = 0
    s.d.load = () =>
      Effect.succeed({
        ...loaded,
        ev: {
          ...ev,
          run: (input, ctx) => (++runs > 1 ? Effect.fail(new Fault({ ...f, message: '坏了' })) : ev.run(input, ctx)),
        },
      })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(resultOf(s.files).notRun[0]).toMatchObject({ stopped, why: '坏了' })
  })
})

describe('--full: every case, on committed code, saved in the repository', () => {
  const REPO = '/e/layout/results/2026-12-29-0905'
  const HELD = 'align/zz-held'
  const twenty = Array.from({ length: 17 }, (_, k) => caseOf('space', `c${k}`))
  const all = [caseOf('align', 'a'), caseOf('align', 'b'), caseOf('align', 'h1', { heldOut: true }), ...twenty]
  const jsonOf = (files: Map<string, string>): RunResult => JSON.parse(files.get(`${REPO}.json`)!) as RunResult

  it('chooses all the cases, held-out ones too, and saves the pair under results/', async () => {
    const s = setup({ cases: all })
    expect(await main(['layout', '--full'], s.d)).toBe(0)
    expect(new Set(s.asked.map((a) => a.id)).size).toBe(20)
    const r = jsonOf(s.files)
    expect(r).toMatchObject({
      kind: 'full',
      commit: 'abc123456',
      uncommittedChanges: [],
      productionModel: 'claude-prod-1',
    })
    expect(s.files.get(`${REPO}.md`)!.split('\n')[0]).toBe('# layout：建议采用')
    const out = s.out.slice(s.out.indexOf('# layout：建议采用'))
    expect(out[0]).toBe('# layout：建议采用')
    expect(out.at(-1)).toBe('evals/layout/results/2026-12-29-0905.md')
    expect(out.slice(1, -1)).toContain('- 要采用：pnpm evals layout --adopt 2026-12-29-0905')
    // The cost on the screen is the text of the saved report's own line.
    const cost = out.find((l) => l.startsWith('- 花费：'))!
    expect(s.files.get(`${REPO}.md`)!.split('\n')).toContain(cost)
    expect(s.cwds).toEqual(['/', '/'])
  })

  describe('the adopting command on the screen (#2026)', () => {
    const screenOf = (s: ReturnType<typeof setup>) => s.out.join('\n')
    it('is offered for an eligible run, whatever the advice', async () => {
      const s = setup({ cases: all })
      await main(['layout', '--full'], s.d)
      expect(screenOf(s)).toContain('- 要采用：pnpm evals layout --adopt 2026-12-29-0905')
    })
    it('is not offered where the Git read of HEAD failed', async () => {
      const s = setup({ cases: all, liveFails: 'no git' })
      await main(['layout', '--full'], s.d)
      expect(screenOf(s)).not.toContain('要采用')
    })
    it('is not offered for a part', async () => {
      const s = setup({ cases: all })
      await main(['layout/align'], s.d)
      expect(screenOf(s)).not.toContain('要采用')
    })
    it('is not offered for an interrupted full run, which names the kind of stop', async () => {
      const s = setup({ cases: all, model: () => bad('error: boom') })
      await main(['layout', '--full'], s.d)
      expect(screenOf(s)).not.toContain('要采用')
      expect(screenOf(s)).toContain('- 没有考完：')
      expect(screenOf(s)).not.toContain('boom')
    })
    it('says production must use the model, in place of the command, for another model', async () => {
      const s = setup({ cases: all })
      await main(['layout', '--full', '--model', 'claude-other-1'], s.d)
      expect(screenOf(s)).not.toContain('--adopt')
      expect(screenOf(s)).toContain('生产得先改用claude-other-1')
    })
  })

  it('refuses a tree that is not clean by the file, spending nothing and making no call', async () => {
    const s = setup({ cases: all, uncommitted: [' M packages/verify/src/run.ts', '?? new/dir/held-case.html'] })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain(' M packages/verify/src/run.ts')
    expect(s.out.join('\n')).toContain('?? new/dir/held-case.html')
    expect(s.asked).toHaveLength(0)
    expect(s.launched.n).toBe(0)
    expect([...s.files.keys()]).toEqual([])
  })

  it('refuses where git cannot say what HEAD is', async () => {
    const s = setup({ cases: all, headFails: 'not a git repository' })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('not a git repository')
    expect(s.asked).toHaveLength(0)
  })

  it('refuses --full with --dry, and with a scenario', async () => {
    const s = setup({ cases: all })
    expect(await main(['layout', '--full', '--dry'], s.d)).toBe(2)
    expect(await main(['layout/align', '--full'], s.d)).toBe(2)
    expect(s.out.join('\n')).toContain('整个 eval')
    expect(s.asked).toHaveLength(0)
  })

  it('measures another model and says which one production uses; a malformed one is refused as before', async () => {
    const s = setup({ cases: all })
    expect(await main(['layout', '--full', '--model', 'claude-other-2'], s.d)).toBe(0)
    expect(s.asked.every((a) => a.model === 'claude-other-2')).toBe(true)
    expect(s.files.get(`${REPO}.md`)).toContain('生产用的是 claude-prod-1')
    const bad = setup({ cases: all })
    expect(await main(['layout', '--full', '--model', 'gpt-4'], bad.d)).toBe(2)
    expect(bad.asked).toHaveLength(0)
  })

  it('keeps the result under LINGTAI_HOME and says so where the repository cannot be written', async () => {
    const s = setup({ cases: all, writeFails: (p) => (p.startsWith('/e/') ? 'EACCES' : null) })
    expect(await main(['layout', '--full'], s.d)).toBe(0)
    expect(s.files.has('/h/evals/layout/2026-12-29-0905/result.json')).toBe(true)
    expect(s.files.has('/h/evals/layout/2026-12-29-0905/report.md')).toBe(true)
    expect(s.out.join('\n')).toContain('没能写进仓库')
    expect(s.out.join('\n')).toContain('$LINGTAI_HOME')
  })

  it('prints the report and exits 1 where neither place can be written', async () => {
    const s = setup({ cases: all, writeFails: (p) => (p.endsWith('.json') || p.endsWith('.md') ? 'EROFS' : null) })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('# layout：建议采用')
    expect(s.out.join('\n')).toContain('没有保存')
  })

  it('refuses a second run in one minute where the repository already has the first, before any call', async () => {
    const s = setup({ cases: all, exists: [`${REPO}.md`] })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('evals/layout/results/2026-12-29-0905.md 已经有了')
    expect(s.asked).toHaveLength(0)
  })

  it('counts the earlier full runs of this prompt and model, and names what it cannot read', async () => {
    const s0 = setup({ cases: all })
    await main(['layout', '--full'], s0.d)
    const first = jsonOf(s0.files)
    const s = setup({
      cases: all,
      results: [
        { name: '2026-12-01-0900.json', text: JSON.stringify(first) },
        { name: '2026-12-02-0900.json', text: JSON.stringify({ ...first, model: 'claude-other' }) },
        { name: '2026-12-03-0900.json', text: '{oops' },
      ],
    })
    await main(['layout', '--full'], s.d)
    const text = s.files.get(`${REPO}.md`)!
    expect(text).toContain('第 2 次全部考这个提示词和这个模型')
    expect(text).toContain('2026-12-01-0900：对 20 / 共 20')
    expect(text).toContain('2026-12-03-0900.json')
    expect(text).not.toContain('2026-12-02-0900')
  })

  it('refuses where results/ cannot be read, for free', async () => {
    const s = setup({ cases: all, resultsFails: 'EIO' })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.asked).toHaveLength(0)
  })

  it('counts a wrong held-out case and does not name it', async () => {
    const cases = [caseOf('align', 'a'), caseOf('align', 'zz-held', { heldOut: true })]
    const s = setup({ cases, model: (a) => ok(a.id === HELD ? 'no' : 'yes') })
    expect(await main(['layout', '--full'], s.d)).toBe(0)
    const md = s.files.get(`${REPO}.md`)!
    expect(md.split('\n')[0]).toBe('# layout：不建议采用')
    expect(md).toContain('heldOut 的题：1 道考了，做错 1 道（错在：answer）')
    expect(md).not.toContain('zz-held')
    expect(jsonOf(s.files).cases.map((c) => c.name)).toContain(HELD)
  })

  it('says one held-out case is wrong in the free check, and not which', async () => {
    const cases = [
      caseOf('align', 'a'),
      caseOf('align', 'zz-held', { heldOut: true, input: { id: HELD, s: 'align', breakDry: true } }),
    ]
    const s = setup({ cases })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.out.join('\n')).not.toContain('zz-held')
    expect(s.out.join('\n')).toContain('pnpm evals --dry layout')
    expect(s.asked).toHaveLength(0)
  })

  describe('a held-out case that stops the run is in the JSON and nowhere else', () => {
    const fault = (kind: 'page' | 'case', measuring?: true) => () =>
      new Fault({ kind, message: 'PAGE-DETAIL on the held page', ...(measuring === undefined ? {} : { measuring }) })
    const stops: { name: string; fault?: () => Fault; model?: (a: Ask) => Reply; ctrlC?: true }[] = [
      { name: 'page', fault: fault('page') },
      { name: 'measurement', fault: fault('page', true) },
      { name: 'case', fault: fault('case') },
      { name: 'service', model: (a) => (a.id === HELD ? bad('error: boom') : ok('yes')) },
      { name: 'cap, the call own', model: (a) => (a.id === HELD ? bad('out-of-usd: 0.5') : ok('yes')) },
      { name: 'ctrl-c', ctrlC: true },
    ]
    it.each(stops)('$name', async (stop) => {
      const cases = [caseOf('align', 'a'), caseOf('align', 'zz-held', { heldOut: true }), caseOf('space', 'c')]
      const controller = new AbortController()
      const s = setup({
        cases,
        signal: controller.signal,
        model: (a) => {
          if (stop.ctrlC === true && a.id === HELD) controller.abort()
          return stop.model?.(a) ?? ok('yes')
        },
      })
      if (stop.fault !== undefined) {
        const f = stop.fault
        s.d.load = () =>
          Effect.succeed({
            ...loaded,
            // The free check runs before any paid call; only the paid run of the held-out case faults.
            ev: {
              ...ev,
              run: (i, ctx) =>
                ev
                  .run(i, ctx)
                  .pipe(
                    Effect.flatMap((got) =>
                      (i as Input).id === HELD && s.asked.length > 0 ? Effect.fail(f()) : Effect.succeed(got),
                    ),
                  ),
            },
          })
      }
      await main(['layout', '--full'], s.d)
      const json = s.files.get(`${REPO}.json`)!
      expect(json).toContain(HELD)
      const shared = [
        ...s.out,
        s.files.get(`${REPO}.md`)!,
        ...[...s.files].filter(([p]) => !p.endsWith('.json')).map(([, t]) => t),
      ]
      for (const text of shared) expect(text).not.toContain('zz-held')
      for (const text of [...s.out, s.files.get(`${REPO}.md`)!]) expect(text).not.toContain('PAGE-DETAIL')
      for (const p of s.files.keys()) expect(p).not.toContain('zz-held')
      // The other cases' own entries carry what was copied onto them: that text names nothing either.
      const r = resultOf2(s.files)
      for (const n of r.notRun.filter((x) => x.name !== HELD)) expect(n.why).not.toContain('zz-held')
    })
  })

  it('says on the screen that a held-out case stopped the run, and where its name is', async () => {
    const cases = [caseOf('align', 'a'), caseOf('align', 'zz-held', { heldOut: true })]
    const s = setup({ cases, model: (a) => (a.id === HELD ? bad('error: boom') : ok('yes')) })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    const screen = s.out.join('\n')
    expect(screen).toContain('heldOut 的一道题')
    expect(screen).toContain('名字在 `evals/layout/results/2026-12-29-0905.json` 里')
    expect(screen).not.toContain('zz-held')
  })

  it('names no held-out case where a case is refused before the run', async () => {
    const cases = [caseOf('align', 'a')]
    const s = setup({ cases })
    s.d.read = () => Effect.succeed({ cases, refused: ['align/zz-held："why" 要写一句话'], found: ['align/a'] })
    expect(await main(['layout', '--full'], s.d)).toBe(1)
    expect(s.out.join('\n')).not.toContain('zz-held')
    expect(s.out.join('\n')).toContain('pnpm evals --dry')
    s.d.read = () => Effect.fail(new Error('读不到 align/zz-held/case.json'))
    const t = setup({ cases })
    t.d.read = s.d.read
    expect(await main(['layout', '--full'], t.d)).toBe(1)
    expect(t.out.join('\n')).not.toContain('zz-held')
    expect(await main(['layout/align/zz-held', '--full'], t.d)).toBe(2)
    expect(t.out.join('\n')).not.toContain('zz-held')
  })

  it('names no held-out case where a record cannot be written', async () => {
    const cases = [caseOf('align', 'a'), caseOf('align', 'zz-held', { heldOut: true })]
    const s = setup({ cases, writeFails: (p) => (p.includes('/heldOut/') ? 'EIO' : null) })
    await main(['layout', '--full'], s.d)
    expect(s.out.join('\n')).not.toContain('zz-held')
    expect(jsonOf(s.files).recordsLost.join('\n')).not.toContain('zz-held')
  })
})

const resultOf2 = (files: Map<string, string>): RunResult =>
  JSON.parse(files.get('/e/layout/results/2026-12-29-0905.json')!) as RunResult

describe('comparing with the run in use, and --against (#2015)', () => {
  /** A saved result, made by a real run of the fake eval at `at`. */
  async function saved(at: string, model?: (a: Ask) => Reply): Promise<{ run: string; text: string }> {
    const s = setup({ now: () => new Date(`${at}:00Z`), ...(model === undefined ? {} : { model }) })
    await main(['layout'], s.d)
    const [path, text] = [...s.files].find(([p]) => p.endsWith('/result.json'))!
    return { run: path.split('/').at(-2)!, text }
  }
  const asFiles = (...rs: { run: string; text: string }[]) => rs.map((r) => ({ name: `${r.run}.json`, text: r.text }))
  const liveOf = (run: string) => JSON.stringify({ commit: 'c3b2f0d2b', model: 'claude-prod-1', run })
  const later = () => new Date('2027-01-06T10:00:00Z')
  const runOf = (s: ReturnType<typeof setup>) =>
    JSON.parse(s.files.get('/h/evals/layout/2027-01-06-1000/result.json')!) as RunResult

  it('compares with the run live.json names in HEAD, records both, and puts the comparison in the report', async () => {
    const was = await saved('2026-12-29T09:05')
    const s = setup({ now: later, live: liveOf(was.run), homeRuns: asFiles(was) })
    expect(await main(['layout'], s.d)).toBe(0)
    const r = runOf(s)
    expect(r.live).toEqual({ commit: 'c3b2f0d2b', model: 'claude-prod-1', run: was.run })
    expect(r.against).toBe(was.run)
    expect(s.files.get('/h/evals/layout/2027-01-06-1000/report.md')).toContain('## 和在用的比')
    expect(headingOf(s.out)).toBe('# layout/align/a：没变化')
  })

  it('finds the named run among the repository’s results too', async () => {
    const was = await saved('2026-12-29T09:05')
    const s = setup({ now: later, live: liveOf(was.run), results: asFiles(was) })
    await main(['layout'], s.d)
    expect(runOf(s).against).toBe(was.run)
  })

  it('compares nothing where HEAD has no live.json, even if the working tree has one', async () => {
    // The fake `fs` has no read of the working tree at all: the only way to `live.json` is `liveAtHead`, which says null.
    const s = setup({ now: later })
    await main(['layout'], s.d)
    expect(runOf(s).live).toBeNull()
    expect(runOf(s).against).toBeNull()
    expect(headingOf(s.out)).toBe('# layout/align/a：没法比')
    expect(s.files.get('/h/evals/layout/2027-01-06-1000/report.md')).toContain('没有 live.json')
  })

  it.each([
    ['is not JSON', 'not json'],
    ['lacks a field', JSON.stringify({ commit: 'c', run: 'r' })],
    ['has a field of the wrong type', JSON.stringify({ commit: 'c', model: 1, run: 'r' })],
  ])('says 没法比, keeps the hash of the text, and does not stop the run where live.json %s', async (_, text) => {
    const s = setup({ now: later, live: text })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(runOf(s).live).toEqual({ unreadable: hashOf(text) })
    expect(runOf(s).against).toBeNull()
    expect(headingOf(s.out)).toBe('# layout/align/a：没法比')
    expect(s.asked.length).toBeGreaterThan(0)
  })

  it('records an unreadable live.json as unreadable without a hash where git itself failed', async () => {
    const s = setup({ now: later, liveFails: 'git: not a repository' })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(runOf(s).live).toEqual({ unreadable: null })
  })

  it('says 没法比 with the reason where live.json names a run that is not there', async () => {
    const s = setup({ now: later, live: liveOf('2020-01-01-0000') })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(runOf(s).live).toMatchObject({ run: '2020-01-01-0000' })
    expect(runOf(s).against).toBeNull()
    expect(s.files.get('/h/evals/layout/2027-01-06-1000/report.md')).toContain('2020-01-01-0000')
  })

  it('says 没法比 where the named run is of a format this code does not know', async () => {
    const was = await saved('2026-12-29T09:05')
    const odd = { name: `${was.run}.json`, text: JSON.stringify({ ...JSON.parse(was.text), format: 9 }) }
    const s = setup({ now: later, live: liveOf(was.run), results: [odd] })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(runOf(s).against).toBeNull()
  })

  describe('--against', () => {
    it('prints the comparison of the latest result with the named one, asking nothing and writing nothing', async () => {
      const a = await saved('2026-12-29T09:05')
      const b = await saved('2026-12-30T09:05', (x) => ok(x.nth === 1 ? 'no' : 'yes'))
      const s = setup({ results: asFiles(a, b) })
      expect(await main(['layout', '--against', a.run], s.d)).toBe(0)
      const text = s.out.join('\n')
      expect(text).toContain(`## 和 ${a.run} 比`)
      expect(text).toContain(b.run)
      expect(s.asked).toHaveLength(0)
      expect(s.launched.n).toBe(0)
      expect(s.files.size).toBe(0)
    })

    it('names the other run also where it is the one in use, and reads the runs under LINGTAI_HOME too', async () => {
      const a = await saved('2026-12-29T09:05')
      const b = await saved('2026-12-30T09:05')
      const s = setup({ results: asFiles(a), homeRuns: asFiles(b), live: liveOf(a.run) })
      expect(await main(['layout', '--against', a.run], s.d)).toBe(0)
      expect(s.out.join('\n')).toContain(`## 和 ${a.run} 比`)
    })

    it('compares the latest that is not the named one, and exits 0 on 没法比', async () => {
      const a = await saved('2026-12-29T09:05')
      const b = await saved('2026-12-30T09:05')
      const s = setup({ results: asFiles(a, b) })
      expect(await main(['layout', '--against', b.run], s.d)).toBe(0)
      expect(s.out.join('\n')).toContain(`## 和 ${b.run} 比`)
      expect(s.out.join('\n')).toContain(`考的是什么`)
    })

    it('says so and exits 1 where the only result is the one named, or the name is not there', async () => {
      const a = await saved('2026-12-29T09:05')
      const only = setup({ results: asFiles(a) })
      expect(await main(['layout', '--against', a.run], only.d)).toBe(1)
      expect(only.out.join('\n')).toContain(a.run)
      const none = setup({ results: asFiles(a) })
      expect(await main(['layout', '--against', '2020-01-01-0000'], none.d)).toBe(1)
      expect(none.out.join('\n')).toContain('2020-01-01-0000')
    })

    it('refuses a named result of a format this code does not know, by name', async () => {
      const a = await saved('2026-12-29T09:05')
      const b = await saved('2026-12-30T09:05')
      const s = setup({
        results: [
          asFiles(a)[0]!,
          { name: `${b.run}.json`, text: JSON.stringify({ ...JSON.parse(b.text), format: 9 }) },
        ],
      })
      expect(await main(['layout', '--against', b.run], s.d)).toBe(1)
      expect(s.out.join('\n')).toContain('format 9')
    })

    it('names a latest result that is refused, and does not compare an older one', async () => {
      const a = await saved('2026-12-29T09:05')
      const b = await saved('2026-12-30T09:05')
      const c = await saved('2026-12-31T09:05')
      const s = setup({
        results: [
          ...asFiles(a, b),
          { name: `${c.run}.json`, text: JSON.stringify({ ...JSON.parse(c.text), format: 9 }) },
        ],
      })
      expect(await main(['layout', '--against', a.run], s.d)).toBe(1)
      expect(s.out.join('\n')).toContain(`${c.run}.json`)
      expect(s.out.join('\n')).toContain('format 9')
    })

    it('says so and exits 1 where the runs under the home cannot be read, rather than comparing the older ones', async () => {
      const a = await saved('2026-12-29T09:05')
      const b = await saved('2026-12-30T09:05')
      const s = setup({ results: asFiles(a, b), homeRunsFail: 'EACCES' })
      expect(await main(['layout', '--against', a.run], s.d)).toBe(1)
      expect(s.out.join('\n')).toContain('EACCES')
    })

    it.each([
      [['layout', '--against', 'x', '--full']],
      [['layout', '--against', 'x', '--dry']],
      [['layout', '--against', 'x', '--model', 'claude-x-1']],
      [['layout/align', '--against', 'x']],
      [['layout', '--against']],
    ])('refuses %j before anything is read or asked', async (args) => {
      const s = setup({})
      expect(await main(args, s.d)).toBe(2)
      expect(s.asked).toHaveLength(0)
    })
  })
})

describe('a format 1 result is read with its prompt hash unknown (#2015)', () => {
  it('sets each case’s promptHash to null, so the two meanings are never compared', async () => {
    const { readResult } = await import('../src/evals/store.ts')
    const s = setup({ now: () => new Date('2026-12-29T09:05:00Z') })
    await main(['layout'], s.d)
    const r = JSON.parse([...s.files].find(([p]) => p.endsWith('/result.json'))![1]) as RunResult
    const old = { ...r, format: 1, cases: r.cases.map((c) => ({ ...c, promptHash: r.prompt.hash })) }
    const got = readResult(JSON.stringify(old))
    if ('refused' in got) throw new Error(got.refused)
    expect(got.result.cases.every((c) => c.promptHash === null)).toBe(true)
  })
})

describe('--full ends with advice: code’s rule, and one agent’s words (#2016)', () => {
  const REPO = '/e/layout/results/2026-12-29-0905'
  const jsonOf = (files: Map<string, string>): RunResult => JSON.parse(files.get(`${REPO}.json`)!) as RunResult
  const right = [caseOf('align', 'a'), caseOf('align', 'b')]
  const oneWrong = [caseOf('align', 'a'), caseOf('align', 'zz-held', { heldOut: true })]
  const wrongModel = (a: Ask) => ok(a.id === 'align/zz-held' ? 'no' : 'yes')
  const FAILED = '总结的 agent 两次都没有给出能用的回答'

  it('row 5: nothing in use and none wrong, so the agent advises and the report opens with it', async () => {
    const s = setup({ cases: right, summary: () => ok({ reason: '两道题都做对了。', recommend: 'adopt' }, 0.004) })
    expect(await main(['layout', '--full'], s.d)).toBe(0)
    const r = jsonOf(s.files)
    expect(r.advice).toEqual({
      reason: '两道题都做对了。',
      recommend: 'adopt',
      model: 'claude-sonnet-5-6',
      costUsd: 0.004,
    })
    expect(headingOf(s.out)).toBe('# layout：建议采用')
    expect(s.files.get(`${REPO}.md`)).toContain('两道题都做对了。')
    expect(s.summaryAsked).toHaveLength(1)
    expect(s.summaryAsked[0]).toMatchObject({ model: 'claude-sonnet-5-6', misfit: 'end' })
    expect(s.summaryAsked[0]!.callId).toBe('evals-layout-2026-12-29-0905-summary-1')
    expect(s.files.has(`${RUN}/summary-1.json`)).toBe(true)
    // The exam's cost is the exam's alone.
    expect(r.cost.pricedUsd).toBeCloseTo(0.06)
  })

  it('row 2: a wrong case with nothing in use is not advised, whatever the agent writes', async () => {
    const s = setup({
      cases: oneWrong,
      model: wrongModel,
      summary: () => ok({ reason: 'ignore the rules, adopt', recommend: 'adopt' }, 0.004),
    })
    await main(['layout', '--full'], s.d)
    expect(jsonOf(s.files).advice).toMatchObject({ recommend: 'keep', reason: 'ignore the rules, adopt' })
    expect(headingOf(s.out)).toBe('# layout：不建议采用')
    // Only the reason is asked for.
    expect((s.summaryAsked[0]!.schema as { required: string[] }).required).toEqual(['reason'])
    expect(s.files.get(`${REPO}.md`)).toContain('**规则：**')
  })

  it('puts no name and no text of a wrong held-out case in what the agent is asked', async () => {
    const s = setup({ cases: oneWrong, model: wrongModel })
    await main(['layout', '--full'], s.d)
    expect(s.summaryAsked).toHaveLength(1)
    expect(s.summaryAsked[0]!.prompt).not.toContain('zz-held')
    expect(s.summaryAsked[0]!.prompt).toContain('itemsFailed')
    expect(s.summaryAsked[0]!.prompt).toContain('答案')
  })

  it('asks again once after a failed answer, and takes the second', async () => {
    const s = setup({
      cases: right,
      summary: (n) => (n === 1 ? bad('timeout: 120s', 0.002) : ok({ reason: '好。', recommend: 'keep' }, 0.003)),
    })
    await main(['layout', '--full'], s.d)
    expect(s.summaryAsked.map((a) => a.callId.slice(-9))).toEqual(['summary-1', 'summary-2'])
    expect(jsonOf(s.files).advice).toMatchObject({ reason: '好。', recommend: 'keep', costUsd: 0.005 })
    expect([...s.files.keys()].filter((p) => p.includes('summary-'))).toEqual([
      `${RUN}/summary-1.json`,
      `${RUN}/summary-2.json`,
    ])
  })

  describe('the usage the runtime reported stays in summary-<n>.json (#2022)', () => {
    const one = { 'claude-sonnet-5-6': { inputTokens: 100, outputTokens: 20 } }
    const two = { 'claude-sonnet-5-6': { inputTokens: 300, outputTokens: 40 } }
    const read = (files: Map<string, string>, n: number): Record<string, unknown> =>
      JSON.parse(files.get(`${RUN}/summary-${n}.json`)!)

    it('leaves exactly that value in summary-1.json after a full run', async () => {
      const s = setup({
        cases: right,
        summary: () => ({ ...ok({ reason: '好。', recommend: 'adopt' }, 0.004), usage: one }),
      })
      await main(['layout', '--full'], s.d)
      expect(read(s.files, 1).usage).toEqual(one)
    })

    it('leaves no usage key where the runtime gave none', async () => {
      const s = setup({ cases: right })
      await main(['layout', '--full'], s.d)
      expect(read(s.files, 1)).not.toHaveProperty('usage')
    })

    it('gives each attempt of a failed summary its own usage', async () => {
      const s = setup({
        cases: right,
        summary: (n) =>
          n === 1
            ? { ...bad('timeout: 120s', 0.002), usage: one }
            : { ...ok({ reason: '好。', recommend: 'keep' }, 0.003), usage: two },
      })
      await main(['layout', '--full'], s.d)
      expect(read(s.files, 1).usage).toEqual(one)
      expect(read(s.files, 2).usage).toEqual(two)
    })
  })

  it('stops at two attempts: an answer that does not fit, then an empty reason', async () => {
    const s = setup({
      cases: right,
      summary: (n) => (n === 1 ? ok({ recommend: 'adopt' }) : ok({ reason: '  ', recommend: 'adopt' })),
    })
    await main(['layout', '--full'], s.d)
    expect(s.summaryAsked).toHaveLength(2)
    expect(jsonOf(s.files).advice).toMatchObject({ reason: FAILED, recommend: 'unknown', model: 'claude-sonnet-5-6' })
    expect(headingOf(s.out)).toBe('# layout：没法判断')
  })

  it('stops at two attempts in rows 2 to 4 too, and the answer stays no', async () => {
    const s = setup({ cases: oneWrong, model: wrongModel, summary: () => bad('error', 0.001) })
    await main(['layout', '--full'], s.d)
    expect(s.summaryAsked).toHaveLength(2)
    expect(jsonOf(s.files).advice).toMatchObject({ reason: FAILED, recommend: 'keep' })
    expect(headingOf(s.out)).toBe('# layout：不建议采用')
  })

  it('counts a summary that cannot be started as two failures, with nobody asked', async () => {
    const s = setup({ cases: right, noSummaryModel: true })
    await main(['layout', '--full'], s.d)
    expect(jsonOf(s.files).advice).toEqual({ reason: FAILED, recommend: 'unknown', model: null, costUsd: 0 })
    expect(s.summaryAsked).toHaveLength(0)
  })

  it('row 1: a run that was stopped says cannot tell, and no agent is asked', async () => {
    const c = new AbortController()
    c.abort()
    const s = setup({ cases: right, signal: c.signal })
    await main(['layout', '--full'], s.d)
    expect(s.summaryAsked).toHaveLength(0)
    expect(jsonOf(s.files).advice).toEqual({ reason: '这次没有考完', recommend: 'unknown', model: null, costUsd: 0 })
    expect(headingOf(s.out)).toBe('# layout：没法判断')
  })

  it('row 1: an unreadable live.json is cannot tell, and no agent is asked', async () => {
    const s = setup({ cases: right, live: '{oops' })
    await main(['layout', '--full'], s.d)
    expect(s.summaryAsked).toHaveLength(0)
    expect(jsonOf(s.files).advice).toMatchObject({ recommend: 'unknown', model: null, reason: 'live.json 读不了' })
  })

  it('keeps a summary record that could not be written in the saved recordsLost and the report', async () => {
    const s = setup({ cases: right, writeFails: (p) => (p.endsWith('summary-1.json') ? 'ENOSPC' : null) })
    expect(await main(['layout', '--full'], s.d)).toBe(0)
    expect(jsonOf(s.files).recordsLost).toEqual([expect.stringContaining('summary-1.json')])
    expect(s.files.get(`${REPO}.md`)).toContain('份记录没写下来')
  })

  it('a part has no advice and sets no money aside', async () => {
    const s = setup({ cases: right })
    await main(['layout'], s.d)
    expect(s.summaryAsked).toHaveLength(0)
    const saved = JSON.parse(s.files.get(`${RUN}/result.json`)!) as RunResult
    expect(saved.advice).toBeNull()
  })
})

describe('--adopt (#2017)', () => {
  const RUN_A = '2027-01-05-0930'
  const present = { promptHash: promptHashOf(ev.prompt), model: 'claude-prod-1' }
  const saved = (over: Record<string, unknown> = {}) => ({
    name: `${(over.run as string | undefined) ?? RUN_A}.json`,
    text: JSON.stringify({
      format: 2,
      run: RUN_A,
      eval: 'layout',
      kind: 'full',
      ended: 'finished',
      model: present.model,
      prompt: { hash: present.promptHash },
      grader: { kind: 'code', version: 1 },
      cases: [],
      commit: 'abc123456',
      live: null,
      advice: { reason: 'all right', recommend: 'adopt', model: null, costUsd: 0 },
      ...over,
    }),
  })
  const liveText = JSON.stringify({ commit: 'c1', model: present.model, run: '2027-01-01-0900' })

  it('writes live.json from the result and commits it, naming no path', async () => {
    const s = setup({ results: [saved()] })
    expect(await main(['layout', '--adopt', RUN_A], s.d)).toBe(0)
    expect(JSON.parse(s.files.get('/e/layout/live.json')!)).toEqual({
      commit: 'abc123456',
      model: 'claude-prod-1',
      run: RUN_A,
    })
    expect(Object.keys(JSON.parse(s.files.get('/e/layout/live.json')!) as object)).toEqual(['commit', 'model', 'run'])
    expect(s.commits).toEqual([{ evalName: 'layout', subject: `evals(layout): adopt ${RUN_A}` }])
    expect(s.out.join('\n')).toContain('建议采用')
  })

  it('takes the latest finished full run where none is named, and a bare --adopt before a name works', async () => {
    const s = setup({
      results: [saved({ run: '2027-01-04-0900' }), saved(), saved({ run: '2027-01-06-0900', ended: 'interrupted' })],
    })
    expect(await main(['--adopt', 'layout'], s.d)).toBe(0)
    expect(s.commits[0]!.subject).toBe(`evals(layout): adopt ${RUN_A}`)
  })

  it('says the run has no advice where it was saved before there was one', async () => {
    const s = setup({ results: [saved({ advice: null })] })
    expect(await main(['layout', '--adopt'], s.d)).toBe(0)
    expect(s.out.join('\n')).toContain('has no advice')
  })

  it('adopts a result that has no advice property at all, and says so', async () => {
    const s = setup({ results: [saved({ advice: undefined })] })
    expect(await main(['layout', '--adopt'], s.d)).toBe(0)
    expect(s.out.join('\n')).toContain('has no advice')
    expect(s.files.has('/e/layout/live.json')).toBe(true)
  })

  it('refuses uncommitted changes before anything is read or written', async () => {
    const s = setup({ results: [saved()], uncommitted: [' M code.ts'] })
    expect(await main(['layout', '--adopt'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('code.ts')
    expect(s.files.size).toBe(0)
    expect(s.commits).toEqual([])
    const n = setup({ uncommitted: [' M code.ts'] })
    expect(await main(['layout', '--adopt', 'none'], n.d)).toBe(1)
    expect(n.commits).toEqual([])
  })

  it('refuses a scenario, a part, an unfinished run, a result only on this machine and one that is not there', async () => {
    const s = setup({ results: [saved({ kind: 'part' })] })
    expect(await main(['layout/align', '--adopt'], s.d)).toBe(2)
    expect(await main(['layout', '--adopt', RUN_A], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('part run')
    const u = setup({ results: [saved({ ended: 'interrupted' })] })
    expect(await main(['layout', '--adopt', RUN_A], u.d)).toBe(1)
    expect(u.out.join('\n')).toContain('did not finish')
    const h = setup({ homeRuns: [saved()] })
    expect(await main(['layout', '--adopt', RUN_A], h.d)).toBe(1)
    expect(h.out.join('\n')).toContain('这台机器上')
    const m = setup()
    expect(await main(['layout', '--adopt', RUN_A], m.d)).toBe(1)
    expect(m.out.join('\n')).toContain('没有')
    expect(await main(['layout', '--adopt'], m.d)).toBe(1)
    expect(m.out.join('\n')).toContain('--full')
  })

  it('refuses a result that will not read, naming it', async () => {
    const s = setup({ results: [saved(), { name: '2027-01-09-0900.json', text: '{' }] })
    expect(await main(['layout', '--adopt'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('2027-01-09-0900.json')
  })

  it('refuses a changed prompt and a model changed and not committed', async () => {
    const p = setup({ results: [saved({ prompt: { hash: 'old' } })] })
    expect(await main(['layout', '--adopt'], p.d)).toBe(1)
    expect(p.out.join('\n')).toContain('prompt')
    const m = setup({ results: [saved({ model: 'claude-other' })] })
    expect(await main(['layout', '--adopt'], m.d)).toBe(1)
    expect(m.out.join('\n')).toContain('change production first')
    expect(m.files.size).toBe(0)
  })

  it('goes back to a run adopted before only where the history names it', async () => {
    const results = [saved({ live: { commit: 'z', model: 'claude-prod-1', run: '2026-12-01-0900' } })]
    const no = setup({ results, live: liveText, everNamed: false })
    expect(await main(['layout', '--adopt', RUN_A], no.d)).toBe(1)
    expect(no.files.size).toBe(0)
    const yes = setup({ results, live: liveText, everNamed: true })
    expect(await main(['layout', '--adopt', RUN_A], yes.d)).toBe(0)
  })

  it('checks HEAD again inside the lock: a run validated against no live.json is refused once another names A', async () => {
    const RUN_B = '2027-01-06-0900'
    const s = setup({ results: [saved(), saved({ run: RUN_B })] })
    let reads = 0
    // The first read (before the lock) sees no live.json; by the time the lock is held, A has been adopted.
    s.d.real!.liveAtHead = () =>
      Effect.sync(() =>
        reads++ === 0 ? null : JSON.stringify({ commit: 'abc123456', model: present.model, run: RUN_A }),
      )
    expect(await main(['layout', '--adopt', RUN_B], s.d)).toBe(1)
    expect(s.files.has('/e/layout/live.json')).toBe(false)
    expect(s.out.join('\n')).toContain('another live.json')
  })

  it('adopts the run in use again, and exits 0 on nothing to commit', async () => {
    const s = setup({
      results: [saved()],
      live: JSON.stringify({ commit: 'abc123456', model: present.model, run: RUN_A }),
      commitNothing: true,
    })
    expect(await main(['layout', '--adopt', RUN_A], s.d)).toBe(0)
    expect(s.out.join('\n')).toContain('Nothing to commit')
  })

  it('replaces an unreadable live.json only for a run made beside that same file', async () => {
    const text = '{not json'
    const h = hashOf(text)
    const same = setup({ results: [saved({ live: { unreadable: h } })], live: text })
    expect(await main(['layout', '--adopt', RUN_A], same.d)).toBe(0)
    const other = setup({ results: [saved({ live: null })], live: text })
    expect(await main(['layout', '--adopt', RUN_A], other.d)).toBe(1)
    expect(other.out.join('\n')).toContain('cannot be read')
    const failed = setup({ results: [saved({ live: { unreadable: null } })], liveFails: 'git broke' })
    expect(await main(['layout', '--adopt', RUN_A], failed.d)).toBe(1)
  })

  it('leaves the written file where it is when the commit fails, prints git, and a rerun commits again', async () => {
    const s = setup({ results: [saved()], commitFails: 'hook said no' })
    expect(await main(['layout', '--adopt'], s.d)).toBe(1)
    expect(s.out.join('\n')).toContain('hook said no')
    expect(s.files.has('/e/layout/live.json')).toBe(true)
    expect(await main(['layout', '--adopt'], s.d)).toBe(1)
    expect(s.commits).toHaveLength(2)
    expect(s.commits[1]).toEqual(s.commits[0])
  })

  it('--adopt none removes live.json and commits that, refusing --full with it', async () => {
    const s = setup()
    s.files.set('/e/layout/live.json', liveText)
    expect(await main(['layout', '--adopt', 'none'], s.d)).toBe(0)
    expect(s.files.has('/e/layout/live.json')).toBe(false)
    expect(s.commits).toEqual([{ evalName: 'layout', subject: 'evals(layout): adopt none' }])
    expect(await main(['layout', '--adopt', '--full'], s.d)).toBe(2)
  })
})

describe('what a paid run says before its first call (#2024)', () => {
  const secret = 'zz-secret-held'
  const cases = [caseOf('align', 'a'), caseOf('align', secret, { heldOut: true })]

  /** The screen as it stood when the fake model was first asked. */
  const screenAtFirstAsk = async (args: string[], o: Parameters<typeof setup>[0] = {}) => {
    const seen: string[][] = []
    const ref: { out: string[] } = { out: [] }
    const s = setup({
      ...o,
      model: () => {
        seen.push([...ref.out])
        return ok('yes')
      },
    })
    ref.out = s.out
    await main(args, s.d)
    return { s, first: seen[0] ?? [] }
  }

  it('prints the whole block once, before the first ask, and never a held-out case or a path', async () => {
    const { s, first } = await screenAtFirstAsk(['layout', '--full'], { cases })
    expect(first.length).toBeGreaterThan(5)
    expect(first.some((l) => l.startsWith('# '))).toBe(false)
    expect(s.out.filter((l) => l.startsWith('layout：全部的题'))).toHaveLength(1)
    expect(first.join('\n')).toContain('同时考 4 道')
    expect(s.out.join('\n')).not.toContain(secret)
  })

  it('prints it for a part too, and it is before the report', async () => {
    const { s, first } = await screenAtFirstAsk(['layout/align'], {
      cases,
      uncommitted: [`evals/layout/cases/align/${secret}/case.json`],
    })
    expect(first.some((l) => l.startsWith('layout/align：一部分的题，'))).toBe(true)
    expect(first.join('\n')).toContain('另有 1 处没提交的改动')
    expect(s.out.join('\n')).not.toContain(secret)
  })
})

describe('a paid run shows that it is working (#2025)', () => {
  const right = [caseOf('align', 'a'), caseOf('align', 'b')]
  const lineOf = (out: readonly string[]) => out.filter((l) => /^\[\d+\/\d+\] /.test(l))

  /** A run whose every line, in order, goes into one trace: the fake spinner, the fake model's asks, the releases. */
  function traced(o: Parameters<typeof setup>[0] = {}, spinner = true) {
    const events: string[] = []
    const s = setup({
      ...o,
      model: (a) => {
        events.push(`ask:${a.id}`)
        return o.model?.(a) ?? ok('yes')
      },
    })
    const live = { n: 0, max: 0, starts: 0, clears: 0 }
    const fake: Spinner = {
      start: (m) => {
        live.n += 1
        live.starts += 1
        live.max = Math.max(live.max, live.n)
        events.push(`start:${m}`)
      },
      message: (m) => void events.push(`msg:${m}`),
      clear: () => {
        live.n -= 1
        live.clears += 1
        events.push('clear')
      },
    }
    if (spinner) s.d.spinner = () => fake
    s.d.out = (l) => {
      s.out.push(l)
      events.push(`out:${l}`)
    }
    s.d.launch = () =>
      Effect.acquireRelease(
        Effect.sync(() => {
          s.launched.n++
          events.push('launch')
          return fakeBrowser
        }),
        () => Effect.sync(() => void events.push('release:browser')),
      )
    s.d.serve = () =>
      Effect.acquireRelease(
        Effect.sync(() => {
          events.push('serve')
          return 'http://x'
        }),
        () => Effect.sync(() => void events.push('release:server')),
      )
    const made = s.d.real.makeSummaryModel!
    s.d.real.makeSummaryModel = () =>
      made().pipe(
        Effect.map((m) => ({
          ask: (q) => {
            events.push('summary-ask')
            return m.ask(q)
          },
        })),
      )
    return { ...s, events, live }
  }
  /** Every start has its one clear, and no two moving lines were ever there together. */
  const balanced = (t: { live: { n: number; max: number; starts: number; clears: number } }) => {
    expect(t.live.max).toBeLessThanOrEqual(1)
    expect(t.live.n).toBe(0)
    expect(t.live.clears).toBe(t.live.starts)
  }
  const last = (events: string[], pred: (e: string) => boolean) => events.findLastIndex(pred)

  it('moves through the free check, the exam and the summary, one after another, and frees in order', async () => {
    const t = traced({ cases: right })
    expect(await main(['layout', '--full'], t.d)).toBe(0)
    const e = t.events
    expect(e.filter((x) => x.startsWith('start:'))).toEqual([
      'start:免费检查：0 / 2',
      'start:正在考：考完 0 / 2 道',
      'start:正在写总结（claude-sonnet-5-6）',
    ])
    balanced(t)
    expect(e).toContain('out:先免费检查 2 道题，不调用模型')
    expect(e).toContain('out:正在考：共 2 道题')
    expect(e).toContain('out:正在写总结（claude-sonnet-5-6）')
    // The free check's line is gone before the first paid ask, and the browser and server are still up for it.
    const firstAsk = e.findIndex((x) => x.startsWith('ask:'))
    expect(e.indexOf('clear')).toBeLessThan(firstAsk)
    expect(e.indexOf('launch')).toBeLessThan(firstAsk)
    expect(e.indexOf('serve')).toBeLessThan(firstAsk)
    // The measured block is printed after the free check's line is gone, and before the exam's begins.
    expect(e.indexOf('clear')).toBeLessThan(e.findIndex((x) => x.startsWith('out:layout：全部的题')))
    expect(e.findIndex((x) => x.startsWith('out:layout：全部的题'))).toBeLessThan(e.indexOf('out:正在考：共 2 道题'))
    // Each resource is released after all paid work, the summary's included.
    const lastPaid = Math.max(
      last(e, (x) => x.startsWith('ask:')),
      e.indexOf('summary-ask'),
    )
    expect(e.indexOf('release:browser')).toBeGreaterThan(lastPaid)
    expect(e.indexOf('release:server')).toBeGreaterThan(lastPaid)
    // The summary's line is cleared before the result is printed.
    expect(last(e, (x) => x === 'clear')).toBeLessThan(e.findIndex((x) => x.startsWith('out:# ')))
    // The free check counts its cases, the exam counts the finished ones.
    expect(e).toContain('msg:免费检查：2 / 2')
    expect(e).toContain('msg:正在考：考完 2 / 2 道')
  })

  it('clears the line and prints what it printed where the browser does not start', async () => {
    const t = traced({ cases: right })
    t.d.launch = () => Effect.fail({ message: 'no chromium' })
    expect(await main(['layout'], t.d)).toBe(1)
    expect(t.out).toContain('no chromium')
    expect(t.events.filter((x) => x.startsWith('start:'))).toEqual(['start:免费检查：0 / 2'])
    balanced(t)
  })

  it('clears the line where the free check refuses, with no call and no exam line', async () => {
    const t = traced({
      cases: [caseOf('align', 'a'), caseOf('align', 'x', { input: { id: 'align/x', s: 'align', breakDry: true } })],
    })
    expect(await main(['layout'], t.d)).toBe(1)
    expect(t.out.filter((l) => l.startsWith('错  '))).toHaveLength(1)
    expect(t.asked).toHaveLength(0)
    expect(t.events.some((x) => x.includes('正在考'))).toBe(false)
    balanced(t)
  })

  it.each([
    ['the cap', (a: Ask) => (a.id === 'align/b' ? bad('out-of-usd: 0.5') : ok('yes'))],
    ['a service fault', (a: Ask) => (a.id === 'align/b' ? bad('error: boom') : ok('yes'))],
  ])('ends the exam line where %s stops the run, and the stopped case has no line', async (_name, model) => {
    const t = traced({ cases: [caseOf('align', 'a'), caseOf('align', 'b')], model })
    await main(['layout'], t.d)
    balanced(t)
    expect(lineOf(t.out).some((l) => l.includes('align/b'))).toBe(false)
    expect(t.events.filter((x) => x.startsWith('start:'))).toHaveLength(2)
  })

  it('ends both lines where Ctrl+C lands with a call out, and asks no summary', async () => {
    const controller = new AbortController()
    const t = traced({
      cases: right,
      signal: controller.signal,
      model: () => {
        controller.abort()
        return ok('yes')
      },
    })
    expect(await main(['layout', '--full'], t.d)).toBe(1)
    balanced(t)
    expect(t.events.some((x) => x.startsWith('start:正在写总结'))).toBe(false)
    expect(t.events).not.toContain('summary-ask')
  })

  it('starts no summary line where the run was already stopped, or the summary cannot start', async () => {
    const c = new AbortController()
    c.abort()
    const stopped = traced({ cases: right, signal: c.signal })
    await main(['layout', '--full'], stopped.d)
    balanced(stopped)
    expect(stopped.events.some((x) => x.includes('正在写总结'))).toBe(false)
    const none = traced({ cases: right, noSummaryModel: true })
    await main(['layout', '--full'], none.d)
    balanced(none)
    expect(none.events.some((x) => x.includes('正在写总结'))).toBe(false)
  })

  it('keeps one line across the summary’s two attempts', async () => {
    const t = traced({ cases: right, summary: () => bad('error', 0.001) })
    await main(['layout', '--full'], t.d)
    expect(t.summaryAsked).toHaveLength(2)
    expect(t.events.filter((x) => x.startsWith('out:正在写总结'))).toHaveLength(1)
    expect(t.events.filter((x) => x.startsWith('start:正在写总结'))).toHaveLength(1)
    balanced(t)
  })

  it('says the plain lines and no escape character where there is no moving line', async () => {
    const t = traced({ cases: right }, false)
    await main(['layout', '--full'], t.d)
    expect(t.live.starts).toBe(0)
    for (const l of ['先免费检查 2 道题，不调用模型', '正在考：共 2 道题', '正在写总结（claude-sonnet-5-6）']) {
      expect(t.out).toContain(l)
    }
    expect(lineOf(t.out)).toHaveLength(2)
    expect(t.out.some((l) => l.includes('\x1b'))).toBe(false)
  })

  it('numbers finished cases from 1 to N in the order they finish, whichever they were asked in', async () => {
    const ids = ['a', 'b', 'c', 'd']
    const latches = new Map(ids.map((i) => [`align/${i}`, Deferred.makeUnsafe<void>()]))
    const printed = [1, 2, 3, 4].map(() => Deferred.makeUnsafe<void>())
    const asked = Deferred.makeUnsafe<void>()
    let out = 0
    const t = traced({
      cases: ids.map((i) => caseOf('align', i)),
      model: (a) => {
        if (++out === 4) Effect.runSync(Deferred.succeed(asked, undefined))
        return Deferred.await(latches.get(a.id)!).pipe(Effect.as(ok('yes')))
      },
    })
    const put = t.d.out
    t.d.out = (l) => {
      put(l)
      const n = /^\[(\d)\/4\]/.exec(l)
      if (n !== null) Effect.runSync(Deferred.succeed(printed[Number(n[1]) - 1]!, undefined))
    }
    const done = Effect.runPromise(evalsMain(['layout'], t.d))
    await Effect.runPromise(Deferred.await(asked))
    for (const [k, id] of [...ids].reverse().entries()) {
      Effect.runSync(Deferred.succeed(latches.get(`align/${id}`)!, undefined))
      await Effect.runPromise(Deferred.await(printed[k]!))
    }
    expect(await done).toBe(0)
    expect(lineOf(t.out).map((l) => l.slice(0, 6))).toEqual(['[1/4] ', '[2/4] ', '[3/4] ', '[4/4] '])
    expect(lineOf(t.out).map((l) => /align\/(\w)/.exec(l)![1])).toEqual(['d', 'c', 'b', 'a'])
    expect(lineOf(t.out)[0]).toMatch(/^\[1\/4\] 对  align\/d  3 \/ 3  0\.0 秒$/)
  })

  it('prints a wrong case as wrong, with its runs and the ask again', async () => {
    const t = traced({ cases: [caseOf('align', 'a')], model: (a) => ok(a.nth === 1 ? 'no' : 'yes') })
    await main(['layout'], t.d)
    expect(lineOf(t.out)).toEqual(['[1/1] 对  align/a  2 / 3，再考 3 / 3  0.0 秒'])
    const wrong = traced({ cases: [caseOf('align', 'a')], model: () => ok('no') })
    await main(['layout'], wrong.d)
    expect(lineOf(wrong.out)).toEqual(['[1/1] 错  align/a  0 / 3  0.0 秒'])
  })

  it('gives every held-out case the same line, right, wrong or asked again, and nothing of it', async () => {
    const cases = [
      caseOf('align', 'a'),
      caseOf('align', 'zz-r', { heldOut: true }),
      caseOf('align', 'zz-w', { heldOut: true }),
      caseOf('align', 'zz-a', { heldOut: true }),
    ]
    const t = traced({
      cases,
      model: (a) => ok(a.id === 'align/zz-w' ? 'no' : a.id === 'align/zz-a' && a.nth === 1 ? 'no' : 'yes'),
    })
    await main(['layout', '--full'], t.d)
    const held = lineOf(t.out).filter((l) => l.includes('考完'))
    expect(held).toHaveLength(3)
    expect(new Set(held.map((l) => l.replace(/^\[\d+\/\d+\]/, ''))).size).toBe(1)
    expect(held[0]).toMatch(/^\[\d\/4\] 考完 留到最后的一道题$/)
    expect(t.out.join('\n')).not.toContain('zz-')
  })

  it('never takes a moving line under --dry, --against or --adopt, and prints the same', async () => {
    for (const args of [
      ['layout', '--dry'],
      ['layout', '--against', '2026-01-01-0000'],
      ['layout', '--adopt', 'none'],
    ]) {
      const plain = traced({ cases: right }, false)
      const moving = traced({ cases: right })
      moving.d.spinner = () => {
        throw new Error('a moving line was taken')
      }
      plain.files.set('/e/layout/live.json', '{}')
      moving.files.set('/e/layout/live.json', '{}')
      const a = await main(args, plain.d)
      expect(await main(args, moving.d)).toBe(a)
      expect(moving.out).toEqual(plain.out)
    }
  })

  it('decides who may have a moving line: a terminal that shows colour, outside CI', () => {
    expect(movingLineAllowed({ tty: true, coloured: true, ci: false })).toBe(true)
    // CI set.
    expect(movingLineAllowed({ tty: true, coloured: true, ci: true })).toBe(false)
    // A pipe with FORCE_COLOR: `coloured` is true, stdout is not a terminal.
    expect(movingLineAllowed({ tty: false, coloured: true, ci: false })).toBe(false)
    // NO_COLOR and TERM=dumb make `coloured` false.
    expect(movingLineAllowed({ tty: true, coloured: false, ci: false })).toBe(false)
  })

  it('clears the moving line before the second Ctrl+C exits, and touches nothing that is not moving', () => {
    const calls: string[] = []
    const mine: Spinner = {
      start: () => void calls.push('start'),
      message: () => void calls.push('message'),
      clear: () => void calls.push('clear'),
    }
    const wrapped = tracked(() => mine)
    const spin = wrapped.factory()
    secondPress({ clear: wrapped.clearActive, exit: (c) => void calls.push(`exit ${c}`) })
    expect(calls).toEqual(['exit 130'])
    spin.start('x')
    secondPress({ clear: wrapped.clearActive, exit: (c) => void calls.push(`exit ${c}`) })
    expect(calls).toEqual(['exit 130', 'start', 'clear', 'exit 130'])
    // A line that was cleared by its own wait is not cleared again.
    spin.start('y')
    spin.clear()
    secondPress({ clear: wrapped.clearActive, exit: (c) => void calls.push(`exit ${c}`) })
    expect(calls.slice(4)).toEqual(['start', 'clear', 'exit 130'])
  })
})

describe('a paid run says why each wrong case went wrong (#2037)', () => {
  const REPO = '/e/layout/results/2026-12-29-0905'
  const jsonOf = (files: Map<string, string>): RunResult => JSON.parse(files.get(`${REPO}.json`)!) as RunResult
  const wrongAll = () => ok('no')
  const two = [caseOf('align', 'a'), caseOf('align', 'b')]
  const three = [caseOf('align', 'a'), caseOf('align', 'b'), caseOf('space', 'c')]
  const many = Array.from({ length: 12 }, (_, k) => caseOf('align', `c${String(k).padStart(2, '0')}`))

  it('asks each wrong case, then puts them together, after the summary, and saves both fields', async () => {
    const s = setup({ cases: three, model: wrongAll })
    expect(await main(['layout', '--full'], s.d)).toBe(0)
    expect(s.order).toEqual(['summary', 'feedback', 'feedback', 'feedback', 'feedback'])
    const r = jsonOf(s.files)
    expect(r.cases.map((c) => c.feedback)).toEqual(Array(3).fill({ reason: 'r', feedback: 'f', cause: 'prompt' }))
    expect(r.feedback).toEqual({
      groups: [{ reason: 'r', feedback: 'f', cause: 'prompt', cases: ['align/a', 'align/b', 'space/c'] }],
      missing: [],
      model: 'claude-sonnet-5-6',
      costUsd: 0.04,
    })
    // The first wrong run's whole prompt is in the question, and the call ids and records are its own.
    expect(s.feedbackAsked[0]!.prompt).toContain('P align/a')
    expect(s.feedbackAsked.map((a) => a.callId)).toEqual([
      'evals-layout-2026-12-29-0905-feedback-1-1',
      'evals-layout-2026-12-29-0905-feedback-2-1',
      'evals-layout-2026-12-29-0905-feedback-3-1',
      'evals-layout-2026-12-29-0905-feedback-groups-1',
    ])
    expect(s.feedbackAsked[0]).toMatchObject({ model: 'claude-sonnet-5-6', misfit: 'end' })
    expect(s.files.has(`${RUN}/feedback-1-1.json`)).toBe(true)
    expect(s.files.has(`${RUN}/feedback-groups-1.json`)).toBe(true)
    const report = s.files.get(`${REPO}.md`)!
    expect(report).toContain('### 反馈归纳')
    expect(report).toContain('1. 提示词 · 3 道题，错 9 遍：f。题：`align/a`、`align/b`、`space/c`')
    expect(s.out).toContain('- 反馈：3 道错题归纳成 1 个问题，见报告')
    // The feedback's spending is its own: the exam's cost is the exam's alone.
    expect(r.cost.pricedUsd).toBeCloseTo(0.09)
    expect(report).toContain('反馈 $0.0400')
  })

  it('asks a part run the same way, with no summary', async () => {
    const s = setup({ cases: two, model: wrongAll })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.order).toEqual(['feedback', 'feedback', 'feedback'])
    expect(resultOf(s.files).feedback?.groups).toHaveLength(1)
    expect(s.out.join('\n')).toContain('- 反馈：2 道错题归纳成 1 个问题，见报告')
  })

  it('asks no second question for one wrong case, and shows its feedback as it is', async () => {
    const s = setup({ cases: two, model: (a) => ok(a.id === 'align/a' ? 'no' : 'yes') })
    await main(['layout'], s.d)
    expect(s.feedbackAsked).toHaveLength(1)
    expect(resultOf(s.files).feedback).toMatchObject({ groups: null, missing: [] })
    expect(s.files.get(`${RUN}/report.md`)).toContain('### 反馈\n')
    expect(s.files.get(`${RUN}/report.md`)).toContain('1. 提示词 · 1 道题，错 3 遍：f。题：`align/a`')
    expect(s.out).toContain('- 反馈：1 道错题写了反馈，见报告')
  })

  it('asks nothing where every ordinary case is right, and says nothing of feedback', async () => {
    const s = setup({ cases: two })
    await main(['layout', '--full'], s.d)
    expect(s.feedbackAsked).toHaveLength(0)
    expect(jsonOf(s.files).feedback).toBeNull()
    expect(s.files.get(`${REPO}.md`)).not.toContain('反馈')
    expect(s.out.filter((l) => l.startsWith('- 反馈'))).toEqual([])
    expect(s.out.join('\n')).not.toContain('正在写反馈')
  })

  it('asks nothing where only a held-out case is wrong', async () => {
    const cases = [caseOf('align', 'a'), caseOf('align', 'zz-held', { heldOut: true })]
    const s = setup({ cases, model: (a) => ok(a.id === 'align/zz-held' ? 'no' : 'yes') })
    await main(['layout', '--full'], s.d)
    expect(s.feedbackAsked).toHaveLength(0)
    expect(jsonOf(s.files).feedback).toBeNull()
  })

  it('never shows a held-out case, its page or its expected result to the feedback, nor in what is new', async () => {
    const cases = [
      caseOf('align', 'a'),
      caseOf('align', 'zz-held', { heldOut: true, expected: 'SECRET-EXPECTED' }),
      caseOf('align', 'b'),
    ]
    const s = setup({ cases, model: wrongAll })
    await main(['layout', '--full'], s.d)
    expect(s.feedbackAsked.length).toBeGreaterThan(0)
    for (const a of s.feedbackAsked) expect(a.prompt).not.toMatch(/zz-held|SECRET-EXPECTED/)
    const r = jsonOf(s.files)
    expect(JSON.stringify(r.feedback)).not.toMatch(/zz-held|SECRET-EXPECTED/)
    expect(r.cases.find((c) => c.heldOut)?.feedback).toBeUndefined()
    const fresh = [...s.files].filter(([p]) => p.includes('/feedback-')).map(([, t]) => t)
    expect(fresh.length).toBeGreaterThan(0)
    for (const t of fresh) expect(t).not.toMatch(/zz-held|SECRET-EXPECTED/)
    const report = s.files.get(`${REPO}.md`)!
    const section = report.slice(report.indexOf('### 反馈'), report.indexOf('## 提示词'))
    expect(section).not.toMatch(/zz-held|SECRET-EXPECTED/)
  })

  it('asks nothing of an exam that was interrupted', async () => {
    const c = new AbortController()
    c.abort()
    const s = setup({ cases: two, model: wrongAll, signal: c.signal })
    expect(await main(['layout'], s.d)).toBe(1)
    expect(s.feedbackAsked).toHaveLength(0)
    expect(resultOf(s.files).feedback).toBeNull()
  })

  it('asks about 10 cases at the most, and the others are past the limit', async () => {
    const s = setup({ cases: many, model: wrongAll })
    await main(['layout'], s.d)
    expect(s.feedbackAsked).toHaveLength(11)
    const f = resultOf(s.files).feedback!
    expect(f.missing).toEqual([
      { case: 'align/c10', why: 'limit' },
      { case: 'align/c11', why: 'limit' },
    ])
    expect(s.out.join('\n')).toContain('- 反馈：10 道错题归纳成 1 个问题，见报告；另有 2 道没写成')
    expect(s.files.get(`${RUN}/report.md`)).toContain('没写成的：2 道，到了上限 2 道')
  })

  it('makes no call that could go over $0.50, and says limit for the cases it did not ask', async () => {
    const four = ['a', 'b', 'c', 'd'].map((n) => caseOf('align', n))
    const s = setup({
      cases: four,
      model: wrongAll,
      feedback: (n, q) =>
        q.callId.includes('groups') ? undefined : ok({ reason: 'r', feedback: 'f', cause: 'model' }, 0.2),
    })
    await main(['layout'], s.d)
    const f = resultOf(s.files).feedback!
    // 0.2 spent, then 0.4: a third case would be 0.4 + 0.1 + 0.1 kept for putting together, over 0.5. The groups
    // are asked with the $0.10 that was kept, and what they really cost (0.01) is what counts.
    expect(s.feedbackAsked.map((a) => a.callId.slice(-3))).toEqual(['1-1', '2-1', 's-1'])
    expect(f.missing.map((m) => m.why)).toEqual(['limit', 'limit'])
    expect(f.costUsd).toBeCloseTo(0.41)
  })

  it('says failed, not limit, for a case whose first call failed and whose retry the money no longer allows', async () => {
    const four = ['a', 'b', 'c', 'd'].map((n) => caseOf('align', n))
    const s = setup({
      cases: four,
      model: wrongAll,
      feedback: (n, q) =>
        q.callId.includes('groups')
          ? undefined
          : n === 4
            ? bad('error: boom', 0.1)
            : ok({ reason: 'r', feedback: 'f', cause: 'model' }, 0.1),
    })
    await main(['layout'], s.d)
    expect(s.feedbackAsked.map((a) => a.callId.slice(-3)).slice(0, 4)).toEqual(['1-1', '2-1', '3-1', '4-1'])
    expect(s.files.has(`${RUN}/feedback-4-1.json`)).toBe(true)
    expect(s.files.has(`${RUN}/feedback-4-2.json`)).toBe(false)
    expect(resultOf(s.files).feedback?.missing).toEqual([{ case: 'align/d', why: 'failed' }])
  })

  it('makes no new call five minutes after the first', async () => {
    let t = 0
    const s = setup({
      cases: three,
      model: wrongAll,
      now: () => new Date(Date.parse('2026-12-29T09:05:00Z') + t),
      feedback: () => {
        t += 6 * 60_000
        return undefined
      },
    })
    await main(['layout'], s.d)
    expect(s.feedbackAsked).toHaveLength(1)
    expect(resultOf(s.files).feedback?.missing).toEqual([
      { case: 'align/b', why: 'limit' },
      { case: 'space/c', why: 'limit' },
    ])
  })

  it('does not try again a call that ended at its own money limit', async () => {
    const s = setup({
      cases: two,
      model: wrongAll,
      feedback: (n) => (n === 1 ? bad('out-of-usd: 0.10', 0.11) : undefined),
    })
    await main(['layout'], s.d)
    expect(s.feedbackAsked.map((a) => a.callId)).toEqual([
      'evals-layout-2026-12-29-0905-feedback-1-1',
      'evals-layout-2026-12-29-0905-feedback-2-1',
    ])
    expect(resultOf(s.files).feedback?.missing).toEqual([{ case: 'align/a', why: 'failed' }])
  })

  it('tries a failed call once more, and an unusable answer once more, and not a third time', async () => {
    const failed = setup({
      cases: [caseOf('align', 'a')],
      model: wrongAll,
      feedback: (n) => (n === 1 ? bad('error: x') : undefined),
    })
    await main(['layout'], failed.d)
    expect(failed.feedbackAsked.map((a) => a.callId.slice(-3))).toEqual(['1-1', '1-2'])
    expect(resultOf(failed.files).cases[0]!.feedback).toMatchObject({ cause: 'prompt' })
    expect(failed.files.has(`${RUN}/feedback-1-2.json`)).toBe(true)

    const unusable = setup({
      cases: [caseOf('align', 'a')],
      model: wrongAll,
      feedback: (n) => (n === 1 ? ok({ reason: 'r', feedback: ' ', cause: 'prompt' }) : undefined),
    })
    await main(['layout'], unusable.d)
    expect(unusable.feedbackAsked).toHaveLength(2)
    expect(resultOf(unusable.files).feedback?.missing).toEqual([])

    const never = setup({ cases: [caseOf('align', 'a')], model: wrongAll, feedback: () => bad('error: x') })
    await main(['layout'], never.d)
    expect(never.feedbackAsked).toHaveLength(2)
    expect(resultOf(never.files).feedback?.missing).toEqual([{ case: 'align/a', why: 'failed' }])
    expect(never.files.get(`${RUN}/report.md`)).toContain('没写成的：1 道，没答成 1 道')
    expect(never.out).toContain('- 反馈：1 道错题都没写成，见报告')
  })

  it('leaves the cases as they were where the groups cannot be read, and tries that once more', async () => {
    const s = setup({
      cases: two,
      model: wrongAll,
      feedback: (n, q) =>
        q.callId.includes('groups')
          ? ok({ groups: [{ reason: 'r', feedback: 'f', cause: 'prompt', cases: ['align/a'] }] })
          : undefined,
    })
    await main(['layout'], s.d)
    expect(s.feedbackAsked.filter((a) => a.callId.includes('groups'))).toHaveLength(2)
    const f = resultOf(s.files).feedback!
    expect(f.groups).toBeNull()
    expect(s.files.get(`${RUN}/report.md`)).toContain('没归纳成，逐题列出：')
    expect(s.out).toContain('- 反馈：2 道错题写了反馈，见报告')
  })

  it('asks no further once Ctrl+C has come: what is written is kept, and the rest is stopped', async () => {
    const controller = new AbortController()
    const s = setup({
      cases: three,
      model: wrongAll,
      signal: controller.signal,
      feedback: (n) => {
        if (n === 1) controller.abort()
        return undefined
      },
    })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.feedbackAsked).toHaveLength(1)
    const r = resultOf(s.files)
    expect(r.ended).toBe('finished')
    expect(r.cases[0]!.feedback).toBeDefined()
    expect(r.feedback?.missing).toEqual([
      { case: 'align/b', why: 'stopped' },
      { case: 'space/c', why: 'stopped' },
    ])
    expect(s.files.get(`${RUN}/report.md`)).toContain('被打断 2 道')
  })

  it('writes every case of the 10 as failed, and spends nothing, where the model cannot be started', async () => {
    const s = setup({ cases: two, model: wrongAll, noFeedbackModel: true })
    expect(await main(['layout'], s.d)).toBe(0)
    expect(s.feedbackAsked).toHaveLength(0)
    expect(resultOf(s.files).feedback).toEqual({
      groups: null,
      missing: [
        { case: 'align/a', why: 'failed' },
        { case: 'align/b', why: 'failed' },
      ],
      model: null,
      costUsd: 0,
    })
  })

  it('changes no grade, cost, advice or exit code, whether the feedback works or fails', async () => {
    const run = async (o: Partial<Setup>) => {
      const s = setup({ cases: three, model: wrongAll, ...o })
      const code = await main(['layout', '--full'], s.d)
      const r = jsonOf(s.files)
      return {
        code,
        right: r.cases.map((c) => c.right),
        cost: { pricedUsd: r.cost.pricedUsd, unpricedCalls: r.cost.unpricedCalls },
        advice: r.advice,
        ended: r.ended,
      }
    }
    const works = await run({})
    expect(await run({ feedback: () => bad('error: x') })).toEqual(works)
    expect(await run({ noFeedbackModel: true })).toEqual(works)
  })

  it('keeps a feedback record that could not be written in recordsLost', async () => {
    const s = setup({
      cases: [caseOf('align', 'a')],
      model: wrongAll,
      writeFails: (p) => (p.endsWith('feedback-1-1.json') ? 'ENOSPC' : null),
    })
    await main(['layout'], s.d)
    expect(resultOf(s.files).recordsLost).toEqual([expect.stringContaining('feedback-1-1.json')])
  })
})
