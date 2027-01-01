/**
 * What an eval has to give (ADR 0133 §3, §6), and the form of a saved run (§9). Nothing here
 * runs anything.
 */
import { createHash } from 'node:crypto'

import type { Browser, JsonSchema, Model, ModelAnswer } from '@lingtai/verify'
import { Data, Effect } from 'effect'

/** The case or the code is wrong, and not the model: it interrupts the run. */
export class Fault extends Data.TaggedError('Fault')<{ readonly message: string }> {}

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
    /** The whole prompt over a few fixed inputs, one for each branch it has. They are hashed with `answerForm`. */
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

/** The first 12 hex digits of the SHA-256 of some parts, in order. */
export function sha(...parts: readonly (string | Uint8Array)[]): string {
  const h = createHash('sha256')
  for (const p of parts) h.update(p).update('\0')
  return h.digest('hex').slice(0, 12)
}

/** Which version a prompt is: of the samples' whole text and the form of the answer. */
export const promptHashOf = (e: Pick<Eval<never, never, never>, 'prompt'>): string =>
  sha(JSON.stringify(e.prompt.samples.map((s) => s.text)), JSON.stringify(e.prompt.answerForm))

/** What `live.json` holds, written by `--adopt` alone. */
export interface Live {
  commit: string
  model: string
  run: string
}

export type Recommend = 'adopt' | 'keep' | 'unknown'

export interface CaseRun {
  /** The model's first answer, as production's code received it. */
  output: unknown
  secondCall: { recovered: boolean } | null
  items: readonly Item[]
  right: boolean
  /** Null where a call had no price. */
  costUsd: number | null
  seconds: number
}

export interface CaseResult {
  /** `<scenario>/<case>`. */
  name: string
  heldOut: boolean
  /** Of the input, the expected result and the files: the same in two runs is the same question. */
  hash: string
  promptHash: string
  input: unknown
  expected: unknown
  /** The first three, and the three more where one of them was wrong. */
  runs: readonly CaseRun[]
  right: boolean
}

/** One run, as it is saved. Whatever can be counted from it is not in it. */
export interface RunResult {
  format: 1
  run: string
  eval: string
  kind: 'full' | 'part'
  prompt: {
    file: string
    function: string
    hash: string
    recipeHash: string | null
    texts: readonly string[]
    answerForm: JsonSchema
  }
  agent: string
  model: string
  cases: readonly CaseResult[]
  notRun: readonly { name: string; heldOut: boolean; why: string }[]
  ended: 'finished' | 'interrupted'
  live: Live | null
  against: string | null
  rules: Readonly<Record<string, number>>
  advice: { reason: string; recommend: Recommend; model: string | null; costUsd: number | null } | null
  grader: { kind: string; version: number }
  commit: string
  uncommittedChanges: boolean
  startedAt: string
  seconds: number
  cost: { pricedUsd: number; unpricedCalls: number }
}
