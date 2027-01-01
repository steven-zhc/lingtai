import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
/**
 * `pnpm evals [<eval>[/<scenario>[/<case>]]] [--dry] [--held-out] [--model <name>]` (#1995, #2011, ADR 0133): a
 * developer's entry, never a `lingtai` command and never reached from `entry.ts`. An eval is any `evals/<name>/` that
 * has an `entry.ts`. `--dry` opens each case's page in a real browser and runs its step through the production runner
 * with a model that answers as the case's expected result says, so every case must grade right.
 *
 * Nothing is written by `--dry`: the command prints and sets the exit code. It starts only under `import.meta.main`, so
 * a test can import `evalsMain` and run it with a fake browser and a fake server.
 */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { stateDir } from '@lingtai/env'
import { type Call, type Eval, Fault, type Grader, type Item } from '@lingtai/evals/define'
import {
  ABILITIES,
  type Browser,
  type Model,
  type ModelAnswer,
  STEP_MODEL,
  measured,
  promptIdOf,
} from '@lingtai/verify'
import { chromiumInstalled, chromiumRefusal, launchBrowser, loadPlaywright } from '@lingtai/verify/playwright'
import { Effect, type Scope } from 'effect'

import { chatDir, prepare } from '../discuss.ts'
import { runtimeModel } from '../verify.ts'
import { type Case, type Read, readCases } from './cases.ts'
import { type Graded, RUNS, type Scored, budgeted, newLedger, runIdOf, summaryOf, withModel } from './score.ts'

/** An eval as the runner holds it: what it reads and gives is its own, so the runner sees `unknown`. */
export type AnyEval = Eval<unknown, unknown, unknown>
export type AnyGrader = Grader<unknown, unknown, unknown>
export interface Loaded {
  name: string
  ev: AnyEval
  grader: AnyGrader
}

/** Whether `<dir>/<name>/entry.ts` is there: only a file that is not there is absent; a read that fails is an error. */
const hasEntry = (dir: string, name: string): Effect.Effect<boolean, Error> =>
  Effect.tryPromise({
    try: () => stat(join(dir, name, 'entry.ts')),
    catch: (e) => e as NodeJS.ErrnoException,
  }).pipe(
    Effect.as(true),
    Effect.catch((e) =>
      e.code === 'ENOENT' || e.code === 'ENOTDIR'
        ? Effect.succeed(false)
        : Effect.fail(new Error(`读不到 ${join(dir, name, 'entry.ts')}：${e.message}`)),
    ),
  )

/** The evals there are: each folder of `evalsDir` that has an `entry.ts`, by name. */
export const listEvals = (evalsDir: string): Effect.Effect<string[], Error> =>
  Effect.tryPromise({
    try: () => readdir(evalsDir, { withFileTypes: true }),
    catch: (e) => new Error(`读不到 ${evalsDir}：${e instanceof Error ? e.message : String(e)}`),
  }).pipe(
    Effect.flatMap((all) =>
      Effect.forEach(
        all.filter((e) => e.isDirectory()).map((e) => e.name),
        (name) => hasEntry(evalsDir, name).pipe(Effect.map((has) => (has ? [name] : []))),
      ),
    ),
    Effect.map((found) => found.flat().sort()),
  )

/** One eval's `entry.ts` and `grader.ts`, each by its default export. */
export const loadEval = (evalsDir: string, name: string): Effect.Effect<Loaded, Error> => {
  const open = (file: string) =>
    Effect.tryPromise({
      try: () => import(pathToFileURL(join(evalsDir, name, file)).href) as Promise<{ default?: unknown }>,
      catch: (e) => new Error(`读不了 ${name}/${file}：${e instanceof Error ? e.message : String(e)}`),
    }).pipe(
      Effect.flatMap((m) =>
        m.default === undefined ? Effect.fail(new Error(`${name}/${file} 没有 default`)) : Effect.succeed(m.default),
      ),
    )
  return Effect.all([open('entry.ts'), open('grader.ts')]).pipe(
    Effect.map(([ev, grader]) => ({ name, ev: ev as AnyEval, grader: grader as AnyGrader })),
  )
}

export interface EvalsDeps {
  /** The repository's `evals/` directory: each eval's `cases/` is served from it. */
  evalsDir: string
  /** The evals there are; absent, the folders of `evalsDir` that have an `entry.ts`. */
  list?: () => Effect.Effect<string[], Error>
  /** One eval; absent, its `entry.ts` and `grader.ts` imported from `evalsDir`. */
  load?: (name: string) => Effect.Effect<Loaded, Error>
  /** One eval's cases; absent, read from `<evalsDir>/<name>/cases`. */
  read?: (loaded: Loaded) => Effect.Effect<Read<unknown, unknown>, Error>
  launch: () => Effect.Effect<Browser, { message: string }, Scope.Scope>
  /** Serves a directory and answers the origin. */
  serve: (dir: string) => Effect.Effect<string, never, Scope.Scope>
  out: (line: string) => void
  /** Ctrl+C. A fault stops its own case through a signal of the case's own, never through this one. */
  signal: AbortSignal
  /** Whether Chromium is installed. Without it the command refuses: it never downloads one. */
  installed: () => Effect.Effect<boolean>
  /** What a real run needs; absent, only `--dry` runs. */
  real?: RealDeps
}

/** What the real run needs beyond the dry one; all of it is handed in, so a test points it at fakes. */
export interface RealDeps {
  now: () => Date
  commit: () => Effect.Effect<string>
  /** The repository's `evals/` directory: `<eval>/results/` and `<eval>/prompt.snapshot.md` go under it. */
  evalsDir: string
  /** `LINGTAI_HOME`: each answer goes to `<home>/evals/<eval>/<run>/<scenario>/<case>/<n>/`. */
  home: string
  fs: {
    /** `mkdir -p`. */
    mkdirp: (path: string) => Effect.Effect<void, Error>
    /** A `mkdir` that fails where the folder exists. */
    mkdirNew: (path: string) => Effect.Effect<void, Error>
    write: (path: string, text: string) => Effect.Effect<void, Error>
  }
  /** The production model port; built once per command. */
  makeModel: () => Effect.Effect<Model, { message: string }, Scope.Scope>
}

/** One flag of the command: the usage text and the check of the arguments are both made from these rows. */
interface FlagRow {
  flag: string
  /** What the flag takes after it, or null where it takes nothing. */
  takes: string | null
  /** The flags that cannot be given with this one. */
  excludes: readonly string[]
  /** Its line in the usage text. */
  usage: string
}

export const FLAGS: readonly FlagRow[] = [
  {
    flag: '--dry',
    takes: null,
    excludes: ['--model'],
    usage: '不调用模型，按标准答案答，检查题目本身；不写名字就检查所有的 eval',
  },
  { flag: '--held-out', takes: null, excludes: [], usage: '只跑 heldOut 的题' },
  { flag: '--model', takes: '<name>', excludes: ['--dry'], usage: '付费跑时换一个模型（结果不算生产模型的）' },
]

export const USAGE = [
  '用法：pnpm evals [<eval>[/<场景>[/<题>]]] [flags]',
  '  pnpm evals --dry                 检查所有的 eval',
  '  pnpm evals --dry layout/align    检查 layout 的 align 场景',
  '  pnpm evals layout                付费跑 layout（不加 --dry 只认 layout 这一个名字）',
  'flags:',
  ...FLAGS.map((f) => `  ${(f.takes === null ? f.flag : `${f.flag} ${f.takes}`).padEnd(18)} ${f.usage}`),
].join('\n')

interface Parsed {
  names: string[]
  dry: boolean
  heldOut: boolean
  model: string | undefined
  refused: string | null
}

function parseArgs(args: readonly string[]): Parsed {
  const names: string[] = []
  const given = new Map<string, string | true>()
  let refused: string | null = null
  for (let i = 0; i < args.length && refused === null; i++) {
    const a = args[i]!
    if (!a.startsWith('--')) {
      names.push(a)
      continue
    }
    const row = FLAGS.find((f) => f.flag === a)
    if (row === undefined) refused = `没有 ${a} 这个 flag`
    else if (row.takes === null) given.set(a, true)
    else {
      const v = args[++i]
      if (v === undefined || v.startsWith('--')) refused = `${a} 后面要写 ${row.takes}`
      else given.set(a, v)
    }
  }
  for (const row of FLAGS) {
    const clash = row.excludes.find((x) => given.has(row.flag) && given.has(x))
    if (refused === null && clash !== undefined) refused = `${row.flag} 和 ${clash} 不能一起用`
  }
  if (refused === null && names.length > 1) refused = `只能写一个名字，收到了 ${names.length} 个：${names.join(' ')}`
  const model = given.get('--model')
  return {
    names,
    dry: given.has('--dry'),
    heldOut: given.has('--held-out'),
    model: typeof model === 'string' ? model : undefined,
    refused,
  }
}

/** What a run of one case came to: its grade, or the fault that stops the run. */
export type CaseResult =
  | {
      case: Case<unknown, unknown>
      items: readonly Item[]
      right: boolean
      recovered: boolean | null
      secondFault: string | null
    }
  | { case: Case<unknown, unknown>; fault: Fault }

/** A Fault is told by its tag, so that one made by another copy of `define.ts` is still one. */
const isFault = (x: unknown): x is Fault =>
  typeof x === 'object' && x !== null && (x as { _tag?: unknown })._tag === 'Fault'

/**
 * The grader's answer, held to its form (ADR 0133 §6): every item once, in `items`' order, each with a reason. The
 * one place that calls `grade`, so that a grader written later gets the check without writing it.
 */
function graded(grader: AnyGrader, q: Parameters<AnyGrader['grade']>[0]): Effect.Effect<readonly Item[], Fault> {
  const broken = (why: string) =>
    Effect.fail(new Fault({ kind: 'case', message: `${grader.kind} 评分器的结果不合格式：${why}` }))
  return grader.grade(q).pipe(
    Effect.flatMap((items) => {
      const names = Object.keys(grader.items)
      const seen = items.map((i) => i.item)
      const missing = names.filter((n) => !seen.includes(n))
      if (missing.length > 0) return broken(`少了 ${missing.join('、')}`)
      const twice = seen.find((n, k) => seen.indexOf(n) !== k)
      if (twice !== undefined) return broken(`${twice} 写了两次`)
      if (seen.length !== names.length || seen.some((n, k) => n !== names[k])) {
        return broken(`要按 ${names.join('、')} 的顺序，每项一次`)
      }
      const empty = items.find((i) => i.reason.trim() === '')
      if (empty !== undefined) return broken(`${empty.item} 没有理由`)
      return Effect.succeed(items)
    }),
  )
}

/** What answers a question: the production port, or the eval's own right answer. A Fault there stops the case. */
type Asker = (q: Parameters<Model['ask']>[0]) => Effect.Effect<ModelAnswer | Fault>

interface RunOne {
  browser: Browser
  base: string
  signal: AbortSignal
  abort: () => void
  ask: Asker
  /** Names the run's calls and its Claude sessions; two runs of one case must not share one. */
  stamp: string
}

/**
 * Runs one case through the eval and grades it. The model port is wrapped so that each call is recorded. A fault in
 * the answering aborts the case through its own controller (Ctrl+C's would interrupt the host before it printed) and is
 * surfaced here, once the eval's run has returned.
 */
function runCase(loaded: Loaded, c: Case<unknown, unknown>, o: RunOne): Effect.Effect<CaseResult> {
  return Effect.gen(function* () {
    const calls: Call[] = []
    const box: { fault: Fault | null } = { fault: null }
    const model: Model = {
      ask: (q) =>
        Effect.gen(function* () {
          const began = Date.now()
          const got = yield* o.ask(q)
          if (isFault(got)) {
            box.fault ??= got
            o.abort()
            return { answer: null, costUsd: 0, failure: 'stopped' }
          }
          calls.push({ prompt: q.prompt, answer: got, ms: Date.now() - began })
          return got
        }),
    }
    const ran = yield* loaded.ev
      .run(c.input, {
        model,
        calls,
        browser: o.browser,
        base: o.base,
        page: `/${c.scenario}/${c.case}/page.html`,
        signal: o.signal,
        stamp: o.stamp,
      })
      .pipe(Effect.result)
    if (box.fault !== null) return { case: c, fault: box.fault }
    if (ran._tag === 'Failure') return { case: c, fault: ran.failure }
    const [first, second] = ran.success
    if (first === undefined) {
      return { case: c, fault: new Fault({ kind: 'case', message: `${loaded.name} 的 run 一个结果也没给` }) }
    }
    const one = yield* graded(loaded.grader, { input: c.input, expected: c.expected, actual: first }).pipe(
      Effect.result,
    )
    if (one._tag === 'Failure') return { case: c, fault: one.failure }
    // Only the first answer decides the case (ADR 0133 §4). A second one is graded to say whether it recovered, and a
    // fault there is said on the case's line: it is not the case's own, and would turn a wrong second answer after a
    // right null into a stop.
    const again =
      second === undefined
        ? null
        : yield* graded(loaded.grader, { input: c.input, expected: c.expected, actual: second }).pipe(Effect.result)
    return {
      case: c,
      items: one.success,
      right: one.success.every((i) => i.result === 'pass'),
      recovered: again === null ? null : again._tag === 'Success' && again.success.every((i) => i.result === 'pass'),
      secondFault: again?._tag === 'Failure' ? again.failure.message : null,
    }
  })
}

/** What a case's line says: the outcome, the case, and each failed item with its reason. */
function lineOf(loaded: Loaded, r: CaseResult): string {
  if ('fault' in r) return `故障（${r.fault.kind}）${r.case.name}：${r.fault.message}`
  const failed = r.items
    .filter((i) => i.result === 'fail')
    .map((i) => `${loaded.grader.items[i.item]?.short ?? i.item}：${i.reason}`)
  const second =
    r.secondFault !== null
      ? ` 第二次：${r.secondFault}`
      : r.recovered === null
        ? ''
        : r.recovered
          ? ' （第二次答对了）'
          : ' （第二次没答对）'
  return `${r.right ? '对' : '错'}  ${r.case.name}${failed.length === 0 ? '' : `  ${failed.join('；')}`}${second}`
}

const refuse = (deps: EvalsDeps, why: string): number => {
  deps.out(why)
  deps.out(USAGE)
  return 2
}

/** One eval, read, and the cases of it that were asked for. */
interface Job {
  loaded: Loaded
  base: string
  cases: readonly Case<unknown, unknown>[]
  leftOut: number
}

/** The exit code: 0 only where every case is right (`--dry`) or the set passes (the real run). */
export function evalsMain(args: readonly string[], deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const parsed = parseArgs(args)
    if (parsed.refused !== null) return refuse(deps, parsed.refused)
    if (parsed.names.length === 0 && !parsed.dry) return refuse(deps, '没有写名字')
    const [evalName, scenario, caseName, ...rest] = parsed.names.length === 0 ? [] : parsed.names[0]!.split('/')
    const parts = [evalName, scenario, caseName]
    if (parsed.names.length > 0 && (rest.length > 0 || parts.some((p) => p === ''))) {
      return refuse(deps, `名字要写成 <eval>[/<场景>[/<题>]]，收到了 ${parsed.names[0]}`)
    }
    const listed = yield* (deps.list ?? (() => listEvals(deps.evalsDir)))().pipe(Effect.result)
    if (listed._tag === 'Failure') {
      deps.out(listed.failure.message)
      return 1
    }
    const there = listed.success
    if (evalName !== undefined && !there.includes(evalName)) {
      deps.out(`没有 eval "${evalName}"；有的是：${there.join('、')}`)
      return 2
    }
    if (!parsed.dry && parsed.names[0] !== 'layout') {
      return refuse(deps, '不加 --dry 的付费跑只能是 layout（不分场景，也不分题）')
    }
    const real = deps.real
    if (!parsed.dry && real === undefined) {
      deps.out('付费跑要有它的依赖；加 --dry 只检查题目')
      return 1
    }
    const picked = evalName === undefined ? there : [evalName]
    if (picked.length === 0) {
      deps.out(`${deps.evalsDir} 里没有 eval（要有 <eval>/entry.ts）`)
      return 1
    }

    // Everything is read before anything is filtered: a bad case elsewhere in the same eval is still refused.
    const loads: { loaded: Loaded; read: Read<unknown, unknown> }[] = []
    for (const name of picked) {
      const loaded = yield* (deps.load ?? ((n: string) => loadEval(deps.evalsDir, n)))(name).pipe(Effect.result)
      if (loaded._tag === 'Failure') {
        deps.out(loaded.failure.message)
        return 1
      }
      const read = yield* (deps.read ?? ((l: Loaded) => readCases(l.ev, join(deps.evalsDir, l.name, 'cases'))))(
        loaded.success,
      ).pipe(Effect.result)
      if (read._tag === 'Failure') {
        deps.out(read.failure.message)
        return 1
      }
      loads.push({ loaded: loaded.success, read: read.success })
    }
    if (evalName !== undefined && scenario !== undefined) {
      const { found } = loads[0]!.read
      const scenarios = [...new Set(found.map((f) => f.split('/')[0]!))]
      if (!scenarios.includes(scenario)) {
        deps.out(`${evalName} 没有场景 "${scenario}"；有的是：${scenarios.join('、')}`)
        return 2
      }
      if (caseName !== undefined && !found.includes(`${scenario}/${caseName}`)) {
        const inIt = found.filter((f) => f.startsWith(`${scenario}/`)).map((f) => f.slice(scenario.length + 1))
        deps.out(`${evalName}/${scenario} 没有题 "${caseName}"；有的是：${inIt.join('、')}`)
        return 2
      }
    }
    const refused = loads.flatMap((l) => l.read.refused)
    if (refused.length > 0) {
      for (const r of refused) deps.out(r)
      return 1
    }
    // `--dry` without `--held-out` proves every case, as it always did; a real run leaves the held-out ones out.
    const jobs: Omit<Job, 'base'>[] = loads.map(({ loaded, read }) => {
      const asked = read.cases.filter(
        (c) => (scenario === undefined || c.scenario === scenario) && (caseName === undefined || c.case === caseName),
      )
      const cases = parsed.heldOut
        ? asked.filter((c) => c.heldOut)
        : parsed.dry
          ? asked
          : asked.filter((c) => !c.heldOut)
      return { loaded, cases, leftOut: asked.length - cases.length }
    })
    const empty = jobs.find((j) => j.cases.length === 0)
    if (empty !== undefined) {
      deps.out(`${empty.loaded.name} 没有${parsed.heldOut ? ' heldOut 的' : ''}题可跑`)
      return 1
    }
    if (!(yield* deps.installed())) {
      deps.out(chromiumRefusal)
      return 1
    }
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const browser = yield* deps.launch().pipe(Effect.result)
        if (browser._tag === 'Failure') {
          deps.out(browser.failure.message)
          return 1
        }
        const served: Job[] = []
        for (const j of jobs) {
          served.push({ ...j, base: yield* deps.serve(join(deps.evalsDir, j.loaded.name, 'cases')) })
        }
        // A fault aborts a controller of the run's own and no other: the host fiber stays alive to print it,
        // however slowly the browser's own cleanup runs. Ctrl+C reaches it through `deps.signal`.
        const one = (job: Job, c: Case<unknown, unknown>, ask: (abort: () => void) => Asker, stamp: string) =>
          Effect.gen(function* () {
            const own = new AbortController()
            const follow = () => own.abort()
            if (deps.signal.aborted) own.abort()
            deps.signal.addEventListener('abort', follow, { once: true })
            return yield* runCase(job.loaded, c, {
              browser: browser.success,
              base: job.base,
              signal: own.signal,
              abort: () => own.abort(),
              ask: ask(() => own.abort()),
              stamp,
            }).pipe(Effect.ensuring(Effect.sync(() => deps.signal.removeEventListener('abort', follow))))
          })

        let total = 0
        let right = 0
        // Under `--dry`, each case's question: the text of the first prompt it sent (0133 §4 grades the first answer).
        const questions: { ev: string; c: Case<unknown, unknown>; text: string }[] = []
        for (const job of served) {
          for (const c of job.cases) {
            let first: string | undefined
            const r = yield* one(
              job,
              c,
              () => (q) =>
                Effect.sync(() => {
                  first ??= q.prompt
                  return dryAnswer(job.loaded, c, q.prompt)
                }),
              `evals-${job.loaded.name}-${c.scenario}-${c.case}`,
            )
            deps.out(lineOf(job.loaded, r))
            total += 1
            // A fault names its case and ends the run: nothing after it is worth the time.
            if ('fault' in r) return 1
            if (r.right) right += 1
            if (first !== undefined) questions.push({ ev: job.loaded.name, c, text: first })
          }
        }
        if (parsed.dry) {
          const distinct = new Set(questions.map((q) => `${q.ev}\0${q.text}`)).size
          deps.out(`对 ${right} / 共 ${total} · ${distinct} 个不同的问题`)
          // A held-out case that asks what an ordinary case asks keeps nothing back (0133 §5).
          let repeats = 0
          for (const h of questions.filter((q) => q.c.heldOut)) {
            const same = questions.filter((q) => q.ev === h.ev && q.text === h.text && !q.c.heldOut)
            if (same.length === 0) continue
            repeats += 1
            deps.out(`heldOut 的 ${h.c.name} 问的和 ${same.map((q) => q.c.name).join('、')} 一样`)
          }
          return right === total && repeats === 0 ? 0 : 1
        }
        deps.out(`对 ${right} / 共 ${total}`)
        if (right < total) {
          deps.out('题目的标准答案不全对：没有调用模型')
          return 1
        }
        return yield* realRun(served[0]!, parsed, real!, deps, one)
      }),
    )
  })
}

/** The model of `--dry`: the eval's own right answer to the prompt that was sent. */
const dryAnswer = (loaded: Loaded, c: Case<unknown, unknown>, prompt: string): ModelAnswer | Fault => {
  const answer = loaded.ev.dryAnswer(c.expected, { input: c.input, prompt })
  return isFault(answer) ? answer : { answer, costUsd: 0, failure: null }
}

type RunOneFn = (
  job: Job,
  c: Case<unknown, unknown>,
  ask: (abort: () => void) => Asker,
  stamp: string,
) => Effect.Effect<CaseResult>

/** The real run: each case's step three times on the model, under the caps, and the summary. */
function realRun(
  job: Job,
  parsed: Parsed,
  real: RealDeps,
  deps: EvalsDeps,
  one: RunOneFn,
): Effect.Effect<number, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { loaded, cases } = job
    const run = runIdOf(real.now())
    const runDir = join(real.home, 'evals', loaded.name, run)
    // The folder is made before the first call, with a `mkdir` that fails where it exists: a second run in the
    // same minute is refused by name here and never spends.
    const made = yield* real.fs.mkdirp(dirname(runDir)).pipe(Effect.andThen(real.fs.mkdirNew(runDir)), Effect.result)
    if (made._tag === 'Failure') {
      deps.out(`cannot make ${runDir}, so this run is refused: ${made.failure.message}`)
      return 1
    }
    const inner = yield* real.makeModel().pipe(Effect.result)
    if (inner._tag === 'Failure') {
      deps.out(inner.failure.message)
      return 1
    }
    const model = parsed.model ?? STEP_MODEL
    const place = parsed.model === undefined ? inner.success : withModel(inner.success, parsed.model)
    // A write that fails is said and kept for the summary, and never stops a run that has already spent money:
    // a run with a missing answer, grade or snapshot is not one that passes.
    const writeFailures: string[] = []
    const write = (path: string, text: string): Effect.Effect<void> =>
      real.fs.write(path, text).pipe(
        Effect.catch((e) =>
          Effect.sync(() => {
            writeFailures.push(`${path}: ${e.message}`)
            deps.out(`could not write ${path}: ${e.message}`)
          }),
        ),
      )
    const ledger = newLedger()
    const scored: Scored[] = []
    for (const c of cases) {
      const runs: Graded[] = []
      for (let n = 1; n <= RUNS; n++) {
        const dir = join(runDir, c.scenario, c.case, String(n))
        const r = yield* one(
          job,
          c,
          (abort) => {
            const port = budgeted(place, {
              ledger,
              abort,
              caseName: c.name,
              dir,
              write,
              onFirstPrompt: (prompt) => write(join(real.evalsDir, loaded.name, 'prompt.snapshot.md'), prompt),
            })
            return (q) => port.ask(q)
          },
          `evals-${loaded.name}-${run}-${c.scenario}-${c.case}-${n}`,
        )
        // A halt first: its run comes back `interrupted`, which the eval would call a fault of the page.
        if (ledger.halt !== null) break
        deps.out(lineOf(loaded, r))
        if ('fault' in r) return 1
        yield* write(join(dir, 'grade.json'), `${JSON.stringify(r.items, null, 2)}\n`)
        runs.push({ items: r.items, recovered: r.recovered })
      }
      if (ledger.halt !== null) break
      scored.push({ name: c.name, runs })
    }
    const ability = ABILITIES.find((a) => a.id === loaded.name)!
    const { text, verdict } = summaryOf({
      eval: loaded.name,
      items: Object.fromEntries(Object.entries(loaded.grader.items).map(([k, v]) => [k, v.short])),
      run,
      commit: yield* real.commit(),
      model,
      overridden: parsed.model !== undefined,
      promptId: promptIdOf(ability),
      measured: measured(ability, [model]),
      scored,
      unfinished: cases.filter((c) => !scored.some((s) => s.name === c.name)).map((c) => c.name),
      heldOutRun: parsed.heldOut,
      leftOut: job.leftOut,
      priced: ledger.priced,
      unpriced: ledger.unpriced,
      halt: ledger.halt,
      writeFailures,
    })
    const file = join(real.evalsDir, loaded.name, 'results', `${run}.md`)
    const saved = yield* real.fs.mkdirp(dirname(file)).pipe(Effect.andThen(real.fs.write(file, text)), Effect.result)
    if (saved._tag === 'Failure') {
      deps.out(text)
      deps.out(`could not write ${file}: ${saved.failure.message}`)
      return 1
    }
    deps.out(`${file}: ${verdict}`)
    return verdict === 'passes' ? 0 : 1
  })
}

/** The claude-code runtime, tool-free, as the eval's model port: what `verify run` builds (`verify.ts`). */
export const realModel = (): Effect.Effect<Model, { message: string }, Scope.Scope> =>
  Effect.gen(function* () {
    const fail = (e: unknown) => ({ message: `cannot start the model: ${e instanceof Error ? e.message : String(e)}` })
    const runtime = yield* Effect.try({ try: () => createRuntime('claude-code', { tools: 'none' }), catch: fail })
    const chatId = `evals-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const where = yield* prepare(chatId).pipe(Effect.mapError(fail))
    yield* Effect.addFinalizer(() =>
      Effect.tryPromise({ try: () => rm(chatDir(chatId), { recursive: true, force: true }), catch: (e) => e }).pipe(
        Effect.ignore,
      ),
    )
    return runtimeModel(runtime, where, runnableEnv({}))
  })

/** The files a real run writes, as Effects. */
export const nodeFs: RealDeps['fs'] = {
  mkdirp: (path) =>
    Effect.tryPromise({ try: () => mkdir(path, { recursive: true }), catch: (e) => e as Error }).pipe(Effect.asVoid),
  mkdirNew: (path) => Effect.tryPromise({ try: () => mkdir(path), catch: (e) => e as Error }).pipe(Effect.asVoid),
  write: (path, text) =>
    Effect.tryPromise({
      try: () => mkdir(dirname(path), { recursive: true }).then(() => writeFile(path, text)),
      catch: (e) => e as Error,
    }),
}

const gitHead = (): Effect.Effect<string> =>
  Effect.tryPromise({
    try: () => promisify(execFile)('git', ['rev-parse', '--short', 'HEAD']).then((r) => r.stdout.trim()),
    catch: (e) => e,
  }).pipe(Effect.orElseSucceed(() => 'unknown'))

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

if (import.meta.main) {
  const controller = new AbortController()
  // Ctrl+C interrupts the fiber, whose scope closes the browser and the server.
  process.once('SIGINT', () => controller.abort())
  const evalsDir = fileURLToPath(new URL('../../../../evals', import.meta.url))
  const main = evalsMain(process.argv.slice(2), {
    evalsDir,
    launch: () => launchBrowser(),
    serve: serveDir,
    out: (l) => console.log(l),
    installed: chromiumReady,
    signal: controller.signal,
    real: { now: () => new Date(), commit: gitHead, evalsDir, home: stateDir(), fs: nodeFs, makeModel: realModel },
  })
  const exit = await Effect.runPromiseExit(main, { signal: controller.signal })
  process.exitCode = exit._tag === 'Success' ? exit.value : 130
}
