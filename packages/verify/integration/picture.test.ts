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

/**
 * The page counts every scroll it is asked for, by wrapping the calls that scroll, so a scroll that is undone before the
 * next frame (and so fires no `scroll` event) is still seen. `start` is where the window is put on load: 0 is the page's own.
 */
const html = (start: number): string => `<!doctype html><title>p</title><style>
body{margin:0} .gap{height:2400px} h2{margin:0;height:40px;width:300px;background:#cde;color:#cde}
</style><h2 id="top">Top</h2><div class="gap"></div><h2 id="middle">Middle</h2><div class="gap"></div><h2 id="bottom">Bottom</h2>
<h3 id="n" style="position:fixed;top:0;right:0;margin:0">Scrolls 0</h3>
<script>
var n = 0
function bump () { n++; document.getElementById('n').textContent = 'Scrolls ' + n }
// A call counts only when it moves something: a scrollTo to where the page already is scrolls nothing.
function pos () {
  var p = [scrollX, scrollY]
  document.querySelectorAll('*').forEach(function (e) { p.push(e.scrollLeft, e.scrollTop) })
  return p.join()
}
function counted (orig, self) {
  return function () {
    var before = pos()
    var r = orig.apply(self || this, arguments)
    if (pos() !== before) bump()
    return r
  }
}
Element.prototype.scrollIntoView = counted(Element.prototype.scrollIntoView)
Element.prototype.scrollTo = counted(Element.prototype.scrollTo)
var wt = window.scrollTo
window.scrollTo = counted(wt, window)
addEventListener('load', function () {
  ${start === 0 ? '' : `wt.call(window, 0, ${start});`}
  setTimeout(function () { n = 0; document.getElementById('n').textContent = 'Scrolls 0' }, 300)
})
</script>`

const refOf = (snapshot: string, name: string): string => {
  const m = new RegExp(`(?:heading|button) "${name}"[^\\n]*\\[ref=([a-z0-9]+)\\]`).exec(snapshot)
  if (m === null) throw new Error(`no ${name} in ${snapshot}`)
  return m[1]!
}

/** The PNG's own size, from its header. */
const sizeOf = (png: Uint8Array) => {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: v.getUint32(16), height: v.getUint32(20) }
}

/** The PNG decoded once: its rows of bytes and bytes per pixel, in device pixels, so a test sees the picture and not its header. */
const decode = (png: Uint8Array) => {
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
  return { width, height, bpp, rows }
}

/** Whether the decoded picture has the headings' colour #cde at the device pixel (x, y). */
const isHeading = (d: ReturnType<typeof decode>, x: number, y: number): boolean => {
  const row = d.rows[y]
  if (row === undefined || x < 0 || x >= d.width) return false
  return row[x * d.bpp] === 0xcc && row[x * d.bpp + 1] === 0xdd && row[x * d.bpp + 2] === 0xee
}

/**
 * The extent of the heading colour around the CSS point (x, y), in CSS pixels, found by walking the picture's pixels
 * outwards in each direction: the rectangle the picture really has there, to compare with a box's edges.
 */
const painted = (png: Uint8Array, ratio: number, x: number, y: number) => {
  const d = decode(png)
  const px = Math.floor(x * ratio)
  const py = Math.floor(y * ratio)
  if (!isHeading(d, px, py)) return null
  let l = px
  while (isHeading(d, l - 1, py)) l--
  let r = px
  while (isHeading(d, r + 1, py)) r++
  let t = py
  while (isHeading(d, px, t - 1)) t--
  let b = py
  while (isHeading(d, px, b + 1)) b++
  return { left: l / ratio, top: t / ratio, right: (r + 1) / ratio, bottom: (b + 1) / ratio }
}

/** A box's four edges are the painted rectangle's, to 1 CSS px. */
const expectBoxIsPainted = (
  png: Uint8Array,
  ratio: number,
  box: { left: number; top: number; right: number; bottom: number },
) => {
  const p = painted(png, ratio, (box.left + box.right) / 2, (box.top + box.bottom) / 2)
  expect(p).not.toBeNull()
  for (const k of ['left', 'top', 'right', 'bottom'] as const) {
    expect(Math.abs(p![k] - box[k])).toBeLessThanOrEqual(1)
  }
}

describe.skipIf(!chromiumInstalled)('Page.picture in a real browser', () => {
  const inPage = <A>(body: (page: Page) => Effect.Effect<A, unknown>, doc: string = html(100)): Promise<A> =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          const r = yield* browser.useCase('picture', (page) =>
            Effect.gen(function* () {
              yield* page.goto(`data:text/html,${encodeURIComponent(doc)}`)
              // The page may scroll itself on load and zeroes its counter after that.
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
    // The pixels: the painted rectangle around the box's middle has the box's four edges, to 1 px.
    const ratio = sizeOf(r.pic.png).height / r.pic.height
    expectBoxIsPainted(r.pic.png, ratio, box!)
    // Back exactly where it was (window at y=100), not at zero and not near it.
    expect('hidden' in r.before || 'hidden' in r.after).toBe(false)
    expect(r.after).toEqual(r.before)
  })

  it('a picture taken before an act, with restore false, leaves the page scrolled and boxes a button the click removes', async () => {
    const doc = `<!doctype html><title>p</title><p>page</p><div style="height:2400px"></div>
<button id="go" onclick="this.remove()">Remove me</button><div style="height:400px"></div>`
    const r = await inPage(
      (page) =>
        Effect.gen(function* () {
          const snapshot = yield* page.snapshot()
          const go = refOf(snapshot, 'Remove me')
          const pic = yield* page.picture([{ ref: go }], { restore: false })
          const scrolled = yield* page.seen(go)
          const win = yield* page.window()
          yield* page.act(go, 'click', '')
          const after = yield* page.snapshot()
          return { pic, scrolled, win, gone: !JSON.stringify(after).includes('Remove me') }
        }),
      doc,
    )
    // The button was below the fold: it is scrolled to, and stays where the picture put it.
    expect(r.pic.boxes[0]).not.toBeNull()
    // Seen relative to the window: it is inside it only because the page stayed scrolled (not restored to the top).
    if ('hidden' in r.scrolled) throw new Error('hidden')
    expect(r.scrolled.top).toBeGreaterThanOrEqual(0)
    expect(r.scrolled.bottom).toBeLessThanOrEqual(r.win.height)
    // The click took it off the page, and `before` still has it boxed.
    expect(r.gone).toBe(true)
  })

  it.each([0, 100])('the window is put back where it was (y=%i), and the target is seen as before', async (start) => {
    const r = await inPage(
      (page) =>
        Effect.gen(function* () {
          const snapshot = yield* page.snapshot()
          const bottom = refOf(snapshot, 'Bottom')
          const top = refOf(snapshot, 'Top')
          const before = [yield* page.seen(bottom), yield* page.seen(top)]
          yield* page.picture([{ ref: bottom }])
          const after = [yield* page.seen(bottom), yield* page.seen(top)]
          return { before, after }
        }),
      html(start),
    )
    expect(r.after).toEqual(r.before)
  })

  it('an element already wholly in the window is not scrolled to, not even for a moment', async () => {
    const r = await inPage((page) =>
      Effect.gen(function* () {
        const snapshot = yield* page.snapshot()
        // The counter is fixed to the window's corner: wholly in view, so no scroll call of any kind may be made,
        // including one that is undone at once and fires no scroll event.
        const counter = refOf(snapshot, 'Scrolls \\d+')
        yield* page.picture([{ ref: counter }])
        yield* Effect.sleep('300 millis')
        return yield* page.snapshot()
      }),
    )
    expect(r).toContain('Scrolls 0')
  })

  it('a fixed button outside a scrolling body is still wholly in the window, and has a box', async () => {
    const doc = `<!doctype html><title>f</title><style>html{overflow:hidden} body{margin:0;height:200px;overflow:auto}
      button{position:fixed;top:300px;left:20px;width:120px;height:40px;background:#cde;color:#cde;border:0}</style>
      <p>x</p><button id="b">Fixed</button>`
    const r = await inPage(
      (page) =>
        Effect.gen(function* () {
          const snapshot = yield* page.snapshot()
          return yield* page.picture([{ ref: /button "Fixed"[^\n]*\[ref=([a-z0-9]+)\]/.exec(snapshot)![1]! }])
        }),
      doc,
    )
    const box = r.boxes[0]
    expect(box).not.toBeNull()
    expect(Math.abs(box!.top - 300)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.bottom - 340)).toBeLessThanOrEqual(1)
    expectBoxIsPainted(r.png, sizeOf(r.png).height / r.height, box!)
  })

  it('a fixed button inside a scaled, clipping container keeps its box (clip and layout offsets share one space)', async () => {
    const doc = `<!doctype html><title>s</title><style>body{margin:0}
      #c{width:100px;height:100px;overflow:hidden;scale:2;transform-origin:0 0}
      button{position:fixed;left:60px;top:10px;width:20px;height:20px;padding:0;border:0;background:#cde;color:#cde}</style>
      <div id="c"><button>Scaled</button></div>`
    const r = await inPage(
      (page) =>
        Effect.gen(function* () {
          const snapshot = yield* page.snapshot()
          return yield* page.picture([{ ref: /button "Scaled"[^\n]*\[ref=([a-z0-9]+)\]/.exec(snapshot)![1]! }])
        }),
      doc,
    )
    const box = r.boxes[0]
    expect(box).not.toBeNull()
    expect(Math.abs(box!.left - 120)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.right - 160)).toBeLessThanOrEqual(1)
  })

  it('a fixed button visible inside a rotated, bordered, clipping container keeps its box', async () => {
    const doc = `<!doctype html><title>r</title><style>body{margin:0}
      #c{position:absolute;left:200px;top:0;width:100px;height:200px;border-left:20px solid #000;overflow:hidden;transform:rotate(90deg);transform-origin:0 0}
      button{position:fixed;left:20px;top:170px;width:10px;height:5px;padding:0;border:0;background:#cde;color:#cde}</style>
      <div id="c"><button>Rot</button></div>`
    const r = await inPage(
      (page) =>
        Effect.gen(function* () {
          const snapshot = yield* page.snapshot()
          return yield* page.picture([{ ref: /button "Rot"[^\n]*\[ref=([a-z0-9]+)\]/.exec(snapshot)![1]! }])
        }),
      doc,
    )
    const box = r.boxes[0]
    expect(box).not.toBeNull()
    expect(Math.abs(box!.left - 25)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.top - 40)).toBeLessThanOrEqual(1)
  })

  it('a fixed button wholly outside a rotated, bordered, clipping container has no box', async () => {
    const doc = `<!doctype html><title>h</title><style>body{margin:0}
      #c{position:absolute;left:200px;top:0;width:100px;height:200px;border-left:20px solid #000;overflow:hidden;transform:rotate(90deg);transform-origin:0 0}
      button{position:fixed;left:-15px;top:170px;width:10px;height:5px;padding:0;border:0;background:#cde;color:#cde}</style>
      <div id="c"><button>Gone</button></div>`
    const r = await inPage(
      (page) =>
        Effect.gen(function* () {
          const snapshot = yield* page.snapshot()
          return yield* page.picture([{ ref: /button "Gone"[^\n]*\[ref=([a-z0-9]+)\]/.exec(snapshot)![1]! }])
        }),
      doc,
    )
    expect(r.boxes).toEqual([null])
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
    // The pixels of the whole-page picture: each box is the painted rectangle, edge for edge, in document coordinates.
    const ratio = sizeOf(r.pic.png).height / r.pic.height
    for (const b of r.pic.boxes) expectBoxIsPainted(r.pic.png, ratio, b!)
  })

  it('a ref that has gone has no box, and the picture is still taken', async () => {
    const r = await inPage((page) => page.picture([{ ref: 'e9999' }]))
    expect(r.boxes).toEqual([null])
    expect(r.png.length).toBeGreaterThan(0)
  })
})
