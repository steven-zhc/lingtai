/**
 * Which of Lingtai's own labels an issue should carry, given a work item's
 * state.
 *
 * This is the whole definition of what GitHub ought to look like, which is what
 * makes it worth its own file: `reconcile` converges against it, and a
 * converger with no statement of the target is just a retry loop with better
 * manners.
 *
 * It is a **decision** — state in, label set out, no I/O — which is why it
 * lives here and not in `@lingtai/github`
 * ([0022](../../../doc/decisions-archive/0022-the-seams.md)). The impure half is over
 * there: taking the union with whatever labels somebody else put on the issue
 * needs GitHub's current state, and a decision must not.
 *
 * Two labels, deliberately. They say what *Lingtai* is doing. Lingtai owns the
 * labels it computes (`OWN_LABELS`); any other label, `lingtai:`-prefixed or
 * not, is somebody else's and is left alone.
 */

import { LABEL_STATES, PR_FIX_LABEL, type LabelState } from '@lingtai/domain'

// The pr-fix label is `@lingtai/domain`'s, so the pure rule that reads it is client-safe; it stays importable from here.
export { PR_FIX_LABEL }

/** The prefix of Lingtai's own label names — and of the ones a person sets to steer it, which are not Lingtai's to drop. */
export const LINGTAI_LABEL_PREFIX = 'lingtai:'

/** The label a ticket wears once it landed on a branch that is not `branch.main` (0130 §4). Computed, in `OWN_LABELS`. */
export const LANDED_LABEL = `${LINGTAI_LABEL_PREFIX}landed`

/** The label a person sets to keep agents off a ticket — also what Lingtai writes on an accepted finding. Not in `OWN_LABELS`: it is never computed. */
export const HOLD_LABEL = `${LINGTAI_LABEL_PREFIX}hold`

/** The label that says a ticket's acceptance is a contract (0132 §8). Not in `OWN_LABELS`: Lingtai adds it once and never removes it. */
export const SPEC_LABEL = `${LINGTAI_LABEL_PREFIX}spec`

/** The label that says a ticket's acceptance is a best effort (0132 §8). Not in `OWN_LABELS`, for the same reason as `SPEC_LABEL`. */
export const BRIEF_LABEL = `${LINGTAI_LABEL_PREFIX}brief`

/** The label an agent opens out-of-scope work under. Not in `OWN_LABELS`. */
export const FOLLOWUP_LABEL = `${LINGTAI_LABEL_PREFIX}followup`

/**
 * The label set a task's state implies.
 *
 * Computed, so it cannot contradict itself. `--add-label` is set *union* rather
 * than a transition, which is how #35 came to carry `agent:blocked` and
 * `agent:review` at the same time with nothing able to notice; a state that is
 * computed and then assigned whole cannot hold two contradictory values.
 */
export function labelsFor(state: LabelState, landing?: { base: string; main: string }): string[] {
  const labels: string[] = []
  switch (state) {
    case 'running':
    case 'verifying':
    case 'approved':
      labels.push(`${LINGTAI_LABEL_PREFIX}working`)
      break
    case 'waiting':
      labels.push(`${LINGTAI_LABEL_PREFIX}waiting`)
      break
    default:
      break
  }
  // A ticket that landed on a branch that is not `main` wears this, whatever
  // state it is in now (0130 §4).
  if (landing && landing.base !== landing.main) labels.push(LANDED_LABEL)
  return labels
}

/** Every label `labelsFor` can produce, derived so it cannot drift from it. */
export const OWN_LABELS: ReadonlySet<string> = new Set([
  ...LABEL_STATES.flatMap((s) => labelsFor(s)),
  ...labelsFor('landed', { base: '\0', main: '' }),
])

/** Somebody else's labels — anything not in `OWN_LABELS` — which a whole-set write must not drop. */
export function foreignLabels(current: readonly string[]): string[] {
  return current.filter((l) => !OWN_LABELS.has(l))
}

/** The two acceptance modes (0132 §8). */
export type AcceptanceMode = 'spec' | 'brief'

/** Why the rule chose what it did. */
export type AcceptanceReason = 'bug' | 'no-use-cases' | 'use-cases'

/** A label name compared as the recipe's kinds are: lower-case, whitespace as hyphens. */
export function normaliseLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, '-')
}

/** Whether the body has a `## Use cases` heading of its own — a `###` heading or an indented example is not one. */
export function hasUseCases(body: string): boolean {
  return /^##[ \t]+use cases[ \t]*$/im.test(body)
}

/**
 * The acceptance mode of a ticket (0132 §8): a mode label on the issue wins (`spec` over `brief` when both
 * are there); otherwise kind `bug`, or no `## Use cases` section, is `brief`, and anything else `spec`.
 * Pure: the label to add is the caller's.
 */
export function acceptanceModeOf(ticket: { kind: string | null; body: string; labels: readonly string[] }): {
  mode: AcceptanceMode
  by: 'label' | 'rule'
  found: AcceptanceMode[]
  reason: AcceptanceReason | null
} {
  const names = new Set(ticket.labels.map(normaliseLabel))
  const found: AcceptanceMode[] = []
  if (names.has(normaliseLabel(SPEC_LABEL))) found.push('spec')
  if (names.has(normaliseLabel(BRIEF_LABEL))) found.push('brief')
  if (found.length > 0) return { mode: found[0]!, by: 'label', found, reason: null }
  if (ticket.kind !== null && normaliseLabel(ticket.kind) === 'bug') {
    return { mode: 'brief', by: 'rule', found, reason: 'bug' }
  }
  if (!hasUseCases(ticket.body)) return { mode: 'brief', by: 'rule', found, reason: 'no-use-cases' }
  return { mode: 'spec', by: 'rule', found, reason: 'use-cases' }
}
