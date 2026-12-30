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

import { placeIn } from './marks.ts'
import { CLIP, FORGET, PREPARE, type Placed, RESTORE } from './picture-scripts.ts'
import { type AriaState, type Browser, type Page, PageError, type Rect, type Seen } from './ports.ts'
import { replacesDocument, styleRecorder, unstyledOf } from './stylesheets.ts'
import { DEFAULT_VIEWPORT } from './window.ts'

type Pw = typeof import('playwright-core')

export class PlaywrightMissing extends Error {}
export class ChromiumMissing extends Error {}

const pageError = (e: unknown): PageError =>
  new PageError({ message: (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'page error' })

const pw = <A>(f: () => Promise<A>): Effect.Effect<A, PageError> => Effect.tryPromise({ try: f, catch: pageError })

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** What the browser says about one element; `shownOf` picks from it. */
export interface ElementFacts {
  readonly tag: string
  readonly type: string
  readonly value: string
  readonly checked: boolean
  /** What each selected option of a `<select>` shows: its `label` attribute if it has one, else its text. */
  readonly selected: readonly string[]
  readonly text: string
  /**
   * The raw ARIA state attributes of the element itself, then its ancestors inside the same control (nearest first, up to
   * and including the first control), then its descendants that are not inside a nested control, in document order; each value null when absent.
   */
  readonly aria: readonly AriaAttrs[]
}

export interface AriaAttrs {
  readonly current: string | null
  readonly selected: string | null
  readonly pressed: string | null
  readonly expanded: string | null
}

const TEXT_INPUTS = new Set(['text', 'search', 'email', 'number', 'url', 'tel', 'password'])

/** The one call that touches the browser for a read; self-contained, because Playwright serialises it. */
const elementFacts = (loc: ReturnType<PwPage['locator']>): Promise<ElementFacts> =>
  loc.evaluate(
    (el) => {
      // No DOM lib here: the element is typed by the fields read.
      const e = el as unknown as {
        type?: unknown
        value?: unknown
        checked?: unknown
        selectedOptions?: ArrayLike<{ label: string }>
      }
      const read = (n: typeof el): Record<string, string | null> => ({
        current: n.getAttribute('aria-current'),
        selected: n.getAttribute('aria-selected'),
        pressed: n.getAttribute('aria-pressed'),
        expanded: n.getAttribute('aria-expanded'),
      })
      // A role that only strips or leaves semantics (presentation, none, generic) does not make a control.
      const isControl = (n: typeof el) => {
        if (['button', 'a', 'input', 'select', 'textarea', 'summary'].includes(n.tagName.toLowerCase())) return true
        const role = (n.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? ''
        return role !== '' && !['presentation', 'none', 'generic'].includes(role)
      }
      const aria = [read(el)]
      if (!isControl(el)) {
        for (let p = el.parentElement; p; p = p.parentElement) {
          aria.push(read(p))
          if (isControl(p)) break
        }
      }
      // A descendant counts only when no control (itself included) stands between it and the element.
      const sameControl = (d: typeof el) => {
        for (let n: typeof el | null = d; n && n !== el; n = n.parentElement) if (isControl(n)) return false
        return true
      }
      for (const d of Array.from(el.querySelectorAll('*')).filter(sameControl)) aria.push(read(d))
      return {
        tag: el.tagName.toLowerCase(),
        type: typeof e.type === 'string' ? e.type : '',
        value: typeof e.value === 'string' ? e.value : '',
        checked: e.checked === true,
        selected: el.tagName === 'SELECT' ? Array.from(e.selectedOptions ?? []).map((o) => o.label) : [],
        text: el.textContent ?? '',
        aria: aria as unknown as ElementFacts['aria'],
      }
    },
    undefined,
    { timeout: 2000 },
  )

/**
 * Where an element is, as a person sees it (`align`, `same space`, #1988); self-contained, because Playwright serialises it.
 * Never `locator.boundingBox()`: that is the border box, and a heading's box is as wide as its parent with its padding
 * inside, so boxes alone pass a crooked page and fail a straight one. An element that draws something itself (a
 * background, a border, or a replaced element) is its box; any other is the rectangle of its contents, which is the union
 * of its text's line boxes and the boxes of descendants that draw something themselves (an unpainted wrapper, a hidden one
 * or a `display: contents` one contributes only what it holds, so its padding is left out). Contents with no size fall back to the box.
 */
const seenOf = (loc: ReturnType<PwPage['locator']>, boxOnly: boolean): Promise<Seen> =>
  loc.evaluate(
    (el, wholeBox) => {
      type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number }
      type Rng = {
        selectNodeContents(n: unknown): void
        selectNode(n: unknown): void
        getClientRects(): ArrayLike<Box>
      }
      type Node_ = {
        nodeType: number
        nodeValue: string | null
        childNodes: ArrayLike<Node_>
        parentElement: Node_ | null
        tagName: string
        ownerDocument: { createRange(): Rng }
        getBoundingClientRect(): Box
        checkVisibility?: (o?: { visibilityProperty?: boolean; contentVisibilityAuto?: boolean }) => boolean
      }
      // No DOM lib here: the nodes and the window are typed by the fields read.
      const styleOf = (n: unknown): Record<string, string> =>
        (globalThis as unknown as { getComputedStyle(n: unknown): Record<string, string> }).getComputedStyle(n)
      const e = el as unknown as Node_
      const box = e.getBoundingClientRect()
      if (
        box.width === 0 ||
        box.height === 0 ||
        (e.checkVisibility !== undefined &&
          !e.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }))
      )
        return { hidden: true as const }
      const replaced = ['img', 'svg', 'video', 'canvas', 'input', 'select', 'textarea', 'button', 'iframe']
      // Transparent is `transparent` or an alpha of 0 (`rgba(r, g, b, 0)`, `rgb(r g b / 0)`): a zero last channel of an opaque rgb() is not alpha.
      const clear = (c: string | undefined): boolean =>
        c === undefined ||
        c === 'transparent' ||
        /^rgba\([^,)]+,[^,)]+,[^,)]+,\s*0(\.0+)?\s*\)$/.test(c) ||
        /\/\s*0(\.0+)?%?\s*\)$/.test(c)
      const draws = (n: Node_): boolean => {
        const style = styleOf(n)
        return (
          replaced.includes(n.tagName.toLowerCase()) ||
          !clear(style['backgroundColor']) ||
          (style['backgroundImage'] ?? 'none') !== 'none' ||
          ['Top', 'Right', 'Bottom', 'Left'].some(
            (side) =>
              parseFloat(style[`border${side}Width`] ?? '0') > 0 &&
              !['none', 'hidden'].includes(style[`border${side}Style`] ?? 'none') &&
              !clear(style[`border${side}Color`]),
          )
        )
      }
      if (wholeBox || draws(e)) return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
      // The contents: the text's line boxes, and the boxes of descendants that draw something themselves. An unpainted
      // wrapper contributes only what it holds, never its own box.
      let left = Infinity
      let top = Infinity
      let right = -Infinity
      let bottom = -Infinity
      const add = (r: Box): void => {
        if (r.width === 0 && r.height === 0) return
        left = Math.min(left, r.left)
        top = Math.min(top, r.top)
        right = Math.max(right, r.right)
        bottom = Math.max(bottom, r.bottom)
      }
      const walk = (n: Node_): void => {
        for (const c of Array.from(n.childNodes)) {
          if (c.nodeType === 3) {
            if ((c.nodeValue ?? '').trim() === '') continue
            if (c.parentElement !== null && styleOf(c.parentElement)['visibility'] === 'hidden') continue
            const range = e.ownerDocument.createRange()
            range.selectNode(c)
            for (const r of Array.from(range.getClientRects())) add(r)
          } else if (c.nodeType === 1) {
            const style = styleOf(c)
            if (style['display'] === 'none') continue
            // A hidden element paints nothing itself, but a child may restore `visibility: visible`; a `display: contents`
            // element has no box. Either way only what it holds counts, so its children are still walked.
            if (style['visibility'] !== 'hidden' && style['display'] !== 'contents' && draws(c))
              add(c.getBoundingClientRect())
            else walk(c)
          }
        }
      }
      walk(e)
      if (left === Infinity) return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
      return { left, top, right, bottom }
    },
    boxOnly,
    { timeout: 2000 },
  )

/** What an element shows, by its kind; `state` says the text is a state, to be matched whole. */
export function shownOf(f: ElementFacts): { text: string; state: boolean; aria: AriaState | null } {
  if (f.tag === 'textarea' || (f.tag === 'input' && TEXT_INPUTS.has(f.type)))
    return { text: f.value, state: false, aria: null }
  if (f.tag === 'select') return { text: f.selected.join(', '), state: false, aria: null }
  if (f.tag === 'input' && (f.type === 'checkbox' || f.type === 'radio'))
    return { text: f.checked ? 'checked' : 'not checked', state: true, aria: null }
  return { text: f.text, state: false, aria: ariaStateOf(f.aria) }
}

/**
 * The state the page declares. Each family is answered by the nearest record (the element, its ancestors inside the control,
 * then its descendants) that declares that family, so an attribute of another family never hides it. `aria-current` other
 * than `false` or empty, and `aria-selected="true"`, are selected; an empty `aria-current` is false (WAI-ARIA: an empty
 * value takes the default). An absent attribute is never a negative.
 */
export function ariaStateOf(records: readonly AriaAttrs[]): AriaState {
  const out: AriaState = {}
  const sel = records.find((a) => a.current !== null || a.selected !== null)
  if (sel) {
    const cur = sel.current !== null && sel.current !== '' && sel.current !== 'false'
    out.selected = cur || sel.selected === 'true' ? 'selected' : 'not selected'
  }
  const pressed = records.find((a) => a.pressed !== null)?.pressed
  if (pressed === 'true') out.pressed = 'pressed'
  else if (pressed === 'false') out.pressed = 'not pressed'
  else if (pressed === 'mixed') out.pressed = 'mixed'
  const expanded = records.find((a) => a.expanded !== null)?.expanded
  if (expanded === 'true') out.expanded = 'expanded'
  else if (expanded === 'false') out.expanded = 'collapsed'
  return out
}

type Ref = { getByRef(ref: string): ReturnType<PwPage['locator']> }

/** What `settle` reads: the page's clock, its aria tree, and a label for each element that is `aria-busy="true"`. */
export interface Settling {
  waitForTimeout(ms: number): Promise<void>
  ariaSnapshot(): Promise<string>
  busy(): Promise<readonly string[]>
}

/**
 * Until two snapshots agree and no element is `aria-busy="true"`, at most 10 s (40 tries of 250 ms). Never `networkidle`:
 * the board's SSE never idles. At the bound a page whose content kept changing fails; one that is stable and only still busy
 * goes on, and the note says which elements stayed busy. Null when the page settled clean.
 */
export const settle = (page: Settling): Effect.Effect<string | null, PageError> =>
  Effect.gen(function* () {
    let last = ''
    let note: string | null = null
    for (let i = 0; i < 40; i++) {
      yield* pw(() => page.waitForTimeout(250))
      const now = yield* pw(() => page.ariaSnapshot()).pipe(Effect.orElseSucceed(() => ''))
      if (now !== '' && now === last) {
        // A count that fails is not "none busy".
        const busy = yield* pw(() => page.busy()).pipe(Effect.orElseSucceed(() => null))
        if (busy !== null && busy.length === 0) return null
        note =
          busy === null
            ? 'still aria-busy: its busy elements could not be counted'
            : `still aria-busy: ${busy.length} element${busy.length === 1 ? '' : 's'} (${busy.slice(0, 3).join(', ')})`
      } else note = null
      last = now
    }
    if (note === null)
      return yield* Effect.fail(
        new PageError({ message: 'the page never settled in 10 s: its content kept changing', unsettled: true }),
      )
    return note
  })

const settlingOf = (page: PwPage): Settling => ({
  waitForTimeout: (ms) => page.waitForTimeout(ms),
  ariaSnapshot: () => page.ariaSnapshot(),
  busy: () =>
    page.locator('[aria-busy="true"]').evaluateAll((els) =>
      els.map((el) => {
        const own =
          el.getAttribute('role') ?? `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''}`
        const anc = el.parentElement?.closest(
          'dialog, [role="dialog"], main, nav, header, footer, aside, [role="main"]',
        )
        if (!anc) return own
        const name = anc.getAttribute('role') ?? anc.tagName.toLowerCase()
        return `${own} in ${name}${anc.classList[0] ? `.${anc.classList[0]}` : ''}`
      }),
    ),
})

/** Runs in the page: the stylesheets the document uses, in its order, with `@import`s after their parent, and its origin. */
const USES_SCRIPT = `(() => {
  const uses = []
  const media = (m) => { try { return matchMedia(m || 'all').matches } catch { return true } }
  const imports = (sheet) => {
    let rules
    try { rules = sheet.cssRules } catch { return }
    for (const r of rules) {
      if (r.type !== CSSRule.IMPORT_RULE) continue
      if (!media(r.media && r.media.mediaText)) continue
      uses.push(new URL(r.href, sheet.href || document.baseURI).href)
      if (r.styleSheet) imports(r.styleSheet)
    }
  }
  for (const el of document.querySelectorAll('link[rel~="stylesheet"], style')) {
    if (el.localName === 'style') { if (el.sheet && media(el.media)) imports(el.sheet); continue }
    if (el.disabled || !media(el.media)) continue
    // An alternate sheet is applied only once script enabled it; until then its sheet is disabled.
    if (/(^|\\s)alternate(\\s|$)/i.test(el.rel) && el.sheet && el.sheet.disabled) continue
    uses.push(el.href)
    if (el.sheet) imports(el.sheet)
  }
  return { uses, origin: location.origin }
})()`

/**
 * The tab a `tab` step moves to: the newest page still open, the case's first one not counted. `pages` lists open pages in
 * the order they were created, so a closed one is already gone. Null when the page opened none.
 */
export function newestOpened<P>(pages: readonly P[], first: P): P | null {
  const others = pages.filter((p) => p !== first)
  return others.length === 0 ? null : (others[others.length - 1] ?? null)
}

/** How long a `tab` step waits for the tab the page opened: Playwright lists a popup only once its first navigation commits. */
export const TAB_BOUND_MS = 15_000

/** What `awaitOpened` reads: the open pages, the next page to be listed, and the URL of a tab that has asked for one. */
export interface TabWatch<P> {
  pages(): readonly P[]
  /** Resolves when a page is listed, rejects at `timeoutMs`. */
  nextPage(timeoutMs: number): Promise<P>
  /** The newest navigation of a page other than the first (any of its frames) still in flight; null when none. */
  pendingUrl(): string | null
}

/**
 * The tab a `tab` step moves to: one already listed is taken at once; otherwise wait up to `boundMs` for the next page.
 * The wait starts before `pages()` is read again, so a page that commits between the two reads is not missed. The failure
 * says whether no tab opened or one opened and never finished its first load.
 */
export const awaitOpened = <P>(watch: TabWatch<P>, first: P, boundMs: number): Effect.Effect<P, PageError> =>
  Effect.gen(function* () {
    const now = newestOpened(watch.pages(), first)
    if (now !== null) return now
    const next = watch.nextPage(boundMs).then(
      () => undefined,
      () => undefined,
    )
    const again = newestOpened(watch.pages(), first)
    if (again !== null) return again
    yield* Effect.promise(() => next)
    const after = newestOpened(watch.pages(), first)
    if (after !== null) return after
    const url = watch.pendingUrl()
    const within = `within ${boundMs / 1000} s`
    return yield* Effect.fail(
      new PageError({
        message:
          url === null
            ? `no tab was opened by the page ${within}`
            : `a tab opened (${url}) but its first load did not finish ${within}`,
      }),
    )
  })

/**
 * `current` is the page every method reads: the case's first page until a `tab` step, and again after an `open`. It dies
 * with the adapter, which `useCase` builds per case. Only a `tab` step moves it; a click that opens a tab leaves it where it
 * was. Known limit: a tab the page opens has the context's size, not the one an earlier `open … at` gave the first page.
 */
function adapt(first: PwPage): Page {
  let page = first
  // A tab the page opens is listed only once its first navigation commits, but its request is seen at once.
  // Only requests still in flight count: one that finished or failed is history. So is one whose page has closed: a page
  // that closes mid-navigation gets no requestfailed, so the request's end says nothing about its page's.
  const inFlight = new Map<object, { url: string; page: PwPage | null }>()
  const pendingUrl = (): string | null => {
    let url: string | null = null
    for (const e of inFlight.values()) if (e.page === null || !e.page.isClosed()) url = e.url
    return url
  }
  const context = first.context()
  context.on('request', (req) => {
    if (!req.isNavigationRequest()) return
    let owner: PwPage | null = null
    try {
      owner = req.frame().page()
    } catch {
      // A frame Playwright has not listed yet may throw: that is not the first page's.
    }
    // Any frame of the first page (an iframe too) is the first page's, not a new tab's.
    if (owner !== first) inFlight.set(req, { url: req.url(), page: owner })
  })
  const styles = styleRecorder<PwPage, object>()
  context.on('request', (req) => {
    if (req.resourceType() !== 'stylesheet') return
    try {
      const frame = req.frame()
      const owner = frame.page()
      if (frame !== owner.mainFrame()) return
      styles.request(owner, req, req.url(), req.redirectedFrom())
    } catch {
      // A frame Playwright has not listed yet may throw: the answer can only be null, never a wrong name.
    }
  })
  context.on('response', (res) => {
    const req = res.request()
    if (req.isNavigationRequest()) {
      try {
        const frame = req.frame()
        const owner = frame.page()
        if (frame === owner.mainFrame() && replacesDocument(res.status(), res.headers())) styles.navigated(owner)
      } catch {
        // See above.
      }
      return
    }
    styles.response(req, res.status(), res.headers()['content-type'], res.headers()['location'])
  })
  context.on('requestfailed', (req) => styles.failed(req))
  context.on('requestfinished', (req) => inFlight.delete(req))
  context.on('requestfailed', (req) => inFlight.delete(req))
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
    goto: (url) =>
      Effect.sync(() => {
        page = first
        inFlight.clear()
      }).pipe(
        Effect.andThen(pw(() => page.goto(url, { waitUntil: 'load', timeout: 120_000 }))),
        Effect.flatMap((response) =>
          settle(settlingOf(page)).pipe(Effect.map((note) => ({ note, status: response?.status() ?? null }))),
        ),
      ),
    unstyled: () =>
      Effect.gen(function* () {
        const at = page
        const doc = styles.document(at)
        const read = yield* pw(() => at.evaluate<{ uses: string[]; origin: string }>(USES_SCRIPT))
        if (styles.document(at) !== doc) {
          return yield* Effect.fail(
            new PageError({ message: 'the page navigated while its stylesheets were being read' }),
          )
        }
        return unstyledOf(styles.requests(at), read.uses, read.origin)
      }),
    setViewport: (width, height) => pw(() => page.setViewportSize({ width, height })),
    snapshot: () => pw(() => page.ariaSnapshot({ mode: 'ai' } as never)),
    url: () => page.url(),
    text: () => pw(() => page.evaluate<string>('document.body?.innerText ?? ""')),
    shown: (ref) =>
      Effect.gen(function* () {
        const loc = locate(ref)
        const facts = yield* pw(() => elementFacts(loc))
        const href = yield* pw(() => loc.getAttribute('href', { timeout: 2000 })).pipe(Effect.orElseSucceed(() => null))
        const { text, state, aria } = shownOf(facts)
        return { text: norm(text), href: href ?? '', state, aria }
      }),
    seen: (ref, box) => pw(() => seenOf(locate(ref), box === true)),
    // `clientWidth` leaves out the scrollbar, where `innerWidth` includes it: a long page's right-hand space is not off by it.
    window: () =>
      pw(() =>
        page.evaluate<{ width: number; height: number }>(
          '({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight })',
        ),
      ),
    act: (ref, action, value) =>
      Effect.gen(function* () {
        if (action === 'tab') {
          const opened = yield* awaitOpened(
            {
              pages: () => context.pages(),
              nextPage: (timeout) => context.waitForEvent('page', { timeout }),
              pendingUrl,
            },
            first,
            TAB_BOUND_MS,
          )
          page = opened
          yield* pw(() => page.waitForLoadState('load')).pipe(Effect.ignore)
          // Reaching the tab is the step; a page that stays busy (a loading state that never ends) is the next step's to judge.
          return yield* settle(settlingOf(page)).pipe(
            Effect.catch((e) => (e.unsettled ? Effect.succeed(null) : Effect.fail(e))),
          )
        }
        if (action === 'scroll') {
          if (ref === null) {
            const dy = value === 'up' ? -1 : 1
            yield* pw(() => page.evaluate(`window.scrollBy(0, ${dy} * window.innerHeight)`))
          } else yield* pw(() => locate(ref).scrollIntoViewIfNeeded())
          return yield* settle(settlingOf(page))
        }
        if (ref === null && action === 'press') {
          // A page-level key press (a shortcut) names no element: the key goes to the page.
          yield* pw(() => page.keyboard.press(value === '' ? 'Enter' : value))
          yield* pw(() => page.waitForLoadState('load')).pipe(Effect.ignore)
          return yield* settle(settlingOf(page))
        }
        if (ref === null) return yield* Effect.fail(new PageError({ message: `${action} needs an element` }))
        if (action === 'fill') yield* pw(() => locate(ref).fill(value))
        else if (action === 'press') yield* pw(() => locate(ref).press(value === '' ? 'Enter' : value))
        else if (action === 'hover') yield* pw(() => locate(ref).hover())
        else yield* click(ref)
        yield* pw(() => page.waitForLoadState('load')).pipe(Effect.ignore)
        return yield* settle(settlingOf(page))
      }),
    screenshot: () => pw(() => page.screenshot()).pipe(Effect.map((b) => new Uint8Array(b))),
    picture: (targets, opts) =>
      Effect.gen(function* () {
        // Handles go to the page as arguments; the scripts are typed by the DOM they read, so the call is untyped here.
        const run = <R>(fn: unknown, arg: unknown): Effect.Effect<R, PageError> =>
          pw(() => (page.evaluate as unknown as (f: unknown, a: unknown) => Promise<R>).call(page, fn, arg))
        // A ref that has gone answers quickly with no handle, not after Playwright's default locator timeout.
        const handles = yield* Effect.forEach(targets, (t) =>
          pw(() => locate(t.ref).elementHandle({ timeout: 1000 })).pipe(Effect.orElseSucceed(() => null)),
        )
        const present = handles.flatMap((h, i) => (h === null ? [] : [{ h, i }]))
        const taken = Effect.gen(function* () {
          const placed = yield* run<Placed>(
            PREPARE,
            present.map((p) => p.h),
          )
          const inWindow = placed.fits
          const offset = inWindow ? { x: 0, y: 0 } : { x: placed.scrollX, y: placed.scrollY }
          const measured: (Rect | null)[] = targets.map(() => null)
          for (const { h, i } of present) {
            const seen = yield* pw(() => seenOf(locate(targets[i]!.ref), targets[i]!.box === true)).pipe(
              Effect.orElseSucceed((): Seen => ({ hidden: true })),
            )
            if ('hidden' in seen) continue
            const clip = yield* run<Rect | null>(CLIP, { el: h, inWindow }).pipe(Effect.orElseSucceed(() => null))
            if (clip === null) continue
            const r = {
              left: Math.max(seen.left, clip.left),
              top: Math.max(seen.top, clip.top),
              right: Math.min(seen.right, clip.right),
              bottom: Math.min(seen.bottom, clip.bottom),
            }
            if (r.left >= r.right || r.top >= r.bottom) continue
            measured[i] = r
          }
          const png = new Uint8Array(yield* pw(() => page.screenshot({ fullPage: !inWindow })))
          // The picture's own size, from its header: `clientWidth` leaves out a scrollbar the picture has.
          const header = new DataView(png.buffer, png.byteOffset, png.byteLength)
          const width = header.getUint32(16) / placed.ratio
          const height = header.getUint32(20) / placed.ratio
          const size = { width, height }
          const view = {
            left: 0,
            top: 0,
            right: placed.width,
            bottom: placed.height,
          }
          return {
            png,
            width,
            height,
            window: placeIn(view, offset, size) ?? view,
            boxes: measured.map((r) => (r === null ? null : placeIn(r, offset, size))),
          }
        })
        return yield* taken.pipe(
          Effect.ensuring(pw(() => page.evaluate(opts?.restore === false ? FORGET : RESTORE)).pipe(Effect.ignore)),
        )
      }),
    // The case's own context: the next case's starts empty.
    addCookies: (cookies) => pw(() => page.context().addCookies(cookies.map((c) => ({ ...c })))),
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
