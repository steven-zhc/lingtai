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

/** `evals/<eval>/live.json`: the run in use. */
export interface LiveRecord {
  commit: string
  model: string
  run: string
}

export interface CaseRecord {
  name: string
  heldOut: boolean
  hash: string
  /** The hash of the prompt that was sent; null in a format 1 result, which kept the samples' hash here. */
  promptHash: string | null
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

/** What a full run advises (ADR 0133 §6, #2016); `model` is null where no agent was asked. */
export interface Advice {
  reason: string
  recommend: 'adopt' | 'keep' | 'unknown'
  model: string | null
  /** Null where a call had no price. Not part of `cost`, which is the exam's alone. */
  costUsd: number | null
}

export interface RunResult {
  /** 2 since #2015: a case's `promptHash` is the prompt that was sent. 1 is read too, with that hash unknown. */
  format: 2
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
  /** The model production uses: the report says so where `--model` measured another. */
  productionModel: string
  cases: CaseRecord[]
  notRun: NotRun[]
  ended: 'finished' | 'interrupted'
  stoppedBy: StoppedBy | null
  /** What HEAD's `live.json` held, or the hash of its text where it was not readable; null where HEAD has none. */
  live: LiveRecord | { unreadable: string | null } | null
  /** The run it was compared with, or null. */
  against: string | null
  advice: Advice | null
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

/** The formats of `result.json` this code reads. */
export const FORMATS: readonly number[] = [1, 2]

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
  kind: 'full' | 'part'
  prompt: {
    file: string
    function: string
    samples: readonly { text: string }[]
    answerForm: JsonSchema
  }
  agent: string
  model: string
  productionModel: string
  grader: { kind: string; version: number }
  commit: string
  uncommittedChanges: string[]
  startedAt: string
  seconds: number
  /** Cases whose runs all finished, in the order they were asked for. */
  done: readonly Omit<CaseRecord, 'right'>[]
  notRun: readonly NotRun[]
  halt: Halt | null
  priced: number
  unpriced: number
  /** Every call's time in ms, those of a case that did not finish too. */
  waitedMs: number
  recordsLost: readonly string[]
  live?: RunResult['live']
  against?: string | null
}

export function resultOf(i: ResultInput): RunResult {
  const promptHash = promptHashOf(i.prompt)
  return {
    format: 2,
    run: i.run,
    eval: i.eval,
    kind: i.kind,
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
    productionModel: i.productionModel,
    cases: i.done.map((c) => ({ ...c, right: caseRight(c.runs.map((r) => r.right)) })),
    notRun: [...i.notRun],
    ended: i.halt === null ? 'finished' : 'interrupted',
    stoppedBy: i.halt?.by ?? null,
    live: i.live ?? null,
    against: i.against ?? null,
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

/** The full runs of the same prompt and model that are already saved, as the report counts them (ADR 0133 §7). */
export interface Earlier {
  runs: { run: string; right: number; total: number }[]
  /** Files of `results/` that did not parse or are of another format: the report names them, and does not count them. */
  unreadable: string[]
}

/** `results/*.json`, read: the full runs with this prompt's hash and this model, by name. */
export function earlierOf(files: readonly CaseFile[], same: { promptHash: string; model: string }): Earlier {
  const runs: Earlier['runs'] = []
  const unreadable: string[] = []
  for (const f of [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    let r: Partial<RunResult> | null = null
    try {
      r = JSON.parse(f.text) as Partial<RunResult>
    } catch {
      r = null
    }
    if (r === null || typeof r !== 'object' || !FORMATS.includes(r.format as number) || !Array.isArray(r.cases)) {
      unreadable.push(f.name)
      continue
    }
    if (r.kind !== 'full' || r.prompt?.hash !== same.promptHash || r.model !== same.model) continue
    runs.push({
      run: f.name.replace(/\.json$/, ''),
      right: r.cases.filter((c) => c.right).length,
      total: r.cases.length + (Array.isArray(r.notRun) ? r.notRun.length : 0),
    })
  }
  return { runs, unreadable }
}

/** Where a saved file went: the repository's `results/`, or the run's folder under `LINGTAI_HOME`. */
export type Place = 'repo' | 'home'

export interface SavedFull {
  json: { at: Place; path: string } | null
  report: { at: Place; path: string } | null
  /** Why the repository could not be written, where the JSON is not there. */
  repoError: Error | null
  /** The error of each file that is nowhere. */
  jsonError: Error | null
  reportError: Error | null
}

/**
 * A full run's files: the JSON first, in the repository (never over a file: `writeNew`) and failing that under
 * `LINGTAI_HOME`; then the report, made knowing where the JSON is, next to it under the same rule.
 */
export const saveFull = (
  io: {
    write: (path: string, text: string) => Effect.Effect<void, Error>
    writeNew: (path: string, text: string) => Effect.Effect<void, Error>
  },
  where: { repoJson: string; repoReport: string; homeJson: string; homeReport: string },
  result: RunResult,
  reportFor: (jsonPath: string | null) => string,
): Effect.Effect<SavedFull> =>
  Effect.gen(function* () {
    const text = `${JSON.stringify(result, null, 2)}\n`
    let json: SavedFull['json'] = null
    let repoError: Error | null = null
    let jsonError: Error | null = null
    const a = yield* io.writeNew(where.repoJson, text).pipe(Effect.result)
    if (a._tag === 'Success') json = { at: 'repo', path: where.repoJson }
    else {
      repoError = a.failure
      const b = yield* io.write(where.homeJson, text).pipe(Effect.result)
      if (b._tag === 'Success') json = { at: 'home', path: where.homeJson }
      else jsonError = b.failure
    }
    const report = reportFor(json?.path ?? null)
    let saved: SavedFull['report'] = null
    let reportError: Error | null = null
    if (json?.at === 'repo') {
      const c = yield* io.writeNew(where.repoReport, report).pipe(Effect.result)
      if (c._tag === 'Success') saved = { at: 'repo', path: where.repoReport }
      else repoError ??= c.failure
    }
    if (saved === null) {
      const d = yield* io.write(where.homeReport, report).pipe(Effect.result)
      if (d._tag === 'Success') saved = { at: 'home', path: where.homeReport }
      else reportError = d.failure
    }
    return { json, report: saved, repoError, jsonError, reportError }
  })

/**
 * `live.json` as HEAD holds it: `text` is null where HEAD has no such file, and a file that is not JSON or lacks a
 * string `commit`, `model` or `run` is unreadable, with the hash of its text for the result to keep.
 */
export function readLive(
  text: string | null,
): { tag: 'none' } | { tag: 'live'; live: LiveRecord } | { tag: 'unreadable'; hash: string } {
  if (text === null) return { tag: 'none' }
  try {
    const v = JSON.parse(text) as Record<string, unknown> | null
    if (
      v !== null &&
      typeof v === 'object' &&
      [v.commit, v.model, v.run].every((x) => typeof x === 'string' && x !== '')
    ) {
      return { tag: 'live', live: { commit: v.commit as string, model: v.model as string, run: v.run as string } }
    }
  } catch {
    // unreadable, below
  }
  return { tag: 'unreadable', hash: hashOf(text) }
}

/** A saved result by its run's name, read from the files of `results/` and of the runs under `LINGTAI_HOME`. */
export function findRun(
  name: string,
  repoFiles: readonly CaseFile[],
  homeFiles: readonly CaseFile[],
): RunResult | null {
  for (const f of [
    ...repoFiles.filter((x) => x.name === `${name}.json`),
    ...homeFiles.filter((x) => x.name === `${name}.json`),
  ]) {
    const r = parsedResult(f.text)
    if (r !== null) return r
  }
  return null
}

/** A result that parses, of a format this code knows, with its cases; or the reason it is refused, by name. */
export function readResult(text: string): { result: RunResult } | { refused: string } {
  let r: Partial<RunResult> | null
  try {
    r = JSON.parse(text) as Partial<RunResult> | null
  } catch {
    return { refused: '不是 JSON' }
  }
  if (r === null || typeof r !== 'object') return { refused: '不是一个结果' }
  if (!FORMATS.includes(r.format as number)) return { refused: `format ${String(r.format)} 这份代码不认识` }
  if (
    !Array.isArray(r.cases) ||
    typeof r.run !== 'string' ||
    typeof r.model !== 'string' ||
    typeof r.ended !== 'string'
  ) {
    return { refused: '缺了 run、model、ended 或 cases' }
  }
  if (r.grader === undefined || typeof r.prompt?.hash !== 'string') return { refused: '缺了 grader 或 prompt.hash' }
  const result = r as RunResult
  // Format 1 stored the samples' hash as each case's `promptHash`, which is not what format 2 stores (the prompt that was
  // sent): read as unknown, so that the two are never compared.
  if ((r.format as number) === 1)
    return { result: { ...result, cases: result.cases.map((c) => ({ ...c, promptHash: null })) } }
  return { result }
}

export const parsedResult = (text: string): RunResult | null => {
  const r = readResult(text)
  return 'result' in r ? r.result : null
}

/** Every saved result that reads, by run name. `home` files are named `<run>.json` by the caller. */
export const resultsOf = (files: readonly CaseFile[]): RunResult[] =>
  files.flatMap((f) => {
    const r = parsedResult(f.text)
    return r === null ? [] : [r]
  })
