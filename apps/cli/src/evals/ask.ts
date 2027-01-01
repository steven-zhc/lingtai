/**
 * Asking the model for an eval: every call recorded, and the command's one budget (ADR 0133 §8). The budget is held
 * here, before a call is made, since a command's own budget flag is read after the money is spent.
 */
import type { Model, ModelAnswer } from '@lingtai/verify'
import { Clock, Effect } from 'effect'

import type { Call } from '../../../../evals/define.ts'

/** One command stops here. */
export const CAP_USD = 5
/** What one more call could cost at the most; it is not made where that could pass the cap. */
export const RESERVE_USD = 0.3
/** Set aside for the summary before the first case runs. */
export const SUMMARY_USD = 0.3
/** What a call with no price counts as. */
export const UNPRICED_USD = 0.1

export interface Ledger {
  priced: number
  unpriced: number
  /** Calls made and not back yet: each could still cost the reserve. */
  asking: number
  /** Why the run stops, once it does. */
  halt: string | null
}
export const newLedger = (): Ledger => ({ priced: 0, unpriced: 0, asking: 0, halt: null })
export const totalOf = (l: Ledger): number => l.priced + l.unpriced * UNPRICED_USD

/** The model did not answer because the service failed, and not because its answer was no good. */
export const serviceFailed = (a: ModelAnswer): 'timeout' | 'error' | null =>
  a.failure === null || a.misfit === true ? null : a.failure.startsWith('timeout') ? 'timeout' : 'error'

/** `inner` on `model`, each call paid from `ledger` and kept in `calls`. `abort` stops the run a refused call was for. */
export function recorded(
  inner: Model,
  o: { model: string; ledger: Ledger; aside: number; calls: Call[]; abort: () => void },
): Model {
  return {
    ask: (q) =>
      Effect.gen(function* () {
        const { ledger } = o
        if (ledger.halt === null && totalOf(ledger) + (ledger.asking + 1) * RESERVE_USD + o.aside > CAP_USD) {
          ledger.halt = `已经花了 $${totalOf(ledger).toFixed(2)}，再问一次可能超过 $${CAP_USD}`
        }
        if (ledger.halt !== null) {
          o.abort()
          return { answer: null, costUsd: 0, failure: 'stopped' } satisfies ModelAnswer
        }
        ledger.asking += 1
        const t0 = yield* Clock.currentTimeMillis
        const answer = yield* inner.ask({ ...q, model: o.model }).pipe(
          // A call cut short has no receipt, and was paid for all the same.
          Effect.onInterrupt(() => Effect.sync(() => void (ledger.unpriced += 1))),
          Effect.ensuring(Effect.sync(() => void (ledger.asking -= 1))),
        )
        if (answer.costUsd === null) ledger.unpriced += 1
        else ledger.priced += answer.costUsd
        o.calls.push({ prompt: q.prompt, answer, ms: (yield* Clock.currentTimeMillis) - t0 })
        return answer
      }),
  }
}
