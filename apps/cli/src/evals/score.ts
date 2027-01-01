/**
 * The layout eval's score (#1996, ADR 0133, ADR 0134 §7): the grade of a case over its runs, the verdict of a set,
 * the money the runner holds itself, and the summary as markdown. Nothing here does IO: every write is a function
 * handed in, so the unit half proves it with plain values and never starts a browser.
 */
import type { Item } from '@lingtai/evals/define'
import type { Model, ModelAnswer } from '@lingtai/verify'
import { Effect } from 'effect'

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

/** What one run of a case came to: the grader's items for its first answer, and whether a second one recovered. */
export interface Graded {
  items: readonly Item[]
  /** Where there was a second answer: whether every item passed on it. Null: there was one call. */
  recovered: boolean | null
}

/** A run is right when every item passes. */
export const runRight = (g: Graded): boolean => g.items.every((i) => i.result === 'pass')

/** A case is right when all its runs are. */
export const caseRight = (runs: readonly Graded[]): boolean => runs.every(runRight)

export type Verdict = 'passes' | 'fails' | 'incomplete'

/**
 * *incomplete* where the run was halted or an artifact (answer, grade, snapshot) could not be written; *fails* where
 * any case is not right (ADR 0134 §7: no wrong answer is allowed); else *passes*.
 */
export function verdictOf(right: readonly boolean[], halted: boolean, writeFailures = 0): Verdict {
  if (halted || writeFailures > 0) return 'incomplete'
  return right.every((r) => r) ? 'passes' : 'fails'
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
  /** Where this run's answers go: `<home>/evals/<eval>/<run>/<scenario>/<case>/<n>`. */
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
  eval: string
  /** The grader's items: each one's name and what a person calls it. */
  items: Readonly<Record<string, string>>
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
  priced: number
  unpriced: number
  halt: string | null
  /** Artifacts that could not be written, `path: reason`. */
  writeFailures: readonly string[]
}

export function summaryOf(i: SummaryInput): { text: string; verdict: Verdict } {
  const right = i.scored.map((s) => caseRight(s.runs))
  const verdict = verdictOf(right, i.halt !== null, i.writeFailures.length)
  const differ = i.scored.filter((s) => new Set(s.runs.map(runRight)).size > 1).length
  const second = i.scored.flatMap((s) => s.runs).filter((r) => r.recovered !== null)
  const recovered = second.filter((r) => r.recovered === true).length
  const failed = (item: string) =>
    i.scored.filter((s) => s.runs.some((r) => r.items.some((x) => x.item === item && x.result === 'fail'))).length
  const reasons = (runs: readonly Graded[]) =>
    runs
      .map((r, n) => {
        const bad = r.items.filter((x) => x.result === 'fail').map((x) => `${i.items[x.item] ?? x.item}: ${x.reason}`)
        return `run ${n + 1}: ${bad.length === 0 ? 'right' : bad.join('; ')}`
      })
      .join(' | ')
  const lines = [
    `# ${i.eval} eval ${i.run}`,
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
    '## Cases by item failed',
    '',
    `- right: ${right.filter((r) => r).length}`,
    ...Object.keys(i.items).map((k) => `- ${k} (${i.items[k]}) failed: ${failed(k)}`),
    `- runs differ: ${differ}`,
    `- second call recovered: ${recovered} of ${second.length} runs that had one`,
    '',
    '## Not right',
    '',
    ...(right.some((r) => !r)
      ? i.scored.filter((s) => !caseRight(s.runs)).map((s) => `- ${s.name}: ${reasons(s.runs)}`)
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
