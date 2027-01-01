/**
 * What an eval has to give (ADR 0133 §3, §6). Nothing here runs anything: the runner is `apps/cli/src/evals/run.ts`,
 * and an eval's `entry.ts` never imports it.
 */
import type { Browser, JsonSchema, Model, ModelAnswer } from '@lingtai/verify'
import { Data, Effect } from 'effect'

/**
 * The case or the code is wrong, and not the model: it stops the run.
 * - `page`: a measurement of the page failed, the page did not open, the run did not finish, or the model was never asked.
 * - `measurement`: the elements are named rightly, and the step's result is not the expected one.
 * - `case`: anything wrong in the case or in the eval's own code, including a grader whose output breaks its form.
 */
export class Fault extends Data.TaggedError('Fault')<{
  readonly kind: 'page' | 'measurement' | 'case'
  readonly message: string
  /** On a `page` fault: that a measurement (`seen`, `window`, `unstyled`) failed, and not another page operation. */
  readonly measuring?: boolean
}> {}

export interface Item {
  item: string
  reason: string
  result: 'pass' | 'fail' | 'not judged'
}

export interface Question<I, E, A> {
  input: I
  expected: E
  actual: A
}

/** The one form of every grader: the runner knows this and not what is behind it. */
export interface Grader<I, E, A> {
  kind: string
  /** One more whenever what it grades, or how, changes: two versions are not compared. */
  version: number
  /** Every item, in order: what a person calls it passed, and its name beside a reason. */
  items: Readonly<Record<string, { passed: string; short: string }>>
  grade: (q: Question<I, E, A>) => Effect.Effect<readonly Item[], Fault>
}

/** A grader of a pure function that compares. */
export const codeGrader = <I, E, A>(g: {
  version: number
  items: Grader<I, E, A>['items']
  check: (q: Question<I, E, A>) => readonly Item[] | Fault
}): Grader<I, E, A> => ({
  kind: 'code',
  version: g.version,
  items: g.items,
  grade: (q) => {
    const got = g.check(q)
    return got instanceof Fault ? Effect.fail(got) : Effect.succeed(got)
  },
})

/** One call the runner recorded: what was sent, what came back, and how long it took. */
export interface Call {
  prompt: string
  answer: ModelAnswer
  ms: number
}

export interface RunContext {
  /** Production's model port; the runner records each call made through it. */
  model: Model
  /** The calls so far, filled in by `model`. */
  calls: readonly Call[]
  browser: Browser
  /** The origin the cases are served from, and this case's page on it. */
  base: string
  page: string
  signal: AbortSignal
  /** Names the run's calls; two runs must not share one. */
  stamp: string
}

export interface Eval<I, E, A> {
  name: string
  prompt: {
    /** Labels for people: what is run is `run`. */
    file: string
    function: string
    /** The whole prompt over a few fixed inputs, one for each branch it has. */
    samples: readonly { label: string; text: string }[]
    answerForm: JsonSchema
  }
  /** What production runs it with, and where that is written. */
  runtime: { agent: 'claude-code'; model: string; modelAt: string }
  /** Reads a case's `input` and `expected`; a refusal says what is wrong. */
  parse: (input: unknown, expected: unknown) => { input: I; expected: E } | { refused: string }
  /** The scenario a case belongs to, from what it asks: the folder it has to be in. */
  scenario: (input: I) => string
  /** One case through production's code. One result for each call, the first being the one that is graded. */
  run: (input: I, context: RunContext) => Effect.Effect<readonly A[], Fault>
  /** The right answer to the prompt that was sent, for `--dry`. */
  dryAnswer: (expected: E, sent: { input: I; prompt: string }) => unknown | Fault
}

export const defineEval = <I, E, A>(e: Eval<I, E, A>): Eval<I, E, A> => e
