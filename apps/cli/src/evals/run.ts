/**
 * `pnpm evals <eval>[/<scenario>[/<case>]]` (ADR 0133): a developer's entry, never a `lingtai` command and never
 * reached from `entry.ts`.
 *
 *     pnpm evals --dry layout/align          each case's right answer, graded; asks no model
 *     pnpm evals layout/align                the ordinary cases of a part, on code as it is
 *     pnpm evals layout --full [--model m]   every case, on committed code; compares and advises
 *     pnpm evals layout --adopt [run]        records a full run in live.json and commits it
 *     pnpm evals layout --against <run>      the latest run beside another; asks no model
 *
 * It starts only under `import.meta.main`, so a test can import `evalsMain` and hand it a fake model.
 */
import { readFile, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { createClaudeCodeRuntime, createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { stateDir } from '@lingtai/env'
import type { Browser, Model } from '@lingtai/verify'
import { chromiumInstalled, chromiumRefusal, launchBrowser, loadPlaywright } from '@lingtai/verify/playwright'
import { Effect, type Scope } from 'effect'

import {
  type Decision,
  RULES,
  adoptRefusal,
  caseRight,
  decide,
  incomparable,
  needsConfirming,
} from '../../../../evals/adopt.ts'
import {
  type Call,
  type CaseResult,
  type CaseRun,
  type Eval,
  Fault,
  type Grader,
  type Item,
  type RunResult,
  promptHashOf,
  sha,
} from '../../../../evals/define.ts'
import { SUMMARY_MODEL, factsOf, readSummary, summaryAsk } from '../../../../evals/summary.ts'
import { chatDir, prepare } from '../discuss.ts'
import { runtimeModel } from '../verify.ts'
import { SUMMARY_USD, newLedger, recorded, serviceFailed } from './ask.ts'
import { type Case, readCases } from './cases.ts'
import { type ReportInput, comparisonOf, reportOf } from './report.ts'
import {
  type Git,
  type Store,
  commitAdoption,
  everAdopted,
  gitIn,
  mkdirNew,
  store,
  uncommitted,
  write,
} from './store.ts'

type AnyEval = Eval<unknown, unknown, unknown>
type AnyGrader = Grader<unknown, unknown, unknown>
type AnyCase = Case<unknown, unknown>

export type ModelUse = 'exam' | 'summary'

export interface EvalsDeps {
  /** The repository's `evals/`. */
  evalsDir: string
  /** `LINGTAI_HOME`. */
  home: string
  load: (name: string) => Effect.Effect<{ entry: AnyEval; grader: AnyGrader }, Error>
  launch: () => Effect.Effect<Browser, { message: string }, Scope.Scope>
  serve: (dir: string) => Effect.Effect<string, never, Scope.Scope>
  /** Whether Chromium is installed. Without it the command refuses: it never downloads one. */
  installed: () => Effect.Effect<boolean>
  /** `exam` is started as production starts it; `summary` is not production's, and is started as cheaply as it can be. */
  makeModel: (use: ModelUse) => Effect.Effect<Model, { message: string }, Scope.Scope>
  git: Git
  now: () => Date
  out: (line: string) => void
  /** Ctrl+C: the run ends as an interrupted one, and is saved. */
  signal: AbortSignal
}

interface Parsed {
  name: string
  /** `<scenario>` or `<scenario>/<case>`, or null for all of them. */
  part: string | null
  target: string
  mode: 'dry' | 'part' | 'full' | 'adopt' | 'against'
  model: string | null
  run: string | null
}

const USAGE =
  '用法：pnpm evals <eval>[/<场景>[/<题目>]] [--dry | --full | --adopt [<某次>] | --against <某次>] [--model <模型>]'

export function parseArgs(args: readonly string[]): Parsed | { refused: string } {
  let target: string | null = null
  let mode: Parsed['mode'] | null = null
  let model: string | null = null
  let run: string | null = null
  const refuse = (why: string) => ({ refused: `${why}\n${USAGE}` })
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    const value = args[i + 1]?.startsWith('--') === false ? args[i + 1]! : null
    if (a === '--dry' || a === '--full' || a === '--adopt' || a === '--against') {
      if (mode !== null) return refuse(`--${mode} 和 ${a} 不能一起用`)
      mode = a.slice(2) as Parsed['mode']
      // `--adopt layout` would read the eval as a run: a run's name is a time.
      if ((a === '--adopt' || a === '--against') && value !== null && /^\d/.test(value)) {
        run = value
        i++
      }
      if (a === '--against' && run === null) return refuse('--against 后面要写和哪一次比')
    } else if (a === '--model') {
      if (value === null) return refuse('--model 后面要写模型')
      model = value
      i++
    } else if (a.startsWith('--')) return refuse(`没有 ${a}`)
    else if (target === null) target = a
    else return refuse(`一次只考一个：${target} 还是 ${a}？`)
  }
  if (target === null) return refuse('没有写考哪个')
  const [name, ...rest] = target.replace(/\/$/, '').split('/')
  const part = rest.length === 0 ? null : rest.join('/')
  if (part !== null && mode !== null && mode !== 'dry') return refuse(`--${mode} 只能用在整个 eval 上`)
  if (model !== null && mode !== null && mode !== 'full') return refuse(`--${mode} 不问模型，--model 没有用`)
  return { name: name!, part, target, mode: mode ?? 'part', model, run }
}

/** `YYYY-MM-DD-HHMM`, UTC. */
export const runIdOf = (now: Date): string =>
  `${now.toISOString().slice(0, 13).replace('T', '-')}${now.toISOString().slice(14, 16)}`

/** Cases measured at once. Each opens a page and asks for itself; the runs of one case follow each other. */
const CASES_AT_ONCE = 4

const right = (items: readonly Item[]) => items.every((i) => i.result === 'pass')

interface World {
  deps: EvalsDeps
  entry: AnyEval
  grader: AnyGrader
  browser: Browser
  base: string
}

interface Attempt {
  calls: Call[]
  /** What the first call came to, and the last one where there were more. */
  graded: { first: readonly Item[]; last: readonly Item[] | null } | Fault
}

/** One case once, through the entry's `run`, and graded. */
function attempt(w: World, c: AnyCase, model: (calls: Call[], abort: () => void) => Model, stamp: string) {
  return Effect.gen(function* () {
    // A controller of the attempt's own: stopping one never looks like Ctrl+C.
    const own = new AbortController()
    const follow = () => own.abort()
    if (w.deps.signal.aborted) own.abort()
    w.deps.signal.addEventListener('abort', follow, { once: true })
    const calls: Call[] = []
    const grade = (actual: unknown) => w.grader.grade({ input: c.input, expected: c.expected, actual })
    const graded = yield* w.entry
      .run(c.input, {
        model: model(calls, () => own.abort()),
        calls,
        browser: w.browser,
        base: w.base,
        page: `/${c.name}/page.html`,
        signal: own.signal,
        stamp,
      })
      .pipe(
        Effect.flatMap((actuals) =>
          Effect.gen(function* () {
            return {
              first: yield* grade(actuals[0]),
              last: actuals.length > 1 ? yield* grade(actuals.at(-1)) : null,
            }
          }),
        ),
        Effect.catch((f) => Effect.succeed(f)),
        Effect.ensuring(Effect.sync(() => w.deps.signal.removeEventListener('abort', follow))),
      )
    return { calls, graded } satisfies Attempt
  })
}

/** Each case's right answer, read and graded as a model's would be. False where one does not come out right. */
function dryPass(w: World, cases: readonly AnyCase[], say: boolean) {
  return Effect.gen(function* () {
    const done = yield* Effect.forEach(
      cases,
      (c) =>
        Effect.gen(function* () {
          const model = (calls: Call[]): Model => ({
            ask: (q) =>
              Effect.sync(() => {
                const a = w.entry.dryAnswer(c.expected, { input: c.input, prompt: q.prompt })
                const answer = {
                  answer: a instanceof Fault ? null : a,
                  costUsd: 0,
                  failure: a instanceof Fault ? a.message : null,
                }
                calls.push({ prompt: q.prompt, answer, ms: 0 })
                return answer
              }),
          })
          const { calls, graded } = yield* attempt(w, c, model, `evals-dry-${c.name.replaceAll('/', '-')}`)
          const why =
            graded instanceof Fault
              ? graded.message
              : graded.first
                  .filter((i) => i.result === 'fail')
                  .map((i) => i.reason)
                  .join('；')
          if (why !== '') w.deps.out(`错   ${c.name}：${why}`)
          else if (say) w.deps.out(`对   ${c.name}`)
          return { c, ok: why === '', sent: calls[0]?.prompt ?? '' }
        }),
      // Free and independent: each opens a page of its own.
      { concurrency: 5 },
    )
    const ordinary = new Set(done.filter((d) => !d.c.heldOut).map((d) => d.sent))
    const repeated = done.filter((d) => d.c.heldOut && ordinary.has(d.sent)).map((d) => d.c.name)
    if (say) {
      w.deps.out(
        `${done.filter((d) => d.ok).length} / ${done.length} 道对；发给模型的内容一共 ${new Set(done.map((d) => d.sent)).size} 种`,
      )
      // Said and not refused: three of `layout`'s held-out cases are so, and their replacements are not written yet.
      if (repeated.length > 0) w.deps.out(`留到最后的题，发给模型的内容和平时题一样：${repeated.join('、')}`)
    }
    return done.every((d) => d.ok)
  })
}

/** One saved run of a case. A string is why the whole run stops here. */
function measure(w: World, c: AnyCase, n: number, run: string, inner: Model, model: string, o: Budget) {
  return Effect.gen(function* () {
    const dir = join(o.local, c.name, String(n))
    let got: Attempt | null = null
    let timeouts = 0
    let saved = 0
    for (let tries = 1; tries <= 2; tries++) {
      got = yield* attempt(
        w,
        c,
        (calls, abort) => recorded(inner, { model, ledger: o.ledger, aside: o.aside, calls, abort }),
        `evals-${w.entry.name}-${run}-${c.name.replaceAll('/', '-')}-${n}${tries === 1 ? '' : '-again'}`,
      )
      for (const call of got.calls) {
        saved += 1
        yield* o.keep(join(dir, `call-${saved}.json`), recordOf(call))
      }
      if (w.deps.signal.aborted) return '按了 Ctrl+C'
      if (o.ledger.halt !== null) return o.ledger.halt
      const first = got.calls[0]
      const failed = first === undefined ? null : serviceFailed(first.answer)
      if (failed === null) break
      if (failed === 'timeout') timeouts += 1
      // Twice too slow is no answer, as it is in production; any other second failure is not the model's.
      if (tries === 2 && timeouts < 2) return `模型服务出错，重来一次还是出错：${first!.answer.failure}`
    }
    const { calls, graded } = got!
    if (graded instanceof Fault) return graded.message
    const costs = calls.map((k) => k.answer.costUsd)
    const one: CaseRun = {
      output: calls[0]?.answer.answer ?? null,
      secondCall: graded.last === null ? null : { recovered: right(graded.last) },
      items: graded.first,
      right: right(graded.first),
      costUsd: costs.some((k) => k === null) ? null : (costs as number[]).reduce((a, b) => a + b, 0),
      seconds: calls.reduce((a, k) => a + k.ms, 0) / 1000,
    }
    yield* o.keep(join(dir, 'grade.json'), one)
    return { one, promptHash: sha(calls[0]!.prompt) }
  })
}

interface Budget {
  ledger: ReturnType<typeof newLedger>
  aside: number
  local: string
  keep: (path: string, value: unknown) => Effect.Effect<void>
}

/** The advice of a full run: code's where it has decided, and the agent's reason or opinion. */
/** What is kept of a call, on this machine only. */
const recordOf = (c: Call) => ({ ...c.answer, seconds: c.ms / 1000, prompt: c.prompt })

function advise(
  w: World,
  d: Decision,
  now: RunResult,
  was: RunResult | null,
  earlier: readonly RunResult[],
  budget: Budget,
) {
  return Effect.gen(function* () {
    type Advice = NonNullable<RunResult['advice']>
    if (d.recommend === 'unknown') {
      return { reason: `${d.why}。`, recommend: 'unknown', model: null, costUsd: null } satisfies Advice
    }
    const itemName = (id: string) => w.grader.items[id]?.short ?? id
    const ask = summaryAsk(d, factsOf(now, was, d, earlier, itemName))
    const inner = yield* w.deps.makeModel('summary').pipe(Effect.mapError((e) => new Error(e.message)))
    const { ledger } = budget
    const { signal } = w.deps
    const calls: Call[] = []
    const model = recorded(inner, { model: SUMMARY_MODEL, ledger, aside: 0, calls, abort: () => undefined })
    const cost = () =>
      calls.some((c) => c.answer.costUsd === null) ? null : calls.reduce((a, c) => a + c.answer.costUsd!, 0)
    for (let tries = 1; tries <= 2; tries++) {
      const got = yield* model.ask({
        ...ask,
        model: SUMMARY_MODEL,
        signal,
        callId: `evals-${now.eval}-${now.run}-summary-${tries}`,
        misfit: 'end',
      })
      const call = calls.at(-1)
      if (call !== undefined) yield* budget.keep(join(budget.local, `summary-${tries}.json`), recordOf(call))
      const read = got.failure === null ? readSummary(d, got.answer) : null
      if (read !== null) return { ...read, model: SUMMARY_MODEL, costUsd: cost() } satisfies Advice
    }
    return {
      reason: `${d.why}。写总结的 agent 两次都没答成，要自己看下面的结果。`,
      recommend: d.recommend ?? 'unknown',
      model: SUMMARY_MODEL,
      costUsd: cost(),
    } satisfies Advice
  })
}

const sameVersion = (a: RunResult, b: RunResult) =>
  a.run !== b.run && a.prompt.hash === b.prompt.hash && a.model === b.model

/** A paid run: measure, compare, advise where it is a full one, and save. */
function paidRun(w: World, cases: readonly AnyCase[], p: Parsed, s: Store) {
  return Effect.gen(function* () {
    const { deps, entry, grader } = w
    const full = p.mode === 'full'
    const started = deps.now()
    const run = runIdOf(started)
    const live = yield* s.readLive
    const commit = yield* deps.git(['rev-parse', '--short=9', 'HEAD'])
    const dirty = (yield* uncommitted(deps.git)).length > 0
    if ((yield* s.any(run)) !== null) return yield* Effect.fail(new Error(`${run} 已经有了，过一分钟再考`))
    const local = join(s.local, run)
    yield* mkdirNew(local)
    const inner = yield* deps.makeModel('exam').pipe(Effect.mapError((e) => new Error(e.message)))
    const model = p.model ?? entry.runtime.model
    const lost: string[] = []
    const budget: Budget = {
      ledger: newLedger(),
      aside: full ? SUMMARY_USD : 0,
      local,
      // The record of a call is not worth stopping a run that has been paid for; the result itself holds the answers.
      keep: (path, value) =>
        write(path, `${JSON.stringify(value, null, 2)}\n`).pipe(
          Effect.catch((e) => Effect.sync(() => void lost.push(e.message))),
        ),
    }
    let finished = 0
    let stopped = false
    const ends = yield* Effect.forEach(
      cases,
      (c) =>
        Effect.gen(function* () {
          const runs: CaseRun[] = []
          const rights = () => runs.map((r) => r.right)
          const notRun = (why: string) => ({ name: c.name, heldOut: c.heldOut, why })
          let promptHash = ''
          const wanted = () =>
            needsConfirming(rights().slice(0, RULES.runsPerCase))
              ? RULES.runsPerCase + RULES.confirmRuns
              : RULES.runsPerCase
          while (runs.length < wanted()) {
            if (stopped) return { notRun: notRun('别的题断了，没有考完') }
            const got = yield* measure(w, c, runs.length + 1, run, inner, model, budget)
            if (typeof got === 'string') {
              if (stopped) continue
              stopped = true
              deps.out(`断了 ${c.name}：${got}`)
              return { cause: notRun(got) }
            }
            runs.push(got.one)
            if (promptHash === '') promptHash = got.promptHash
          }
          const ok = caseRight(rights())
          finished += 1
          const marks = rights().map((r) => (r ? '✓' : '✗'))
          deps.out(
            `${finished}/${cases.length} ${ok ? '对' : '错'} ${c.heldOut ? '（留到最后的题）' : c.name} ${marks.join('')}`,
          )
          const { name, heldOut, hash, input, expected } = c
          return { done: { name, heldOut, hash, promptHash, input, expected, runs, right: ok } satisfies CaseResult }
        }),
      { concurrency: CASES_AT_ONCE },
    )
    const done = ends.flatMap((e) => ('done' in e && e.done !== undefined ? [e.done] : []))
    // What broke comes first: it is what a person has to see to.
    const notRun = [
      ...ends.flatMap((e) => ('cause' in e && e.cause !== undefined ? [e.cause] : [])),
      ...ends.flatMap((e) => ('notRun' in e && e.notRun !== undefined ? [e.notRun] : [])),
    ]
    const base: RunResult = {
      format: 1,
      run,
      eval: entry.name,
      kind: full ? 'full' : 'part',
      prompt: {
        file: entry.prompt.file,
        function: entry.prompt.function,
        hash: promptHashOf(entry),
        recipeHash: null,
        texts: entry.prompt.samples.map((x) => x.text),
        answerForm: entry.prompt.answerForm,
      },
      agent: entry.runtime.agent,
      model,
      cases: done,
      notRun,
      ended: notRun.length === 0 ? 'finished' : 'interrupted',
      live,
      against: null,
      rules: RULES,
      advice: null,
      grader: { kind: grader.kind, version: grader.version },
      commit,
      uncommittedChanges: dirty,
      startedAt: started.toISOString(),
      seconds: 0,
      cost: { pricedUsd: 0, unpricedCalls: 0 },
    }
    const was = live === null ? null : yield* s.inRepository(live.run)
    const earlier = (yield* s.full).filter((r) => sameVersion(r, base))
    const advice = full ? yield* advise(w, decide(base, was, entry.runtime.model), base, was, earlier, budget) : null
    const now: RunResult = {
      ...base,
      against: was !== null && incomparable(base, was) === null ? was.run : null,
      advice,
      seconds: Math.round((deps.now().getTime() - started.getTime()) / 1000),
      cost: { pricedUsd: Number(budget.ledger.priced.toFixed(6)), unpricedCalls: budget.ledger.unpriced },
    }
    const report = reportOf({ now, was, earlier, target: p.target, entry, items: grader.items })
    const save = (json: string, md: string) =>
      write(json, `${JSON.stringify(now, null, 2)}\n`).pipe(Effect.andThen(write(md, report)), Effect.as(md))
    const here = save(join(local, 'result.json'), join(local, 'report.md'))
    const file = yield* full
      ? save(join(s.results, `${run}.json`), join(s.results, `${run}.md`)).pipe(
          Effect.catch((e) => {
            deps.out(`写不进仓库，留在本机：${e.message}`)
            return here
          }),
        )
      : here
    if (lost.length > 0) deps.out(`有 ${lost.length} 份调用记录没有写下来：${lost[0]}`)
    deps.out('')
    deps.out(report.split('\n')[0]!.slice(2))
    deps.out(file)
    return now.ended === 'finished' ? 0 : 1
  })
}

function adopt(p: Parsed, deps: EvalsDeps, entry: AnyEval, s: Store) {
  return Effect.gen(function* () {
    const fail = (why: string) => Effect.fail(new Error(why))
    const run = p.run ?? (yield* s.full).filter((r) => r.ended === 'finished').at(-1)?.run
    if (run === undefined) return yield* fail(`还没有考完的结果；先运行 pnpm evals ${p.name} --full`)
    const r = yield* s.inRepository(run)
    if (r === null) {
      return yield* fail(
        (yield* s.any(run)) === null
          ? `没有 ${run} 这一次`
          : `${run} 的结果不在仓库里，只在本机：只考了一部分，或者当时写不进仓库`,
      )
    }
    const live = yield* s.readLive
    const before = live?.run === run || (yield* everAdopted(deps.git, s.live, run))
    const present = { promptHash: promptHashOf(entry), model: entry.runtime.model }
    const refused = adoptRefusal(r, present, live, before)
    if (refused !== null) return yield* fail(refused)
    deps.out(`${run} 的建议是：${{ adopt: '建议采用', keep: '不建议采用', unknown: '没法判断' }[r.advice!.recommend]}`)
    deps.out(r.advice!.reason)
    yield* write(s.live, `${JSON.stringify({ commit: r.commit, model: r.model, run }, null, 2)}\n`)
    const committed = yield* commitAdoption(deps.git, s, `evals(${p.name}): adopt ${run}`).pipe(
      Effect.mapError((e) => new Error(`live.json 已经写好，但没有提交成功，文件都留着：${e.message}`)),
    )
    deps.out(committed ? `已经记下并提交：${s.live}` : '已经记下过了，没有要提交的')
    return 0
  })
}

function against(p: Parsed, deps: EvalsDeps, entry: AnyEval, grader: AnyGrader, s: Store) {
  return Effect.gen(function* () {
    const was = yield* s.any(p.run!)
    if (was === null) return yield* Effect.fail(new Error(`没有 ${p.run} 这一次`))
    let now: RunResult | null = null
    // Newest first, and past a folder whose run never wrote its result.
    for (const run of (yield* s.runs).filter((r) => r !== p.run).reverse()) {
      now = yield* s.any(run)
      if (now !== null) break
    }
    if (now === null) return yield* Effect.fail(new Error(`除了 ${p.run}，没有别的结果可以比`))
    const r: ReportInput = { now, was, earlier: [], target: p.target, entry, items: grader.items }
    const earlier = (yield* s.full).filter((x) => sameVersion(x, r.now))
    deps.out(comparisonOf({ ...r, was, earlier }))
    return 0
  })
}

/** The exit code: 0 where the command did what it was asked, whatever the advice. */
export function evalsMain(args: readonly string[], deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const p = parseArgs(args)
    if ('refused' in p) {
      deps.out(p.refused)
      return 2
    }
    const { entry, grader } = yield* deps.load(p.name)
    const dir = join(deps.evalsDir, p.name)
    const s = store(dir, join(deps.home, 'evals', p.name))
    if (p.mode === 'adopt') return yield* adopt(p, deps, entry, s)
    if (p.mode === 'against') return yield* against(p, deps, entry, grader, s)
    if (p.model !== null && !p.model.startsWith('claude-')) {
      return yield* Effect.fail(new Error(`${entry.runtime.agent} 不能用 ${p.model}`))
    }
    if (p.mode === 'full') {
      const changed = yield* uncommitted(deps.git)
      if (changed.length > 0) {
        const shown = changed.slice(0, 10).join('\n')
        return yield* Effect.fail(new Error(`有没提交的改动，说不清考的是哪一版；先提交，再考全部：\n${shown}`))
      }
    }
    const casesDir = join(dir, 'cases')
    const { cases: all, refused } = yield* readCases(entry, casesDir)
    if (refused.length > 0) return yield* Effect.fail(new Error(refused.join('\n')))
    const inPart = all.filter((c) => p.part === null || c.name === p.part || c.name.startsWith(`${p.part}/`))
    if (inPart.length === 0) return yield* Effect.fail(new Error(`没有 ${p.target} 这样的题`))
    const cases = p.mode === 'part' ? inPart.filter((c) => !c.heldOut) : inPart
    if (cases.length === 0) return yield* Effect.fail(new Error(`${p.target} 是留到最后的题，只有 --full 才考`))
    if (!(yield* deps.installed())) return yield* Effect.fail(new Error(chromiumRefusal))
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const base = yield* deps.serve(casesDir)
        const browser = yield* deps.launch().pipe(Effect.mapError((e) => new Error(e.message)))
        const w: World = { deps, entry, grader, browser, base }
        const ok = yield* dryPass(w, cases, p.mode === 'dry')
        if (p.mode === 'dry') return ok ? 0 : 1
        if (!ok) return yield* Effect.fail(new Error('标准答案不全对，所以没有问模型'))
        return yield* paidRun(w, cases, p, s)
      }),
    )
  }).pipe(
    Effect.catch((e) =>
      Effect.sync(() => {
        deps.out(e.message)
        return 1
      }),
    ),
  )
}

/** Every folder with an `entry.ts` is an eval: there is no list to add one to. */
export const loadFrom =
  (evalsDir: string): EvalsDeps['load'] =>
  (name) =>
    Effect.gen(function* () {
      const io = <A>(f: () => Promise<A>) =>
        Effect.tryPromise({ try: () => f(), catch: (e) => (e instanceof Error ? e : new Error(String(e))) })
      const folders = (yield* io(() => readdir(evalsDir, { withFileTypes: true }))).filter((e) => e.isDirectory())
      const evals: string[] = []
      for (const { name: f } of folders) {
        if ((yield* io(() => readdir(join(evalsDir, f)))).includes('entry.ts')) evals.push(f)
      }
      if (!evals.includes(name)) {
        return yield* Effect.fail(new Error(`没有 ${name} 这个 eval；有的是：${evals.join('、')}`))
      }
      const open = (file: string) =>
        io(() => import(pathToFileURL(join(evalsDir, name, file)).href) as Promise<{ default: unknown }>)
      return {
        entry: (yield* open('entry.ts')).default as AnyEval,
        grader: (yield* open('grader.ts')).default as AnyGrader,
      }
    })

/**
 * A tool-free run still carries Claude Code's own system prompt, its tools and its list of skills: 14,000 tokens beside
 * the 400 of the first real summary, written to an hour's cache that nothing reads again. This leaves them out. The
 * subscription's login is kept, which `--bare` would not.
 */
export const summaryRuntime = (binary?: string) =>
  createClaudeCodeRuntime({
    ...(binary === undefined ? {} : { binary }),
    permissionMode: 'default',
    extraArgs: [
      '--setting-sources',
      'project,local',
      '--strict-mcp-config',
      '--tools',
      '',
      '--system-prompt',
      'You write a short text from the facts you are given, in the form you are given.',
    ],
  })
/** Writing to the cache costs more than sending, and the one call is never repeated. */
export const SUMMARY_ENV = { DISABLE_PROMPT_CACHING: '1' }

/** The claude-code runtime, tool-free, as a model port. For the exam it is what `verify run` builds (`verify.ts`). */
export const realModel = (use: ModelUse): Effect.Effect<Model, { message: string }, Scope.Scope> =>
  Effect.gen(function* () {
    const fail = (e: unknown) => ({ message: `cannot start the model: ${e instanceof Error ? e.message : String(e)}` })
    const runtime = yield* Effect.try({
      try: () => (use === 'exam' ? createRuntime('claude-code', { tools: 'none' }) : summaryRuntime()),
      catch: fail,
    })
    const chatId = `evals-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const where = yield* prepare(chatId).pipe(Effect.mapError(fail))
    yield* Effect.addFinalizer(() =>
      Effect.tryPromise({ try: () => rm(chatDir(chatId), { recursive: true, force: true }), catch: (e) => e }).pipe(
        Effect.ignore,
      ),
    )
    return runtimeModel(runtime, where, runnableEnv(use === 'exam' ? {} : SUMMARY_ENV))
  })

/**
 * Whether Chromium is installed, asked after Playwright is loaded: loading sets `PLAYWRIGHT_BROWSERS_PATH` (Lingtai's
 * own browser directory unless a person exported one), and Playwright fixes its registry on first load, so a check
 * made before it would read and freeze the default cache. A tree without Playwright goes on to `launchBrowser`,
 * which says so in its own words.
 */
export const chromiumReady = (): Effect.Effect<boolean> =>
  loadPlaywright.pipe(
    Effect.flatMap(() => chromiumInstalled()),
    Effect.orElseSucceed(() => true),
  )

/** `127.0.0.1:0`, serving the files under `dir` and nothing that leaves it. */
export const serveDir = (dir: string): Effect.Effect<string, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<ReturnType<typeof createServer>>((done) => {
          const root = resolve(dir)
          const server = createServer((req, res) => {
            const path = resolve(join(root, normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!))))
            if (path !== root && !path.startsWith(root + sep)) {
              res.writeHead(404).end()
              return
            }
            readFile(path)
              .then((body) => res.writeHead(200, { 'content-type': 'text/html' }).end(body))
              .catch(() => res.writeHead(404).end())
          })
          server.listen(0, '127.0.0.1', () => done(server))
        }),
    ),
    (server) => Effect.promise(() => new Promise<void>((done) => server.close(() => done()))),
  ).pipe(Effect.map((server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`))

/** What the command runs with. `signal` is Ctrl+C's. */
export function realDeps(signal: AbortSignal): EvalsDeps {
  const evalsDir = fileURLToPath(new URL('../../../../evals', import.meta.url))
  return {
    evalsDir,
    home: stateDir(),
    load: loadFrom(evalsDir),
    launch: () => launchBrowser(),
    serve: serveDir,
    installed: chromiumReady,
    makeModel: realModel,
    git: gitIn(dirname(evalsDir)),
    now: () => new Date(),
    out: (l) => console.log(l),
    signal,
  }
}

if (import.meta.main) {
  const controller = new AbortController()
  // The first Ctrl+C ends the run and saves what was paid for; a second one kills the process.
  process.once('SIGINT', () => controller.abort())
  process.exitCode = await Effect.runPromise(evalsMain(process.argv.slice(2), realDeps(controller.signal)))
}
