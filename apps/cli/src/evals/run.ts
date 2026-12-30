import { readFile } from 'node:fs/promises'
/**
 * `pnpm evals <name> [--dry]` (#1995, ADR 0133): a developer's entry, never a `lingtai` command and never reached from
 * `entry.ts`. Today there is one eval, `layout`; `--dry` opens each case's page in a real browser and runs its step
 * through the production runner with a model that answers from the case's labels, so every case must grade *right*.
 *
 * Nothing is written: the command prints and sets the exit code. It starts only under `import.meta.main`, so a test
 * can import `evalsMain` and run it with a fake browser and a fake server.
 */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Browser } from '@lingtai/verify'
import { chromiumInstalled, chromiumRefusal, launchBrowser, loadPlaywright } from '@lingtai/verify/playwright'
import { Effect, type Scope } from 'effect'

import { type CaseResult, dryModel, readCases, runCase } from './layout.ts'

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

/** The exit code: 0 only where every case graded right. */
export function evalsMain(args: readonly string[], deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const name = args.find((a) => !a.startsWith('--'))
    if (name === undefined || !(EVALS as readonly string[]).includes(name)) {
      deps.out(`${name === undefined ? 'no eval named' : `no eval "${name}"`}; the evals are: ${EVALS.join(', ')}`)
      return 2
    }
    const flags = args.filter((a) => a.startsWith('--'))
    const unknown = flags.find((f) => f !== '--dry')
    if (unknown !== undefined) {
      deps.out(`unknown flag ${unknown}; the flag is --dry`)
      return 2
    }
    if (!flags.includes('--dry')) {
      deps.out('the real run is not built yet (#1996); run it with --dry to prove the labels')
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
    const { cases } = read.success
    if (cases.length === 0) {
      deps.out(`no cases in ${deps.casesDir}`)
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
        const results: CaseResult[] = []
        for (const c of cases) {
          // A refusal aborts this controller and no other: the host fiber stays alive to print it, however slowly
          // the browser's own cleanup runs. Ctrl+C reaches it through `deps.signal`.
          const own = new AbortController()
          const follow = () => own.abort()
          if (deps.signal.aborted) own.abort()
          deps.signal.addEventListener('abort', follow, { once: true })
          const r = yield* runCase(c, {
            browser: browser.success,
            model: dryModel(c),
            base,
            signal: own.signal,
            abort: () => own.abort(),
          }).pipe(Effect.ensuring(Effect.sync(() => deps.signal.removeEventListener('abort', follow))))
          deps.out(line(r))
          results.push(r)
          // A harness stop names its case and ends the run: nothing after it is worth the time.
          if ('stop' in r) return 1
        }
        const wrong = results.filter((r) => 'stop' in r || r.graded.grade !== 'right').length
        deps.out(`${results.length - wrong} of ${results.length} right`)
        return wrong === 0 ? 0 : 1
      }),
    )
  })
}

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
  const casesDir = fileURLToPath(new URL('../../../../evals/layout/cases', import.meta.url))
  const main = evalsMain(process.argv.slice(2), {
    casesDir,
    read: () => readCases(casesDir),
    launch: () => launchBrowser(),
    serve: serveDir,
    out: (l) => console.log(l),
    installed: chromiumReady,
    signal: controller.signal,
  })
  const exit = await Effect.runPromiseExit(main, { signal: controller.signal })
  process.exitCode = exit._tag === 'Success' ? exit.value : 130
}
