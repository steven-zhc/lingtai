/**
 * `Page.picture` in a real Chromium (#1998): an element below the fold is in the picture, its box is where it is there to
 * 1 px, two elements further apart than a window give a whole-page picture, and the scroll is where it was.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/picture.test.ts`.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '../src/playwright.ts'
import type { Page } from '../src/ports.ts'

const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))

const HTML = `<!doctype html><title>p</title><style>
body{margin:0} .gap{height:2400px} h2{margin:0;height:40px;width:300px;background:#cde}
</style><h2 id="top">Top</h2><div class="gap"></div><h2 id="middle">Middle</h2><div class="gap"></div><h2 id="bottom">Bottom</h2>`

const refOf = (snapshot: string, name: string): string => {
  const m = new RegExp(`heading "${name}"[^\\n]*\\[ref=([a-z0-9]+)\\]`).exec(snapshot)
  if (m === null) throw new Error(`no ${name} in ${snapshot}`)
  return m[1]!
}

/** The PNG's own size, from its header. */
const sizeOf = (png: Uint8Array) => {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: v.getUint32(16), height: v.getUint32(20) }
}

describe.skipIf(!chromiumInstalled)('Page.picture in a real browser', () => {
  const inPage = <A>(body: (page: Page) => Effect.Effect<A, unknown>): Promise<A> =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          const r = yield* browser.useCase('picture', (page) =>
            Effect.gen(function* () {
              yield* page.goto(`data:text/html,${encodeURIComponent(HTML)}`)
              return yield* body(page)
            }).pipe(Effect.orDie),
          )
          return r.value
        }),
      ),
    )

  it('an element below the fold is in the picture, at its place there to 1 px, and the scroll is put back', async () => {
    const r = await inPage((page) =>
      Effect.gen(function* () {
        const snapshot = yield* page.snapshot()
        const bottom = refOf(snapshot, 'Bottom')
        const win = yield* page.window()
        const pic = yield* page.picture([{ ref: bottom }])
        const after = yield* page.seen(bottom)
        return { pic, win, after }
      }),
    )
    const box = r.pic.boxes[0]
    expect(box).not.toBeNull()
    expect(r.pic.height).toBe(r.win.height)
    // `nearest` brings it to the bottom edge of the window; it is 40 px tall and 300 wide.
    expect(Math.abs(box!.bottom - r.win.height)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.bottom - box!.top - 40)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.right - box!.left - 300)).toBeLessThanOrEqual(1)
    expect(sizeOf(r.pic.png).height).toBeGreaterThan(0)
    // Back where it was: the element is below the fold again, so `seen` places it outside the window.
    expect('hidden' in r.after ? false : r.after.top > r.win.height).toBe(true)
  })

  it('an element already wholly in the window is not scrolled to', async () => {
    const scrollY = await inPage((page) =>
      Effect.gen(function* () {
        const top = refOf(yield* page.snapshot(), 'Top')
        yield* page.picture([{ ref: top }])
        return yield* page.seen(top)
      }),
    )
    expect(scrollY).toMatchObject({ top: 0 })
  })

  it('two elements further apart than a window give a whole-page picture, boxes at their place in the document', async () => {
    const r = await inPage((page) =>
      Effect.gen(function* () {
        const snapshot = yield* page.snapshot()
        const win = yield* page.window()
        const pic = yield* page.picture([{ ref: refOf(snapshot, 'Top') }, { ref: refOf(snapshot, 'Bottom') }])
        return { pic, win }
      }),
    )
    expect(r.pic.height).toBeGreaterThan(r.win.height * 3)
    expect(r.pic.boxes[0]).not.toBeNull()
    expect(r.pic.boxes[1]).not.toBeNull()
    // The document is 40 + 2400 + 40 + 2400 + 40 tall: the last heading is at 4880.
    expect(Math.abs(r.pic.boxes[1]!.top - 4880)).toBeLessThanOrEqual(1)
    expect(Math.abs(r.pic.boxes[0]!.top)).toBeLessThanOrEqual(1)
  })

  it('a ref that has gone has no box, and the picture is still taken', async () => {
    const r = await inPage((page) => page.picture([{ ref: 'e9999' }]))
    expect(r.boxes).toEqual([null])
    expect(r.png.length).toBeGreaterThan(0)
  })
})
