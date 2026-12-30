import { execFile } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
/**
 * `pnpm evals <name> [--dry] [--held-out] [--model <name>]` (#1995, ADR 0133): a developer's entry, never a `lingtai` command and never reached from
 * `entry.ts`. Today there is one eval, `layout`; `--dry` opens each case's page in a real browser and runs its step
 * through the production runner with a model that answers from the case's labels, so every case must grade *right*.
 *
 * Nothing is written: the command prints and sets the exit code. It starts only under `import.meta.main`, so a test
 * can import `evalsMain` and run it with a fake browser and a fake server.
 */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { stateDir } from '@lingtai/env'
import { ABILITIES, type Browser, type Model, STEP_MODEL, measured, promptIdOf } from '@lingtai/verify'
import { chromiumInstalled, chromiumRefusal, launchBrowser, loadPlaywright } from '@lingtai/verify/playwright'
import { Effect, type Scope } from 'effect'

import { chatDir, prepare } from '../discuss.ts'
import { runtimeModel } from '../verify.ts'
import { type CaseFile, type CaseResult, type Graded, dryModel, readCases, runCase } from './layout.ts'
import { RUNS, type Scored, budgeted, newLedger, runIdOf, summaryOf, withModel } from './score.ts'

export const EVALS = ['layout'] as const

export interface EvalsDeps {
  /** The directory holding `<case>/page.html` and `<case>/case.json`, which `serve` serves. */
  casesDir: string
  read: () => ReturnType<typeof readCases>
  launch: () => Effect.Effect<Browser, { message: string }, Scope.Scope>
  /** Serves `casesDir` and answers the origin. */
  serve: (dir: string) => Effect.Effect<string, never, Scope.Scope>
  out: (line: string) => void
  /** Ctrl+C. A refused label stops its own case through a signal of the case's own, never through this one. */
  signal: AbortSignal
  /** Whether Chromium is installed. Without it the command refuses: it never downloads one. */
  installed: () => Effect.Effect<boolean>
  /** What a real run needs; absent, only `--dry` runs. */
  real?: RealDeps
}

const GRADE_NOTE: Record<string, string> = {
  right: 'right',
}

const line = (r: CaseResult): string => {
  if ('stop' in r) return `STOP   ${r.case.name}: ${r.stop}`
  const { grade, recovered } = r.graded
  const again = recovered === null ? '' : recovered ? ' (second call recovered)' : ' (second call did not recover)'
  return `${grade === 'right' ? 'ok    ' : 'WRONG '} ${r.case.name}: ${GRADE_NOTE[grade] ?? grade}${again}`
}

/** What the real run needs beyond the dry one; all of it is handed in, so a test points it at fakes. */
export interface RealDeps {
  now: () => Date
  commit: () => Effect.Effect<string>
  /** The repository's `evals/` directory: `layout/results/` and `layout/prompt.snapshot.md` go under it. */
  evalsDir: string
  /** `LINGTAI_HOME`: each answer goes to `<home>/evals/layout/<run>/`. */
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

interface Parsed {
  name: string | undefined
  dry: boolean
  heldOut: boolean
  model: string | undefined
  refused: string | null
}

const FLAGS = 'the flags are --dry, --held-out and --model <name>'

function parseArgs(args: readonly string[]): Parsed {
  const p: Parsed = { name: undefined, dry: false, heldOut: false, model: undefined, refused: null }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--dry') p.dry = true
    else if (a === '--held-out') p.heldOut = true
    else if (a === '--model') {
      const v = args[++i]
      if (v === undefined || v.startsWith('--')) p.refused = '--model takes a model name'
      else p.model = v
    } else if (a.startsWith('--')) p.refused = `unknown flag ${a}; ${FLAGS}`
    else if (p.name === undefined) p.name = a
  }
  if (p.refused === null && p.dry && p.model !== undefined) {
    p.refused = '--dry calls no model, so --model has nothing to name'
  }
  return p
}

/** The exit code: 0 only where every case graded right (`--dry`) or the set passes (the real run). */
export function evalsMain(args: readonly string[], deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const parsed = parseArgs(args)
    const name = parsed.name
    if (name === undefined || !(EVALS as readonly string[]).includes(name)) {
      deps.out(`${name === undefined ? 'no eval named' : `no eval "${name}"`}; the evals are: ${EVALS.join(', ')}`)
      return 2
    }
    if (parsed.refused !== null) {
      deps.out(parsed.refused)
      return 2
    }
    const real = deps.real
    if (!parsed.dry && real === undefined) {
      deps.out('the real run needs its dependencies; run it with --dry to prove the labels')
      return 1
    }
    const read = yield* deps.read().pipe(Effect.result)
    if (read._tag === 'Failure') {
      deps.out(read.failure.message)
      return 1
    }
    if (read.success.refused.length > 0) {
      for (const r of read.success.refused) deps.out(r)
      return 1
    }
    const all = read.success.cases
    if (all.length === 0) {
      deps.out(`no cases in ${deps.casesDir}`)
      return 1
    }
    // `--dry` without `--held-out` proves every case, as it always did; a real run leaves the held-out ones out.
    const cases = parsed.heldOut ? all.filter((c) => c.heldOut) : parsed.dry ? all : all.filter((c) => !c.heldOut)
    if (cases.length === 0) {
      deps.out(`no ${parsed.heldOut ? 'held-out ' : ''}cases in ${deps.casesDir}`)
      return 1
    }
    if (!(yield* deps.installed())) {
      deps.out(chromiumRefusal)
      return 1
    }
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const base = yield* deps.serve(deps.casesDir)
        const browser = yield* deps.launch().pipe(Effect.result)
        if (browser._tag === 'Failure') {
          deps.out(browser.failure.message)
          return 1
        }
        // A refusal aborts a controller of the run's own and no other: the host fiber stays alive to print it,
        // however slowly the browser's own cleanup runs. Ctrl+C reaches it through `deps.signal`.
        const one = (c: CaseFile, model: (abort: () => void) => Model, runStamp: string | undefined) =>
          Effect.gen(function* () {
            const own = new AbortController()
            const follow = () => own.abort()
            if (deps.signal.aborted) own.abort()
            deps.signal.addEventListener('abort', follow, { once: true })
            return yield* runCase(c, {
              browser: browser.success,
              model: model(() => own.abort()),
              base,
              signal: own.signal,
              abort: () => own.abort(),
              ...(runStamp === undefined ? {} : { runStamp }),
            }).pipe(Effect.ensuring(Effect.sync(() => deps.signal.removeEventListener('abort', follow))))
          })

        const results: CaseResult[] = []
        for (const c of cases) {
          const r = yield* one(c, () => dryModel(c), undefined)
          deps.out(line(r))
          results.push(r)
          // A harness stop names its case and ends the run: nothing after it is worth the time.
          if ('stop' in r) return 1
        }
        const wrong = results.filter((r) => 'stop' in r || r.graded.grade !== 'right').length
        deps.out(`${results.length - wrong} of ${results.length} right`)
        if (parsed.dry) return wrong === 0 ? 0 : 1
        if (wrong > 0) {
          deps.out('the labels are not all right: no model call was made')
          return 1
        }
        return yield* realRun(cases, all.length - cases.length, parsed, real!, deps, one)
      }),
    )
  })
}

type RunOneFn = (
  c: CaseFile,
  model: (abort: () => void) => Model,
  runStamp: string | undefined,
) => Effect.Effect<CaseResult>

/** The real run: each case's step three times on the model, under the caps, and the summary. */
function realRun(
  cases: readonly CaseFile[],
  leftOut: number,
  parsed: Parsed,
  real: RealDeps,
  deps: EvalsDeps,
  one: RunOneFn,
): Effect.Effect<number, never, Scope.Scope> {
  return Effect.gen(function* () {
    const run = runIdOf(real.now())
    const runDir = join(real.home, 'evals', 'layout', run)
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
        const dir = join(runDir, c.name, String(n))
        const r = yield* one(
          c,
          (abort) =>
            budgeted(place, {
              ledger,
              abort,
              caseName: c.name,
              dir,
              write,
              onFirstPrompt: (prompt) => write(join(real.evalsDir, 'layout', 'prompt.snapshot.md'), prompt),
            }),
          `evals-layout-${run}-${c.name}-${n}`,
        )
        // A halt first: its run comes back `interrupted`, which `stopOf` would call the harness's fault.
        if (ledger.halt !== null) break
        deps.out(line(r))
        if ('stop' in r) return 1
        yield* write(join(dir, 'grade.json'), `${JSON.stringify(r.graded, null, 2)}\n`)
        runs.push(r.graded)
      }
      if (ledger.halt !== null) break
      scored.push({ name: c.name, runs })
    }
    const layout = ABILITIES.find((a) => a.id === 'layout')!
    const { text, verdict } = summaryOf({
      run,
      commit: yield* real.commit(),
      model,
      overridden: parsed.model !== undefined,
      promptId: promptIdOf(layout),
      measured: measured(layout, [model]),
      scored,
      unfinished: cases.filter((c) => !scored.some((s) => s.name === c.name)).map((c) => c.name),
      heldOutRun: parsed.heldOut,
      leftOut,
      falseAlarms: layout.falseAlarms,
      priced: ledger.priced,
      unpriced: ledger.unpriced,
      halt: ledger.halt,
      writeFailures,
    })
    const file = join(real.evalsDir, 'layout', 'results', `${run}.md`)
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
  const casesDir = join(evalsDir, 'layout', 'cases')
  const main = evalsMain(process.argv.slice(2), {
    casesDir,
    read: () => readCases(casesDir),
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
