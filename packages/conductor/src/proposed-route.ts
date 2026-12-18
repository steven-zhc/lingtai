/**
 * `proposed`'s route, as the shell calls it (#462, 0120 §3).
 *
 * `routing.ts` and `failure/respond.ts` in `@lingtai/domain` are the pure half — `offerFor`, `decideRoute`,
 * `routeNext` — and this file is what sits between that and the two kinds of
 * decider a recipe can declare: `whenOf` and `destinationOf` translate between
 * the domain's `Proposal`/`CandidateId` vocabulary and the pass's own
 * `JudgeWhen`/`Destination`; `replyFor` is the only place a judge is asked;
 * `routedVisit` is a **phase-1 event-boundary adapter** (0120 *Two phases*) that
 * turns a `RouteOffer`/`JudgeReply`/`RouteDecision` triple into today's
 * `StepRouted`, so the log's shape does not move while the decision underneath
 * it does.
 *
 * Not named `route.ts`: `@lingtai/domain` already has one.
 */
import type { ActionFinding } from '@lingtai/actions'
import {
  decideRoute,
  ImpossibleRouteError,
  judgeWhenOfTag,
  actionFor,
  BOUNDS,
  BUILT_IN_FOR,
  judgeCauseWords,
  routeNext,
  type Candidate,
  type CauseBound,
  type CauseCounter,
  type ExcludedCandidate,
  type JudgeReply,
  type AttemptNext,
  type Proposal,
  type RouteDecision,
  type RouteOffer,
  type RoutingPolicy,
  type RuntimeId,
  type Spent,
  GRANT_USED_TEXT,
  unavailableText,
} from '@lingtai/domain'
import type { AttemptRef, Cause } from '@lingtai/domain/wait'
import type { BuiltInJudge, JudgeWhen } from '@lingtai/recipe'
import { Effect } from 'effect'

import type { Judged, Judging } from './attempt-steps.ts'
import type { LineAnswer } from './judge-agent.ts'
import type { Ceiling, Destination, StepRouted } from './run-attempt.ts'

export { decideRoute, routeNext }
export type { AttemptNext, RouteDecision, RouteOffer, RoutingPolicy, Spent }

/** 0120 §2's mapping, read off the proposal rather than off an ending — replaces `directionOf` for routing. */
export function whenOf(proposal: Proposal): JudgeWhen {
  const when = judgeWhenOfTag(proposal._tag)
  // Never reached for `DiffTooLarge`: `offerFor` offers only `hand-to-person` for it, so
  // `replyFor` answers `NotAsked` before this is asked (0108 §14).
  if (when === null) throw new ImpossibleRouteError('DiffTooLarge is never offered to a judge (0108 §14)')
  return when
}

/** The mechanical answer each built-in wants, before the ceilings are consulted — `MECHANICALLY.wants`'s old table, as a total record over `BuiltInJudge`. */
const MECHANICAL_WANTS: Record<BuiltInJudge, Destination> = {
  'same-worktree': 'implement',
  // The merged code is built and reviewed again, and no round is spent (#593).
  'merge-the-base': 'build',
  // The declared evidence is checked by `review`, with no diff and no round spent (#1251).
  'check-the-evidence': 'review',
}

/**
 * **A candidate's own destination** — `FixRound{to}` → `to`, `Requeued` →
 * `claim`, `HandToPerson` → `waiting` — or, for one the offer excluded and so
 * carries no `next`, the same mapping read off its `id`: `fix-lines` →
 * `implement`, `merge-base` → `build`,
 * `restart` → `claim`, `hand-to-person` → `waiting` (though `hand-to-person` is
 * never excluded).
 */
export function destinationOf(candidate: Candidate | ExcludedCandidate, proposal: Proposal): Destination {
  if ('next' in candidate) {
    switch (candidate.next._tag) {
      case 'FixRefusal':
        return candidate.next.to
      case 'MergeBaseBranch':
        return 'build'
      case 'LandAgain':
        return 'merge'
      case 'CheckDone':
        return 'review'
      case 'RerunStep':
        return candidate.next.step
      case 'Requeued':
        return 'claim'
      case 'HandToPerson':
        return 'waiting'
    }
  }
  switch (candidate.id) {
    case 'fix-lines':
      return 'implement'
    case 'merge-base':
      return 'build'
    case 'land-again':
      return 'merge'
    case 'check-done':
      return 'review'
    case 'rerun-setup':
      return 'prepared'
    case 'rerun-cases':
    case 'rerun-blocked':
    case 'land-not-passed':
      return 'build'
    case 'ask-again':
      return proposal._tag === 'AnswerUnreadable' ? proposal.from : 'review'
    case 'restart':
      return 'claim'
    case 'hand-to-person':
      return 'waiting'
    default:
      throw new Error(`"${candidate.id}" is not a candidate id this attempt knows how to place`)
  }
}

/** The candidates a judge never names (`rerun-blocked`, #1826; `land-not-passed`, #1859): a by-line answer or a rule picks them. */
const isRulesOwn = (c: { readonly id: string }): boolean => c.id === 'rerun-blocked' || c.id === 'land-not-passed'

/** A destination that matched no candidate, available or not — `decideRoute` reads this as `UnknownCandidate`. */
function unmatched(d: Destination, why: string): JudgeReply {
  return { _tag: 'Selected', candidate: d, why }
}

/** `d`, translated into the id of whichever candidate — available or excluded — answers to it. */
function toReply(d: Destination, offer: RouteOffer, why: string): JudgeReply {
  // `rerun-blocked` is the by-line answer's alone (#1826): a judge that names `build` means `rerun-cases`, never it.
  // `land-not-passed` (#1859) is a rule's, never a judge's: it is not a place a judge may send an attempt either.
  const available = offer.available.find((c) => !isRulesOwn(c) && destinationOf(c, offer.proposal) === d)
  if (available !== undefined) return { _tag: 'Selected', candidate: available.id, why }
  const unavailable = offer.unavailable.find((c) => destinationOf(c, offer.proposal) === d)
  if (unavailable !== undefined) return { _tag: 'Selected', candidate: unavailable.id, why }
  return unmatched(d, why)
}

/**
 * **The reply, in `judged`'s old order** (0120 §3). The only place a judge is
 * asked, and it is not asked at all when nothing but `hand-to-person` is on
 * offer — the ticket's own *Watch out*: a judge is paid, so one that cannot
 * help is not asked, not even a built-in.
 */
export function replyFor(
  offer: RouteOffer,
  arrived: { readonly findings: readonly ActionFinding[]; readonly evidence: string },
  judge: ((on: Judging) => Effect.Effect<Judged>) | undefined,
  bounds?: Readonly<Record<CauseBound, CauseCounter>>,
): Effect.Effect<JudgeReply | { readonly neverStarted: { readonly agent: RuntimeId; readonly detail: string } }> {
  return Effect.gen(function* () {
    // `land-not-passed` (#1859) is not a choice: a judge paid to look at a dead end plus a person is a judge wasted.
    if (offer.available.filter((c) => c.id !== 'land-not-passed').length < 2) return { _tag: 'NotAsked' as const }

    const when = whenOf(offer.proposal)
    // Not `rerun-blocked`: it is what a by-line answer of blocked lines becomes, not a place a judge may send an attempt, and
    // `build` among the destinations is what offers a judge the `flaky` cause (`lineCausesOffered`).
    const offering = offer.available.filter((c) => !isRulesOwn(c)).map((c) => destinationOf(c, offer.proposal))
    const on: Judging = {
      when,
      offering,
      findings: arrived.findings,
      evidence: arrived.evidence,
      // An `Unclear` implement's judge reads the questions themselves — text, answers and the
      // recommended one — never clipped with the prose (#1250, #1275).
      questions: offer.proposal._tag === 'InputNeeded' ? offer.proposal.questions : [],
      // #1827: the judge that gave an agent its lines hears the agent's objection, beside its own first ruling.
      ...(offer.proposal._tag === 'ImplementerDisagrees' || offer.proposal._tag === 'CasesDisagrees'
        ? {
            dispute: {
              by: offer.proposal._tag === 'CasesDisagrees' ? ('cases-agent' as const) : ('implementer' as const),
              lines: offer.proposal.lines.map(({ line, cause, why }) => ({ line, cause, why })),
              objection: offer.proposal.objection,
            },
          }
        : {}),
    }
    const answer = judge === undefined ? { noJudge: true as const } : yield* judge(on)

    if ('neverStarted' in answer) return { neverStarted: answer.neverStarted }
    if ('unreadable' in answer) return { _tag: 'Unreadable', raw: answer.unreadable.raw }

    // A reply a declared judge gave is marked, so the board can tell it from a rule's (#1546).
    const asked = (reply: JudgeReply): JudgeReply => (reply._tag === 'Selected' ? { ...reply, judged: true } : reply)

    if ('cause' in answer) return asked(causeReply(answer, offer, bounds ?? boundsFromOffer(offer)))

    if ('lines' in answer) return asked(linesReply(answer, offer, bounds ?? boundsFromOffer(offer)))

    if ('next' in answer) return asked(toReply(answer.next, offer, answer.why))

    // The recipe's own declaration for this direction, or — where it declared
    // none — the mechanical default (`BUILT_IN_FOR`). Neither spends anything:
    // the money is in `askTheAgent`, one layer below `judge`.
    const built = 'built' in answer ? answer.built : BUILT_IN_FOR[when]
    if (built === null) return { _tag: 'NotAsked' }
    const why =
      'built' in answer
        ? `the "${answer.named}" judge: the recipe declares \`judge: ${built}\` for a "${when}"`
        : `the "${built}" judge: a "${when}" is mechanical — the work is still there and the remedy is to fix it where it stands`
    const reply = toReply(MECHANICAL_WANTS[built], offer, why)
    return 'built' in answer ? asked(reply) : reply
  })
}

/**
 * **The counters `actionFor` reads, from the numbers that built the offer** — the policy's limits and what was spent,
 * so the table and the offer cannot disagree (0108 §6). Bounds a judge's three causes never reach are written as the
 * policy and the spend say them.
 */
export function causeBoundsFor(
  policy: RoutingPolicy,
  spent: Spent,
  personAsks: number,
): Readonly<Record<CauseBound, CauseCounter>> {
  return {
    refusalFixes: { used: spent.rounds, allowed: policy.refusalFixes },
    newAttempts: { used: spent.newAttempts, allowed: policy.newAttempts },
    conflictResolutions: { used: spent.conflictRounds ?? 0, allowed: policy.conflictResolutions },
    stepRedos: { used: spent.stepRedos ?? 0, allowed: BOUNDS.stepRedos },
    ticketSplits: { used: 0, allowed: BOUNDS.ticketSplits },
    personAsks: { used: personAsks, allowed: BOUNDS.personAsks },
  }
}

/** What a caller that hands no bounds gets: a candidate on offer is a bound with room, one excluded is spent. */
function boundsFromOffer(offer: RouteOffer): Readonly<Record<CauseBound, CauseCounter>> {
  const room = (id: string): CauseCounter => ({ used: offer.available.some((c) => c.id === id) ? 0 : 1, allowed: 1 })
  return {
    refusalFixes: room('fix-lines'),
    newAttempts: room('restart'),
    conflictResolutions: { used: 0, allowed: 1 },
    stepRedos: { used: 0, allowed: 1 },
    ticketSplits: { used: 0, allowed: 1 },
    personAsks: { used: 0, allowed: BOUNDS.personAsks },
  }
}

/**
 * **A cause answered by a judge, taken through the one table** (0108 §6): `actionFor` says what is done, and the
 * candidate that is selects. An action the offer does not hold is a person's, with the reason in the sentence.
 */
function causeReply(
  answer: { readonly cause: Cause; readonly why: string },
  offer: RouteOffer,
  bounds: Readonly<Record<CauseBound, CauseCounter>>,
): JudgeReply {
  const action = actionFor(answer.cause, 'other', bounds)
  const says = judgeCauseWords(answer.cause)
  const counted = (bound: CauseBound, after = 0): string =>
    `${bounds[bound].used + after} of ${bounds[bound].allowed} used`
  const person = (why: string): JudgeReply => ({
    _tag: 'Selected',
    candidate: 'hand-to-person',
    why: `${says}; ${why} — ${answer.why}`,
    cause: answer.cause,
  })
  switch (action._tag) {
    case 'fixRefusal':
    case 'startNewAttempt': {
      const id = action._tag === 'fixRefusal' ? 'fix-lines' : 'restart'
      if (!offer.available.some((c) => c.id === id)) return person(`\`${id}\` is not on offer for this arrival`)
      const bought =
        action._tag === 'fixRefusal'
          ? `a fix was bought, ${counted('refusalFixes', 1)}`
          : `a new attempt was bought, ${counted('newAttempts', 1)}`
      return { _tag: 'Selected', candidate: id, why: `${says}; ${bought} — ${answer.why}`, cause: answer.cause }
    }
    case 'askPerson': {
      const why = action.why
      if (why._tag !== 'limit') return person('a person is asked')
      const grantCapped = offer.unavailable.some(
        (c) => c.because._tag === 'CeilingReached' && c.because.by === 'grant' && c.because.ceiling === why.bound,
      )
      return person(
        grantCapped ? `${GRANT_USED_TEXT}, ${counted(why.bound)}` : `\`${why.bound}\` is spent, ${counted(why.bound)}`,
      )
    }
    default:
      return person(`${action._tag} is not an action a judge's cause can buy`)
  }
}

/**
 * **A judge's cause for each failed line of a red acceptance, taken to a candidate** (#1825, 0108 §25), in this order:
 *
 * 1. a `tooling` line that was not filed (`blocked` is absent: the filing failed) goes to a person, with every line's
 *    cause and reason — a fix round would end red on that line anyway, one `refusalFixes` poorer. A filed one is *blocked*
 *    (#1826): it is the tooling's, a ticket holds it, and the attempt goes on without it;
 * 2. a `code` or `cases` line goes to `fix-lines`, whose round `run-attempt` splits by owner and leaves the blocked lines
 *    out of its briefs; the round's `build` passes them as blocked. `flaky` lines in such an answer go to neither agent: the
 *    round's own `build` is their rerun, and it is run once (`acceptanceOnce`) and spends the attempt's one;
 * 3. every line blocked goes to `rerun-blocked`: the build is run once more with the blocked lines passed, which is how an
 *    attempt whose every red line is the tooling's lands. It is owed by progress (a rerun is bought by a line newly filed, `Spent.blockedHeld`) and not by `stepRedos` or a count, and
 *    never spends the attempt's one flaky run, so a `rerun-cases` already used by an earlier answer does not stop it. Blocked and `flaky` lines together
 *    are `rerun-cases`: the `flaky` ones are owed that run.
 *
 * The candidate carries `lines`; the decision stays `decideRoute`'s.
 */
function linesReply(
  answer: { readonly lines: readonly LineAnswer[]; readonly why: string },
  offer: RouteOffer,
  bounds: Readonly<Record<CauseBound, CauseCounter>>,
): JudgeReply {
  const { lines } = answer
  const said = lines.map((l) => `line ${l.line} ${l.cause}: ${l.why}`).join('; ')
  const reply = (candidate: string, why: string): JudgeReply => ({
    _tag: 'Selected',
    candidate,
    why,
    lines: [...lines],
  })
  const person = (why: string): JudgeReply => reply('hand-to-person', `${why} — ${said} (${answer.why})`)
  // #1859: where nothing but a person is left for these lines, a `brief` ticket lands with them listed instead.
  const landing = (why: string): JudgeReply | null =>
    offer.available.some((c) => c.id === 'land-not-passed')
      ? reply('land-not-passed', `${why}, so the ticket lands as acceptance not passed — ${said} (${answer.why})`)
      : null
  if (lines.some((l) => l.cause === 'tooling' && l.blocked === undefined)) {
    return person(
      'a line is a tooling fault, which neither agent may change, and it could not be filed, so a person is asked about it',
    )
  }
  if (lines.some((l) => l.cause === 'code' || l.cause === 'cases')) {
    if (!offer.available.some((c) => c.id === 'fix-lines')) {
      const spent = `${bounds.refusalFixes.used} of ${bounds.refusalFixes.allowed} used`
      return (
        landing(`\`fix-lines\` is not on offer for this arrival (\`refusalFixes\` ${spent})`) ??
        person(`\`fix-lines\` is not on offer for this arrival (\`refusalFixes\` ${spent})`)
      )
    }
    const owners = [...new Set(lines.filter((l) => l.cause !== 'flaky').map((l) => l.cause))].join(' and ')
    return reply(
      'fix-lines',
      `the lines are ${owners}'s; a fix was bought, ${bounds.refusalFixes.used + 1} of ${bounds.refusalFixes.allowed} used — ${said} (${answer.why})`,
    )
  }
  const flaky = lines.some((l) => l.cause === 'flaky')
  if (!flaky) {
    // Every line is blocked: nothing is a flake, so the rerun is not the flaky one.
    if (!offer.available.some((c) => c.id === 'rerun-blocked')) {
      return (
        landing('every line is blocked by tooling and `rerun-blocked` is not on offer') ??
        person('every line is blocked by tooling and `rerun-blocked` is not on offer')
      )
    }
    return reply(
      'rerun-blocked',
      `every line is blocked by tooling, so the cases run again once with the blocked lines passed — ${said} (${answer.why})`,
    )
  }
  const blocked = lines.some((l) => l.cause === 'tooling')
  const every = blocked ? 'every line is flaky or blocked by tooling' : 'every line is flaky'
  if (!offer.available.some((c) => c.id === 'rerun-cases')) {
    return (
      landing(`${every} and \`rerun-cases\` is not on offer`) ?? person(`${every} and \`rerun-cases\` is not on offer`)
    )
  }
  return reply(
    'rerun-cases',
    `${every}, so the cases run again once${blocked ? ' with the blocked lines passed' : ''} — ${said} (${answer.why})`,
  )
}

/**
 * **Why nothing was asked — and `replyFor` reaches `NotAsked` two unlike
 * ways** (finding 1 of `#462`'s own fix round). `offer.available.length < 2`
 * is truly nothing but a person on offer, checked before `judge` is ever
 * called — the sentence there names what a ceiling already excluded.
 * Anything else reaching `NotAsked` fell through `replyFor`'s `built ===
 * null`: two or more candidates were on offer, a judge was asked (declared or
 * not) and answered `noJudge`, and there is no built-in for this direction
 * either — a different fact, so it is not the same sentence. Confusing the
 * two told a person *nothing but a person was on offer* when `implement` was
 * sitting right there with rounds unspent and the only thing missing was a
 * `judge:` line.
 */
function notAskedWhy(offer: RouteOffer): string {
  if (offer.available.filter((c) => c.id !== 'land-not-passed').length < 2) {
    if (offer.unavailable.length === 0) return 'nothing but a person was on offer'
    const granted = offer.unavailable.filter((c) => c.because._tag === 'CeilingReached' && c.because.by === 'grant')
    const reasons = offer.unavailable
      .filter((c) => !granted.includes(c))
      .map((c) =>
        c.because._tag === 'CeilingReached'
          ? `\`${c.id}\` — \`${c.because.ceiling}\` is spent`
          : `\`${c.id}\` — nothing holds an agent to it`,
      )
    if (granted.length > 0) reasons.push(`${granted.map((c) => `\`${c.id}\``).join(', ')} — ${GRANT_USED_TEXT}`)
    return `nothing but a person was on offer (${reasons.join(', ')})`
  }
  const when = whenOf(offer.proposal)
  const offering = offer.available.map((c) => `\`${destinationOf(c, offer.proposal)}\``).join(', ')
  return (
    `no \`judge:\` is declared for a "${when}" and there is no built-in that answers one, so the ` +
    `attempt is held for a person rather than the workflow choosing from ${offering} on its own (0061 §3)`
  )
}

/** `reasonTextOf`'s own words (`adapters.ts`), read here for the run log's own sentence rather than for the `Hold`, which `escalatedHold` builds independently off the structured reason. */
function unavailableWhy(excluded: ExcludedCandidate): string {
  return unavailableText(excluded)
}

/**
 * **The adapter that turns one `RouteOffer`/`JudgeReply`/`RouteDecision` triple
 * into today's `StepRouted`** — a phase-1 event-boundary adapter (0120 *Two
 * phases*): the triple is the decision, this is the shape the log already
 * has for it, and the two stay separate so that phase 2 can change the first
 * without moving the second.
 */
export function routedVisit(offer: RouteOffer, reply: JudgeReply, decision: RouteDecision): StepRouted {
  if (decision._tag === 'Selected') {
    if (reply._tag !== 'Selected') {
      throw new Error(`a "Selected" decision for "${decision.candidate}" was paired with a "${reply._tag}" reply`)
    }
    const candidate = offer.available.find((c) => c.id === decision.candidate)
    if (candidate === undefined) {
      throw new Error(`"${decision.candidate}" is not among the offer's available candidates`)
    }
    return { ending: 'routed', to: destinationOf(candidate, offer.proposal), why: reply.why }
  }

  const because = decision.because
  switch (because._tag) {
    case 'NotAsked':
      return { ending: 'routed', to: 'waiting', why: notAskedWhy(offer) }
    case 'UnreadableReply':
      return { ending: 'routed', to: 'waiting', why: `the judge's answer could not be read: ${because.raw}` }
    case 'CandidateUnavailable':
      return {
        ending: 'routed',
        to: 'waiting',
        chose: destinationOf(because.excluded, offer.proposal),
        why: unavailableWhy(because.excluded),
      }
    case 'UnknownCandidate':
      return {
        ending: 'routed',
        to: 'waiting',
        // Built by this file's own `unmatched`/`toReply` as a `Destination`
        // whenever the candidate id came from an answer rather than from the
        // offer, so the cast back is round-tripping this file's own value.
        chose: because.candidate as Destination,
        why: `the judge named "${because.candidate}", which was not offered`,
      }
  }
}

/** Which ceiling took `chose` off the offer, read off `offer.unavailable` rather than re-derived — replaces `ceilingFor`, which read it off `Offer`'s two sets. */
export function ceilingOf(chose: Destination, offer: RouteOffer): Ceiling | null {
  const excluded = offer.unavailable.find((c) => destinationOf(c, offer.proposal) === chose)
  return excluded !== undefined && excluded.because._tag === 'CeilingReached' ? excluded.because.ceiling : null
}

export type { AttemptRef }
