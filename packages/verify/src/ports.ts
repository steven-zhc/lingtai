/**
 * What the runner needs from the outside, as Effects. The model is a port (ADR 0132 §5): this package
 * never imports `@lingtai/agent`, and `apps/cli` fills `Model` with the claude-code runtime.
 */
import { Data, type Effect } from 'effect'

import type { Boxes } from './style.ts'

/** The cheap, fast model `do:` and `check:` use. The recipe key that overrides it arrives with #1644. */
export const STEP_MODEL = 'haiku'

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
  }): Effect.Effect<ModelAnswer>
}

/** `given: <name> <json>`. An absent port means no seed was declared. */
export type Seed = (name: string, args: unknown) => Effect.Effect<void, SeedFailed>

/** Every model call's receipt, including a failed and a retried one. */
export type Spent = (receipt: { costUsd: number | null; usage?: unknown; ms: number }) => Effect.Effect<void>

/** What the browser made of one style check: both sides computed on the page, or why it could not. */
export type StyleRead =
  | { kind: 'undefined-vars'; names: string[] }
  | { kind: 'invalid'; value: string }
  | { kind: 'computed'; actual: string; expected: string }

export type PageAction = 'click' | 'fill' | 'press' | 'hover'

/** One page, as narrow as the runner's rules need: readiness lives inside `goto` and `act`. */
export interface Page {
  goto(url: string): Effect.Effect<void, PageError>
  snapshot(): Effect.Effect<string, PageError>
  url(): string
  /** The element's `textContent` (not `innerText`: CSS `text-transform` changes that) and its `href`. */
  textContent(ref: string): Effect.Effect<{ text: string; href: string }, PageError>
  /** The element's computed `property`, and `expected` computed the same way, with its `var(--x)` resolved there. */
  styleOf(ref: string, property: string, expected: string): Effect.Effect<StyleRead, PageError>
  /** The element's scroll box, client box and rect, and its parent's client box, as numbers. */
  boxesOf(ref: string): Effect.Effect<Boxes, PageError>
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
