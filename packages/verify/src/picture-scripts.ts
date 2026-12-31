/**
 * The functions `Page.picture` runs in the browser (#1998). Each is self-contained, because Playwright serialises it: no
 * closure, no import. There is no DOM lib here, so what they touch is typed by the fields read.
 */

type Box = { left: number; top: number; right: number; bottom: number }
type El = {
  getBoundingClientRect(): Box
  parentElement: El | null
  clientLeft: number
  clientTop: number
  clientWidth: number
  clientHeight: number
  offsetWidth: number
  offsetHeight: number
  scrollLeft: number
  scrollTop: number
  scrollTo(o: { left: number; top: number; behavior: 'instant' }): void
  scrollIntoView(o: { block: 'nearest'; inline: 'nearest'; behavior: 'instant' }): void
}
type Win = {
  document: { documentElement: El & { clientWidth: number; clientHeight: number }; body: El | null }
  getComputedStyle(e: El): {
    overflowX: string
    overflowY: string
    position: string
    transform: string
    translate: string
    rotate: string
    scale: string
    filter: string
    perspective: string
    contain: string
    willChange: string
    backdropFilter: string
  }
  scrollX: number
  scrollY: number
  devicePixelRatio: number
  scrollTo(o: { left: number; top: number; behavior: 'instant' }): void
  __lingtaiScroll?: { el: El | null; left: number; top: number }[]
}

/** What the page looks like once the elements have been brought in. */
export interface Placed {
  /** Every element is wholly inside the window and inside what clips it. */
  readonly fits: boolean
  readonly scrollX: number
  readonly scrollY: number
  readonly width: number
  readonly height: number
  readonly ratio: number
}

/**
 * Scrolls the elements that are not wholly in view, and only those: one already wholly in the window is left alone, because
 * a menu that closes when the page scrolls would be gone for the next step. `behavior: 'instant'`, so a page with
 * `scroll-behavior: smooth` does not animate and leave the measurements mid-scroll. What it moved is remembered for `RESTORE`.
 */
export const PREPARE = (els: El[]): Placed => {
  const w = globalThis as unknown as Win
  const doc = w.document.documentElement
  // The ancestors whose overflow clips `e`: those of its containing-block chain, not of its DOM parents. A fixed element
  // escapes every overflow up to an ancestor that makes a containing block for fixed ones (a transform, a filter, ...); an
  // absolute one escapes those that are not positioned. The body is one only when the root's overflow is not visible:
  // otherwise its overflow went to the viewport and the window is what scrolls.
  const root = w.getComputedStyle(doc)
  const bodyOwn = !(root.overflowX === 'visible' && root.overflowY === 'visible')
  // The padding box of `p` in viewport coordinates, exactly where the transforms up the chain are affine: the linear part of
  // every transform (transform, rotate, scale) is multiplied out, and the padding quad's corners (the border box less its
  // border and scrollbar insets, about the box's centre, which an affine map keeps) go through it. A rotation by a quarter
  // turn moves the insets to the other axes, and that is followed. Only where a 3D transform or perspective makes the map
  // non-affine is the bounding rectangle returned, and that is a superset: the caller then keeps what it should drop.
  const padBox = (p: El): Box => {
    const b = p.getBoundingClientRect()
    type M = [number, number, number, number]
    const mul = (x: M, y: M): M => [
      x[0] * y[0] + x[2] * y[1],
      x[1] * y[0] + x[3] * y[1],
      x[0] * y[2] + x[2] * y[3],
      x[1] * y[2] + x[3] * y[3],
    ]
    let l: M = [1, 0, 0, 1]
    for (let q: El | null = p; q !== null; q = q.parentElement) {
      const s = w.getComputedStyle(q)
      if (s.perspective !== 'none') return b
      let m: M = [1, 0, 0, 1]
      if (s.rotate !== 'none') {
        const r = /^(-?[\d.]+(?:e[+-]?\d+)?)(deg|rad|turn|grad)$/.exec(s.rotate)
        if (r === null) return b
        const f = { deg: Math.PI / 180, rad: 1, turn: 2 * Math.PI, grad: Math.PI / 200 }[r[2] as 'deg']
        const t = Number(r[1]) * f
        m = mul(m, [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t)])
      }
      if (s.scale !== 'none') {
        const v = s.scale.split(' ').map(Number)
        if (v.length > 2 || v.some((n) => Number.isNaN(n))) return b
        m = mul(m, [v[0]!, 0, 0, v[1] ?? v[0]!])
      }
      if (s.transform !== 'none') {
        const t = /^matrix(3d)?\(([^)]*)\)$/.exec(s.transform)
        if (t === null) return b
        const v = t[2]!.split(',').map(Number)
        m = mul(m, t[1] === undefined ? [v[0]!, v[1]!, v[2]!, v[3]!] : [v[0]!, v[1]!, v[4]!, v[5]!])
      }
      l = mul(m, l)
    }
    const W = p.offsetWidth
    const H = p.offsetHeight
    const hw = W / 2
    const hh = H / 2
    const map = (x: number, y: number) => ({ x: l[0] * x + l[2] * y, y: l[1] * x + l[3] * y })
    const extent = (xs: number[], ys: number[]) => {
      const pts = xs.flatMap((x) => ys.map((y) => map(x, y)))
      return {
        lo: { x: Math.min(...pts.map((q) => q.x)), y: Math.min(...pts.map((q) => q.y)) },
        hi: { x: Math.max(...pts.map((q) => q.x)), y: Math.max(...pts.map((q) => q.y)) },
      }
    }
    const whole = extent([-hw, hw], [-hh, hh])
    const pad = extent(
      [-hw + p.clientLeft, hw - (W - p.clientLeft - p.clientWidth)],
      [-hh + p.clientTop, hh - (H - p.clientTop - p.clientHeight)],
    )
    // What the bounding rectangle has beyond the linear prediction (a zoom): a factor per viewport axis.
    const zx = whole.hi.x - whole.lo.x > 0 ? (b.right - b.left) / (whole.hi.x - whole.lo.x) : 1
    const zy = whole.hi.y - whole.lo.y > 0 ? (b.bottom - b.top) / (whole.hi.y - whole.lo.y) : 1
    const cx = (b.left + b.right) / 2
    const cy = (b.top + b.bottom) / 2
    return {
      left: cx + pad.lo.x * zx,
      top: cy + pad.lo.y * zy,
      right: cx + pad.hi.x * zx,
      bottom: cy + pad.hi.y * zy,
    }
  }
  const scrollers = (e: El): { el: El; x: boolean; y: boolean }[] => {
    const out: { el: El; x: boolean; y: boolean }[] = []
    let cur = e
    for (let p = e.parentElement; p !== null && p !== doc; p = p.parentElement) {
      const s = w.getComputedStyle(p)
      const fixedBlock =
        s.transform !== 'none' ||
        s.translate !== 'none' ||
        s.rotate !== 'none' ||
        s.scale !== 'none' ||
        s.filter !== 'none' ||
        s.perspective !== 'none' ||
        s.backdropFilter !== 'none' ||
        /paint|layout|strict|content/.test(s.contain) ||
        /transform|perspective|filter/.test(s.willChange)
      const pos = w.getComputedStyle(cur).position
      if (pos === 'fixed' && !fixedBlock) continue
      if (pos === 'absolute' && s.position === 'static' && !fixedBlock) continue
      cur = p
      if (p === w.document.body && !bodyOwn) continue
      const x = /auto|scroll|hidden|overlay|clip/.test(s.overflowX)
      const y = /auto|scroll|hidden|overlay|clip/.test(s.overflowY)
      if (x || y) out.push({ el: p, x, y })
    }
    return out
  }
  const inside = (r: Box, c: Box): boolean =>
    r.left >= c.left && r.top >= c.top && r.right <= c.right && r.bottom <= c.bottom
  const window_ = (): Box => ({ left: 0, top: 0, right: doc.clientWidth, bottom: doc.clientHeight })
  const wholly = (e: El): boolean => {
    const r = e.getBoundingClientRect()
    return (
      inside(r, window_()) &&
      scrollers(e).every(({ el: p, x, y }) => {
        const b = padBox(p)
        return inside(r, {
          left: x ? b.left : -Infinity,
          top: y ? b.top : -Infinity,
          right: x ? b.right : Infinity,
          bottom: y ? b.bottom : Infinity,
        })
      })
    )
  }
  const saved: { el: El | null; left: number; top: number }[] = [{ el: null, left: w.scrollX, top: w.scrollY }]
  for (const e of els) {
    if (wholly(e)) continue
    for (const { el: p } of scrollers(e)) {
      if (!saved.some((s) => s.el === p)) saved.push({ el: p, left: p.scrollLeft, top: p.scrollTop })
    }
    e.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }
  w.__lingtaiScroll = saved
  return {
    fits: els.every(wholly),
    scrollX: w.scrollX,
    scrollY: w.scrollY,
    width: doc.clientWidth,
    height: doc.clientHeight,
    ratio: w.devicePixelRatio,
  }
}

/** Forgets what `PREPARE` recorded, leaving the page where it scrolled to: for a picture taken before an act. */
export const FORGET = (): void => {
  delete (globalThis as unknown as Win).__lingtaiScroll
}

/** Puts every scroll position `PREPARE` recorded back, containers first, then the window. */
export const RESTORE = (): void => {
  const w = globalThis as unknown as Win
  const saved = w.__lingtaiScroll ?? []
  delete w.__lingtaiScroll
  for (const s of [...saved].reverse()) {
    if (s.el === null) w.scrollTo({ left: s.left, top: s.top, behavior: 'instant' })
    else s.el.scrollTo({ left: s.left, top: s.top, behavior: 'instant' })
  }
}

/**
 * The part of the page an element can be seen in: what the containers that clip it let through, and for a window picture
 * the window too. In viewport coordinates, as `getBoundingClientRect` has them; null when nothing is left.
 */
export const CLIP = (arg: { el: El; inWindow: boolean }): Box | null => {
  const w = globalThis as unknown as Win
  const doc = w.document.documentElement
  let c: Box = arg.inWindow
    ? { left: 0, top: 0, right: doc.clientWidth, bottom: doc.clientHeight }
    : { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  // The ancestors whose overflow clips `e`: those of its containing-block chain, not of its DOM parents. A fixed element
  // escapes every overflow up to an ancestor that makes a containing block for fixed ones (a transform, a filter, ...); an
  // absolute one escapes those that are not positioned. The body is one only when the root's overflow is not visible:
  // otherwise its overflow went to the viewport and the window is what scrolls.
  const root = w.getComputedStyle(doc)
  const bodyOwn = !(root.overflowX === 'visible' && root.overflowY === 'visible')
  // The padding box of `p` in viewport coordinates, exactly where the transforms up the chain are affine: the linear part of
  // every transform (transform, rotate, scale) is multiplied out, and the padding quad's corners (the border box less its
  // border and scrollbar insets, about the box's centre, which an affine map keeps) go through it. A rotation by a quarter
  // turn moves the insets to the other axes, and that is followed. Only where a 3D transform or perspective makes the map
  // non-affine is the bounding rectangle returned, and that is a superset: the caller then keeps what it should drop.
  const padBox = (p: El): Box => {
    const b = p.getBoundingClientRect()
    type M = [number, number, number, number]
    const mul = (x: M, y: M): M => [
      x[0] * y[0] + x[2] * y[1],
      x[1] * y[0] + x[3] * y[1],
      x[0] * y[2] + x[2] * y[3],
      x[1] * y[2] + x[3] * y[3],
    ]
    let l: M = [1, 0, 0, 1]
    for (let q: El | null = p; q !== null; q = q.parentElement) {
      const s = w.getComputedStyle(q)
      if (s.perspective !== 'none') return b
      let m: M = [1, 0, 0, 1]
      if (s.rotate !== 'none') {
        const r = /^(-?[\d.]+(?:e[+-]?\d+)?)(deg|rad|turn|grad)$/.exec(s.rotate)
        if (r === null) return b
        const f = { deg: Math.PI / 180, rad: 1, turn: 2 * Math.PI, grad: Math.PI / 200 }[r[2] as 'deg']
        const t = Number(r[1]) * f
        m = mul(m, [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t)])
      }
      if (s.scale !== 'none') {
        const v = s.scale.split(' ').map(Number)
        if (v.length > 2 || v.some((n) => Number.isNaN(n))) return b
        m = mul(m, [v[0]!, 0, 0, v[1] ?? v[0]!])
      }
      if (s.transform !== 'none') {
        const t = /^matrix(3d)?\(([^)]*)\)$/.exec(s.transform)
        if (t === null) return b
        const v = t[2]!.split(',').map(Number)
        m = mul(m, t[1] === undefined ? [v[0]!, v[1]!, v[2]!, v[3]!] : [v[0]!, v[1]!, v[4]!, v[5]!])
      }
      l = mul(m, l)
    }
    const W = p.offsetWidth
    const H = p.offsetHeight
    const hw = W / 2
    const hh = H / 2
    const map = (x: number, y: number) => ({ x: l[0] * x + l[2] * y, y: l[1] * x + l[3] * y })
    const extent = (xs: number[], ys: number[]) => {
      const pts = xs.flatMap((x) => ys.map((y) => map(x, y)))
      return {
        lo: { x: Math.min(...pts.map((q) => q.x)), y: Math.min(...pts.map((q) => q.y)) },
        hi: { x: Math.max(...pts.map((q) => q.x)), y: Math.max(...pts.map((q) => q.y)) },
      }
    }
    const whole = extent([-hw, hw], [-hh, hh])
    const pad = extent(
      [-hw + p.clientLeft, hw - (W - p.clientLeft - p.clientWidth)],
      [-hh + p.clientTop, hh - (H - p.clientTop - p.clientHeight)],
    )
    // What the bounding rectangle has beyond the linear prediction (a zoom): a factor per viewport axis.
    const zx = whole.hi.x - whole.lo.x > 0 ? (b.right - b.left) / (whole.hi.x - whole.lo.x) : 1
    const zy = whole.hi.y - whole.lo.y > 0 ? (b.bottom - b.top) / (whole.hi.y - whole.lo.y) : 1
    const cx = (b.left + b.right) / 2
    const cy = (b.top + b.bottom) / 2
    return {
      left: cx + pad.lo.x * zx,
      top: cy + pad.lo.y * zy,
      right: cx + pad.hi.x * zx,
      bottom: cy + pad.hi.y * zy,
    }
  }
  const scrollers = (e: El): { el: El; x: boolean; y: boolean }[] => {
    const out: { el: El; x: boolean; y: boolean }[] = []
    let cur = e
    for (let p = e.parentElement; p !== null && p !== doc; p = p.parentElement) {
      const s = w.getComputedStyle(p)
      const fixedBlock =
        s.transform !== 'none' ||
        s.translate !== 'none' ||
        s.rotate !== 'none' ||
        s.scale !== 'none' ||
        s.filter !== 'none' ||
        s.perspective !== 'none' ||
        s.backdropFilter !== 'none' ||
        /paint|layout|strict|content/.test(s.contain) ||
        /transform|perspective|filter/.test(s.willChange)
      const pos = w.getComputedStyle(cur).position
      if (pos === 'fixed' && !fixedBlock) continue
      if (pos === 'absolute' && s.position === 'static' && !fixedBlock) continue
      cur = p
      if (p === w.document.body && !bodyOwn) continue
      const x = /auto|scroll|hidden|overlay|clip/.test(s.overflowX)
      const y = /auto|scroll|hidden|overlay|clip/.test(s.overflowY)
      if (x || y) out.push({ el: p, x, y })
    }
    return out
  }
  for (const { el: p, x, y } of scrollers(arg.el)) {
    const b = padBox(p)
    c = {
      left: x ? Math.max(c.left, b.left) : c.left,
      top: y ? Math.max(c.top, b.top) : c.top,
      right: x ? Math.min(c.right, b.right) : c.right,
      bottom: y ? Math.min(c.bottom, b.bottom) : c.bottom,
    }
  }
  return c.left < c.right && c.top < c.bottom ? c : null
}
