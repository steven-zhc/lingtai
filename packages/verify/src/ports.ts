/**
 * What the runner needs from the outside, as Effects. The model is a port (ADR 0132 §5): this package
 * never imports `@lingtai/agent`, and `apps/cli` fills `Model` with the claude-code runtime.
 */
import { Data, type Effect } from 'effect'

/** The cheap, fast model `do:` and `check:` use. The recipe key that overrides it arrives with #1644. */
export const STEP_MODEL = 'claude-haiku-5-5'

/** The stronger model `look:` uses: 022's judge was Sonnet. */
export const LOOK_MODEL = 'claude-sonnet-5-6'

export type JsonSchema = Record<string, unknown>

export class PageError extends Data.TaggedError('PageError')<{
  readonly message: string
  /** A page that never settled: a finding about the page under test, not the environment. */
  readonly unsettled?: true
}> {}
export class SeedFailed extends Data.TaggedError('SeedFailed')<{ readonly message: string }> {}
/** A seed that was tried and did not make its state (#1699): red, where `SeedFailed` is the environment's or a person's. */
export class SeedNotTaken extends Data.TaggedError('SeedNotTaken')<{ readonly message: string }> {}
export class WriteFailed extends Data.TaggedError('WriteFailed')<{ readonly message: string }> {}

/** What one model call gave back. `answer` is null when nothing usable came; `failure` says why. */
/** A rectangle in CSS pixels, relative to the window. */
export interface Rect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** What `Page.seen` answers: where the element is, or that it is hidden. */
export type Seen = Rect | { readonly hidden: true }

/** An element a picture is asked to show; `box` is as for `Page.seen`. */
export interface PictureTarget {
  readonly ref: string
  readonly box?: boolean
}

/** What `Page.picture` answers: the png, its size in CSS pixels, the window in it, and each target's rectangle in it. */
export interface Picture {
  readonly png: Uint8Array
  readonly width: number
  readonly height: number
  readonly window: Rect
  readonly boxes: readonly (Rect | null)[]
}

/** The page's own state of an element, each key absent when the element declares none of it. */
export interface AriaState {
  selected?: 'selected' | 'not selected'
  pressed?: 'pressed' | 'not pressed' | 'mixed'
  expanded?: 'expanded' | 'collapsed'
}

export interface ModelAnswer {
  answer: unknown | null
  costUsd: number | null
  usage?: unknown
  failure: string | null
  /** The call ended, or was repaired, at an answer that did not fit its schema. Absent: not a misfit. */
  misfit?: boolean
}

export interface Model {
  ask(question: {
    prompt: string
    schema: JsonSchema
    model: string
    signal: AbortSignal
    /** Unique per call, across runs. */
    callId: string
    /** Absent: the call has no tools. Present: one absolute file the call may read, and nothing else. */
    read?: string
    /** `end`: the call stops at the first answer that does not fit; the caller asks once more. Absent: the command retries on its own. */
    misfit?: 'end'
  }): Effect.Effect<ModelAnswer>
}

/** A `given:` that took: its seed, its sentence as expanded, and the params every seed of its chain ran with. */
export type GivenRan = {
  seed: string
  sentence: string
  params: Record<string, Record<string, string>>
}

/**
 * `given: <seed> <sentence>`. An absent port means no seed runner. `note` is a sentence the case's result carries
 * when the line took (the `/tcp` one, #1698), or null.
 */
export type Seed = (
  seed: string,
  sentence: string,
  /** The `given:` lines of this use case that already took, so a line can keep the params their seeds were made with. */
  before?: readonly GivenRan[],
) => Effect.Effect<
  {
    /** What this line made, for the lines after it; the runner remembers it once the line has taken. */
    ran?: GivenRan
    note: string | null
    /** What the seed left in `{run:dir}/cookies.txt`, for the case's browser; empty when there is no file. */
    cookies: readonly Cookie[]
    /** The seed's `taken-when:` text, for the runner to check in the browser; null when there is none. */
    takenWhen: TakenWhen | null
  },
  SeedFailed | SeedNotTaken
>

/**
 * The line that names which `given:` a part of `seeds.log` is, and which the not-taken message repeats under its
 * `seeds.log:` line: the same seed and sentence are asked again by every use case that repeats them, so the header is no
 * identity, and a port's own count is none either — a recreated port restarts it at 1 over the same log — so the
 * identity is `<port id>-<count>`, the port's random id and its count. A reader of the log is given the part this number names and no other (#1825).
 */
export const INVOCATION = 'seed invocation: '

/** A `taken-when:` check and the seed's limits it is held to: the deadline and the spend are the seed's, not the check's own. */
export interface TakenWhen {
  description: string
  /** When the seed's time runs out, in `now()`'s clock. */
  deadline: number
  /** What the seed's own model calls have cost so far. */
  usd: number
  /** The most the seed may cost, the check's call included. */
  maxUsd: number
  /** What to say when the time was the bound hit. */
  timeoutLabel: string
  now: () => number
  /** Where `seeds.log` is, for a failure's message to point at. */
  logPath: string | null
  /** Which `given:` of `seeds.log` this is (the seed loop's own count), so the failure's message names its part. */
  invocation: string
  /** Called by the runner once the check passed: the seed's `took` line in `seeds.log`, and its report. */
  took?: () => void
}

/** One cookie, as Playwright takes it: `expires` is -1 for a session cookie. */
export interface Cookie {
  name: string
  value: string
  domain: string
  path: string
  expires: number
  httpOnly: boolean
  secure: boolean
}

/** Every model call's receipt, including a failed and a retried one. */
export type Spent = (receipt: {
  costUsd: number | null
  usage?: unknown
  ms: number
  /** The model the call was made with. */
  model: string
}) => Effect.Effect<void>

/** Writes bytes into the results directory under their final name, before the use case ends (`look:` needs the file on disk for the call). */
export type Stash = (bytes: Uint8Array, ext: string) => Effect.Effect<{ source: string; path: string }, WriteFailed>

/** Every action the runner carries out; the schema, the guard and the agents' texts all read this one list. */
export const PAGE_ACTIONS = ['click', 'fill', 'press', 'hover', 'scroll', 'tab'] as const
export type PageAction = (typeof PAGE_ACTIONS)[number]

/** What each action is called to a model. A `Record`, so an action added without words does not compile. */
export const ACTION_WORDS: Record<PageAction, string> = {
  click: 'a click',
  fill: 'typing into a field',
  press: "a key or key chord in Playwright's names (`Enter`, `ControlOrMeta+K`)",
  hover: 'a hover',
  scroll: 'a scroll, to an element or of the page',
  tab: 'moving to a tab the page opened',
}

/** The `do:` sentence's list of actions, rendered from `ACTION_WORDS` in `PAGE_ACTIONS` order. */
export const actionList = (): string => PAGE_ACTIONS.map((a) => ACTION_WORDS[a]).join(', ')

/** An upload is refused by name, not by an enum entry (ADR 0132 *Not built yet*). */
export const UPLOAD_REFUSAL = 'Uploading a file is not built yet: refuse the line, and say so.'

/** One page, as narrow as the runner's rules need: readiness lives inside `goto` and `act`. */
export interface Page {
  /**
   * `note`: set when the page went on still `aria-busy`; null when it settled clean.
   * `status`: the main document's final HTTP status after redirects; null when
   * Playwright returned no `Response` (a same-document navigation).
   */
  goto(url: string): Effect.Effect<{ note: string | null; status: number | null }, PageError>
  /**
   * The first stylesheet this document uses that did not load, and whether it is the application's own (the address first
   * asked for has the document's origin); one from another server first, then the page's order; null when none. A request
   * belongs to the document that made it, in its own tab: the same address in another tab or before a navigation says
   * nothing. Fails when the page closes or navigates while it is asked.
   */
  unstyled(): Effect.Effect<{ url: string; own: boolean } | null, PageError>
  /** Resizes the window; it holds until the next call, and a new use case starts at `DEFAULT_VIEWPORT`. */
  setViewport(width: number, height: number): Effect.Effect<void, PageError>
  snapshot(): Effect.Effect<string, PageError>
  url(): string
  /**
   * What the element shows, by its kind, and its `href`: a text-like `<input>` or a `<textarea>` its value; a `<select>` the
   * text of its chosen option (a multiple select's, joined by `, `); a checkbox or radio `checked` or `not checked`, with
   * `state` true (a state is compared whole, not searched); anything else its `textContent` (not `innerText`: CSS
   * `text-transform` changes that). `aria` is the state the page declares for anything else, from `aria-current`,
   * `aria-selected` (`selected`, `not selected`), `aria-pressed` (`pressed`, `not pressed`, `mixed`) and `aria-expanded`
   * (`expanded`, `collapsed`); a key is absent when the element declares none. `aria` is null for an element read natively
   * (text input, textarea, select, checkbox, radio), whose check is never an ARIA one.
   */
  shown(ref: string): Effect.Effect<{ text: string; href: string; state: boolean; aria: AriaState | null }, PageError>
  /**
   * The page's whole visible text: `document.body.innerText`. Unlike `shown` this is `innerText` on purpose: it leaves
   * out hidden nodes, so `contains` means visible, and it applies `text-transform`, the page's own words as shown (0132 §2).
   */
  text(): Effect.Effect<string, PageError>
  /**
   * Where the element is, in CSS pixels from the window's top left, as a person sees it (`align` and `same space`, #1988):
   * the element's own box when it draws something itself (a background, a border, or a replaced element such as an
   * image), and otherwise the rectangle of its contents, so padding is left out. `hidden` when it has no layout box, is
   * not visible or has no size. `box` asks for the element's own box whatever it draws: a container's contents would enclose what it holds. It does not scroll: the page is measured as it has settled.
   */
  seen(ref: string, box?: boolean): Effect.Effect<Seen, PageError>
  /** The window's size without its scrollbars (`documentElement.clientWidth` and `clientHeight`). */
  window(): Effect.Effect<{ width: number; height: number }, PageError>
  /**
   * `ref` is null only for `tab` (never names an element) and for a page `scroll`; the runner fails the other actions
   * before the call. `scroll` with a ref scrolls it into view; `tab` moves to the newest tab the page opened.
   */
  act(ref: string | null, action: PageAction, value: string): Effect.Effect<string | null, PageError>
  screenshot(): Effect.Effect<Uint8Array, PageError>
  /**
   * The picture of a check that named elements (#1998): scrolls to `targets` only when one is not wholly in the window,
   * measures each as `seen` does (`box` as the check asked), takes the picture (the whole page where they do not fit in
   * one window) and puts every scroll position back (unless `opts.restore` is false: then the page stays scrolled where the
   * picture needed it, for the picture just before an act, #2003). A check's picture is taken after the verdict is decided:
   * `same space … in the window` is measured against the window as it stood. `boxes` lines up with `targets`; an entry is null when the
   * element is gone, hidden or not visible in the picture. `window` is the window in the picture's coordinates.
   */
  picture(
    targets: readonly PictureTarget[],
    /** `restore: false` leaves the page scrolled where the picture needed it: a picture taken just before an act (#2003). */
    opts?: { readonly restore?: boolean },
  ): Effect.Effect<Picture, PageError>
  /** Adds cookies to this page's context; one with the same name, domain and path replaces the earlier. */
  addCookies(cookies: readonly Cookie[]): Effect.Effect<void, PageError>
}

/** One browser context per use case, with its trace saved when the body is over. */
export interface Browser {
  useCase<A>(
    name: string,
    body: (page: Page) => Effect.Effect<A>,
  ): Effect.Effect<{ value: A; trace: Uint8Array | null; traceError: string | null }, PageError>
}
