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

/** What `Page.computedStyle` read: the element's value and the expected value resolved by the browser, or why not. */
export type ComputedStyle =
  | { kind: 'read'; actual: string; expected: string }
  | { kind: 'missingVar'; name: string }
  | { kind: 'invalid'; value: string }

/**
 * The raw numbers of `overflow … = none`, all in the viewport's coordinates (the parent's padding box is scaled
 * by the parent's own transform), so the runner can decide. `parent` is null for the root element.
 */
export interface OverflowBoxes {
  scrollWidth: number
  scrollHeight: number
  clientWidth: number
  clientHeight: number
  rect: { left: number; top: number; right: number; bottom: number }
  parent: { left: number; top: number; right: number; bottom: number } | null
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
   * The element's computed `property` and `expected` resolved to the same serialisation, by the browser (see
   * `playwright.ts`). Reads the page and changes nothing the element can see.
   */
  computedStyle(ref: string, property: string, expected: string): Effect.Effect<ComputedStyle, PageError>
  /** The element's scroll box against its client box, and its rectangle against its parent's padding box. */
  overflow(ref: string): Effect.Effect<OverflowBoxes, PageError>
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
