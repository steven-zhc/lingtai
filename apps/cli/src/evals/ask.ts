/**
 * Asking the model for an eval: every call recorded, the command's one budget, and what is tried again (ADR 0133 §8).
 * The budget is held here, before a call is made, since a command's own budget flag is read after the money is spent.
 * There is no `async` and no `Effect.run*` here: the only IO is the `write` that is handed in.
 */
import type { Model, ModelAnswer } from '@lingtai/verify'
import { Clock, Effect } from 'effect'

/** One command stops here. */
export const CAP_USD = 5
/** Kept back from a full run's exam for its summary: two attempts at the most a call may cost (#2016). */
export const SUMMARY_ASIDE_USD = 1
/** Kept back from every run's exam for the feedback on its wrong cases (#2037). */
export const FEEDBACK_ASIDE_USD = 0.5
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
  /** What the stopping case's own entry says, where `why` must not: a held-out case's fault describes its page. */
  detail?: string
}

export interface Ledger {
  priced: number
  unpriced: number
  /** Every call's time, added up, in ms: a call of a case that never finished counts too. */
  ms: number
  /** Calls made and not back yet: each could still cost the reserve. */
  asking: number
  /** Set once, by whichever stop comes first. From then on no ask is answered. */
  halt: Halt | null
  /** What the exam may spend: `CAP_USD`, less what a full run keeps back for its summary. */
  capUsd: number
  /** What the money below `CAP_USD` is kept for: the summary and the feedback, or the feedback alone. */
  keptFor: 'summary-and-feedback' | 'feedback'
}
export const newLedger = (capUsd: number = CAP_USD, keptFor: Ledger['keptFor'] = 'feedback'): Ledger => ({
  priced: 0,
  unpriced: 0,
  ms: 0,
  asking: 0,
  halt: null,
  capUsd,
  keptFor,
})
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
  /** The prompt of the run's first ask: what was sent, which the prompt's own hash does not say (#2015). */
  prompt: string | null
}
export const newRunState = (): RunState => ({ asks: 0, calls: 0, firstFailed: false, costUsd: 0, ms: 0, prompt: null })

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
  /**
   * What any text that is copied, printed or shared calls the case; absent, its name. A held-out case's is fixed
   * wording: `caseName` still names it, for the one place that is allowed to (its own entry in the saved JSON).
   */
  label?: string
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
  const label = o.label ?? o.caseName
  const state = newRunState()
  const stopped = (): ModelAnswer => {
    o.abort()
    return { answer: null, costUsd: 0, failure: STOPPED }
  }

  /** The record of one call, as it is written. */
  const recordOf = (got: ModelAnswer, callId: string): string =>
    `${JSON.stringify({ answer: got.answer, failure: got.failure, costUsd: got.costUsd, unpriced: got.costUsd === null, callId, ...(got.usage === undefined ? {} : { usage: got.usage }) }, null, 2)}\n`

  /**
   * One call to `inner`, or null where the command has stopped. `latch` sees the answer as soon as it is counted and
   * before its record is written, so a stop it makes is in `ledger.halt` before any other case can ask again.
   */
  const call = (
    q: Parameters<Model['ask']>[0],
    callId: string,
    latch: (got: ModelAnswer) => void,
  ): Effect.Effect<ModelAnswer | null> =>
    Effect.gen(function* () {
      // The check and the count are one step with no `yield*` between: four cases ask at once, and a fiber only
      // gives way at a yield, so no other case can slip in between them.
      if (ledger.halt === null && totalOf(ledger) + (ledger.asking + 1) * RESERVE_USD > ledger.capUsd) {
        stop(ledger, {
          by: 'cap',
          why: `已经花了 $${totalOf(ledger).toFixed(2)}，还有 ${ledger.asking} 个调用没回来，再问一次可能超过 $${ledger.capUsd}${ledger.capUsd < CAP_USD ? (ledger.keptFor === 'feedback' ? `（$${FEEDBACK_ASIDE_USD} 留给了最后的反馈）` : `（$${SUMMARY_ASIDE_USD} 留给了最后的总结，$${FEEDBACK_ASIDE_USD} 留给了反馈）`) : ''}`,
          caseName: null,
          kind: null,
        })
      }
      if (ledger.halt !== null) return null
      ledger.asking += 1
      const t0 = yield* Clock.currentTimeMillis
      const got = yield* inner.ask({ ...q, callId, ...(o.model === undefined ? {} : { model: o.model }) }).pipe(
        // A call cut short has no receipt, and was paid for all the same: it is counted and it has its record.
        Effect.onInterrupt(() =>
          Effect.gen(function* () {
            ledger.asking -= 1
            ledger.unpriced += 1
            state.calls += 1
            state.costUsd = null
            const ms = (yield* Clock.currentTimeMillis) - t0
            ledger.ms += ms
            state.ms += ms
            yield* o.write(
              `${o.dir}/call-${state.calls}.json`,
              recordOf({ answer: null, costUsd: null, failure: 'interrupted' }, callId),
            )
          }),
        ),
      )
      // Counting the answer and writing its record are one uninterruptible step: a Ctrl+C that lands after the
      // call came back must not lose the record of a call that was paid for.
      yield* Effect.uninterruptible(
        Effect.gen(function* () {
          ledger.asking -= 1
          if (got.costUsd === null) ledger.unpriced += 1
          else ledger.priced += got.costUsd
          const ms = (yield* Clock.currentTimeMillis) - t0
          ledger.ms += ms
          state.calls += 1
          state.ms += ms
          state.costUsd = state.costUsd === null || got.costUsd === null ? null : state.costUsd + got.costUsd
          // A stop is published before the record is written: the write is IO, and a fiber gives way there.
          latch(got)
          yield* o.write(`${o.dir}/call-${state.calls}.json`, recordOf(got, callId))
        }),
      )
      return got
    })

  const stopFor = (kind: 'usd' | 'cancel', r: ModelAnswer): void =>
    stop(
      ledger,
      kind === 'usd'
        ? { by: 'cap', why: `${label} 的一次调用花到了自己的上限：${r.failure}`, caseName: null, kind: null }
        : { by: 'case', why: `${label} 的一次调用被取消：${r.failure}`, caseName: null, kind: null },
    )

  const model: Model = {
    ask: (q) =>
      Effect.gen(function* () {
        state.asks += 1
        const first = state.asks === 1
        if (first) state.prompt = q.prompt
        const a = yield* call(q, q.callId, (got) => {
          const k = classify(got, q.signal.aborted)
          if (k === 'usd' || k === 'cancel') stopFor(k, got)
        })
        if (a === null) return stopped()
        const ka = classify(a, q.signal.aborted)
        if (ka === 'usd' || ka === 'cancel') return stopped()
        let final = a
        if (ka !== 'ok') {
          // Two timeouts are a failed call for production to see; any other pair interrupts the run.
          const twice = (kb: Kind) => kb !== 'ok' && !(ka === 'timeout' && kb === 'timeout')
          const b = yield* call(q, `${q.callId}:2`, (got) => {
            const k = classify(got, q.signal.aborted)
            if (k === 'usd' || k === 'cancel') stopFor(k, got)
            else if (twice(k)) {
              stop(ledger, {
                by: 'case',
                why: `${label} 的调用失败了两次：${a.failure}；${got.failure}`,
                caseName: o.caseName,
                kind: 'service',
              })
            }
          })
          if (b === null) return stopped()
          const kb = classify(b, q.signal.aborted)
          if (kb === 'usd' || kb === 'cancel' || twice(kb)) return stopped()
          final = b
        }
        if (first && final.failure !== null && final.misfit !== true) state.firstFailed = true
        return final
      }),
  }
  return { model, state }
}
