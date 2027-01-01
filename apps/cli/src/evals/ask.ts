/**
 * Asking the model for an eval: every call recorded, the command's one budget, and what is tried again (ADR 0133 §8).
 * The budget is held here, before a call is made, since a command's own budget flag is read after the money is spent.
 * There is no `async` and no `Effect.run*` here: the only IO is the `write` that is handed in.
 */
import type { Model, ModelAnswer } from '@lingtai/verify'
import { Clock, Effect } from 'effect'

/** One command stops here. */
export const CAP_USD = 5
/** What one call may cost at the most (`limits.usd` of `runtimeModel`): kept back for each call that is out. */
export const RESERVE_USD = 0.5
/** What a call with no price, or one cut short, counts as. */
export const UNPRICED_USD = 0.1
/** What a run's asker answers once the command has stopped. */
export const STOPPED = 'stopped'

export type StoppedBy = 'case' | 'cap' | 'ctrl-c'
export type StoppedKind = 'page' | 'measurement' | 'case' | 'service'

/** Why the command stopped, and the case that stopped it where a case did. */
export interface Halt {
  by: StoppedBy
  why: string
  caseName: string | null
  kind: StoppedKind | null
}

export interface Ledger {
  priced: number
  unpriced: number
  /** Calls made and not back yet: each could still cost the reserve. */
  asking: number
  /** Set once, by whichever stop comes first. From then on no ask is answered. */
  halt: Halt | null
}
export const newLedger = (): Ledger => ({ priced: 0, unpriced: 0, asking: 0, halt: null })
export const totalOf = (l: Ledger): number => l.priced + l.unpriced * UNPRICED_USD
/** The first stop stays: a later one is a consequence of it. */
export const stop = (l: Ledger, h: Halt): void => {
  l.halt ??= h
}

/** What one run of a case asked, and what it cost: every call counts, a retried one too. */
export interface RunState {
  asks: number
  calls: number
  /** Whether the run's first ask ended as a failure (a misfit is an answer, not a failure). */
  firstFailed: boolean
  /** Null where any call had no price. */
  costUsd: number | null
  ms: number
}
export const newRunState = (): RunState => ({ asks: 0, calls: 0, firstFailed: false, costUsd: 0, ms: 0 })

type Kind = 'ok' | 'usd' | 'cancel' | 'timeout' | 'error'

const classify = (r: ModelAnswer, cancelled: boolean): Kind => {
  if (r.failure === null || r.misfit === true) return 'ok'
  if (r.failure.startsWith('out-of-usd')) return 'usd'
  if (cancelled) return 'cancel'
  return r.failure.startsWith('timeout') ? 'timeout' : 'error'
}

export interface RecordedOptions {
  /** `--model`; absent, the question's own. */
  model: string | undefined
  ledger: Ledger
  /** Where this run's records go: `<run>/<scenario>/<case>/<n>`. */
  dir: string
  caseName: string
  write: (path: string, text: string) => Effect.Effect<void>
  /** Ends this run's case, through the case's own controller and never Ctrl+C's. */
  abort: () => void
}

/**
 * `inner` for one run of one case. One ask is at most two calls: a service failure is tried once more under a call id
 * and a record of its own. A stop of any kind answers nothing from then on, so production's second ask can neither
 * spend nor hide it.
 */
export function recorded(inner: Model, o: RecordedOptions): { model: Model; state: RunState } {
  const { ledger } = o
  const state = newRunState()
  const stopped = (): ModelAnswer => {
    o.abort()
    return { answer: null, costUsd: 0, failure: STOPPED }
  }

  /** One call to `inner`, or null where the command has stopped. */
  const call = (q: Parameters<Model['ask']>[0], callId: string): Effect.Effect<ModelAnswer | null> =>
    Effect.gen(function* () {
      // The check and the count are one step with no `yield*` between: four cases ask at once, and a fiber only
      // gives way at a yield, so no other case can slip in between them.
      if (ledger.halt === null && totalOf(ledger) + (ledger.asking + 1) * RESERVE_USD > CAP_USD) {
        stop(ledger, {
          by: 'cap',
          why: `已经花了 $${totalOf(ledger).toFixed(2)}，还有 ${ledger.asking} 个调用没回来，再问一次可能超过 $${CAP_USD}`,
          caseName: null,
          kind: null,
        })
      }
      if (ledger.halt !== null) return null
      ledger.asking += 1
      const t0 = yield* Clock.currentTimeMillis
      const got = yield* inner.ask({ ...q, callId, ...(o.model === undefined ? {} : { model: o.model }) }).pipe(
        // A call cut short has no receipt, and was paid for all the same.
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            ledger.asking -= 1
            ledger.unpriced += 1
          }),
        ),
      )
      ledger.asking -= 1
      if (got.costUsd === null) ledger.unpriced += 1
      else ledger.priced += got.costUsd
      const ms = (yield* Clock.currentTimeMillis) - t0
      state.calls += 1
      state.ms += ms
      state.costUsd = state.costUsd === null || got.costUsd === null ? null : state.costUsd + got.costUsd
      yield* o.write(
        `${o.dir}/call-${state.calls}.json`,
        `${JSON.stringify({ answer: got.answer, failure: got.failure, costUsd: got.costUsd, unpriced: got.costUsd === null, callId }, null, 2)}\n`,
      )
      return got
    })

  const stopFor = (kind: 'usd' | 'cancel', r: ModelAnswer): void =>
    stop(
      ledger,
      kind === 'usd'
        ? { by: 'cap', why: `${o.caseName} 的一次调用花到了自己的上限：${r.failure}`, caseName: null, kind: null }
        : { by: 'case', why: `${o.caseName} 的一次调用被取消：${r.failure}`, caseName: null, kind: null },
    )

  const model: Model = {
    ask: (q) =>
      Effect.gen(function* () {
        state.asks += 1
        const first = state.asks === 1
        const a = yield* call(q, q.callId)
        if (a === null) return stopped()
        const ka = classify(a, q.signal.aborted)
        if (ka === 'usd' || ka === 'cancel') {
          stopFor(ka, a)
          return stopped()
        }
        let final = a
        if (ka !== 'ok') {
          const b = yield* call(q, `${q.callId}:2`)
          if (b === null) return stopped()
          const kb = classify(b, q.signal.aborted)
          if (kb === 'usd' || kb === 'cancel') {
            stopFor(kb, b)
            return stopped()
          }
          // Two timeouts are a failed call for production to see; any other pair interrupts the run.
          if (kb !== 'ok' && !(ka === 'timeout' && kb === 'timeout')) {
            stop(ledger, {
              by: 'case',
              why: `${o.caseName} 的调用失败了两次：${a.failure}；${b.failure}`,
              caseName: o.caseName,
              kind: 'service',
            })
            return stopped()
          }
          final = b
        }
        if (first && final.failure !== null && final.misfit !== true) state.firstFailed = true
        return final
      }),
  }
  return { model, state }
}
