/**
 * Why an attempt exists (#1655): the one clause of the attempt's line that is not
 * a fact about the attempt itself. The first attempt has none; every later one is
 * a fresh start after the one before it ended, and `task.runs` is where that is
 * recorded.
 */
import type { AttemptView } from './task.ts'

/** The slice of the attempt before this one that the clause reads. */
export interface PreviousAttempt {
  attempt: number
  outcome: AttemptView['outcome']
  /** The step it stopped at, where it stopped at one. */
  stoppedAt: string | null
}

/**
 * The step an attempt stopped at, by the rule `refusalOn` (task.ts) uses for the
 * same question: a step that never ran, else one that did not finish, else one
 * that asked, else one that failed. The ranking is what tells the ending from
 * history — a gate that never ran or did not finish is always the last thing a
 * pass did, so any refusal beside it is an earlier round's.
 *
 * **Within a rank, freshness before position.** `verdicts` is in the order each
 * step was first recorded, not the order it last ran, so the last entry may be an
 * earlier round's: a build that fails after a review refused sits *before* the
 * review's stale refusal. A verdict about the current head (`stale: false`) wins
 * over one about a commit that has moved; position only breaks a tie.
 */
export function stoppedAtOf(verdicts: AttemptView['steps']): string | null {
  const stepOf = (name: string): string => name.split(':')[0] ?? name
  for (const state of ['never-ran', 'did-not-finish', 'asked', 'failed'] as const) {
    const of = verdicts.filter((v) => v.state === state)
    const last = [...of].reverse().find((v) => !v.stale) ?? of[of.length - 1]
    if (last) return stepOf(last.step)
  }
  return null
}

export function previousOf(run: AttemptView | undefined): PreviousAttempt | null {
  if (run === undefined) return null
  return { attempt: run.attempt, outcome: run.outcome, stoppedAt: stoppedAtOf(run.steps) }
}

export function whyOf(previous: PreviousAttempt | null): string | null {
  if (previous === null) return null
  const { outcome, stoppedAt } = previous
  // `finished` is the agent's exit and says nothing of the gates after it: a run
  // that finished and then met a refusal or a crash was stopped, and that is why
  // the next attempt exists.
  const at = stoppedAt === null ? '' : ` at ${stoppedAt}`
  const how =
    outcome.state === 'failed'
      ? `went red${at}`
      : outcome.state === 'finished'
        ? stoppedAt === null
          ? 'finished'
          : `finished, then stopped${at}`
        : `${outcome.detail ?? outcome.state}${at}`
  const detail = outcome.state === 'failed' && outcome.detail ? ` (${outcome.detail})` : ''
  return `a fresh start after attempt ${previous.attempt} ${how}${detail}`
}
