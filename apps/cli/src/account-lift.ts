/**
 * `lingtai account lift <account>` (#1008, 0126 §7): a person says an account's
 * limit is over. An Effect over a store and a `log`, so the suite drives
 * it against a memory store and reads the appends back.
 */
import { liftAccountLimit } from '@lingtai/conductor'
import { Account, accountWords } from '@lingtai/domain'
import { paint, paintOn } from '@lingtai/env/colour'
import { type EventStore, eventStore } from '@lingtai/event-store'
import { Effect } from 'effect'

import { type Ink, symbol } from './output.ts'
import type { Outcome } from './project-pause.ts'

export interface AccountLiftOptions {
  /** The suite passes a memory store and collectors; nothing else should set them. */
  store?: EventStore
  log?: (line: string) => void
  /** Where a usage refusal goes: stderr, by default. */
  err?: (line: string) => void
}

const ACCOUNTS = Account.options.join(', ')

export type LiftVerdict =
  | { kind: 'unknown'; given: string | undefined }
  | { kind: 'not-limited' | 'lifted'; account: string; limit: string; by: string }

/** One verdict line (0121 §2): ✗ for a usage refusal, ✓ for either answer that exits 0. */
export const liftLine = (verdict: LiftVerdict, ink: Ink = paint): string => {
  switch (verdict.kind) {
    case 'unknown':
      return `${symbol.fail(ink)} ${
        verdict.given === undefined
          ? `no account named — accounts: ${ACCOUNTS}`
          : `unknown account "${verdict.given}" — accounts: ${ACCOUNTS}`
      }`
    case 'not-limited':
      return `${symbol.pass(ink)} ${verdict.account} is not at its ${verdict.limit} — nothing to lift`
    case 'lifted':
      return `${symbol.pass(ink)} ${verdict.account}'s ${verdict.limit} lifted by ${verdict.by} — projects that use it take work again at the next look`
  }
}

export const liftAccount = (account: string | undefined, by: string, options: AccountLiftOptions = {}) =>
  Effect.gen(function* () {
    const log = options.log ?? console.log
    const err = options.err ?? console.error
    const parsed = Account.safeParse(account)
    if (!parsed.success) {
      err(liftLine({ kind: 'unknown', given: account }, paintOn(process.stderr)))
      return 2 as Outcome
    }
    const { limit } = accountWords(parsed.data)
    const answer = yield* liftAccountLimit(options.store ?? eventStore, parsed.data, by).pipe(
      Effect.mapError((e) => new Error(`could not lift ${parsed.data}'s ${limit} — ${e.message}`)),
    )
    log(liftLine({ kind: answer.kind === 'not-limited' ? 'not-limited' : 'lifted', account: parsed.data, limit, by }))
    return 0 as Outcome
  })
