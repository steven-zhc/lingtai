/**
 * Whether two computed colour strings are the same colour (#1642). Chromium serialises a computed colour in the
 * space it was written in — `rgb(255, 0, 0)` for `#ff0000`, `color(srgb 1 0 0)` for what was written so, and
 * `oklch(…)` for an `oklch()` — so two equal colours can differ as text. Pure: no browser, no IO.
 *
 * Both sides are converted to unclamped sRGB (so a colour outside the gamut stays outside it, and display-p3 red is
 * not sRGB red) and compared channel by channel, closer than one step of an 8-bit channel.
 */

type Rgb = readonly [number, number, number]
type Parsed = { rgb: Rgb; alpha: number }

const TOLERANCE = 1 / 1024
const D50_TO_D65: readonly Rgb[] = [
  [0.9554734527042182, -0.023098536874261423, 0.0632593086610217],
  [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008],
  [0.012314001688319899, -0.020507696433477912, 1.3303659366080753],
]
const XYZ_TO_LINEAR_SRGB: readonly Rgb[] = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
]
/** Linear RGB of each predefined space to XYZ (D65, except prophoto-rgb which is D50). */
const TO_XYZ: Record<string, readonly Rgb[]> = {
  'srgb-linear': [
    [0.4123907992659595, 0.357584339383878, 0.1804807884018343],
    [0.21263900587151036, 0.715168678767756, 0.07219231536073371],
    [0.01933081871559185, 0.11919477979462598, 0.9505321522496607],
  ],
  'display-p3': [
    [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
    [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
    [0.0, 0.04511338185890264, 1.043944368900976],
  ],
  'a98-rgb': [
    [0.5766690429101305, 0.1855582379065463, 0.1882286462349947],
    [0.29734497525053605, 0.6273635662554661, 0.0752914584939979],
    [0.02703136138641234, 0.07068885253582723, 0.9913375368376388],
  ],
  rec2020: [
    [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
    [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
    [0.0, 0.028072693049087428, 1.060985057710791],
  ],
  'prophoto-rgb': [
    [0.7977604896723027, 0.13518583717574031, 0.0313493495815248],
    [0.2880711282292934, 0.7118432178101014, 0.00008565396060525902],
    [0.0, 0.0, 0.8251046025104601],
  ],
}
const D50_WHITE: Rgb = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585]

const mul = (m: readonly Rgb[], v: Rgb): Rgb => [
  m[0]![0] * v[0] + m[0]![1] * v[1] + m[0]![2] * v[2],
  m[1]![0] * v[0] + m[1]![1] * v[1] + m[1]![2] * v[2],
  m[2]![0] * v[0] + m[2]![1] * v[1] + m[2]![2] * v[2],
]

const decode = (space: string, x: number): number => {
  const a = Math.abs(x)
  const s = Math.sign(x)
  switch (space) {
    case 'a98-rgb':
      return s * a ** (563 / 256)
    case 'prophoto-rgb':
      return a <= 16 / 512 ? x / 16 : s * a ** 1.8
    case 'rec2020':
      return a < 0.0812428582986315 ? x / 4.5 : s * ((a + 0.09929682680944) / 1.09929682680944) ** (1 / 0.45)
    case 'srgb-linear':
      return x
    default:
      return a <= 0.04045 ? x / 12.92 : s * ((a + 0.055) / 1.055) ** 2.4
  }
}
const encodeSrgb = (x: number): number => {
  const a = Math.abs(x)
  return a <= 0.0031308 ? 12.92 * x : Math.sign(x) * (1.055 * a ** (1 / 2.4) - 0.055)
}

const fromXyzD65 = (xyz: Rgb): Rgb => mul(XYZ_TO_LINEAR_SRGB, xyz)
const labToLinearSrgb = (l: number, a: number, b: number): Rgb => {
  const fy = (l + 16) / 116
  const fx = a / 500 + fy
  const fz = fy - b / 200
  const e = 216 / 24389
  const k = 24389 / 27
  const xr = fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k
  const yr = l > k * e ? fy ** 3 : l / k
  const zr = fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k
  return fromXyzD65(mul(D50_TO_D65, [xr * D50_WHITE[0], yr * D50_WHITE[1], zr * D50_WHITE[2]]))
}
const oklabToLinearSrgb = (l: number, a: number, b: number): Rgb => {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
}

/** One component: a number, a percentage of `full`, or `none` (0). Hue accepts `deg`. */
function component(token: string, full: number): number | null {
  if (token === 'none') return 0
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg)?$/i.exec(token)
  if (m === null) return null
  const n = Number(m[1])
  return m[2] === '%' ? (n / 100) * full : n
}

function parse(text: string): Parsed | null {
  const m = /^(rgba?|color|lab|lch|oklab|oklch)\(\s*(.*?)\s*\)$/i.exec(text.trim())
  if (m === null) return null
  const fn = m[1]!.toLowerCase()
  const [body = '', alphaText] = m[2]!.split('/').map((s) => s.trim())
  const tokens = body.split(/[\s,]+/).filter((t) => t !== '')
  let alphaToken = alphaText
  if (alphaToken === undefined && (fn === 'rgba' || fn === 'rgb') && tokens.length === 4) alphaToken = tokens.pop()
  const alpha = alphaToken === undefined ? 1 : component(alphaToken, 1)
  if (alpha === null) return null
  let space = 'srgb'
  if (fn === 'color') {
    space = (tokens.shift() ?? '').toLowerCase()
    if (space !== 'srgb' && space !== 'xyz' && space !== 'xyz-d50' && space !== 'xyz-d65' && !(space in TO_XYZ)) {
      return null
    }
  }
  if (tokens.length !== 3) return null
  const FULL: Record<string, readonly number[]> = {
    rgb: [255, 255, 255],
    rgba: [255, 255, 255],
    color: [1, 1, 1],
    lab: [100, 125, 125],
    lch: [100, 150, 360],
    oklab: [1, 0.4, 0.4],
    oklch: [1, 0.4, 360],
  }
  const c = tokens.map((t, i) => component(t, FULL[fn]![i]!))
  if (c.some((x) => x === null)) return null
  const [c0, c1, c2] = c as [number, number, number]
  let linear: Rgb
  if (fn === 'rgb' || fn === 'rgba')
    linear = [decode('srgb', c0 / 255), decode('srgb', c1 / 255), decode('srgb', c2 / 255)]
  else if (fn === 'color' && space === 'srgb') linear = [decode('srgb', c0), decode('srgb', c1), decode('srgb', c2)]
  else if (fn === 'color' && (space === 'xyz' || space === 'xyz-d65')) linear = fromXyzD65([c0, c1, c2])
  else if (fn === 'color' && space === 'xyz-d50') linear = fromXyzD65(mul(D50_TO_D65, [c0, c1, c2]))
  else if (fn === 'color') {
    const lin: Rgb = [decode(space, c0), decode(space, c1), decode(space, c2)]
    const xyz = mul(TO_XYZ[space]!, lin)
    linear = fromXyzD65(space === 'prophoto-rgb' ? mul(D50_TO_D65, xyz) : xyz)
  } else {
    const rad = (c2 * Math.PI) / 180
    if (fn === 'lab') linear = labToLinearSrgb(c0, c1, c2)
    else if (fn === 'lch') linear = labToLinearSrgb(c0, c1 * Math.cos(rad), c1 * Math.sin(rad))
    else if (fn === 'oklab') linear = oklabToLinearSrgb(c0, c1, c2)
    else linear = oklabToLinearSrgb(c0, c1 * Math.cos(rad), c1 * Math.sin(rad))
  }
  return { rgb: [encodeSrgb(linear[0]), encodeSrgb(linear[1]), encodeSrgb(linear[2])], alpha }
}

/** True only when both are colours this module reads and they are the same colour; anything else is `false`. */
export function sameColor(a: string, b: string): boolean {
  const x = parse(a)
  const y = parse(b)
  if (x === null || y === null) return false
  if (Math.abs(x.alpha - y.alpha) > TOLERANCE) return false
  return x.rgb.every((v, i) => Math.abs(v - y.rgb[i]!) <= TOLERANCE)
}
