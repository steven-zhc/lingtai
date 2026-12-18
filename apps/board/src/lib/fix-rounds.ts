import type { FixRoundHead } from '@lingtai/domain'

import { sha7 } from './acceptance-view.ts'

export { type FixRoundHead, fixRoundsOf } from '@lingtai/domain'

/** What a round did, said short: `left e92ea5d`, `committed nothing`, `interrupted at a1b2c3d`. */
const didOf = (r: FixRoundHead): string => {
  const head = sha7(r.head)
  if (r.interrupted) return head === null ? 'interrupted, committed nothing' : `interrupted at ${head}`
  return head === null ? 'committed nothing' : `left ${head}`
}

/** One earlier round, said short: `round 5 left e92ea5d`. */
export const fixRoundSaid = (r: FixRoundHead): string => `round ${r.round} ${didOf(r)}`

/**
 * The implement row's one facts line: the latest fix round first, then the earlier rounds in parentheses, newest first.
 * Null where there is no fix round. A round that left no head says where the branch stayed: that round's own commit
 * action's `onSha`, never an earlier round's head.
 */
export function fixRoundsLine(rounds: readonly FixRoundHead[]): string | null {
  const newest = rounds[rounds.length - 1]
  if (newest === undefined) return null
  const stays = sha7(newest.head) === null && sha7(newest.onSha) !== null ? ` · head stays ${sha7(newest.onSha)}` : ''
  const rest = rounds.slice(0, -1).reverse().map(fixRoundSaid)
  return `fix round ${newest.round} · ${didOf(newest)}${stays}${rest.length === 0 ? '' : `   (${rest.join(' · ')})`}`
}
