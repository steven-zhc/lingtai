import type { Resolution, WaitReason } from '@lingtai/domain/wait'

type Tag = Resolution['_tag']

/**
 * A wait's moves (`waitMoves`) spelled as the one line a person reads (#769):
 * the recommended command first, the others after it, and the board last.
 * Pure; it ranks nothing, so an unranked wait reads `one of: …`.
 */
export function waitCommand(
  moves: { first: Tag | null; rest: Tag[] },
  at: { project: string; issue: number | string; reason: WaitReason },
): string {
  const { entries } = waitEntries(moves, at)
  const first = moves.first === null ? null : (entries[0] ?? null)
  if (entries.length === 0) return 'the board'
  if (first === null) return `one of: ${entries.join(', or ')}   (or the board)`
  const [, ...rest] = entries
  return `${first}   (${[...rest.map((e) => `or ${e}`), 'or the board'].join(', ')})`
}

/**
 * The commands of a wait's moves, one each, and `first`: the command of the move the system ranked first, null when
 * it ranked none or that move has no command (`ConfirmSatisfied`) — a later entry is an alternative, never promoted.
 */
export function waitEntries(
  moves: { first: Tag | null; rest: Tag[] },
  at: { project: string; issue: number | string; reason: WaitReason },
): { first: string | null; entries: string[] } {
  const base = (verb: string): string => `lingtai ${verb} ${at.project} --issue ${at.issue}`
  const { reason } = at
  const asksForAnswer =
    reason._tag === 'AgentQuestion' || (reason._tag === 'ProposedEscalated' && reason.proposal._tag === 'InputNeeded')
  const ordered = [...(moves.first === null ? [] : [moves.first]), ...moves.rest]
  const entries: string[] = []
  let requeued = false
  let firstEntry: string | null = null
  for (const [index, tag] of ordered.entries()) {
    if (index === 1 && moves.first !== null) firstEntry = entries[0] ?? null
    if (tag === 'StartNewAttempt' || tag === 'EditBodyAndStartNewAttempt') {
      if (requeued) continue
      requeued = true
      // Only what the wait allows is spelled: the body edit when `EditBodyAndStartNewAttempt` is offered,
      // and the bare restart (brackets) when `StartNewAttempt` is offered beside it.
      const editsBody = ordered.includes('EditBodyAndStartNewAttempt')
      const bare = ordered.includes('StartNewAttempt')
      const body = !editsBody
        ? ''
        : asksForAnswer && !ordered.includes('AnswerQuestions')
          ? ' --into-body "<answer>"'
          : bare
            ? ' [--into-body "<text>"]'
            : ' --into-body "<text>"'
      entries.push(`${base('start-new-attempt')}${body}`)
    } else if (tag === 'Approve') {
      entries.push(reason._tag === 'SignoffRequired' ? base('approve') : `${base('approve')} --note "<why>"`)
    } else if (tag === 'FixRefusal') {
      entries.push(base('fix-refusal'))
    } else if (tag === 'RedoStep') {
      entries.push(base('redo-step'))
    } else if (tag === 'AnswerQuestions') {
      entries.push(`${base('answer')} [--pick 1=a]`)
    } else if (tag === 'AnswerQuestion') {
      entries.push(`${base('answer')} "<choice>"`)
    }
  }
  if (ordered.length === 1 && moves.first !== null) firstEntry = entries[0] ?? null
  return { first: firstEntry, entries }
}
