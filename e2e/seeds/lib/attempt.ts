// The events of one attempt, shared by the `attempt` seed (which appends them) and its `taken-if:` (which reads them
// back). No conductor function records a step on its own, so a step's `StepStarted` and `StepEnded` are built here
// and checked by `parsePayload` before they are written.
import { join } from 'node:path'

import { integrationStream, parsePayload, ticketStream, type EventType } from '@lingtai/domain'

/** The steps an attempt walks in order; the last is where a pass that got past `review` waits. */
export const SPINE = ['admit', 'prepared', 'implement', 'build', 'review', 'proposed'] as const
export type Step = (typeof SPINE)[number]

/** The steps `until` may name: a step that ran and passed. */
export const UNTIL_STEPS = SPINE.slice(0, 5) as readonly Step[]
/** The steps whose action yields a verdict, so the only ones that can go red. */
export const RED_STEPS = ['build', 'review'] as const

export const BASE = '0'.repeat(40)
export const HEAD = '1'.repeat(40)
/** What a landing lands on: a team project's `branch.personal`, as `recipeFor` writes it. */
export const LANDING_BASE = 'lingtai-base'
/** The merge commit every landing seed names; fixed, as `BASE` and `HEAD` are. */
export const MERGE_COMMIT = '2'.repeat(40)
/** The merge step's one action's name, `DEFAULT_ACTION.merge` in `@lingtai/recipe/defaults` (which `e2e` does not depend on). */
export const MERGE_ACTION = 'land the branch'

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

/** Where the `results` fixture's files go, under the run's directory: round 0 (the build's), execution 1. */
export const RESULTS_DIR = join('verify', '0-1')

const actionsOf = (
  name: Step,
  worktree: string,
  red: { evidence: string } | null,
  results: boolean,
): Action[] => {
  switch (name) {
    case 'admit':
      return [act('worktree', 'worktree', 'cut', worktree, { _tag: 'Completed', head: BASE })]
    case 'prepared':
      return [act('nothing', 'run', 'prepare', 'ready', { _tag: 'Completed' })]
    case 'implement':
      return [act('commit', 'agent', 'implement', 'committed', { _tag: 'Completed', head: HEAD, question: null })]
    case 'build':
      return [
        act('verdict', 'run', 'test', red?.evidence ?? 'green', red ? refusedResult : accepted),
        // The log's own proof that acceptance ran on this commit: what makes the board's Use cases chip appear and
        // the results read as this commit's rather than stale. A green build with red use cases is a real state.
        ...(results
          ? [act('verdict', 'verify', 'acceptance', red?.evidence ?? 'green', red ? refusedResult : accepted)]
          : []),
      ]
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
  p: { project: string; ticket: string; worktree: string; evidence: string; results?: boolean } & Shape,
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
      ev('StepEnded', { runId, outcome: { step: name, round: 0, actions: actionsOf(name, p.worktree, red, p.results === true) } }),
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

/** Whether a `pass-` stream's rows are an attempt that got past `review` and waits at `proposed`: what `--until review` leaves. */
export const waitsAtProposed = (rows: readonly { type: string; data: any }[]): boolean => {
  const ended = rows.filter((e) => e.type === 'StepEnded').map((e) => e.data.outcome)
  const want = expectedSteps({ until: 'review', red: null }).ended
  if (ended.length !== want.length || want.some((s, i) => ended[i]?.step !== s)) return false
  if (ended.some((o) => o.actions[0]?.result?.assessment?.verdict === 'refused')) return false
  const last = rows[rows.length - 1]
  return last?.type === 'StepStarted' && last.data.step === 'proposed'
}

/**
 * What a landing appends after `--until review`: the pass's `proposed` ended with nothing declared and `merge` run and
 * integrated, then `RunFinished`, the attempt's receipt (ending the merge step leaves the attempt `running`; only the
 * receipt finishes it), and the lane's `IntegrationAttempted` and `IntegrationSucceeded` for the same head.
 * `TicketLanded` is the ticket stream's and is written by the conductor's own function.
 */
export const landingEvents = (runId: string, p: { project: string; ticket: string; mergeCommit: string; base: string }) => {
  const ticketId = ticketStream(p.project, p.ticket)
  const branch = `agent/${p.ticket}`
  const merge = act('merge', 'merge', MERGE_ACTION, `merged as ${p.mergeCommit.slice(0, 7)}`, {
    _tag: 'Completed',
    integration: { _tag: 'Integrated', mergeSha: p.mergeCommit },
  })
  return {
    pass: [
      ev('StepEnded', { runId, outcome: { step: 'proposed', round: 0, actions: [] } }),
      ev('StepStarted', { runId, step: 'merge', round: 0 }),
      ev('StepEnded', { runId, outcome: { step: 'merge', round: 0, actions: [merge] } }),
      ev('RunFinished', { exitCode: 0, turns: 0, durationMs: 0 }),
    ],
    lane: {
      streamId: integrationStream(p.project, p.base),
      events: [
        ev('IntegrationAttempted', { ticketId, branch, headSha: HEAD }),
        ev('IntegrationSucceeded', { ticketId, branch, base: p.base, mergeCommit: p.mergeCommit, draft: false }),
      ],
    },
  }
}
