/**
 * Proving a seed (ADR 0132 §12, #1879): five answers, in one environment, against the lowest seed of a chain, each one
 * command call and no model. `taken-if:` with the chosen params answers false; `run:` answers made; `taken-if:` answers
 * true; `taken-if:` with params no line has made answers false; and for a seed that `repeats`, a second row made by
 * changing that param is then answered true for. The first answer that is otherwise is returned with the step, the
 * params it was called with and what was answered.
 *
 * Pure of the shell, the model and the log: the call is handed in, so a unit test proves a seed with fake answers.
 * Step 5 begins with a `taken-if:` of its own — every `taken-if:` is a pre-check (0132 §12, *Using it*) — because a
 * check that ignores the param answers true after any `run:` and could not otherwise fail it.
 */
import { Effect } from 'effect'

import { type SeedAnswer, answerJson } from './seed-answer.ts'
import type { Seed as SeedEntry } from './seeds.ts'

export type Params = Readonly<Record<string, string>>

/** The first answer that was not as the step says. `what` is the call, `answer` is what it answered. */
export interface WrongAnswer {
  readonly proven: false
  readonly step: 1 | 2 | 3 | 4 | 5
  readonly what: string
  readonly params: Params
  readonly answer: SeedAnswer
  /** What the step needed instead. */
  readonly must: string
  /** Said after the answer when there is something to add. */
  readonly hint?: string
}

export type Proof = { readonly proven: true } | WrongAnswer

export interface ProveDeps<E> {
  readonly seed: SeedEntry
  /** The params the line chose for the seed. */
  readonly params: Params
  /** Makes the values step 4 and step 5 use; a fixed one in a test. */
  readonly nonce: string
  readonly call: (which: 'taken-if' | 'run', params: Params) => Effect.Effect<SeedAnswer, E>
  /** Told what was not run, for the log. */
  readonly note?: (text: string) => void
}

const LETTERS = 'abcdefghij'

const asLetters = (s: string): string => s.replace(/\d/g, (d) => LETTERS[Number(d)]!).replace(/[^a-zA-Z]/g, 'z')

const asDigits = (s: string): string =>
  s.replace(/[a-zA-Z]/g, (c) => String(c.toLowerCase().charCodeAt(0) % 10)).replace(/\D/g, '7')

/**
 * `value` changed and kept in its own form: a suffix appended in the class of the last character — digits after a digit,
 * letters after a letter (upper case after an upper-case one), letters after anything else. An empty value becomes the
 * letters alone, so that a declared param whose value is empty is still a param whose value changed.
 */
export const otherValue = (value: string, nonce: string): string => {
  if (value === '') return asLetters(nonce === '' ? 'q' : nonce)
  const last = value[value.length - 1]!
  const base = nonce === '' ? 'q' : nonce
  if (/\d/.test(last)) return `${value}${asDigits(base)}`
  const letters = asLetters(base)
  return `${value}${/[A-Z]/.test(last) ? letters.toUpperCase() : letters}`
}

const paramsText = (params: Params): string =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(', ')

/** The line that goes back to the agent, after `did not take: `. */
export const wrongText = (w: WrongAnswer): string => {
  const params = Object.keys(w.params).length === 0 ? '' : ` (${paramsText(w.params)})`
  const hint = w.hint === undefined ? '' : ` — ${w.hint}`
  return `step ${w.step} — ${w.what}${params} answered ${JSON.stringify(answerJson(w.answer))}; it must ${w.must}${hint}`
}

const answeredTaken = (a: SeedAnswer, want: boolean): boolean => a.kind === 'taken' && a.taken === want

export const proveSeed = <E>(deps: ProveDeps<E>): Effect.Effect<Proof, E> =>
  Effect.gen(function* () {
    const { seed, params, call } = deps
    const wrong = (
      step: WrongAnswer['step'],
      what: string,
      used: Params,
      answer: SeedAnswer,
      must: string,
      hint?: string,
    ): WrongAnswer => ({
      proven: false,
      step,
      what,
      params: used,
      answer,
      must,
      ...(hint === undefined ? {} : { hint }),
    })

    const first = yield* call('taken-if', params)
    if (!answeredTaken(first, false)) {
      return wrong(1, 'taken-if in a fresh environment', params, first, 'answer taken: false')
    }
    const made = yield* call('run', params)
    if (made.kind !== 'made') return wrong(2, 'run', params, made, 'answer made: true')
    const after = yield* call('taken-if', params)
    if (!answeredTaken(after, true)) {
      return wrong(3, 'taken-if after run', params, after, 'answer taken: true')
    }

    const declared = Object.keys(seed.params)
    // Only a seed that declares no param is proved by steps 1 to 3; a declared param with an empty value is changed too.
    if (declared.length === 0) {
      deps.note?.('steps 4 and 5 were not run: the seed declares no params')
      return { proven: true }
    }
    const changed: Record<string, string> = { ...params }
    for (const key of declared) changed[key] = otherValue(params[key] ?? '', deps.nonce)
    const other = yield* call('taken-if', changed)
    if (!answeredTaken(other, false)) {
      return wrong(4, 'taken-if with params no line has made', changed, other, 'answer taken: false')
    }

    const param = seed.repeats
    if (param === null) return { proven: true }
    const had = params[param] ?? ''
    const second = { ...params, [param]: otherValue(had, `${deps.nonce}${deps.nonce}`) }
    const before = yield* call('taken-if', second)
    if (!answeredTaken(before, false)) {
      return wrong(
        5,
        `taken-if with only ${param} changed`,
        second,
        before,
        'answer taken: false',
        `make taken-if: filter on $${param}, so that two rows with the same other attributes are two`,
      )
    }
    const row = yield* call('run', second)
    if (row.kind !== 'made') return wrong(5, `run with only ${param} changed`, second, row, 'answer made: true')
    const both = yield* call('taken-if', second)
    if (!answeredTaken(both, true)) {
      return wrong(5, `taken-if after the second row, with only ${param} changed`, second, both, 'answer taken: true')
    }
    return { proven: true }
  })
