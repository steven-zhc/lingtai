/// <reference lib="dom" />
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

import { type Browser, type ComputedStyle, type OverflowBoxes, type Page, PageError } from './ports.ts'

type Pw = typeof import('playwright')

export class PlaywrightMissing extends Error {}
export class ChromiumMissing extends Error {}

const pageError = (e: unknown): PageError =>
  new PageError({ message: (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'page error' })

const pw = <A>(f: () => Promise<A>): Effect.Effect<A, PageError> => Effect.tryPromise({ try: f, catch: pageError })

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

type Ref = { getByRef(ref: string): ReturnType<PwPage['locator']> }

/**
 * Runs inside the page (Playwright serialises it), so it is self-contained and synchronous: nothing is painted
 * between the probe going in and coming out. The element itself is never written to. The expected value is
 * set on a throwaway sibling, so the browser's own serialiser makes `#0a7`, `var(--accent)` and `rgb(0, 170, 119)`
 * one string, `bold` and `700` one, `0` and `0px` one.
 *
 * The probe is read in a clean context: `all: initial`, no transition and the expected value, all inline and
 * `!important`, so neither the page's rules (a `*` rule, a `div` rule, `!important` ones) nor the user agent's
 * defaults reach it. It sits beside the element, so a `%` resolves against the element's own containing block;
 * what else a length is relative to (font size and family, box sizing, writing mode) is copied from the element,
 * and a border or outline width gets a `solid` style, since a style of `none` computes every width to 0.
 * A `var(--x)` is replaced by the element's own value of `--x`, so the browser then checks the substituted text:
 * a value that is invalid after substitution is `invalid`, never the property's inherited or initial value.
 * Another observer of the document can still see the probe come and go.
 */
const readComputedStyle = (el: Element, a: { property: string; expected: string }): ComputedStyle => {
  const own = getComputedStyle(el)
  let expected = a.expected
  for (let guard = 0; guard < 100; guard++) {
    const at = expected.indexOf('var(')
    if (at < 0) break
    let depth = 0
    let end = -1
    for (let i = at + 3; i < expected.length; i++) {
      if (expected[i] === '(') depth++
      else if (expected[i] === ')' && --depth === 0) {
        end = i
        break
      }
    }
    if (end < 0) return { kind: 'invalid', value: a.expected }
    const name = expected
      .slice(at + 4, end)
      .split(',')[0]!
      .trim()
    if (!name.startsWith('--')) return { kind: 'invalid', value: a.expected }
    const value = own.getPropertyValue(name).trim()
    if (value === '') return { kind: 'missingVar', name }
    expected = `${expected.slice(0, at)}${value}${expected.slice(end + 1)}`
  }
  const actual = own.getPropertyValue(a.property)
  const probe = document.createElement('lingtai-probe')
  const set = (k: string, v: string): void => probe.style.setProperty(k, v, 'important')
  set('all', 'initial')
  set('transition', 'none')
  set('display', 'block')
  for (const k of ['font-size', 'font-family', 'box-sizing', 'writing-mode', 'direction']) {
    if (k !== a.property) set(k, own.getPropertyValue(k))
  }
  const widthOf = /^(.*)-width$/.exec(a.property)
  if (widthOf !== null && /^(border-.+|outline|column-rule)$/.test(widthOf[1]!)) set(`${widthOf[1]}-style`, 'solid')
  set(a.property, expected)
  if (probe.style.getPropertyValue(a.property) === '') return { kind: 'invalid', value: a.expected }
  const host = el.parentElement ?? el
  host.appendChild(probe)
  try {
    return { kind: 'read', actual, expected: getComputedStyle(probe).getPropertyValue(a.property) }
  } finally {
    probe.remove()
  }
}

/**
 * Also runs inside the page. The parent's padding box is taken in the viewport's coordinates, as the element's
 * rectangle is: its border box from `getBoundingClientRect`, less the border (`clientLeft`/`clientTop`), the
 * border and the padding both scaled by the parent's own transform (its rendered width over its layout width).
 * A rotated parent is not undone, so its box is its bounding rectangle. A parent that exists is always compared
 * against, a 0×0 one included; only an ancestor with no box at all (`display: inline` or `contents`) is passed
 * over for the next one up, and no ancestor is `null`.
 */
const readBoxes = (el: Element): OverflowBoxes => {
  const r = el.getBoundingClientRect()
  let p = el.parentElement
  while (p !== null && /^(inline|contents)$/.test(getComputedStyle(p).display)) p = p.parentElement
  let parent: OverflowBoxes['parent'] = null
  if (p !== null) {
    const pr = p.getBoundingClientRect()
    const layoutW = p instanceof HTMLElement ? p.offsetWidth : 0
    const layoutH = p instanceof HTMLElement ? p.offsetHeight : 0
    const sx = layoutW > 0 ? pr.width / layoutW : 1
    const sy = layoutH > 0 ? pr.height / layoutH : 1
    const left = pr.left + p.clientLeft * sx
    const top = pr.top + p.clientTop * sy
    parent = { left, top, right: left + p.clientWidth * sx, bottom: top + p.clientHeight * sy }
  }
  return {
    scrollWidth: el.scrollWidth,
    scrollHeight: el.scrollHeight,
    clientWidth: el.clientWidth,
    clientHeight: el.clientHeight,
    rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
    parent,
  }
}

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
    computedStyle: (ref, property, expected) =>
      pw(() => locate(ref).evaluate(readComputedStyle, { property, expected }, { timeout: 2000 })),
    overflow: (ref) => pw(() => locate(ref).evaluate(readBoxes, undefined, { timeout: 2000 })),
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
