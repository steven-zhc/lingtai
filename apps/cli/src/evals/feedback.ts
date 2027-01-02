/**
 * The feedback loop of a paid run (ADR 0133 §7, #2037): why each wrong ordinary case went wrong, and those answers put
 * together by problem, asked one call after another after the summary. It decides nothing. Like the summary it has its
 * own loop and never goes through `recorded`, which tries a failure once more: two attempts there would be four calls.
 * There is no `async` and no `Effect.run*` here: the only IO is the `write` and the model that are handed in.
 */
import {
  type CaseFacts,
  type CaseFeedback,
  FEEDBACK_MODEL,
  type Group,
  askOrder,
  caseAsk,
  groupsAsk,
  readCase,
  readGroups,
  sortGroups,
} from '@lingtai/evals/feedback'
import type { Model } from '@lingtai/verify'
import { Effect, type Scope } from 'effect'

import { FEEDBACK_ASIDE_USD, UNPRICED_USD } from './ask.ts'
import type { Progress } from './run.ts'
import type { RunFeedback } from './store.ts'
import { feedbackPlain } from './terminal.ts'

/** What one call may cost at the most: `usd` of its launch. */
export const FEEDBACK_CALL_USD = 0.1
/** No new call is made this long after the first. */
export const FEEDBACK_MS = 300_000

export interface WrongCase extends CaseFacts {
  /** The number of wrong runs, for the order. */
  runsWrong: number
}

export interface FeedbackInput {
  cases: readonly WrongCase[]
  make: Effect.Effect<Model, { message: string }, Scope.Scope> | undefined
  itemName: (id: string) => string
  scrub: (text: string) => string
  write: (path: string, text: string) => Effect.Effect<void>
  runDir: string
  callPrefix: string
  now: () => Date
  signal: AbortSignal
  progress: Progress
}

export interface Asked {
  feedback: RunFeedback
  byCase: ReadonlyMap<string, CaseFeedback>
}

const ALL = FEEDBACK_ASIDE_USD

export function feedbackOf(i: FeedbackInput): Effect.Effect<Asked, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { asked, past } = askOrder(i.cases)
    const byCase = new Map<string, CaseFeedback>()
    const missing: RunFeedback['missing'] = past.map((c) => ({ case: c, why: 'limit' as const }))
    const made = yield* (i.make ?? Effect.fail({ message: 'no feedback model' })).pipe(Effect.result)
    if (made._tag === 'Failure') {
      return {
        feedback: {
          groups: null,
          missing: [...asked.map((c) => ({ case: c, why: 'failed' as const })), ...missing],
          model: null,
          costUsd: 0,
        },
        byCase,
      }
    }
    const model = made.success
    let calls = 0
    let spent = 0
    let unpriced = 0
    let first: number | null = null
    let begun = false
    /** Whether one more call may be made now: the money, and then the five minutes. */
    const allowed = (reserve: number): boolean => {
      if (spent + unpriced * UNPRICED_USD + FEEDBACK_CALL_USD + reserve > ALL + 1e-9) return false
      return first === null || i.now().getTime() - first < FEEDBACK_MS
    }
    const ask = (q: { prompt: string; schema: Parameters<Model['ask']>[0]['schema'] }, id: string, file: string) =>
      Effect.gen(function* () {
        if (!begun) {
          begun = true
          i.progress.begin(feedbackPlain(FEEDBACK_MODEL), feedbackPlain(FEEDBACK_MODEL))
        }
        first ??= i.now().getTime()
        calls += 1
        const got = yield* model.ask({
          prompt: i.scrub(q.prompt),
          schema: q.schema,
          model: FEEDBACK_MODEL,
          signal: i.signal,
          callId: id,
          misfit: 'end',
        })
        if (got.costUsd === null) unpriced += 1
        else spent += got.costUsd
        yield* i.write(
          `${i.runDir}/${file}`,
          `${JSON.stringify({ answer: got.answer, failure: got.failure, costUsd: got.costUsd, unpriced: got.costUsd === null, ...(got.usage === undefined ? {} : { usage: got.usage }) }, null, 2)}\n`,
        )
        return got
      })

    /** The answer of one question, read by `read`: at most two calls, and none after a call that ended at its own limit. */
    const twice = <T>(
      q: { prompt: string; schema: Parameters<Model['ask']>[0]['schema'] },
      id: string,
      file: (n: number) => string,
      reserve: number,
      read: (answer: unknown) => T | null,
    ) =>
      Effect.gen(function* () {
        let why: 'stopped' | 'limit' | 'failed' = 'failed'
        for (const n of [1, 2]) {
          if (i.signal.aborted) return { why: 'stopped' as const }
          // Only a question never asked is `limit`; one that was asked and failed stays `failed`.
          if (!allowed(reserve)) return n === 1 ? { why: 'limit' as const } : { why }
          const got = yield* ask(q, `${id}-${n}`, file(n))
          // An answer that came back and reads is kept, whatever Ctrl+C did meanwhile.
          const read1 = got.failure === null ? read(got.answer) : null
          if (read1 !== null) return { value: read1 }
          if (i.signal.aborted) return { why: 'stopped' as const }
          if (got.failure !== null && got.failure.startsWith('out-of-usd')) return { why: 'failed' as const }
          why = 'failed'
        }
        return { why }
      })

    const attempts = Effect.gen(function* () {
      for (const [k, name] of asked.entries()) {
        const c = i.cases.find((x) => x.name === name)!
        const got = yield* twice(
          caseAsk(c, i.itemName),
          `${i.callPrefix}-${k + 1}`,
          (n) => `feedback-${k + 1}-${n}.json`,
          FEEDBACK_CALL_USD,
          readCase,
        )
        if (got.value !== undefined) byCase.set(name, got.value)
        else missing.push({ case: name, why: got.why })
      }
      const have = asked.filter((n) => byCase.has(n))
      let groups: Group[] | null = null
      if (have.length >= 2) {
        const got = yield* twice(
          groupsAsk(have.map((n) => ({ case: n, feedback: byCase.get(n)! }))),
          `${i.callPrefix}-groups`,
          (n) => `feedback-groups-${n}.json`,
          0,
          (answer) => readGroups(answer, have),
        )
        if (got.value !== undefined) {
          const wrong = (n: string) => i.cases.find((x) => x.name === n)?.runsWrong ?? 0
          groups = sortGroups(got.value, wrong)
        }
      }
      return groups
    })
    const groups = yield* attempts.pipe(Effect.ensuring(Effect.sync(() => begun && i.progress.end())))
    return {
      feedback: {
        groups,
        missing,
        model: calls === 0 ? null : FEEDBACK_MODEL,
        costUsd: calls === 0 ? 0 : unpriced > 0 ? null : spent,
      },
      byCase,
    }
  })
}
