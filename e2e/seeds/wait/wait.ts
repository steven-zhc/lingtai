// The routing a stopped build leaves, shared by the `wait` seed (which appends it) and its `taken-if:` (which reads it
// back). `conduct.ts`'s own `routeEvent` is a closure nothing can call, so its payload is copied here; the offer, the
// reply, the decision and the wait's reason are not written by hand but derived by the functions the router calls.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'

import { holdTicketEffect } from '@lingtai/conductor/ticket'
import { agentBranchOf, offerFor, parsePayload, routeNext, decideRoute, stripEvidence, ticketStream } from '@lingtai/domain'
import type { JudgeReply, Proposal } from '@lingtai/domain'
import { readProjectEffect } from '@lingtai/project'
import { Effect } from 'effect'

import { NotThere } from '../lib/answer.ts'
import { NeedsFirst, readClaim, toError, type SeedEnv } from '../lib/seeds.ts'
import type { TakenEnv } from '../lib/taken.ts'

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

/** The head a run's branch is published at when the seed has no checkout to cut a real one in (the unit tests'). */
const UNCHECKED_HEAD = 'a'.repeat(40)

/**
 * What the conductor's publish records before it asks a person (`RunRefsPublished`, `published`): the page offers *fix
 * the refusal* and *redo the step* only on a head the project's remote still carries, so the branch is cut in `repo` —
 * the checkout the project's recipe names as its remote — at its `main`, and the row names that commit.
 */
export const publishedRow = (ticket: string, repo: string | null) => {
  const branch = agentBranchOf(ticket)
  const headSha =
    repo === null
      ? UNCHECKED_HEAD
      : (() => {
          const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' }).toString().trim()
          git('branch', '--force', branch, 'main')
          return git('rev-parse', `refs/heads/${branch}`)
        })()
  return {
    type: 'RunRefsPublished' as const,
    actor: 'conductor',
    data: parsePayload('RunRefsPublished', {
      branch,
      arm: `${branch}-attempt-1`,
      headSha,
      outcome: 'published',
      detail: null,
    }),
  }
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

/**
 * A ticket whose attempt stopped at a red `build` and was handed to a person: the `ProposalRouted` the conductor
 * appends on the `pass-` stream, then the `WaitStarted` on the ticket (`holdTicketEffect`, the call `conduct.ts` makes).
 * The attempt must be the one `attempt --red build` leaves — its last event a refused `build` — and anything else is
 * refused by name. The reason a person is shown is the red step's own evidence, as it is for the conductor.
 */
export const wait = (args: WaitArgs, env: SeedEnv, repo: string | null = null) =>
  Effect.gen(function* () {
    const { store } = env
    const at = `${args.project}#${args.ticket}`
    const needs = (what: string) => Effect.fail(new NeedsFirst(`ticket ${at}: ${what}`))
    const claim = yield* readClaim(args.project, args.ticket, store)
    if (claim === null) return yield* needs('it has no TicketClaimed; run the ticket seed first')
    const rows = yield* Effect.tryPromise({ try: () => store.read(claim.runId), catch: toError })
    const last = rows[rows.length - 1]
    if (last === undefined) return yield* needs('it has no attempt; run the attempt seed with --red build first')
    if (last.type === 'ProposalRouted') return yield* needs('its attempt is already routed; a wait is made once')
    if (last.type === 'StepStarted') {
      const step = (last.data as { step: string }).step
      return yield* needs(`the attempt is still running at ${step}; make it with --red build`)
    }
    const outcome = (last.data as { outcome?: { step: string; actions: any[] } }).outcome
    const action = outcome?.actions[0]
    if (last.type !== 'StepEnded' || outcome === undefined || action?.result?.assessment?.verdict !== 'refused') {
      return yield* needs('its attempt did not stop at a red step; make it with --red build')
    }
    if (outcome.step !== 'build') {
      return yield* needs(`its attempt stopped at a red ${outcome.step}, and only a red build is made a wait`)
    }
    const evidence = action.evidence as string
    if (args.reason !== undefined && args.reason !== evidence) {
      return yield* needs(
        `reason is the red build's own evidence (${JSON.stringify(evidence)}); change it with the attempt seed's --evidence`,
      )
    }
    const { routed, reason } = buildRedRoute(claim.runId, evidence, last.version)
    const published = yield* Effect.try({ try: () => publishedRow(args.ticket, repo), catch: toError })
    yield* Effect.tryPromise({
      try: () => store.append(claim.runId, rows.length, [published, routed]),
      catch: toError,
    })
    yield* holdTicketEffect(ticketStream(args.project, args.ticket), { waitId: randomUUID(), reason }, store)
  })

type Row = { type: string; data: any }

/** The ticket's attempt is routed to a person on its `pass-` stream and the ticket's own stream holds the `WaitStarted` for it. */
export const waitTaken = (a: WaitArgs, env: TakenEnv) =>
  Effect.gen(function* () {
    const fail = (message: string) => Effect.fail(new NotThere(message))
    if ((yield* readProjectEffect(a.project, env.store)) === null) {
      return yield* fail(`project ${a.project} is not registered`)
    }
    const claim = yield* readClaim(a.project, a.ticket, env.store)
    if (claim === null) return yield* fail(`ticket ${a.project}#${a.ticket} has no TicketClaimed`)
    const at = `ticket ${a.project}#${a.ticket}`
    const pass = (yield* Effect.tryPromise({ try: () => env.store.read(claim.runId), catch: toError })) as Row[]
    if (!pass.some((e) => e.type === 'ProposalRouted')) return yield* fail(`${at}'s attempt was not routed`)
    const rows = (yield* Effect.tryPromise({
      try: () => env.store.read(ticketStream(a.project, a.ticket)),
      catch: toError,
    })) as Row[]
    const started = rows.find((e) => e.type === 'WaitStarted' && e.data.reason?.run?.runId === claim.runId)
    if (started === undefined) return yield* fail(`${at} has no WaitStarted for ${claim.runId}`)
    if (a.reason !== undefined && started.data.reason?.proposal?.output !== a.reason) {
      return yield* fail(`${at}'s wait does not carry the reason asked for`)
    }
    return [`${at} waits on a person: ${started.data.reason._tag}`]
  })
