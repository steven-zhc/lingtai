/**
 * When a case is right (ADR 0133 §7): the one place for the rule and its numbers, the same for every eval. Everything
 * here is pure. Comparing two saved runs comes later (#2015).
 */

export const RULES = {
  /** Each case runs three times. */
  runsPerCase: 3,
  /** Where exactly one of the three is wrong, three times more. */
  confirmRuns: 3,
} as const

const wrongIn = (runs: readonly boolean[]) => runs.filter((r) => !r).length

/** Whether a case's first three runs ask for three more: one of them is wrong, and no more than one. */
export const needsConfirming = (runs: readonly boolean[]): boolean =>
  runs.length === RULES.runsPerCase && wrongIn(runs) === 1

/** All three right; or one wrong and then three more, all right. Two or three wrong ends it: the case is wrong. */
export function caseRight(runs: readonly boolean[]): boolean {
  const first = wrongIn(runs.slice(0, RULES.runsPerCase))
  const more = runs.slice(RULES.runsPerCase)
  return first === 0 || (first === 1 && more.length === RULES.confirmRuns && wrongIn(more) === 0)
}
