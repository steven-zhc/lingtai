/**
 * What an attempt's own log says of its acceptance calls (#1651): the task page's cost and the proof a results directory
 * once existed. In `@lingtai/domain` because a reducer over event types lives here and nowhere else (#846).
 */

/** What the attempt's own log says of its acceptance calls in one round: the cost, and whether there were any. */
export function spentIn(events: readonly { type: string; data: unknown }[], round: number): number | null {
  let sum = 0
  let seen = false
  for (const e of events) {
    if (e.type !== 'RunSpent') continue
    const d = e.data as { for?: { _tag?: string; round?: number }; costUsd?: number | null } | null
    if (d?.for?._tag !== 'Acceptance' || d.for.round !== round) continue
    seen = true
    if (typeof d.costUsd !== 'number') return null
    sum += d.costUsd
  }
  return seen ? sum : null
}

/** The highest round the log shows an acceptance call for, or null: the proof a directory once existed. */
export function lastAcceptanceRound(events: readonly { type: string; data: unknown }[]): number | null {
  let last: number | null = null
  for (const e of events) {
    if (e.type !== 'RunSpent') continue
    const d = e.data as { for?: { _tag?: string; round?: number } } | null
    if (d?.for?._tag === 'Acceptance' && typeof d.for.round === 'number') last = Math.max(last ?? 0, d.for.round)
  }
  return last
}
