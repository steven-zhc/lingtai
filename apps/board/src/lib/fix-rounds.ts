import { sha7 } from './acceptance-view.ts'

/**
 * What each fix round left on the branch, read from the attempt's own `StepEnded` events (#1849). A fix round is an
 * `implement` outcome from round 1: round 0 is the implement itself (`StepOutcome.round`, `@lingtai/domain`).
 *
 * A round still running has no `StepEnded` yet and is not listed, so this is never newer than the step rows it sits
 * beside.
 */
export interface FixRound {
  round: number
  /** Where the round left the branch: its last non-null head across the round's outcomes; null committed nothing. */
  head: string | null
  /** The round's last outcome ended on a commit that was interrupted. */
  interrupted: boolean
  /** Where the branch stood when the round's commit action's turn came: what *head stays* says. Null where unknown. */
  onSha: string | null
}

type Ev = { type: string; data: unknown }
type Act = { yields?: unknown; onSha?: unknown; result?: { _tag?: unknown; head?: unknown } }

/** Fix rounds in ascending order. Only the board's reading: it never throws on an event of another shape. */
export function fixRoundsOf(events: readonly Ev[]): FixRound[] {
  const byRound = new Map<number, FixRound>()
  for (const e of events) {
    if (e.type !== 'StepEnded') continue
    const o = (e.data as { outcome?: { step?: unknown; round?: unknown; actions?: unknown } } | null)?.outcome
    if (o?.step !== 'implement' || typeof o.round !== 'number' || o.round < 1 || !Array.isArray(o.actions)) continue
    const commits = (o.actions as Act[]).filter((a) => a?.yields === 'commit')
    const prior = byRound.get(o.round)
    let head = prior?.head ?? null
    for (const a of commits) {
      const tag = a.result?._tag
      if ((tag === 'Completed' || tag === 'Interrupted') && typeof a.result?.head === 'string' && a.result.head !== '')
        head = a.result.head
    }
    const last = commits[commits.length - 1]
    byRound.set(o.round, {
      round: o.round,
      head,
      interrupted: last?.result?._tag === 'Interrupted',
      onSha: (typeof last?.onSha === 'string' ? sha7(last.onSha) : null) ?? prior?.onSha ?? null,
    })
  }
  return [...byRound.values()].sort((a, b) => a.round - b.round)
}

/** What a round did, said short: `left e92ea5d`, `committed nothing`, `interrupted at a1b2c3d`. */
const didOf = (r: FixRound): string => {
  const head = sha7(r.head)
  if (r.interrupted) return head === null ? 'interrupted, committed nothing' : `interrupted at ${head}`
  return head === null ? 'committed nothing' : `left ${head}`
}

/** One earlier round, said short: `round 5 left e92ea5d`. */
export const fixRoundSaid = (r: FixRound): string => `round ${r.round} ${didOf(r)}`

/**
 * The implement row's one facts line: the latest fix round first, then the earlier rounds in parentheses, newest first.
 * Null where there is no fix round. A round that left no head says where the branch stayed: that round's own commit
 * action's `onSha`, never an earlier round's head.
 */
export function fixRoundsLine(rounds: readonly FixRound[]): string | null {
  const newest = rounds[rounds.length - 1]
  if (newest === undefined) return null
  const stays = sha7(newest.head) === null && sha7(newest.onSha) !== null ? ` · head stays ${sha7(newest.onSha)}` : ''
  const rest = rounds.slice(0, -1).reverse().map(fixRoundSaid)
  return `fix round ${newest.round} · ${didOf(newest)}${stays}${rest.length === 0 ? '' : `   (${rest.join(' · ')})`}`
}
