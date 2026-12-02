/**
 * The Playwright adapter. `playwright` is a lazy `import()` inside an Effect, so nothing here loads it
 * until a run starts, and the release bundle leaves it external (`apps/release/src/build.ts`).
 * Readiness and the `_rsc` wait are copied from 022's runner.
 */
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import type { Browser as PwBrowser, BrowserContext, Page as PwPage } from 'playwright'

import { type Browser, type Page, PageError, type StyleRead } from './ports.ts'
import type { Boxes } from './style.ts'

type Pw = typeof import('playwright')

export class PlaywrightMissing extends Error {}
export class ChromiumMissing extends Error {}

const pageError = (e: unknown): PageError =>
  new PageError({ message: (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'page error' })

const pw = <A>(f: () => Promise<A>): Effect.Effect<A, PageError> => Effect.tryPromise({ try: f, catch: pageError })

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The slice of the page's DOM the evaluate bodies touch: this package's tsconfig carries no DOM lib. */
interface PageDom {
  getComputedStyle(el: unknown): { getPropertyValue(name: string): string }
  document: {
    body: PageEl
    createElement(tag: string): PageEl & {
      style: { cssText: string; setProperty(n: string, v: string): void; getPropertyValue(n: string): string }
    }
  }
}
interface PageEl {
  parentElement: PageEl | null
  appendChild(el: unknown): void
}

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

function adapt(page: PwPage): Page {
  const locate = (ref: string) => (page as unknown as Ref).getByRef(ref)
  const click = (ref: string): Effect.Effect<void, PageError> =>
    Effect.gen(function* () {
      // A Next.js Link fetches `?_rsc=` first and moves the address once the route is there.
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
    goto: (url) => pw(() => page.goto(url, { waitUntil: 'load', timeout: 120_000 })).pipe(Effect.andThen(settle(page))),
    snapshot: () => pw(() => page.ariaSnapshot({ mode: 'ai' } as never)),
    url: () => page.url(),
    textContent: (ref) =>
      Effect.gen(function* () {
        const loc = locate(ref)
        const text = yield* pw(() => loc.textContent({ timeout: 2000 }))
        const href = yield* pw(() => loc.getAttribute('href', { timeout: 2000 })).pipe(Effect.orElseSucceed(() => null))
        return { text: norm(text ?? ''), href: href ?? '' }
      }),
    styleOf: (ref, property, expected) =>
      pw(() =>
        locate(ref).evaluate(
          (el, a): StyleRead => {
            const dom = globalThis as unknown as PageDom
            const { getComputedStyle, document } = dom
            const cs = getComputedStyle(el)
            const names = [...a.expected.matchAll(/var\(\s*(--[^\s,)]+)/g)].map((m) => m[1]!)
            const undef = [...new Set(names)].filter((n) => cs.getPropertyValue(n).trim() === '')
            if (undef.length > 0) return { kind: 'undefined-vars', names: undef }
            const probe = document.createElement('span')
            probe.style.setProperty(a.property, a.expected)
            if (probe.style.getPropertyValue(a.property) === '') return { kind: 'invalid', value: a.expected }
            // A sibling, so inheritance and custom properties resolve where the element is; never painted.
            probe.style.cssText += a.property === 'display' ? ';visibility:hidden;position:absolute' : ';display:none'
            probe.style.setProperty(a.property, a.expected)
            ;((el as unknown as PageEl).parentElement ?? document.body).appendChild(probe)
            try {
              const expectedComputed = getComputedStyle(probe).getPropertyValue(a.property)
              return { kind: 'computed', actual: cs.getPropertyValue(a.property), expected: expectedComputed }
            } finally {
              ;(probe as unknown as { remove(): void }).remove()
            }
          },
          { property, expected },
          { timeout: 2000 },
        ),
      ),
    boxesOf: (ref) =>
      pw(() =>
        locate(ref).evaluate(
          (el): Boxes => {
            const r = el.getBoundingClientRect()
            const parent = el.parentElement
            let p: Boxes['parent'] = null
            if (parent !== null) {
              const pr = parent.getBoundingClientRect()
              p = {
                left: pr.left + parent.clientLeft,
                top: pr.top + parent.clientTop,
                right: pr.left + parent.clientLeft + parent.clientWidth,
                bottom: pr.top + parent.clientTop + parent.clientHeight,
              }
            }
            return {
              scrollWidth: el.scrollWidth,
              scrollHeight: el.scrollHeight,
              clientWidth: el.clientWidth,
              clientHeight: el.clientHeight,
              rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
              parent: p,
            }
          },
          undefined,
          { timeout: 2000 },
        ),
      ),
    act: (ref, action, value) =>
      Effect.gen(function* () {
        if (action === 'fill') yield* pw(() => locate(ref).fill(value))
        else if (action === 'press') yield* pw(() => locate(ref).press(value === '' ? 'Enter' : value))
        else if (action === 'hover') yield* pw(() => locate(ref).hover())
        else yield* click(ref)
        yield* pw(() => page.waitForLoadState('load')).pipe(Effect.ignore)
        yield* settle(page)
      }),
    screenshot: () => pw(() => page.screenshot()).pipe(Effect.map((b) => new Uint8Array(b))),
  }
}

/** Playwright itself, or the refusal a build without it gives. */
export const loadPlaywright: Effect.Effect<Pw, PlaywrightMissing> = Effect.tryPromise({
  try: () => import('playwright'),
  catch: () =>
    new PlaywrightMissing(
      '`lingtai verify` needs Playwright, which this build does not carry. Run it from a checkout: pnpm exec lingtai verify run …',
    ),
})

const INSTALL = 'pnpm exec playwright install chromium'

/** Whether Chromium is installed, without launching it. Nothing downloads it unasked. */
export const chromiumInstalled = (pwModule: Pw): Effect.Effect<boolean> =>
  Effect.tryPromise({ try: () => access(pwModule.chromium.executablePath()), catch: () => false }).pipe(
    Effect.map(() => true),
    Effect.orElseSucceed(() => false),
  )

export const chromiumRefusal = `Chromium is not installed. Run: ${INSTALL}`

/** A scoped browser: one Chromium for the run, one context (and trace) per use case. */
export function launchBrowser(): Effect.Effect<
  Browser,
  PlaywrightMissing | ChromiumMissing,
  import('effect').Scope.Scope
> {
  return Effect.gen(function* () {
    const mod = yield* loadPlaywright
    if (!(yield* chromiumInstalled(mod))) return yield* Effect.fail(new ChromiumMissing(chromiumRefusal))
    // `handleSIGINT: false`: Playwright's default kills the browser on Ctrl+C before a trace can be saved.
    let current: PwBrowser | null = null
    const launch = Effect.tryPromise({
      try: () => mod.chromium.launch({ handleSIGINT: false }),
      catch: (e) =>
        new ChromiumMissing(`Chromium did not start: ${e instanceof Error ? e.message : String(e)}. ${INSTALL}`),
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
          const context: BrowserContext = yield* pw(() => b.newContext())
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
