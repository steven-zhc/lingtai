/**
 * The saved form of a run (ADR 0133 §9): `result.json`, and what it is made from. Everything here is pure or an
 * Effect over a `write` that is handed in; `run.ts`'s `nodeFs` is the one place a promise is wrapped.
 */
import { createHash } from 'node:crypto'

import { RULES, caseRight } from '@lingtai/evals/adopt'
import type { Item } from '@lingtai/evals/define'
import type { JsonSchema } from '@lingtai/verify'
import { Effect } from 'effect'

import type { Halt, StoppedBy, StoppedKind } from './ask.ts'

export interface RunRecord {
  /** The first answer, as the eval read it. */
  output: unknown
  /** Where production asked a second time: whether that answer was right. */
  secondCall: { recovered: boolean } | null
  items: readonly Item[]
  right: boolean
  /** Null where a call had no price or was cut short. */
  costUsd: number | null
  /** The calls' time, added up. */
  seconds: number
}

export interface CaseRecord {
  name: string
  heldOut: boolean
  hash: string
  promptHash: string
  input: unknown
  expected: unknown
  right: boolean
  runs: RunRecord[]
}

export interface NotRun {
  name: string
  heldOut: boolean
  why: string
  /** Only the case that stopped the run has one. */
  stopped: StoppedKind | null
}

export interface RunResult {
  format: 1
  run: string
  eval: string
  kind: 'full' | 'part'
  prompt: {
    file: string
    function: string
    hash: string
    recipeHash: null
    texts: string[]
    answerForm: JsonSchema
  }
  agent: string
  model: string
  cases: CaseRecord[]
  notRun: NotRun[]
  ended: 'finished' | 'interrupted'
  stoppedBy: StoppedBy | null
  live: null
  against: null
  advice: null
  rules: typeof RULES
  grader: { kind: string; version: number }
  commit: string
  uncommittedChanges: string[]
  startedAt: string
  seconds: number
  /** `waitedSeconds`: every call's time added up, those of a case that did not finish too. */
  cost: { pricedUsd: number; unpricedCalls: number; waitedSeconds: number }
  recordsLost: string[]
}

/** The first 12 hex digits of a SHA-256 over the JSON of `value`. */
export const hashOf = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(value) ?? 'null')
    .digest('hex')
    .slice(0, 12)

/** A file of a case's folder other than `case.json`. */
export interface CaseFile {
  name: string
  text: string
}

export const promptHashOf = (prompt: { samples: readonly { text: string }[]; answerForm: JsonSchema }): string =>
  hashOf([prompt.samples.map((s) => s.text), prompt.answerForm])

/** Over the input, the expected result and the files; never the name, `why`, `heldOut` or `from`. */
export const caseHashOf = (c: { input: unknown; expected: unknown }, files: readonly CaseFile[]): string =>
  hashOf([c.input, c.expected, [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))])

/** `YYYY-MM-DD-HHMM`, UTC: the run's id and its folder. */
export function runIdOf(now: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(now.getUTCFullYear(), 4)}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}`
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/**
 * What takes a person's paths and a session's id out of a text: `home` (`LINGTAI_HOME`) and `user` (the home
 * directory), the longer first, and any UUID, which a runtime's failure can name.
 */
export const scrubber = (where: { home: string; user: string }) => {
  const paths = [
    [where.home, '$LINGTAI_HOME'],
    [where.user, '~'],
  ]
    .filter(([p]) => p !== undefined && p.length > 1)
    .sort((a, b) => b[0]!.length - a[0]!.length)
  return (text: string): string => paths.reduce((t, [p, as]) => t.split(p!).join(as!), text).replace(UUID, '<session>')
}

/** The result as it is saved: every string passed through `scrub`, so that nothing is left in the report either. */
export const sealed = (r: RunResult, scrub: (text: string) => string): RunResult =>
  JSON.parse(scrub(JSON.stringify(r))) as RunResult

export interface ResultInput {
  run: string
  eval: string
  prompt: {
    file: string
    function: string
    samples: readonly { text: string }[]
    answerForm: JsonSchema
  }
  agent: string
  model: string
  grader: { kind: string; version: number }
  commit: string
  uncommittedChanges: string[]
  startedAt: string
  seconds: number
  /** Cases whose runs all finished, in the order they were asked for. */
  done: readonly Omit<CaseRecord, 'promptHash' | 'right'>[]
  notRun: readonly NotRun[]
  halt: Halt | null
  priced: number
  unpriced: number
  /** Every call's time in ms, those of a case that did not finish too. */
  waitedMs: number
  recordsLost: readonly string[]
}

export function resultOf(i: ResultInput): RunResult {
  const promptHash = promptHashOf(i.prompt)
  return {
    format: 1,
    run: i.run,
    eval: i.eval,
    kind: 'part',
    prompt: {
      file: i.prompt.file,
      function: i.prompt.function,
      hash: promptHash,
      recipeHash: null,
      texts: i.prompt.samples.map((s) => s.text),
      answerForm: i.prompt.answerForm,
    },
    agent: i.agent,
    model: i.model,
    cases: i.done.map((c) => ({ ...c, promptHash, right: caseRight(c.runs.map((r) => r.right)) })),
    notRun: [...i.notRun],
    ended: i.halt === null ? 'finished' : 'interrupted',
    stoppedBy: i.halt?.by ?? null,
    live: null,
    against: null,
    advice: null,
    rules: RULES,
    grader: i.grader,
    commit: i.commit,
    uncommittedChanges: i.uncommittedChanges,
    startedAt: i.startedAt,
    seconds: i.seconds,
    cost: { pricedUsd: i.priced, unpricedCalls: i.unpriced, waitedSeconds: i.waitedMs / 1000 },
    recordsLost: [...i.recordsLost],
  }
}

/** What saving came to: the error of each file, or null where it was written. */
export interface Saved {
  result: Error | null
  report: Error | null
}

/** `result.json` first and `report.md` second, each on its own: one failing does not stop the other. */
export const save = (
  write: (path: string, text: string) => Effect.Effect<void, Error>,
  runDir: string,
  result: RunResult,
  report: string,
): Effect.Effect<Saved> =>
  Effect.gen(function* () {
    const a = yield* write(`${runDir}/result.json`, `${JSON.stringify(result, null, 2)}\n`).pipe(Effect.result)
    const b = yield* write(`${runDir}/report.md`, report).pipe(Effect.result)
    return { result: a._tag === 'Failure' ? a.failure : null, report: b._tag === 'Failure' ? b.failure : null }
  })
