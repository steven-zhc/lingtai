import { readEvidenceOfRed } from './verify-evidence.ts'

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

type Act = { plugin?: unknown; yields?: unknown; onSha?: unknown; result?: { _tag?: unknown; head?: unknown } }
type Outcome = { step?: unknown; round?: unknown; actions?: unknown }
const outcomeOf = (e: { type: string; data: unknown }): Outcome | null =>
  e.type === 'StepEnded' ? ((e.data as { outcome?: Outcome } | null)?.outcome ?? null) : null

/**
 * The commit the last `build` outcome of `round` says its `verify` action ran on (#1849): what a results directory that
 * recorded none falls back to. A `verify` that was not reached or never started has an `onSha` and no results, so it
 * says nothing; neither does an empty one. Null where nothing is known.
 */
export function verifiedOnSha(events: readonly { type: string; data: unknown }[], round: number): string | null {
  let found: string | null = null
  for (const e of events) {
    const o = outcomeOf(e)
    if (o?.step !== 'build' || o.round !== round || !Array.isArray(o.actions)) continue
    found = null
    for (const a of o.actions as Act[]) {
      const tag = a?.result?._tag
      if (a?.plugin !== 'verify' || tag === 'NotReached' || tag === 'NeverStarted') continue
      if (typeof a.onSha === 'string' && a.onSha !== '') found = a.onSha
    }
  }
  return found
}

/**
 * The rounds the log says ran acceptance in (#1962): a `build` outcome whose `verify` action ran on a commit
 * (`verifiedOnSha`), or an acceptance call's `RunSpent`. A round whose `verify` was not reached or never started is none.
 */
export function acceptanceRounds(events: readonly { type: string; data: unknown }[]): number[] {
  const candidates = new Set<number>()
  const spent = new Set<number>()
  for (const e of events) {
    const d = e.data as {
      for?: { _tag?: unknown; round?: unknown }
      outcome?: { step?: unknown; round?: unknown }
    } | null
    if (e.type === 'RunSpent' && d?.for?._tag === 'Acceptance' && typeof d.for.round === 'number')
      spent.add(d.for.round)
    if (e.type === 'StepEnded' && d?.outcome?.step === 'build' && typeof d.outcome.round === 'number')
      candidates.add(d.outcome.round)
  }
  return [...new Set([...spent, ...[...candidates].filter((r) => verifiedOnSha(events, r) !== null)])].sort(
    (a, b) => a - b,
  )
}

/**
 * Whether an attempt's log proves that acceptance ran and **wrote a results directory** (#1961), for the results the
 * disk no longer holds (a directory is kept only so long): an acceptance call's `RunSpent` (`lastAcceptanceRound`), or a
 * `StepEnded` of `build` whose `verify` action refused with use cases (`assessment.acceptance.why` of `red` or
 * `blocked`, which write a directory), or whose `verify` action's own text names use cases (`readEvidenceOfRed`, what a
 * spec ticket's refusal carries instead of a `why`). **It is not the test of whether results exist now**: a `RunSpent` is a model
 * call and not a write, a run of deterministic checks logs none, and a `verify` that completed green, failed on its
 * environment or skipped (`verification-path`, `no-cases`) says nothing a directory can be inferred from. The board asks
 * the disk for that (`resultsExist`), and this only keeps an attempt whose results were since deleted in view.
 */
export function hasAcceptanceResults(events: readonly { type: string; data: unknown }[]): boolean {
  if (lastAcceptanceRound(events) !== null) return true
  for (const e of events) {
    if (e.type !== 'StepEnded') continue
    const o = (e.data as { outcome?: { step?: unknown; actions?: unknown } } | null)?.outcome
    if (o?.step !== 'build' || !Array.isArray(o.actions)) continue
    for (const a of o.actions as {
      plugin?: unknown
      evidence?: unknown
      result?: { assessment?: { acceptance?: { why?: unknown } } }
    }[]) {
      if (a?.plugin !== 'verify') continue
      const why = a.result?.assessment?.acceptance?.why
      if (why === 'red' || why === 'blocked' || why === 'untested') return true
      // A refusal of a spec ticket's own cases carries no `why`, only its text: a use case line there is a case that ran.
      if (typeof a.evidence === 'string' && readEvidenceOfRed(a.evidence).length > 0) return true
    }
  }
  return false
}

/** Whether the attempt's log shows its `build` started or ended: acceptance runs there and nowhere else, so an attempt without one has no results to look for. */
export function reachedBuild(events: readonly { type: string; data: unknown }[]): boolean {
  return events.some((e) => {
    if (e.type === 'StepStarted') return (e.data as { step?: unknown } | null)?.step === 'build'
    return outcomeOf(e)?.step === 'build'
  })
}

/** What one fix round left on the branch (#1849). */
export interface FixRoundHead {
  round: number
  /** The round's last non-null head across its outcomes; null where it committed nothing. */
  head: string | null
  /** The round's last outcome ended on an interrupted commit. */
  interrupted: boolean
  /** Where the branch stood when the round's last commit action's turn came; null where unknown. */
  onSha: string | null
}

/**
 * The fix rounds the attempt's `StepEnded` events show, by round ascending. A fix round is an `implement` outcome from
 * round 1: round 0 is the implement itself. A round may end more than once (a judge's split visits, a redo), so its
 * head is the last non-null one across them. A round still running has no `StepEnded` and is not listed.
 */
export function fixRoundsOf(events: readonly { type: string; data: unknown }[]): FixRoundHead[] {
  const byRound = new Map<number, FixRoundHead>()
  for (const e of events) {
    const o = outcomeOf(e)
    if (o?.step !== 'implement' || typeof o.round !== 'number' || o.round < 1 || !Array.isArray(o.actions)) continue
    const commits = (o.actions as Act[]).filter((a) => a?.yields === 'commit')
    const prior = byRound.get(o.round)
    let head = prior?.head ?? null
    for (const a of commits) {
      const tag = a.result?._tag
      if ((tag === 'Completed' || tag === 'Interrupted') && typeof a.result?.head === 'string' && a.result.head !== '')
        head = a.result.head
    }
    // The commit action that decided the round is the last one that ran: a trailing one never reached did nothing.
    const ran = commits.filter((a) => a.result?._tag !== 'NotReached' && a.result?._tag !== 'NeverStarted')
    const last = ran[ran.length - 1] ?? commits[commits.length - 1]
    const onSha = typeof last?.onSha === 'string' && last.onSha !== '' ? last.onSha : null
    byRound.set(o.round, {
      round: o.round,
      head,
      interrupted: last?.result?._tag === 'Interrupted',
      onSha: onSha ?? prior?.onSha ?? null,
    })
  }
  return [...byRound.values()].sort((a, b) => a.round - b.round)
}
