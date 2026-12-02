/**
 * The task page's record is one attempt at a time, chosen with a stepper (0118 §2, #885, #1654); the whole ticket and its events
 * open in the right column. This is the pure half of it: which attempt opens by default, and the stepper's rules.
 * No React and no reads, so the layout, the pages and the stepper share one
 * implementation of each rule.
 */

/** A tab: one attempt. The ticket and the sandbox are not tabs (#1653). */
export type TabKey = { attempt: number }

export function sameTab(a: TabKey, b: TabKey): boolean {
  return a.attempt === b.attempt
}

/**
 * The tab a ticket opens on: the attempt the page is deciding on **while
 * the ticket is blocked**, else the newest attempt, else none: a ticket with no attempt has no record.
 *
 * `standing.deciding` is a search that walks back through earlier attempts to
 * find a refusal, so it names an old failure on a ticket that has since landed
 * or is running again. It means *the page is deciding on this* only while the
 * ticket is blocked.
 */
export function defaultTabOf(
  standing: { state: string; deciding: { attempt: number } | null },
  runs: readonly { attempt: number }[],
): TabKey | null {
  if (standing.state === 'blocked' && standing.deciding !== null) return { attempt: standing.deciding.attempt }
  const newest = runs.at(-1)
  return newest === undefined ? null : { attempt: newest.attempt }
}

/** How many attempts get a chip of their own; the older ones are folded into *earlier* (0118 §2). */
export const CHIPS_SHOWN = 9

export interface Stepper {
  /** The chosen attempt, or null when none is chosen or the one named does not exist. */
  chosen: number | null
  /** The attempt `←` goes to, in the whole list, folded attempts included; null at the oldest or when none is chosen. */
  prev: number | null
  /** The attempt `→` goes to; null at the newest or when none is chosen. */
  next: number | null
  /** The chips drawn, oldest at the left. */
  shown: number[]
  /** The attempts folded into *earlier*, oldest first. */
  earlier: number[]
  /** The chosen attempt when it is folded: one more chip, directly after *earlier*. */
  extra: number | null
}

/**
 * The attempt stepper's rules (0118 §2): chips run oldest to newest, the nine newest are drawn and the rest
 * are folded, and the arrows step by one through the whole list, folded attempts too.
 */
export function stepperOf({ attempts, selected }: { attempts: readonly number[]; selected: TabKey | null }): Stepper {
  const all = [...attempts].sort((a, b) => a - b)
  const at = selected === null ? -1 : all.indexOf(selected.attempt)
  const fold = Math.max(0, all.length - CHIPS_SHOWN)
  const chosen = at < 0 ? null : all[at]!
  return {
    chosen,
    prev: at > 0 ? all[at - 1]! : null,
    next: at >= 0 && at < all.length - 1 ? all[at + 1]! : null,
    shown: all.slice(fold),
    earlier: all.slice(0, fold),
    extra: at >= 0 && at < fold ? all[at]! : null,
  }
}

/**
 * The colour of an attempt's chip and of its state in the stepper: the pill's own classes. A running (or
 * claimed) attempt is `run`, which `attempt-tab.tsx`'s `outcomeClass` does not give it. Kept here so the
 * client component never imports that file's server-only graph.
 */
export function chipClass(state: string): 'pass' | 'fail' | 'run' | 'hold' {
  if (state === 'failed') return 'fail'
  if (state === 'finished') return 'pass'
  if (state === 'running' || state === 'claimed') return 'run'
  return 'hold'
}

/**
 * The tab a pre-#885 fragment named: `#attempt-N` is that attempt's tab,
 * `#record-ticket` the whole ticket (open in the right column, #1653), every other `#record-*` (and nothing else) the
 * default. Null for a fragment that never pointed into the record.
 */
export function tabOfFragment(hash: string): TabKey | 'whole' | 'default' | null {
  const attempt = /^#attempt-([1-9]\d*)$/.exec(hash)
  if (attempt) return { attempt: Number(attempt[1]) }
  if (hash === '#record-ticket') return 'whole'
  if (hash.startsWith('#record-')) return 'default'
  return null
}

/** The attempt an `attempt/[k]` segment names, or null for anything that is not a whole number from 1. */
export function attemptOfSegment(n: string): number | null {
  return /^[1-9]\d*$/.test(n) && Number.isSafeInteger(Number(n)) ? Number(n) : null
}

/** The tab the router has selected, from the child segments under the ticket layout; the default's key at `/p/<project>/ticket/<n>`. */
export function selectedOf(segments: readonly string[] | null, fallback: TabKey | null): TabKey | null {
  const [kind, n] = segments ?? []
  const attempt = kind === 'attempt' && n !== undefined ? attemptOfSegment(n) : null
  return attempt === null ? fallback : { attempt }
}

/**
 * The attempt the stepper shows: the one the URL names when it exists, the default on the bare page, and null
 * when there is none or the one named does not exist (0118 §2) — the same rule the stepper draws by.
 */
export function shownAttemptOf(
  segments: readonly string[] | null,
  attempts: readonly number[],
  fallback: TabKey | null,
): number | null {
  return stepperOf({ attempts, selected: selectedOf(segments, fallback) }).chosen
}
