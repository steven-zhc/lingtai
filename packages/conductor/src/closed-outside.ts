import { type ProjectState, reduceTicket, ticketStream } from '@lingtai/domain'
import { type EventStore, eventStore } from '@lingtai/event-store'
import { Cause, Effect } from 'effect'

import { closeEffect, type CloseOptions, type CloseOutcome } from './close.ts'
import type { TicketSource } from './discover.ts'

/** What a close declines with that is "nothing to do this round" — said, never failed on. */
export interface SweepClosedOutsideOptions {
  /** The project's name, which the ticket streams are keyed by. */
  project: string
  /**
   * The issue numbers the pass's listing returned (`Offered.listed`). **Exact**: absence from it is the trigger,
   * so a ticket in it is never asked about.
   */
  listed: readonly number[]
  /** The tickets the projection has waiting on a person (`task_view`'s `wait`). It nominates; the stream decides. */
  waiting: Effect.Effect<readonly number[], unknown>
  /** The same source the listing came from, so a ticket-table project asks its own table. */
  source: Pick<TicketSource, 'getIssue'>
  /** *closed on GitHub*, or *closed in the ticket table*. */
  reason: string
  /** Both or neither (`CloseOptions`): together they let the `end` point and the label sync run. */
  state?: ProjectState
  client?: CloseOptions['client']
  store?: EventStore
  /** `closeEffect`, unless a test stands in for the lock it takes. */
  close?: (options: CloseOptions) => Effect.Effect<CloseOutcome, unknown>
  log?: (line: string) => void
}

/**
 * A ticket closed outside Lingtai while its attempt waits on a person is closed on the log too (#1872).
 *
 * **Only a ticket waiting on a person**: the stream is read again and must still say `blocked`, and the close is
 * made `ifVersion` that read, so a ticket claimed or answered in between is declined as `changed` rather than
 * closed under a running attempt. **Never twice**: a second pass finds it `closed` and `closeChecks` declines.
 * **Never on absence alone**: a deleted or transferred issue is absent too, and a close is final, so each
 * candidate is asked of the source and closed only on `state === 'closed'`. Every failure is a log line and
 * nothing closed; the next round tries again.
 */
export function sweepClosedOutside(options: SweepClosedOutsideOptions): Effect.Effect<readonly number[]> {
  return Effect.gen(function* () {
    const say = options.log ?? (() => {})
    const store = options.store ?? eventStore
    const run = options.close ?? closeEffect
    const listed = new Set(options.listed)

    const waiting = yield* options.waiting.pipe(
      keepGoing((error) => {
        say(`closed outside: could not read what is waiting — ${whyOf(error)}`)
        return []
      }),
    )
    const closedNow: number[] = []
    for (const issue of new Set(waiting)) {
      if (listed.has(issue)) continue
      const done = yield* Effect.gen(function* () {
        const ticketId = ticketStream(options.project, issue)
        const answer = yield* Effect.tryPromise({ try: () => options.source.getIssue(issue), catch: (e) => e })
        if (answer.state !== 'closed') return false
        const state = reduceTicket(yield* Effect.promise(() => store.read(ticketId)))
        if (state.lifecycle.status !== 'blocked') return false
        const outcome = yield* run({
          project: options.project,
          issue,
          by: 'conductor',
          reason: options.reason,
          waitId: state.lifecycle.waitId,
          ifVersion: state.version,
          store,
          ...(options.state === undefined ? {} : { state: options.state }),
          ...(options.client === undefined ? {} : { client: options.client }),
        })
        if (!outcome.ok)
          say(`closed outside: #${issue} not closed (${outcome.reason ?? 'refused'}) — ${outcome.detail}`)
        return outcome.ok
      }).pipe(
        keepGoing((error) => {
          say(`closed outside: #${issue} left as it was — ${whyOf(error)}`)
          return false
        }),
      )
      if (done) {
        closedNow.push(issue)
        say(`closed outside: #${issue} is closed — ${options.reason}`)
      }
    }
    return closedNow
  })
}

/**
 * A failure of any kind — typed or a defect — answered with `onError`, an interruption let through. The store's reads
 * and the projection's arrive as defects (`Effect.promise`), which `Effect.catch` would let abort the whole sweep.
 */
const keepGoing =
  <B>(onError: (error: unknown) => B) =>
  <A, E>(self: Effect.Effect<A, E>): Effect.Effect<A | B> =>
    self.pipe(
      Effect.catchCause((cause): Effect.Effect<B> =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause as Cause.Cause<never>)
          : Effect.succeed(onError(Cause.squash(cause))),
      ),
    )

function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
