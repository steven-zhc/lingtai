// The routing a stopped build leaves, shared by the `wait` seed (which appends it) and its `taken-if:` (which reads it
// back). `conduct.ts`'s own `routeEvent` is a closure nothing can call, so its payload is copied here; the offer, the
// reply, the decision and the wait's reason are not written by hand but derived by the functions the router calls.
import { parseArgs } from 'node:util'

import { offerFor, parsePayload, routeNext, decideRoute, stripEvidence } from '@lingtai/domain'
import type { JudgeReply, Proposal } from '@lingtai/domain'

/** The build action `attempt --red build` names, and the one `ProposalRouted.offer.ended` names in turn. */
export const BUILD_ACTION = 'test'

/** The policy a recipe with no fix rounds left resolves to: the ceiling `fix-lines` is excluded by. */
const POLICY = { refusalFixes: 0, newAttempts: 1, conflictResolutions: 1 }

/**
 * What a red `build` that has spent its fixes routes as. `offerFor` offers a `BuildRed` only `fix-lines` and
 * `hand-to-person`, so with the fix ceiling reached one candidate is left and `replyFor` asks no judge
 * (`proposed-route.ts`: fewer than two available answers `NotAsked`) — the person is waited on, which is the one way a
 * `BuildRed` ends at a person.
 */
export function buildRedRoute(runId: string, output: string, endedVersion: number) {
  const proposal: Proposal = { _tag: 'BuildRed', output }
  const offer = offerFor(proposal, POLICY, { rounds: 0, newAttempts: 0 })
  const reply: JudgeReply = { _tag: 'NotAsked' }
  const decision = decideRoute(offer, reply)
  const next = routeNext(offer, reply, decision, { runId })
  if (next._tag !== 'WaitOnPerson') throw new Error(`seed wait: a red build routed to ${next._tag}, not a person`)
  const routed = {
    type: 'ProposalRouted' as const,
    actor: 'conductor',
    data: parsePayload('ProposalRouted', {
      runId,
      offer: {
        ...offer,
        proposal: stripEvidence(offer.proposal),
        ended: { version: endedVersion, action: BUILD_ACTION },
      },
      reply,
      decision,
    }),
  }
  return { routed, reason: next.reason }
}

export type WaitArgs = { project: string; ticket: string; reason?: string }

/** `--project <name> --ticket <n> [--reason <text>]`; an empty value is absent. */
export function waitArgs(argv: readonly string[]): WaitArgs | { refused: string } {
  try {
    const { values } = parseArgs({
      args: [...argv],
      strict: true,
      options: { project: { type: 'string' }, ticket: { type: 'string' }, reason: { type: 'string' } },
    })
    if (!values.project) return { refused: '--project <name> is required' }
    if (!values.ticket || !/^[1-9]\d*$/.test(values.ticket)) {
      return { refused: '--ticket <n> wants a positive whole number' }
    }
    return { project: values.project, ticket: values.ticket, ...(values.reason ? { reason: values.reason } : {}) }
  } catch (e) {
    return { refused: (e as Error).message }
  }
}
