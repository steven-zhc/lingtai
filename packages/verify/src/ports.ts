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

/** `given: <name> <json>`. An absent port means no seed was declared. */
export type Seed = (name: string, args: unknown) => Effect.Effect<void, SeedFailed>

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

export interface Rect {
  top: number
  right: number
  bottom: number
  left: number
}

/** What one in-page style read found: both sides computed by the browser, or why it could not be. */
export type StyleRead =
  | { kind: 'computed'; actual: string; expected: string }
  | { kind: 'undefined-vars'; names: string[] }
  | { kind: 'invalid-expected' }

/** The element's boxes, as numbers: the comparison is `run.ts`'s, where a unit test can reach it. */
export interface Boxes {
  /** Whether the element renders a box at all (`display: none` does not). */
  hasBox: boolean
  /** `display: inline`: it has no client box of its own, so only its parent can say it overflows. */
  inline: boolean
  scroll: { w: number; h: number }
  client: { w: number; h: number }
  rect: Rect
  /** The nearest ancestor that has a box, as its client box (inside its border) where it has one; null for the root element. */
  parent: Rect | null
}

export type PageAction = 'click' | 'fill' | 'press' | 'hover'

/** One page, as narrow as the runner's rules need: readiness lives inside `goto` and `act`. */
export interface Page {
  goto(url: string): Effect.Effect<void, PageError>
  snapshot(): Effect.Effect<string, PageError>
  url(): string
  /** The element's `textContent` (not `innerText`: CSS `text-transform` changes that) and its `href`. */
  textContent(ref: string): Effect.Effect<{ text: string; href: string }, PageError>
  /**
   * The element's computed `property`, and `expected` computed the same way on the same element (so a `var(--x)`
   * resolves in that element's own cascade). Decides nothing: the comparison is the runner's.
   */
  style(ref: string, property: string, expected: string): Effect.Effect<StyleRead, PageError>
  boxes(ref: string): Effect.Effect<Boxes, PageError>
  act(ref: string, action: PageAction, value: string): Effect.Effect<void, PageError>
  screenshot(): Effect.Effect<Uint8Array, PageError>
}

/** One browser context per use case, with its trace saved when the body is over. */
export interface Browser {
  useCase<A>(
    name: string,
    body: (page: Page) => Effect.Effect<A>,
  ): Effect.Effect<{ value: A; trace: Uint8Array | null; traceError: string | null }, PageError>
}
