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

import { type Boxes, type Browser, type Page, PageError, type StyleRead } from './ports.ts'

type Pw = typeof import('playwright')

export class PlaywrightMissing extends Error {}
export class ChromiumMissing extends Error {}

const pageError = (e: unknown): PageError =>
  new PageError({ message: (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'page error' })

const pw = <A>(f: () => Promise<A>): Effect.Effect<A, PageError> => Effect.tryPromise({ try: f, catch: pageError })

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The slice of the DOM the in-page functions touch; this package's tsconfig carries no `dom` lib. */
interface DomStyle {
  getPropertyValue(name: string): string
  setProperty(name: string, value: string, priority?: string): void
}
type DomWindow = { getComputedStyle(el: unknown): DomStyle }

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
    // The functions handed to `evaluate` are plain and synchronous, and carry no helper of their own: Playwright
    // sends their source text to the page, so nothing here may close over this module.
    style: (ref, property, expected) =>
      pw(() =>
        locate(ref).evaluate(
          (el, a): StyleRead => {
            // The actual value first, as a string: nothing below may change which rules match the element.
            const live = (globalThis as unknown as DomWindow).getComputedStyle(el)
            const actual = live.getPropertyValue(a.property)
            // A var() the element does not define would be invalid at computed-value time and quietly become the
            // inherited value, so it is named before anything is computed. Read on the element: a card may override it.
            const names = new Set<string>()
            for (const m of a.expected.matchAll(/var\(\s*(--[^\s,)]+)/g)) names.add(m[1] as string)
            const missing = [...names].filter((n) => live.getPropertyValue(n).trim() === '')
            if (missing.length > 0) return { kind: 'undefined-vars', names: missing }
            // The expected value is computed on the element itself, so custom properties, inheritance, the
            // selectors that match it and relative lengths are all the target's own. `important` beats a page
            // rule's, `transition: none` keeps the change from animating, and the attribute is put back before
            // anything can paint.
            const style = (el as unknown as { style: DomStyle }).style
            // Whether the browser takes the value at all is asked of a declaration with nothing in it: on the
            // element a rejected value would leave a declaration already there (`style="color:red"`) standing,
            // and the check would read it back as if it had been accepted.
            const bare = (
              globalThis as unknown as { document: { createElement(t: string): { style: DomStyle } } }
            ).document.createElement('div').style
            bare.setProperty(a.property, a.expected)
            if (bare.getPropertyValue(a.property) === '') return { kind: 'invalid-expected' }
            const saved = el.getAttribute('style')
            try {
              style.setProperty('transition', 'none', 'important')
              // The element's own size limits would clamp the value being asked about (`max-width: 100px` turns
              // an expected `200px` into `100px`), so they are lifted for the read. The property itself is set
              // after them, so checking one of these properties still asks about that property.
              for (const [limit, none] of [
                ['min-width', '0'],
                ['max-width', 'none'],
                ['min-height', '0'],
                ['max-height', 'none'],
                ['flex-shrink', '0'],
              ] as const) {
                style.setProperty(limit, none, 'important')
              }
              style.setProperty(a.property, a.expected, 'important')
              return { kind: 'computed', actual, expected: live.getPropertyValue(a.property) }
            } finally {
              if (saved === null) el.removeAttribute('style')
              else el.setAttribute('style', saved)
            }
          },
          { property, expected },
          { timeout: 2000 },
        ),
      ),
    boxes: (ref) =>
      pw(() =>
        locate(ref).evaluate(
          (el): Boxes => {
            let parent = el.parentElement
            // `display: contents` has no box to compare with: the nearest ancestor that has one.
            while (parent !== null && parent.getClientRects().length === 0) parent = parent.parentElement
            const rects = [el, parent].map((e) => {
              if (e === null) return null
              const b = e.getBoundingClientRect()
              // What a child is clipped by is the parent's client box, inside its border (and scrollbar): a
              // child 10px past `overflow: hidden` is still within the border box. An inline parent has no client
              // box, so its own rect stands.
              const border = e === el || e.clientWidth + e.clientHeight === 0
              const left = border ? b.left : b.left + e.clientLeft
              const top = border ? b.top : b.top + e.clientTop
              return border
                ? { top: b.top, right: b.right, bottom: b.bottom, left: b.left }
                : { top, right: left + e.clientWidth, bottom: top + e.clientHeight, left }
            })
            return {
              hasBox: el.getClientRects().length > 0,
              inline:
                (globalThis as unknown as DomWindow).getComputedStyle(el).getPropertyValue('display') === 'inline',
              scroll: { w: el.scrollWidth, h: el.scrollHeight },
              client: { w: el.clientWidth, h: el.clientHeight },
              rect: rects[0] as Boxes['rect'],
              parent: rects[1] ?? null,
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
