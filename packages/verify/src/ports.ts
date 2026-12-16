/**
 * What the runner needs from the outside, as Effects. The model is a port (ADR 0132 §5): this package
 * never imports `@lingtai/agent`, and `apps/cli` fills `Model` with the claude-code runtime.
 */
import { Data, type Effect } from 'effect'

/** The cheap, fast model `do:` and `check:` use. The recipe key that overrides it arrives with #1644. */
export const STEP_MODEL = 'haiku'

/** The stronger model `look:` uses: 022's judge was Sonnet. */
export const LOOK_MODEL = 'sonnet'

export type JsonSchema = Record<string, unknown>

export class PageError extends Data.TaggedError('PageError')<{ readonly message: string }> {}
export class SeedFailed extends Data.TaggedError('SeedFailed')<{ readonly message: string }> {}
/** A seed that was tried and did not make its state (#1699): red, where `SeedFailed` is the environment's or a person's. */
export class SeedNotTaken extends Data.TaggedError('SeedNotTaken')<{ readonly message: string }> {}
export class WriteFailed extends Data.TaggedError('WriteFailed')<{ readonly message: string }> {}

/** What one model call gave back. `answer` is null when nothing usable came; `failure` says why. */
export interface ModelAnswer {
  answer: unknown | null
  costUsd: number | null
  usage?: unknown
  failure: string | null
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
  }): Effect.Effect<ModelAnswer>
}

/**
 * `given: <seed> <sentence>`. An absent port means no seed runner. `note` is a sentence the case's result carries
 * when the line took (the `/tcp` one, #1698), or null.
 */
export type Seed = (
  seed: string,
  sentence: string,
) => Effect.Effect<
  {
    note: string | null
    /** What the seed left in `{run:dir}/cookies.txt`, for the case's browser; empty when there is no file. */
    cookies: readonly Cookie[]
    /** The seed's `taken-when:` text, for the runner to check in the browser; null when there is none. */
    takenWhen: TakenWhen | null
  },
  SeedFailed | SeedNotTaken
>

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

/**
 * Every action the runner carries out on a page, and the words the agents and the translation are told it by. This is
 * the one list: `ACT_SCHEMA`'s enum, `asAct`, `STEP_TABLE` and the translation's rules all derive from it, so a new
 * action is one entry here and its words, and the two "lists exactly" tests fail until both are written.
 */
export const PAGE_ACTIONS = ['click', 'fill', 'press', 'hover', 'scroll', 'tab'] as const
export type PageAction = (typeof PAGE_ACTIONS)[number]

export const ACTION_WORDS: Record<PageAction, string> = {
  click: 'a click',
  fill: 'typing into a field',
  press: 'a key or key chord',
  hover: 'a hover',
  scroll: 'a scroll',
  tab: 'a move to the tab the page opened',
}

/** The actions that may name no element: a key goes to the page, a scroll moves the page, a tab switch names none. */
export const ACTIONS_WITHOUT_ELEMENT: readonly PageAction[] = ['press', 'scroll', 'tab']

/** One page, as narrow as the runner's rules need: readiness lives inside `goto` and `act`. */
export interface Page {
  goto(url: string): Effect.Effect<void, PageError>
  /** Resizes the window; it holds until the next call, and a new use case starts at `DEFAULT_VIEWPORT`. */
  setViewport(width: number, height: number): Effect.Effect<void, PageError>
  snapshot(): Effect.Effect<string, PageError>
  url(): string
  /** The element's `textContent` (not `innerText`: CSS `text-transform` changes that) and its `href`. */
  textContent(ref: string): Effect.Effect<{ text: string; href: string }, PageError>
  /**
   * `ref` is null for the page itself (`press`, `scroll`) and for `tab`, which moves to the newest tab the page
   * opened since the last `goto` and fails when none was.
   */
  act(ref: string | null, action: PageAction, value: string): Effect.Effect<void, PageError>
  screenshot(): Effect.Effect<Uint8Array, PageError>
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
