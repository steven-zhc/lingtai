// The events of one attempt, shared by the `attempt` seed (which appends them) and its `taken-if:` (which reads them
// back). No conductor function records a step on its own, so a step's `StepStarted` and `StepEnded` are built here
// and checked by `parsePayload` before they are written.
import { join } from 'node:path'

import { parsePayload, ticketStream, type EventType } from '@lingtai/domain'

/** The steps an attempt walks in order; the last is where a pass that got past `review` waits. */
export const SPINE = ['admit', 'prepared', 'implement', 'build', 'review', 'proposed'] as const
export type Step = (typeof SPINE)[number]

/** The steps `until` may name: a step that ran and passed. */
export const UNTIL_STEPS = SPINE.slice(0, 5) as readonly Step[]
/** The steps whose action yields a verdict, so the only ones that can go red. */
export const RED_STEPS = ['build', 'review'] as const

const BASE = '0'.repeat(40)
const HEAD = '1'.repeat(40)

/** A worktree path long enough to overflow any column that names it, built under the environment's own home. */
export const longWorktree = (home: string, project: string, issue: string): string =>
  join(
    home,
    'worktrees',
    project,
    `agent-${issue}`,
    'a-deeply-nested-checkout-directory',
    'that-keeps-going',
    'and-going',
    'until-it-is-long',
  )

export const DEFAULT_RED_EVIDENCE = 'the step went red'

type Action = Record<string, unknown>
const act = (
  yields: string,
  plugin: string,
  name: string,
  evidence: string,
  result: Record<string, unknown>,
): Action => ({
  plugin,
  name,
  onSha: HEAD,
  evidence,
  yields,
  result,
})
const accepted = { _tag: 'Completed', assessment: { verdict: 'accepted', findings: [] } }
const refusedResult = { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } }

const ev = <T extends EventType>(type: T, data: unknown) => ({
  type,
  actor: 'conductor',
  data: parsePayload(type, data),
})

const actionsOf = (name: Step, worktree: string, red: { evidence: string } | null): Action[] => {
  switch (name) {
    case 'admit':
      return [act('worktree', 'worktree', 'cut', worktree, { _tag: 'Completed', head: BASE })]
    case 'prepared':
      return [act('nothing', 'run', 'prepare', 'ready', { _tag: 'Completed' })]
    case 'implement':
      return [act('commit', 'agent', 'implement', 'committed', { _tag: 'Completed', head: HEAD, question: null })]
    case 'build':
      return [act('verdict', 'run', 'test', red?.evidence ?? 'green', red ? refusedResult : accepted)]
    case 'review':
      return [act('verdict', 'agent', 'cold', red?.evidence ?? 'no findings', red ? refusedResult : accepted)]
    default:
      return []
  }
}

export interface Shape {
  readonly until: Step | null
  readonly red: Step | null
}

/** The attempt's `RunStarted` and steps. `until` leaves the next step open; `red` ends that step refused and stops. */
export const attemptEvents = (
  runId: string,
  p: { project: string; ticket: string; worktree: string; evidence: string } & Shape,
) => {
  const last = p.red ?? p.until
  const stop = SPINE.indexOf(last as Step)
  const events: ReturnType<typeof ev>[] = [
    ev('RunStarted', {
      ticketId: ticketStream(p.project, p.ticket),
      runtime: 'claude-code',
      model: 'claude-opus-5',
      promptVersion: 'ticket@3',
      baseSha: BASE,
      configHash: 'seed',
      worktree: p.worktree,
      invocation: null,
    }),
  ]
  for (const name of SPINE.slice(0, stop + 1)) {
    const red = name === p.red ? { evidence: p.evidence } : null
    events.push(
      ev('StepStarted', { runId, step: name, round: 0 }),
      ev('StepEnded', { runId, outcome: { step: name, round: 0, actions: actionsOf(name, p.worktree, red) } }),
    )
  }
  const next = SPINE[stop + 1]
  // A pass that stopped for `until` is held at the next step: begun and not ended.
  if (p.red === null && next !== undefined) events.push(ev('StepStarted', { runId, step: next, round: 0 }))
  return events
}

/** The steps an attempt of this shape ended, in order, and what it left open. */
export const expectedSteps = (s: Shape): { ended: Step[]; open: Step | null } => {
  const last = s.red ?? s.until
  const stop = SPINE.indexOf(last as Step)
  return { ended: SPINE.slice(0, stop + 1), open: s.red === null ? (SPINE[stop + 1] ?? null) : null }
}
