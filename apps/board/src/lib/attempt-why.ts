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
 * that asked, else the last one that failed. The ranking and not commit freshness
 * is what tells the ending from history — a gate that never ran or did not finish
 * is always the last thing a pass did, so any refusal beside it is an earlier
 * round's, whether or not that round's commit is still the head.
 */
export function stoppedAtOf(verdicts: AttemptView['steps']): string | null {
  const stepOf = (name: string): string => name.split(':')[0] ?? name
  for (const state of ['never-ran', 'did-not-finish', 'asked', 'failed'] as const) {
    const last = [...verdicts].reverse().find((v) => v.state === state)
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
  const how =
    outcome.state === 'failed'
      ? `went red${stoppedAt === null ? '' : ` at ${stoppedAt}`}`
      : outcome.state === 'finished'
        ? 'finished'
        : (outcome.detail ?? outcome.state)
  const detail = outcome.state === 'failed' && outcome.detail ? ` (${outcome.detail})` : ''
  return `a fresh start after attempt ${previous.attempt} ${how}${detail}`
}
