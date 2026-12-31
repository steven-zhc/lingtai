/**
 * The layout eval's score (#1996, ADR 0133, ADR 0134 §7): the grade of a case over its runs, the verdict of a set,
 * the money the runner holds itself, and the summary as markdown. Nothing here does IO: every write is a function
 * handed in, so the unit half proves it with plain values and never starts a browser.
 */
import type { Model, ModelAnswer } from '@lingtai/verify'
import { Effect } from 'effect'

import type { Grade, Graded } from './layout.ts'

/** Each case's step is asked this many times. */
export const RUNS = 3
/** A run stops where its total passes this (ADR 0134 §7). */
export const CAP_USD = 5
/** A call is not made once the total so far plus this would pass the cap. */
export const RESERVE_USD = 0.3
/** A call that costs more than this stops the run at once. */
export const ONE_CALL_USD = 0.3
/** What a call with no price counts as, towards the cap. */
export const UNPRICED_USD = 0.1

/** Worst first: the order `gradeCalls` applies the table of ADR 0133 §3. */
const WRONG_ORDER: readonly Grade[] = ['no answer', 'not found', 'miss', 'wrong element']

/** A case is right when all its runs are; a false alarm case when every wrong run was one; else the first listed. */
export function caseGrade(runs: readonly Grade[]): Grade {
  const wrong = runs.filter((g) => g !== 'right')
  if (wrong.length === 0) return 'right'
  if (wrong.every((g) => g === 'false alarm')) return 'false alarm'
  return WRONG_ORDER.find((g) => (wrong as readonly Grade[]).includes(g)) ?? wrong[0]!
}

export type Verdict = 'passes' | 'fails' | 'incomplete'

/**
 * *incomplete* where the run was halted or an artifact (answer, grade, snapshot) could not be written; *fails* on any grade but right or false alarm, or on more false alarm cases
 * than the list's limit (`null`, undecided, allows none); else *passes*.
 */
export function verdictOf(grades: readonly Grade[], halted: boolean, limit: number | null, writeFailures = 0): Verdict {
  if (halted || writeFailures > 0) return 'incomplete'
  if (grades.some((g) => g !== 'right' && g !== 'false alarm')) return 'fails'
  return grades.filter((g) => g === 'false alarm').length > (limit ?? 0) ? 'fails' : 'passes'
}

/** The money a run has spent and the run's reason for stopping, if it has one. */
export interface Ledger {
  /** The prices that were reported. */
  priced: number
  /** The calls that had none: each counts $0.10 towards the cap and is reported apart. */
  unpriced: number
  calls: number
  /** Whether the prompt snapshot has been written. */
  promptSeen: boolean
  /** Set once, by the cap or by one call over its limit. */
  halt: string | null
}

export const newLedger = (): Ledger => ({ priced: 0, unpriced: 0, calls: 0, promptSeen: false, halt: null })

/** What counts towards the cap. */
export const totalOf = (l: Ledger): number => l.priced + l.unpriced * UNPRICED_USD

export interface BudgetOptions {
  ledger: Ledger
  /** Stops the run without being Ctrl+C: a signal of the eval's own. */
  abort: () => void
  caseName: string
  /** Where this run's answers go: `<home>/evals/layout/<run>/<case>/<n>`. */
  dir: string
  write: (path: string, text: string) => Effect.Effect<void>
  /** Called with the prompt of the first call that reaches the inner model. */
  onFirstPrompt: (prompt: string) => Effect.Effect<void>
}

/**
 * The run's one cost ledger, around `inner`. In order: the cap is checked and a call that could pass it is not made;
 * the call is made; **the answer and its cost are taken before anything can abort**, because an abort interrupts the
 * runner ahead of its own `spent` (`verify-machine.ts`); then one call over $0.30 stops the run.
 */
export function budgeted(inner: Model, o: BudgetOptions): Model {
  let n = 0
  return {
    ask: (q) =>
      Effect.gen(function* () {
        const { ledger } = o
        if (ledger.halt === null && totalOf(ledger) + RESERVE_USD > CAP_USD) {
          ledger.halt = `the $${CAP_USD} cap: $${totalOf(ledger).toFixed(2)} spent, and one more call could pass it`
        }
        if (ledger.halt !== null) {
          o.abort()
          return { answer: null, costUsd: 0, failure: `stopped: ${ledger.halt}` } satisfies ModelAnswer
        }
        if (!ledger.promptSeen) {
          ledger.promptSeen = true
          yield* o.onFirstPrompt(q.prompt)
        }
        const got = yield* inner.ask(q)
        ledger.calls += 1
        if (got.costUsd === null) ledger.unpriced += 1
        else ledger.priced += got.costUsd
        n += 1
        yield* o.write(
          `${o.dir}/call-${n}.json`,
          `${JSON.stringify({ answer: got.answer, failure: got.failure, costUsd: got.costUsd, unpriced: got.costUsd === null }, null, 2)}\n`,
        )
        if (got.costUsd !== null && got.costUsd > ONE_CALL_USD) {
          ledger.halt = `one call cost $${got.costUsd.toFixed(2)} in case ${o.caseName}`
          o.abort()
        }
        return got
      }),
  }
}

/** The eval's model for the place call: `--model` replaces the production one before the port sees it. */
export const withModel = (inner: Model, model: string): Model => ({ ask: (q) => inner.ask({ ...q, model }) })

/** `YYYY-MM-DD-HHMM`, UTC: the run's id, its folder and its summary's name. */
export function runIdOf(now: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(now.getUTCFullYear(), 4)}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}`
}

export interface Scored {
  name: string
  runs: readonly Graded[]
}

export interface SummaryInput {
  run: string
  commit: string
  model: string
  overridden: boolean
  promptId: string | null
  measured: string
  /** Only the cases whose runs all finished. */
  scored: readonly Scored[]
  /** Cases the run did not finish, by name. */
  unfinished: readonly string[]
  heldOutRun: boolean
  leftOut: number
  falseAlarms: number | null
  priced: number
  unpriced: number
  halt: string | null
  /** Artifacts that could not be written, `path: reason`. */
  writeFailures: readonly string[]
}

const GRADES: readonly Grade[] = ['right', 'false alarm', 'no answer', 'not found', 'miss', 'wrong element']

export function summaryOf(i: SummaryInput): { text: string; verdict: Verdict } {
  const graded = i.scored.map((s) => ({ ...s, grade: caseGrade(s.runs.map((r) => r.grade)) }))
  const verdict = verdictOf(
    graded.map((g) => g.grade),
    i.halt !== null,
    i.falseAlarms,
    i.writeFailures.length,
  )
  const count = (g: Grade) => graded.filter((s) => s.grade === g).length
  const differ = graded.filter((s) => new Set(s.runs.map((r) => r.grade)).size > 1).length
  const second = graded.flatMap((s) => s.runs).filter((r) => r.recovered !== null)
  const recovered = second.filter((r) => r.recovered === true).length
  const lines = [
    `# layout eval ${i.run}`,
    '',
    `- date: ${i.run.slice(0, 10)} ${i.run.slice(11, 13)}:${i.run.slice(13)} UTC`,
    `- commit: ${i.commit}`,
    `- model: ${i.model}`,
    ...(i.overridden
      ? [`- **--model was used**: this is not the production model, and \`measured\` is for ${i.model}`]
      : []),
    `- prompt: ${i.promptId ?? 'none'}`,
    `- measured (for ${i.model}): ${i.measured}`,
    `- cases × runs: ${i.scored.length} × ${RUNS} (${i.heldOutRun ? 'held-out cases' : 'ordinary cases'})`,
    `- left out: ${i.leftOut} ${i.heldOutRun ? 'ordinary' : 'held-out'} case${i.leftOut === 1 ? '' : 's'}`,
    ...(i.halt === null ? [] : [`- stopped: ${i.halt}`]),
    ...(i.writeFailures.length === 0
      ? []
      : [`- artifacts not written (${i.writeFailures.length}): ${i.writeFailures.join('; ')}`]),
    ...(i.unfinished.length === 0 ? [] : [`- not scored, its runs did not finish: ${i.unfinished.join(', ')}`]),
    '',
    '## Cases by grade',
    '',
    ...GRADES.map((g) => `- ${g}: ${count(g)}`),
    `- runs differ: ${differ}`,
    `- second call recovered: ${recovered} of ${second.length} runs that had one`,
    `- false alarm limit: ${i.falseAlarms ?? 'undecided (0)'}`,
    '',
    '## Not right',
    '',
    ...(graded.some((g) => g.grade !== 'right')
      ? graded
          .filter((g) => g.grade !== 'right')
          .map((g) => `- ${g.name}: ${g.grade} (runs: ${g.runs.map((r) => r.grade).join(', ')})`)
      : ['none']),
    '',
    '## Cost',
    '',
    `- priced: $${i.priced.toFixed(4)}`,
    `- unpriced calls: ${i.unpriced} (each counted $${UNPRICED_USD.toFixed(2)} towards the cap, not in the priced figure)`,
    '',
    verdict,
    '',
  ]
  return { text: lines.join('\n'), verdict }
}
