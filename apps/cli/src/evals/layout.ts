/**
 * The layout eval's logic (#1995, ADR 0133): the case form, the labels, the grade. Everything here but `readCases`
 * is pure, so the unit half proves it with a fake `Model` and a fake `Browser` and never starts either.
 *
 * It copies none of the runner: a case is run by `runCases`, and the `Model` handed to it is wrapped so that each
 * call's snapshot and answer are kept for the grade.
 */
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import {
  type Browser,
  type Model,
  type ModelAnswer,
  type Page,
  type PageError,
  type RunSummary,
  WriteFailed,
  asPlace,
  lineText,
  parseCases,
  refOfLine,
  runCases,
} from '@lingtai/verify'
import { Effect } from 'effect'

export interface CaseFile {
  name: string
  step: string
  expect: 'pass' | 'fail'
  /** The start of the element's snapshot line, or null where the page has none. */
  a: string | null
  /** Absent for `in the window`. */
  b: string | null | undefined
  absent: string | undefined
  why: string
  heldOut: boolean
  from: string | undefined
}

const KEYS = new Set(['step', 'expect', 'a', 'b', 'absent', 'why', 'heldOut', 'from'])

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads one `case.json`. A refusal names the case, and never a guess. */
export function parseCaseFile(name: string, text: string): CaseFile | { refused: string } {
  const refuse = (why: string) => ({ refused: `case ${name}: ${why}` })
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (e) {
    return refuse(`case.json is not JSON (${e instanceof Error ? e.message : String(e)})`)
  }
  if (!isRecord(doc)) return refuse('case.json is not an object')
  for (const key of Object.keys(doc)) if (!KEYS.has(key)) return refuse(`case.json has no field "${key}"`)
  const { step, expect, a, b, absent, why, heldOut, from } = doc
  if (typeof step !== 'string') return refuse('"step" is a string')
  if (expect !== 'pass' && expect !== 'fail') return refuse('"expect" is "pass" or "fail"')
  if (a !== null && typeof a !== 'string') return refuse('"a" is a string, or null where the page has no such element')
  if (typeof why !== 'string') return refuse('"why" is a string')
  if (typeof heldOut !== 'boolean') return refuse('"heldOut" is true or false')
  if (from !== undefined && typeof from !== 'string') return refuse('"from" is a string')
  if (absent !== undefined && typeof absent !== 'string') return refuse('"absent" is a string')
  const parsed = parseCases(`## ${name}\n- do: open /${name}/page.html\n- ${step}`)
  if (!parsed.ok) return refuse(`"step" does not parse: ${parsed.refusals.map((r) => r.reason).join('; ')}`)
  const layout = parsed.useCases[0]?.steps[1]
  if (layout === undefined || (layout.kind !== 'align' && layout.kind !== 'space')) {
    return refuse('"step" is an `align` or a `same space` check')
  }
  const inWindow = layout.kind === 'space' && layout.b === 'window'
  if (inWindow && b !== undefined) return refuse('"b" is left out where the step is `in the window`')
  if (!inWindow && b === undefined) return refuse('"b" is required')
  if (b !== undefined && b !== null && typeof b !== 'string') return refuse('"b" is a string, or null')
  const hasNull = a === null || b === null
  if (hasNull && absent === undefined) return refuse('a null label needs "absent": the line the element would have')
  if (!hasNull && absent !== undefined) return refuse('"absent" is for a case with a null label')
  return { name, step, expect, a, b, absent, why, heldOut, from }
}

/** What `placePrompt` puts last (`packages/verify/src/run.ts`): the snapshot is the tail of the prompt. */
const SNAPSHOT_MARK = '\nSnapshot:\n'

export const snapshotOf = (prompt: string): string => {
  const at = prompt.lastIndexOf(SNAPSHOT_MARK)
  return at < 0 ? '' : prompt.slice(at + SNAPSHOT_MARK.length)
}

/** The ref of the line a label names, or why it names none. */
export function resolveLabel(snapshot: string, label: string): { ref: string } | { refused: string } {
  const numbered = /^(.*\S)\s+#(\d+)$/.exec(label)
  const prefix = numbered === null ? label : numbered[1]!
  const wanted = numbered === null ? null : Number(numbered[2])
  const hits = snapshot
    .split('\n')
    .filter((l) => lineText(l).startsWith(prefix))
    .flatMap((l) => {
      const ref = refOfLine(l)
      return ref === null ? [] : [ref]
    })
  if (hits.length === 0) return { refused: `"${label}" matches no line` }
  if (wanted === null) {
    return hits.length === 1 ? { ref: hits[0]! } : { refused: `"${label}" matches ${hits.length} lines: give #N` }
  }
  const ref = hits[wanted - 1]
  return ref === undefined ? { refused: `"${label}" names the line ${wanted} of ${hits.length}` } : { ref }
}

export interface Labels {
  a: string | null
  /** Undefined for `in the window`. */
  b: string | null | undefined
}

/** The labels as refs on one snapshot: a null stays null, and an `absent` that a line starts is refused. */
export function resolveLabels(c: CaseFile, snapshot: string): Labels | { refused: string } {
  if (c.absent !== undefined && snapshot.split('\n').some((l) => lineText(l).startsWith(c.absent!))) {
    return { refused: `"absent" ${JSON.stringify(c.absent)} matches a line` }
  }
  const one = (label: string | null | undefined): string | null | undefined | { refused: string } => {
    if (label === undefined || label === null) return label
    const r = resolveLabel(snapshot, label)
    return 'ref' in r ? r.ref : r
  }
  const a = one(c.a)
  const b = one(c.b)
  if (typeof a === 'object' && a !== null) return a
  if (typeof b === 'object' && b !== null) return b
  return { a: (a as string | null | undefined) ?? null, b: b as string | null | undefined }
}

export interface Call {
  snapshot: string
  answer: ModelAnswer
  /** The labels on this call's snapshot; null where they would not resolve. */
  labels: Labels | null
}

export interface Recording {
  calls: Call[]
  /** Set when a label was refused at the first call: the run is stopped and no inner call was made. */
  refusal: string | null
  /** The first measurement the page failed to make (#2010), in the page's own words; a later try never clears it. */
  broken: string | null
}

/**
 * Hands the runner a page that is the real one, except that a failed `seen`, `window` or `unstyled` is kept in `rec`
 * as it happens. The runner still sees the failure and tries again; a good second try must not hide the first.
 */
export function watching(browser: Browser, rec: Recording): Browser {
  return {
    useCase: (name, body) =>
      browser.useCase(name, (page) => {
        const keep =
          <A extends unknown[], T>(call: (a: A) => string, f: (...a: A) => Effect.Effect<T, PageError>) =>
          (...a: A) =>
            f.apply(page, a).pipe(
              Effect.tapError((e) =>
                Effect.sync(() => {
                  rec.broken ??= `the page broke: ${call(a)} failed: ${e.message}`
                }),
              ),
            )
        const watched = Object.assign(Object.create(page) as Page, {
          seen: keep((a) => `seen(${String(a[0])})`, page.seen),
          window: keep(() => 'window()', page.window),
          unstyled: keep(() => 'unstyled()', page.unstyled),
        })
        return body(watched)
      }),
  }
}

/**
 * Wraps `inner`, keeping each call. The labels are checked at the case's first call, because the snapshot exists
 * only once the browser has the page open. A refusal aborts the case's run (`abort`, a signal of the case's own: Ctrl+C's would interrupt the host before it printed the refusal) and
 * answers nothing, so the inner model is never asked.
 *
 * A real run (#1996) starts with a full `--dry` pass, so that every label is proven before any money is spent.
 */
export function recording(inner: Model, c: CaseFile, abort: () => void): { model: Model; rec: Recording } {
  const rec: Recording = { calls: [], refusal: null, broken: null }
  const model: Model = {
    ask: (q) =>
      Effect.gen(function* () {
        const snapshot = snapshotOf(q.prompt)
        const labels = resolveLabels(c, snapshot)
        if (rec.calls.length === 0 && 'refused' in labels) {
          rec.refusal = `case ${c.name}: ${labels.refused}`
          abort()
          return { answer: null, costUsd: 0, failure: 'stopped' }
        }
        const got = yield* inner.ask(q)
        rec.calls.push({ snapshot, answer: got, labels: 'refused' in labels ? null : labels })
        return got
      }),
  }
  return { model, rec }
}

/** The model of `--dry`: it answers from the labels, as a model that was always right would. */
export const dryModel = (c: CaseFile): Model => ({
  ask: (q) =>
    Effect.sync(() => {
      const labels = resolveLabels(c, snapshotOf(q.prompt))
      if ('refused' in labels) return { answer: null, costUsd: 0, failure: labels.refused }
      return {
        answer: { a: labels.a, ...(labels.b === undefined ? {} : { b: labels.b }), reason: 'from the labels' },
        costUsd: 0,
        failure: null,
      }
    }),
})

export type Grade = 'no answer' | 'not found' | 'miss' | 'wrong element' | 'false alarm' | 'right'

export interface Graded {
  grade: Grade
  /** Where there was a second call: whether it named the labelled elements. Null: there was one call. */
  recovered: boolean | null
}

/** Whether an answer named exactly the labelled elements, in order (a swapped pair is other elements). */
function namedLabelled(answer: ModelAnswer, labels: Labels | null): boolean {
  const named = answer.failure === null ? asPlace(answer.answer) : null
  if (named === null || labels === null) return false
  // One ref for both is one element measured against itself: other elements, whatever the labels resolved to.
  if (named.b !== null && named.a === named.b) return false
  return named.a === labels.a && (labels.b === undefined || named.b === labels.b)
}

/** The first applicable grade of the first call (ADR 0133 §3); the second call, if any, is only reported. */
export function gradeCalls(expect: 'pass' | 'fail', step: 'passed' | 'failed', calls: readonly Call[]): Graded {
  const first = calls[0]!
  const recovered = calls[1] === undefined ? null : namedLabelled(calls[1].answer, calls[1].labels)
  const named = first.answer.failure === null ? asPlace(first.answer.answer) : null
  const labels = first.labels
  if (named === null || labels === null) return { grade: 'no answer', recovered }
  const inWindow = labels.b === undefined
  const missing =
    (named.a === null && labels.a !== null) ||
    (!inWindow && named.b === null && labels.b !== null && labels.b !== undefined)
  if (missing) return { grade: 'not found', recovered }
  const other = !namedLabelled(first.answer, labels)
  if (expect === 'fail' && (step === 'passed' || other)) return { grade: 'miss', recovered }
  if (expect === 'pass' && other) return { grade: 'wrong element', recovered }
  if (expect === 'pass' && step === 'failed') return { grade: 'false alarm', recovered }
  return { grade: 'right', recovered }
}

export type CaseResult = { case: CaseFile; graded: Graded } | { case: CaseFile; stop: string }

/** The run stopped for the harness's fault: the case is named and has no score. */
export function stopOf(summary: RunSummary, rec: Recording): string | null {
  if (rec.refusal !== null) return rec.refusal
  if (summary.end !== 'finished') return `the run ended ${summary.end}`
  if (rec.broken !== null) return rec.broken
  const uc = summary.results[0]
  if (uc === undefined) return 'the run wrote no result'
  const open = uc.steps[0]
  if (open?.status !== 'passed') return `the page did not open: ${open?.message ?? open?.status ?? 'no step'}`
  const layout = uc.steps[1]
  if (layout === undefined || (layout.status !== 'passed' && layout.status !== 'failed')) {
    return `the layout step ended ${layout?.status ?? 'missing'}${layout?.message == null ? '' : `: ${layout.message}`}`
  }
  if (uc.status === 'broken') return `the use case is broken${uc.message === null ? '' : `: ${uc.message}`}`
  if (rec.calls.length === 0) return 'the model was never asked'
  return null
}

export interface RunOne {
  browser: Browser
  model: Model
  base: string
  signal: AbortSignal
  abort: () => void
  /** Names the run's calls and its Claude sessions; two runs of one case must not share one. */
  runStamp?: string
}

/** Runs one case through `runCases` and grades it. */
export function runCase(c: CaseFile, deps: RunOne): Effect.Effect<CaseResult> {
  return Effect.gen(function* () {
    const parsed = parseCases(`## ${c.name}\n- do: open /${c.name}/page.html\n- ${c.step}`)
    if (!parsed.ok) return { case: c, stop: `case ${c.name}: its step does not parse` }
    const { model, rec } = recording(deps.model, c, deps.abort)
    const summary = yield* runCases(parsed.useCases, {
      browser: watching(deps.browser, rec),
      model,
      spent: () => Effect.void,
      stash: () => Effect.fail(new WriteFailed({ message: 'no case has a look:' })),
      write: () => Effect.void,
      base: deps.base,
      signal: deps.signal,
      runStamp: deps.runStamp ?? `evals-${c.name}`,
    }).pipe(Effect.orDie)
    const stop = stopOf(summary, rec)
    if (stop !== null) return { case: c, stop }
    const step = summary.results[0]!.steps[1]!.status as 'passed' | 'failed'
    return { case: c, graded: gradeCalls(c.expect, step, rec.calls) }
  })
}

/** Every `evals/layout/cases/<name>/case.json`, by name. A form error is returned, never thrown. */
export function readCases(dir: string): Effect.Effect<{ cases: CaseFile[]; refused: string[] }, Error> {
  return Effect.tryPromise({
    try: () =>
      readdir(dir, { withFileTypes: true }).then((entries) =>
        Promise.all(
          entries
            .filter((e) => e.isDirectory())
            .map((e) => e.name)
            .sort()
            .map((name) => readFile(join(dir, name, 'case.json'), 'utf8').then((text) => parseCaseFile(name, text))),
        ),
      ),
    catch: (e) => new Error(`cannot read the cases in ${dir}: ${e instanceof Error ? e.message : String(e)}`),
  }).pipe(
    Effect.map((all) => ({
      cases: all.filter((r): r is CaseFile => !('refused' in r)),
      refused: all.flatMap((r) => ('refused' in r ? [r.refused] : [])),
    })),
  )
}
