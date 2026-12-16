/**
 * The Playwright adapter. `playwright-core` is loaded lazily inside an Effect, so nothing here loads it
 * until a run starts, and the release bundle leaves it external and ships it beside the CLI (`apps/release/src/build.ts`).
 * Readiness and the `_rsc` wait are copied from 022's runner.
 */
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { stateDir } from '@lingtai/env'
import { Effect, Semaphore } from 'effect'
import type { Browser as PwBrowser, BrowserContext, Page as PwPage } from 'playwright-core'

import { type Browser, type Page, PageError } from './ports.ts'
import { makeTabs } from './tabs.ts'
import { DEFAULT_VIEWPORT } from './window.ts'

type Pw = typeof import('playwright-core')

export class PlaywrightMissing extends Error {}
export class ChromiumMissing extends Error {}

const pageError = (e: unknown): PageError =>
  new PageError({ message: (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'page error' })

const pw = <A>(f: () => Promise<A>): Effect.Effect<A, PageError> => Effect.tryPromise({ try: f, catch: pageError })

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

type Ref = { getByRef(ref: string): ReturnType<PwPage['locator']> }

/** `load`, then until two snapshots agree, at most 10 s. Never `networkidle`: the board's SSE never idles. */
const settle = (page: PwPage): Effect.Effect<void, PageError> =>
  Effect.gen(function* () {
    let last = ''
    for (let i = 0; i < 40; i++) {
      yield* pw(() => page.waitForTimeout(250))
      const now = yield* pw(() => page.ariaSnapshot()).pipe(Effect.orElseSucceed(() => ''))
      if (now !== '' && now === last) return
      last = now
    }
  })

const DIRECTIONS = ['up', 'down', 'left', 'right'] as const

/** Scrolls one scrollable thing to its end on one side, as page source (this package has no DOM types). The direction is one of `DIRECTIONS`. */
const scrollToEnd = (direction: (typeof DIRECTIONS)[number]): string => {
  const set =
    direction === 'down'
      ? 't.scrollTop = t.scrollHeight'
      : direction === 'up'
        ? 't.scrollTop = 0'
        : direction === 'right'
          ? 't.scrollLeft = t.scrollWidth'
          : 't.scrollLeft = 0'
  return `(el) => { const t = el ?? document.scrollingElement; if (t) { ${set} } }`
}

function adapt(first: PwPage): Page {
  // The tab the case is in: the first page, or the newest one it opened after a `tab` step.
  const tabs = makeTabs(first)
  first.context().on('page', (p) => tabs.opened(p))
  const cur = (): PwPage => tabs.current()
  const locate = (ref: string) => (cur() as unknown as Ref).getByRef(ref)
  const scroll = (ref: string | null, value: string): Effect.Effect<void, PageError> =>
    Effect.gen(function* () {
      const direction = value.trim().toLowerCase()
      if (direction === '') {
        if (ref === null) return yield* Effect.fail(pageError('scroll names neither an element nor a direction'))
        return yield* pw(() => locate(ref).scrollIntoViewIfNeeded())
      }
      const side = DIRECTIONS.find((d) => d === direction)
      if (side === undefined)
        return yield* Effect.fail(pageError(`scroll direction ${value} is not up, down, left or right`))
      if (ref === null) yield* pw(() => cur().evaluate(scrollToEnd(side))).pipe(Effect.asVoid)
      else yield* pw(() => locate(ref).evaluate(scrollToEnd(side)))
    })
  const switchTab = (): Effect.Effect<void, PageError> =>
    Effect.gen(function* () {
      const moved = tabs.switchToNewest()
      if (moved === null) return yield* Effect.fail(pageError('no tab was opened since the last open'))
      if (moved.from === moved.to) return
      // A popup starts at the context's size; the window size an `open` set holds until the next `open`.
      const size = moved.from.viewportSize()
      if (size !== null) yield* pw(() => moved.to.setViewportSize(size)).pipe(Effect.ignore)
      yield* pw(() => moved.to.waitForLoadState('load')).pipe(Effect.ignore)
      yield* pw(() => moved.to.bringToFront()).pipe(Effect.ignore)
    })
  const click = (ref: string): Effect.Effect<void, PageError> =>
    Effect.gen(function* () {
      // A Next.js Link fetches `?_rsc=` first and moves the address once the route is there.
      const page = cur()
      const before = page.url()
      let rsc = false
      const seen = (req: { url(): string }) => {
        if (req.url().includes('_rsc=')) rsc = true
      }
      yield* Effect.sync(() => page.on('request', seen))
      yield* pw(() => locate(ref).click()).pipe(
        Effect.andThen(pw(() => page.waitForTimeout(1000))),
        Effect.ensuring(Effect.sync(() => page.off('request', seen))),
      )
      if (rsc) {
        yield* pw(() => page.waitForURL((u) => u.href !== before, { timeout: 90_000 })).pipe(Effect.ignore)
      }
    })
  return {
    goto: (url) =>
      Effect.gen(function* () {
        // An `open` leaves every tab the page opened: the case is in one tab again, as at its start.
        const page = yield* Effect.promise(() => tabs.reset())
        yield* pw(() => page.goto(url, { waitUntil: 'load', timeout: 120_000 }))
        yield* settle(page)
      }),
    setViewport: (width, height) => pw(() => cur().setViewportSize({ width, height })),
    snapshot: () => pw(() => cur().ariaSnapshot({ mode: 'ai' } as never)),
    url: () => cur().url(),
    textContent: (ref) =>
      Effect.gen(function* () {
        const loc = locate(ref)
        const text = yield* pw(() => loc.textContent({ timeout: 2000 }))
        const href = yield* pw(() => loc.getAttribute('href', { timeout: 2000 })).pipe(Effect.orElseSucceed(() => null))
        return { text: norm(text ?? ''), href: href ?? '' }
      }),
    act: (ref, action, value) =>
      Effect.gen(function* () {
        const noElement = pageError('this action needs an element')
        if (action === 'tab') yield* switchTab()
        else if (action === 'scroll') yield* scroll(ref, value)
        else if (action === 'press') {
          const key = value === '' ? 'Enter' : value
          yield* pw(() => (ref === null ? cur().keyboard.press(key) : locate(ref).press(key)))
        } else if (ref === null) return yield* Effect.fail(noElement)
        else if (action === 'fill') yield* pw(() => locate(ref).fill(value))
        else if (action === 'hover') yield* pw(() => locate(ref).hover())
        else yield* click(ref)
        // A click that opened a tab (a `target=_blank` link) carries the case into it: the next steps act there.
        if (action !== 'tab' && tabs.takeOpened()) yield* switchTab()
        yield* pw(() => cur().waitForLoadState('load')).pipe(Effect.ignore)
        yield* settle(cur())
      }),
    screenshot: () => pw(() => cur().screenshot()).pipe(Effect.map((b) => new Uint8Array(b))),
    // The case's own context: the next case's starts empty.
    addCookies: (cookies) => pw(() => first.context().addCookies(cookies.map((c) => ({ ...c })))),
  }
}

/**
 * Where Chromium lives: a `PLAYWRIGHT_BROWSERS_PATH` the person already exported wins, else `<LINGTAI_HOME>/browsers`.
 * One directory for a checkout and an installed binary alike.
 */
export const browsersPath = (env: NodeJS.ProcessEnv): { path: string; exported: boolean } => {
  const set = env['PLAYWRIGHT_BROWSERS_PATH']
  return set !== undefined && set !== ''
    ? { path: set, exported: true }
    : { path: join(stateDir(env), 'browsers'), exported: false }
}

/**
 * Playwright itself, or the refusal for a tree without it. Resolved from the running file, not a bare `import()`:
 * inside a SEA only built-ins resolve, and the bundle's banner makes `import.meta.url` the binary's own path, so
 * the lookup finds `node_modules/playwright-core` beside it (and the checkout's, from source).
 *
 * `PLAYWRIGHT_BROWSERS_PATH` is set *before* the first `require`: Playwright fixes its registry directory when the
 * module is evaluated, so a later assignment would change nothing for the rest of the process. It stays set, so a
 * child Lingtai starts reads the same directory.
 */
export const makeLoadPlaywright = (
  env: NodeJS.ProcessEnv,
  req: (id: string) => unknown,
): Effect.Effect<Pw, PlaywrightMissing> =>
  Effect.try({
    try: () => {
      const where = browsersPath(env)
      exportedByPerson = where.exported
      env['PLAYWRIGHT_BROWSERS_PATH'] = where.path
      return req('playwright-core') as Pw
    },
    catch: () =>
      new PlaywrightMissing(
        '`lingtai verify` needs Playwright: this installation is missing node_modules/playwright-core; reinstall with lingtai upgrade',
      ),
  })

export const loadPlaywright: Effect.Effect<Pw, PlaywrightMissing> = Effect.suspend(() =>
  makeLoadPlaywright(process.env, createRequire(import.meta.url)),
)

let exportedByPerson = false
const INSTALL = 'lingtai verify install'

/** What the installer reports about where Chromium goes. */
export type ChromiumWhere = { path: string; revision: string; exported: boolean }

/** The seam a fake replaces in unit tests: no unit test downloads. */
export type ChromiumInstaller = {
  /** Every resolved executable's `INSTALLATION_COMPLETE` marker exists. */
  readonly installed: Effect.Effect<boolean>
  readonly install: Effect.Effect<void, Error>
  readonly where: Effect.Effect<ChromiumWhere>
}

// `coreBundle.registry` is the registry module's namespace (coreBundle.js `registry: () => registry_exports`): the
// `Registry` instance is `.registry.registry`, beside `registryDirectory` and `browserDirectoryToMarkerFilePath`.
export type CoreBundle = {
  registry: {
    registry: {
      resolveBrowsers(names: string[], options: object): { directory?: string }[]
      install(executables: unknown, options: { gc: boolean }): Promise<void>
      findExecutable(name: string): { revision?: string } | undefined
    }
    registryDirectory: string
    browserDirectoryToMarkerFilePath(dir: string): string
  }
}

/**
 * Playwright's own installer, through its exported `lib/coreBundle`, pinned to `playwright-core`'s version: a bump
 * has to check this still exists. `registry.install` takes `<registryDirectory>/__dirlock` before it touches
 * anything (coreBundle.js, "Retry 20 times during 10 minutes"), so across processes that lock is the whole story;
 * Lingtai adds no lock file of its own. `gc: false` leaves old revisions alone.
 */
export const realInstaller: ChromiumInstaller = (() => {
  const core = Effect.try({
    try: () => createRequire(import.meta.url)('playwright-core/lib/coreBundle') as CoreBundle,
    catch: (e) => new Error(`Playwright's installer is missing: ${e instanceof Error ? e.message : String(e)}`),
  })
  const dirs = (c: CoreBundle) =>
    c.registry.registry
      .resolveBrowsers(['chromium'], {})
      .flatMap((e) => (e.directory === undefined ? [] : [e.directory]))
  return {
    installed: Effect.gen(function* () {
      const c = yield* core
      const found = yield* Effect.try({ try: () => dirs(c), catch: (e) => e })
      return yield* Effect.forEach(found, (d) =>
        Effect.tryPromise({
          try: () => access(c.registry.browserDirectoryToMarkerFilePath(d)),
          catch: () => false,
        }).pipe(
          Effect.map(() => true),
          Effect.orElseSucceed(() => false),
        ),
      ).pipe(Effect.map((all) => all.length > 0 && all.every(Boolean)))
    }).pipe(Effect.orElseSucceed(() => false)),
    install: Effect.gen(function* () {
      const c = yield* core
      // A failed download sets `process.exitCode = 1` in this process; put it back.
      const before = process.exitCode
      yield* Effect.tryPromise({
        try: () => c.registry.registry.install(c.registry.registry.resolveBrowsers(['chromium'], {}), { gc: false }),
        catch: (e) => (e instanceof Error ? e : new Error(String(e))),
      }).pipe(Effect.ensuring(Effect.sync(() => void (process.exitCode = before))))
    }),
    where: Effect.sync(() => ({
      path: process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? '',
      revision: (() => {
        try {
          return (
            (
              createRequire(import.meta.url)('playwright-core/lib/coreBundle') as CoreBundle
            ).registry.registry.findExecutable('chromium')?.revision ?? 'unknown'
          )
        } catch {
          return 'unknown'
        }
      })(),
      exported: exportedByPerson,
    })),
  }
})()

/** Whether Chromium is installed, without launching it. Doctor never downloads. */
export const chromiumInstalled = (_pwModule?: Pw): Effect.Effect<boolean> => realInstaller.installed

export const chromiumRefusal = `Chromium is not installed. Run: ${INSTALL}`

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).trim()

// In-process single flight, keyed by installer: a second caller waits for the first, then re-reads `installed`.
const flights = new WeakMap<ChromiumInstaller, Semaphore.Semaphore>()

/** Install Chromium unless it is there; concurrent callers in one process install once. */
export const ensureChromium = (
  installer: ChromiumInstaller,
  say: (line: string) => void = () => {},
): Effect.Effect<boolean, ChromiumMissing> => {
  let flight = flights.get(installer)
  if (flight === undefined) {
    flight = Semaphore.makeUnsafe(1)
    flights.set(installer, flight)
  }
  return flight.withPermits(1)(
    Effect.gen(function* () {
      if (yield* installer.installed) return false
      const where = yield* installer.where
      say(
        `Chromium is not installed; downloading it to ${where.path}${where.exported ? ' (from PLAYWRIGHT_BROWSERS_PATH)' : ''} (about 150 MB)…`,
      )
      yield* installer.install.pipe(
        Effect.mapError(
          (e) => new ChromiumMissing(`Chromium could not be downloaded: ${messageOf(e)}. Run: ${INSTALL}`),
        ),
      )
      if (!(yield* installer.installed))
        return yield* Effect.fail(
          new ChromiumMissing(`Chromium is still incomplete after the download. Run: ${INSTALL}`),
        )
      say(`Chromium ${where.revision} is installed in ${where.path}.`)
      return true
    }),
  )
}

export const launchFailure = (e: unknown): ChromiumMissing => {
  // The whole message: Playwright's dependency error names the missing libraries and packages on later lines.
  const m = messageOf(e)
  const libs = /error while loading shared libraries|missing dependencies/i.test(m)
  return new ChromiumMissing(
    `Chromium did not start: ${m}\n${libs ? 'A system library is missing; run: sudo npx playwright install-deps chromium' : INSTALL}`,
  )
}

/** A scoped browser: one Chromium for the run, one context (and trace) per use case. */
export function launchBrowser(
  installer: ChromiumInstaller = realInstaller,
  say: (line: string) => void = (line) => void process.stderr.write(`${line}\n`),
): Effect.Effect<Browser, PlaywrightMissing | ChromiumMissing, import('effect').Scope.Scope> {
  return Effect.gen(function* () {
    const mod = yield* loadPlaywright
    yield* ensureChromium(installer, say)
    // `handleSIGINT: false`: Playwright's default kills the browser on Ctrl+C before a trace can be saved.
    // `channel: 'chromium'`: the full Chromium in new headless mode, not the headless shell, which on macOS 27
    // loads a page and then never returns its screenshot (#1744). The installer already downloads both.
    let current: PwBrowser | null = null
    const launch = Effect.tryPromise({
      try: () => mod.chromium.launch({ handleSIGINT: false, channel: 'chromium' }),
      catch: launchFailure,
    })
    // Every Chromium this run starts, a replacement after a crash included, is closed with the scope.
    const launched: PwBrowser[] = []
    yield* Effect.addFinalizer(() =>
      Effect.forEach(launched, (b) => pw(() => b.close()).pipe(Effect.ignore), { discard: true }),
    )
    // Uninterruptible: an interrupt while Chromium is starting must not leave a browser nobody registered.
    const launchTracked = Effect.uninterruptible(
      launch.pipe(Effect.tap((b) => Effect.sync(() => void launched.push(b)))),
    )
    current = yield* launchTracked
    const browser: Browser = {
      useCase: (_name, body) =>
        Effect.gen(function* () {
          // The browser is gone (crashed): start another for this use case.
          if (current === null || !current.isConnected()) {
            current = yield* launchTracked.pipe(Effect.mapError((e) => new PageError({ message: e.message })))
          }
          const b = current
          const dir = yield* pw(() => mkdtemp(join(tmpdir(), 'lingtai-verify-trace-')))
          const tracePath = join(dir, 'trace.zip')
          const context: BrowserContext = yield* pw(() => b.newContext({ viewport: { ...DEFAULT_VIEWPORT } }))
          yield* pw(() => context.tracing.start({ screenshots: true, snapshots: true }))
          const page = yield* pw(() => context.newPage())
          let traceError: string | null = null
          const value = yield* body(adapt(page)).pipe(
            Effect.ensuring(
              pw(() => context.tracing.stop({ path: tracePath })).pipe(
                Effect.catch((e) =>
                  Effect.sync(() => {
                    traceError = `tracing.stop: ${e.message}`
                  }),
                ),
                Effect.andThen(pw(() => context.close()).pipe(Effect.ignore)),
              ),
            ),
          )
          const trace = yield* Effect.tryPromise({ try: () => readFile(tracePath), catch: pageError }).pipe(
            Effect.map((buf): Uint8Array | null => new Uint8Array(buf)),
            Effect.catch((e) =>
              Effect.sync(() => {
                traceError ??= `reading trace: ${e.message}`
                return null
              }),
            ),
          )
          yield* Effect.tryPromise({ try: () => rm(dir, { recursive: true, force: true }), catch: pageError }).pipe(
            Effect.ignore,
          )
          return { value, trace, traceError }
        }),
    }
    return browser
  })
}
