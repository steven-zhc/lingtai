/**
 * What a PR's checks add up to (0130 §5, #1339): **one pure verdict, Lingtai's and never an adapter's**. A CI provider
 * only reports `CiCheck`s; the required filter, the none-started rule, the timeout and what each verdict means live
 * here once, so the next provider copies none of it.
 */

export type CiCheckState =
  | 'queued'
  | 'running'
  | 'success'
  | 'failure'
  | 'neutral'
  | 'skipped'
  | 'cancelled'
  | 'timed-out'
  | 'unknown'

/** Evidence a check left on the CI platform: Lingtai keeps the link and never the content. */
export interface CiArtifact {
  readonly kind: 'log' | 'screenshot' | 'video' | 'other'
  readonly name: string
  readonly url: string
}

/** One check on a commit, as any provider reports it. */
export interface CiCheck {
  /** Opaque, the provider's own handle for reading why it failed (#1609); absent when there is nothing to read. */
  readonly id?: string | undefined
  readonly name: string
  readonly state: CiCheckState
  readonly url: string
  readonly startedAt?: Date | undefined
  readonly endedAt?: Date | undefined
  readonly artifacts?: readonly CiArtifact[] | undefined
}

/** Why a check failed (#1609): the job, its failed step and command, the annotations, and an excerpt of the log. Recorded in `PrCiFailureRead`, once per head. */
export interface CiFailure {
  readonly job: string
  readonly step: string | null
  readonly command: string | null
  readonly annotations: readonly { readonly path: string; readonly line: number; readonly message: string }[]
  readonly excerpt: string
}

export interface CiFailing {
  readonly name: string
  readonly state: CiCheckState
  readonly url: string
}

export type CiVerdict =
  | { readonly kind: 'green' }
  | { readonly kind: 'red'; readonly failing: readonly CiFailing[] }
  | { readonly kind: 'running' }
  | { readonly kind: 'none-started' }
  | {
      readonly kind: 'timed-out'
      /** Required names that never appeared on the head, in the recipe's order. */
      readonly missing: readonly string[]
      /** Counted checks still queued or running, deduplicated by name. */
      readonly pending: readonly string[]
    }

/** No check started within this long of the push: the PR waits on a person. */
export const NONE_STARTED_MS = 30 * 60_000

const PASSING: ReadonlySet<CiCheckState> = new Set(['success', 'neutral', 'skipped'])
const PENDING: ReadonlySet<CiCheckState> = new Set(['queued', 'running'])

/**
 * `required` is the recipe's `pr.ci.required`: `'all'` counts every check on the head, a list counts only those names —
 * and a listed name absent from the head is still running. Running while any counted check is queued or running, or
 * while none exists and the push is under 30 minutes old. **The timeout anchors on the oldest counted `startedAt`, or
 * on the push when none has one**, so a required check that never appears ends in `timed-out` and not in silence.
 */
export function ciVerdict(input: {
  readonly checks: readonly CiCheck[]
  readonly required: readonly string[] | 'all'
  readonly pushedAt: Date
  readonly now: Date
  readonly timeoutMs: number
}): CiVerdict {
  const { required, pushedAt, now, timeoutMs } = input
  const counted = required === 'all' ? input.checks : input.checks.filter((c) => required.includes(c.name))
  const missing = required === 'all' ? [] : required.filter((name) => !counted.some((c) => c.name === name))

  if (counted.length === 0) {
    return now.getTime() - pushedAt.getTime() >= NONE_STARTED_MS ? { kind: 'none-started' } : { kind: 'running' }
  }

  const stillRunning = counted.filter((c) => PENDING.has(c.state))
  if (stillRunning.length > 0 || missing.length > 0) {
    const starts = counted.flatMap((c) => (c.startedAt === undefined ? [] : [c.startedAt.getTime()]))
    const anchor = starts.length === 0 ? pushedAt.getTime() : Math.min(...starts)
    return now.getTime() - anchor > timeoutMs
      ? { kind: 'timed-out', missing, pending: [...new Set(stillRunning.map((c) => c.name))] }
      : { kind: 'running' }
  }

  const failing = counted.filter((c) => !PASSING.has(c.state))
  if (failing.length === 0) return { kind: 'green' }
  return { kind: 'red', failing: failing.map((c) => ({ name: c.name, state: c.state, url: c.url })) }
}
