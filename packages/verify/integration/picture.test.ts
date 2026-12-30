/**
 * `Page.picture` in a real Chromium (#1998): an element below the fold is in the picture, its box is where it is there to
 * 1 px, two elements further apart than a window give a whole-page picture, and the scroll is where it was.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/picture.test.ts`.
 */
import { inflateSync } from 'node:zlib'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '../src/playwright.ts'
import type { Page } from '../src/ports.ts'

const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))

const HTML = `<!doctype html><title>p</title><style>
body{margin:0} .gap{height:2400px} h2{margin:0;height:40px;width:300px;background:#cde}
</style><h2 id="top">Top</h2><div class="gap"></div><h2 id="middle">Middle</h2><div class="gap"></div><h2 id="bottom">Bottom</h2>
<h3 id="n" style="position:fixed;top:0;right:0;margin:0">Scrolls 0</h3>
<script>
var n = 0
addEventListener('scroll', function () { n++; document.getElementById('n').textContent = 'Scrolls ' + n })
addEventListener('load', function () { scrollTo(0, 100); setTimeout(function () { n = 0; document.getElementById('n').textContent = 'Scrolls 0' }, 300) })
</script>`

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

/** The PNG's pixels as [r, g, b] at (x, y), in device pixels: decoded here so a test sees the picture and not its header. */
const pixelAt = (png: Uint8Array, x: number, y: number): [number, number, number] => {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const width = v.getUint32(16)
  const height = v.getUint32(20)
  const bpp = v.getUint8(25) === 6 ? 4 : 3
  const chunks: Uint8Array[] = []
  for (let o = 8; o < png.length;) {
    const len = v.getUint32(o)
    if (String.fromCharCode(...png.subarray(o + 4, o + 8)) === 'IDAT') chunks.push(png.subarray(o + 8, o + 8 + len))
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(chunks))
  const stride = width * bpp
  const rows: Uint8Array[] = []
  for (let r = 0; r < height; r++) {
    const f = raw[r * (stride + 1)]!
    const line = Uint8Array.from(raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1)))
    const up = r === 0 ? new Uint8Array(stride) : rows[r - 1]!
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp]! : 0
      const b = up[i]!
      const c = i >= bpp ? up[i - bpp]! : 0
      const pa = Math.abs(b - c)
      const pb = Math.abs(a - c)
      const pc = Math.abs(a + b - 2 * c)
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      line[i] = (line[i]! + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? paeth : 0)) & 255
    }
    rows.push(line)
  }
  const row = rows[y]!
  return [row[x * bpp]!, row[x * bpp + 1]!, row[x * bpp + 2]!]
}

/** Whether the picture, at the CSS pixel (x, y) and given the page's device pixel ratio, is the headings' colour #cde. */
const isHeadingColour = (png: Uint8Array, ratio: number, x: number, y: number): boolean => {
  const [r, g, b] = pixelAt(png, Math.floor(x * ratio), Math.floor(y * ratio))
  return r === 0xcc && g === 0xdd && b === 0xee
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
              // The page scrolls itself to y=100 on load and zeroes its counter after that.
              yield* Effect.sleep('600 millis')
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
        // The page starts scrolled to y=100: it must come back to 100, not to 0.
        const before = yield* page.seen(bottom)
        const pic = yield* page.picture([{ ref: bottom }])
        const after = yield* page.seen(bottom)
        return { pic, win, before, after }
      }),
    )
    const box = r.pic.boxes[0]
    expect(box).not.toBeNull()
    expect(r.pic.height).toBe(r.win.height)
    // `nearest` brings it to the bottom edge of the window; it is 40 px tall and 300 wide.
    expect(Math.abs(box!.bottom - r.win.height)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.bottom - box!.top - 40)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.right - box!.left - 300)).toBeLessThanOrEqual(1)
    // The pixels: the heading's colour inside the box, and the page's white just above it.
    const ratio = sizeOf(r.pic.png).height / r.pic.height
    const mid = { x: (box!.left + box!.right) / 2, y: (box!.top + box!.bottom) / 2 }
    expect(isHeadingColour(r.pic.png, ratio, mid.x, mid.y)).toBe(true)
    expect(isHeadingColour(r.pic.png, ratio, mid.x, box!.top - 5)).toBe(false)
    // Back exactly where it was (window at y=100), not at zero and not near it.
    expect('hidden' in r.before || 'hidden' in r.after).toBe(false)
    expect(r.after).toEqual(r.before)
  })

  it('an element already wholly in the window is not scrolled to, not even for a moment', async () => {
    const r = await inPage((page) =>
      Effect.gen(function* () {
        const snapshot = yield* page.snapshot()
        // The counter is fixed to the window's corner: wholly in view, so nothing may scroll.
        const counter = refOf(snapshot, 'Scrolls \\d+')
        yield* page.picture([{ ref: counter }])
        yield* Effect.sleep('300 millis')
        return yield* page.snapshot()
      }),
    )
    // No scroll event ran: an element wholly in view was left alone.
    expect(r).toContain('Scrolls 0')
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
    // The pixels of the whole-page picture: the heading's colour in each box, in document coordinates.
    const ratio = sizeOf(r.pic.png).height / r.pic.height
    for (const b of r.pic.boxes) {
      expect(isHeadingColour(r.pic.png, ratio, (b!.left + b!.right) / 2, (b!.top + b!.bottom) / 2)).toBe(true)
    }
  })

  it('a ref that has gone has no box, and the picture is still taken', async () => {
    const r = await inPage((page) => page.picture([{ ref: 'e9999' }]))
    expect(r.boxes).toEqual([null])
    expect(r.png.length).toBeGreaterThan(0)
  })
})
