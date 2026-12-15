import type { StepPlan } from '@lingtai/conductor/filter'
import {
  fromOf,
  judgeWhenOfTag,
  nowOf,
  routeMove,
  stepOf,
  STEPS,
  type AttemptState,
  type JudgeReply,
  type Phase,
  type Step,
} from '@lingtai/domain'

export { AGENT, stepOf, type Phase } from '@lingtai/domain'

/**
 * The steps the board's rail draws: the line without the router (0103 §1). `proposed` stays in `Step`,
 * `STEPS` and `AttemptProgress.steps` — the step list, the recipe's actions and `refusedAt` read it —
 * and is left out only where segments are drawn.
 */
export const RAIL_STEPS: readonly Step[] = STEPS.filter((s) => s !== 'proposed')
/**
 * Where a run has got to *now*, drawn from its `AttemptState` (`progressOf`).
 *
 * The card described what a run had accumulated and never where it was: at
 * 17:23 one read `1 passed · attempt 2` while the truth was "the agent finished
 * three minutes ago; the build gate is 2m34s into a 20m budget" (#79). The run
 * that is over and that nobody will act on was described more fully than the one
 * burning money.
 *
 * **Nothing new is written down for this.** (The budget line is not this draw's:
 * a run's rounds come from `AttemptState` and its grants from `spend`, #826.) `RunStarted` opens the agent phase
 * and `RunFinished` closes it, `StepsResolved` names all ten steps, and the
 * last `StepStarted` with no matching verdict is the step the run is at. The
 * recipe's timeout is the denominator, and it arrives already parsed as
 * `StepPlan` so that the board has no opinion about what `20m` is.
 *
 * **Why this is a second read, when `task_view` is the one projection.** 0012's
 * rule is that a *list* is cheap, and this does not make it less so: what a
 * reduce wants is the thing that changes every second, which is the worst
 * possible shape for a table. It is the same trade the Queued column already
 * makes by asking GitHub on render, and the same one the task page makes by
 * reducing a detail on demand. A phase that fails to be read costs its own card
 * its detail and not the board.
 *
 * **What keeps it cheap is a bound, and the bound is not in this file.** Three
 * lanes reduce since #170 — Running, Waiting and the Landed rows the lane draws
 * open — and only the first of them is small by nature, at a card per
 * conductor. The other two are cut to `WAITING_RAILS` and `LANDED_OPEN` by
 * `board.ts`'s `railCandidates`, which is pure and tested for exactly that. So
 * the question to ask of a fourth lane is not *is it small* — Waiting was
 * argued that way and the `COLUMNS` entry beside it says 45 items — but *what
 * cuts it*, and the answer has to be a number in `railCandidates`.
 */
import { plannedAt } from '@lingtai/recipe/defaults'

/**
 * What a point has come to on *this* run.
 *
 * `skipped` is a state and not an absence (ADR 0016 §4): a step nobody
 * configured does not run, which is the user's decision, and a step that was
 * configured and did not run is Lingtai's bug. Only showing all ten keeps them
 * apart. `pending` is the honest third thing — configured, not reached yet.
 *
 * **No step is `skipped` because nothing implements it any more** (`#266`).
 * `implement` was the last one — an action declared there was refused when the
 * recipe resolved (0064 §4), so its plan was empty and could not be anything
 * else. `agentPlugin` serves it now and `defaultsAt` has a row for it, so it
 * draws a verdict on every run exactly as `claim`, `admit` and `merge` do,
 * whether or not the recipe says anything at it.
 *
 * **`design` is the one step that is `skipped` on every run of every recipe
 * that says nothing at it, and not because nothing implements it** (`#265`).
 * `agentPlugin` serves the step, so a drafting agent is declarable and draws a
 * verdict where somebody wrote one; what `design` has that `admit`, `claim` and
 * `merge` do not is **no default** — `conduct.ts`'s `defaultsAt` has no row for it
 * — so an unconfigured `design` runs nothing, sees nothing, and `skipped` is again
 * exactly right. It is the case this comment is about, arrived at from the other
 * side.
 *
 * **It was six, then four, then one, and now none — each step that left the
 * list left it for a plugin.** `runPlugin` took `build` and `agentPlugin` took
 * `review` on 2026-09-27 (`a417908`); `worktreePlugin` took `admit` (`#268`),
 * `queuePlugin` took `claim` (`#269`), `agentPlugin` took `design` (`#265`) and
 * the same plugin took `implement` (`#266`). **`admit` and `implement`
 * are the ones that are unlike the others here**: each runs a **default**
 * action where the recipe declares nothing (0065 §2), so a **verdict** is
 * recorded at them on every run rather than only on a recipe that configured
 * them. `claim` has the default but not the verdict: it runs before the walk
 * and gets no step events (#463), so `progressOf` draws it `passed` itself — an
 * attempt stream exists only after a claim passed. The *plan* is not empty at
 * any of them: `plannedAt` fills a step the recipe leaves empty with its
 * default action's name. `design` has no default and so is not one of them,
 * which is the paragraph above. `stateOf` keeps that honest: `skipped` wants an
 * empty plan **and** nothing seen.
 */
export type StepState =
  | 'skipped'
  | 'pending'
  | 'running'
  | 'passed'
  | 'failed'
  /**
   * **Nothing judged this diff here**, which this reduce now reaches two ways.
   * One state, because it is one sentence to a reader and one bug to an
   * operator — but the two differ in what there is to read, so a consumer that
   * wants the account has to know which it has.
   *
   * The point was reached and its agent never started, so it judged nothing:
   * a `StepEnded{ending: 'NeverRan'}`, and the evidence is on that event
   * (#133). Or the plan the log recorded named actions here, the run
   * recorded *none* of them, and the item landed — `stateOf`'s rule since
   * #170, and since `#257` the only place that comparison is made. There is
   * no gate event at this point at all in the second, so there is nothing to
   * read evidence off: anything reaching for one must find the never-ran
   * ending and cope with its absence, the way `task.ts`'s `never` line does.
   *
   * Not `failed` — a refusal is a sentence about the diff — and not `running`,
   * which is what a point with no verdict line used to read as.
   */
  | 'never-ran'
  /**
   * **Nothing judged this diff here either, and for a reason that is ours and
   * not the account's** ([0057](../../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md)).
   *
   * The point was reached, its agent started, and it ended with no receipt —
   * a crash, a timeout, a turn budget spent. The pass stopped there and the item
   * is a person's; it is run once, 0057 §4's retry having been deleted (`#234`).
   *
   * Beside `never-ran` rather than inside it: they read alike on a rail and
   * they are opposite facts to an operator, because one says *the account is
   * walled* and this one says *this machine, this action*. Not `failed`, for
   * the reason `never-ran` is not: a refusal is a sentence about the diff.
   */
  | 'did-not-finish'
  /**
   * **Nothing judged this diff here either, and this one is a question rather
   * than a fault** (`#296`, 0058 §3c).
   *
   * The point was reached, its agent started, and it stopped and asked
   * something. The pass carried the question to `proposed`, and where no judge
   * answered it, to a person.
   *
   * Beside `did-not-finish` and drawn differently, which is the whole of why it
   * is here: the two are one hatch and one sentence to a reader of a rail, and
   * they are opposite things to do something about — *look at this, it broke*
   * against *answer this*. Both were `did-not-finish` until the ending split, so
   * a rail put the fail hatch over a pass that was working and waiting.
   */
  | 'asked'
  | 'waived'

/**
 * One action's own verdict. The rail draws one cell per step and does not draw
 * these; they are what a cell's hover title lists and what names the action a
 * refusal came from.
 */
export interface ActionProgress {
  name: string
  state: StepState
  /** Set when this entry is a `judge:` (#1546), with the reason it answers. */
  judge?: { when: string }
  /** The evidence of an action whose verdict is `asked`: the asking action's own words. */
  question?: string
}

export interface StepProgress {
  step: Step
  /** What the recipe put here. Empty is what makes the point `skipped`. */
  planned: readonly string[]
  state: StepState
  /**
   * The planned actions in recipe order, each with its own verdict, followed by
   * anything the log recorded here that the plan did not name — an approval at
   * a point the recipe leaves empty is the ordinary case of that.
   *
   * Empty only where the point is `skipped`.
   */
  actions: readonly ActionProgress[]
}

/** One routing line under a segment: `↩ implement`, `→ go on`, `● waiting on you`, `↺ new attempt`. */
export interface RoutedLine {
  /** The rail step it is drawn under: the one the attempt left. */
  under: Step
  form: 'back' | 'on' | 'person' | 'new-attempt'
  to?: Step
  /** The router's own step, when its sign-off declared at `proposed:` is the wait: its question is the hover text. */
  router?: StepProgress
  title: string
}

export interface AttemptProgress {
  /**
   * When the run's first event landed, ISO — the prepare gates, which run
   * before the agent starts. This is the elapsed the card shows, and it is the
   * whole run rather than the phase.
   */
  since: string
  /** Null between phases: the agent has finished and no gate has started yet. */
  now: Phase | null
  /** All ten, in pass order. The rail draws `RAIL_STEPS` of them. */
  steps: readonly StepProgress[]
  /**
   * The attempt's latest routing decision, drawn under the step it left (0103 §1). Null where there is
   * no route, or none to say (a router asking itself again; a wait a later step has moved past).
   */
  routed?: RoutedLine | null
  /** The rail's marked step: `now`'s own step, except at `proposed`, where it is the step the attempt came from. */
  marked?: Step | null
  /**
   * Whether any plan is known: the log's `StepsResolved`, or a recipe read. A
   * plan that is known and empty at every step is not the same as none.
   */
  planKnown?: boolean
}

/**
 * The rounds a person's grant paid for, each with the bill of its `implement`
 * run (0118 §2, #573), in round order. `costUsd` is null where any run of that
 * round did not say what it cost (0110 §4). Read off `spend` by `grantedOf`.
 */
export type Granted = readonly { round: number; waitId: string; costUsd: number | null }[]

/**
 * The highest opened round that a person's grant did not pay for: a granted
 * round is a person's, not one of the automatic ones, so it is taken out by
 * its number. 0 where none was opened.
 */
export function spentOf(roundsOpened: readonly number[], granted: Granted): number {
  const grantedRounds = new Set(granted.map((g) => g.round))
  return Math.max(0, ...roundsOpened.filter((r) => !grantedRounds.has(r)))
}

/**
 * How long ago `iso` was, at `now` (ms). Pure, so the server's first render and
 * the client's first render of `<Since>` print the same text; a `now` before
 * `iso` is `0s`.
 */
export function sinceText(iso: string, now: number): string {
  return elapsed(now - Date.parse(iso))
}

/**
 * A stopwatch: `41s`, `2m34s`, `1h07m`.
 *
 * Not `inWords`, which answers *when* a countdown ends in the units a recipe
 * writes. "Under a minute" is the right answer about a backoff and the wrong
 * one about a gate two minutes into twenty, where the seconds are the only
 * thing moving. The denominator beside it is still `inWords`, because that
 * number *is* the recipe's word.
 */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`
}

/**
 * One point's state, from what the plan said and what the log reports.
 *
 * A step in flight is `running` whatever an earlier round left on it, so a fix
 * round that returns to a step is not drawn red for its whole length. Below
 * that, `failed` outranks everything settled: a failure is the answer even when
 * something after it also ran.
 */
function stateOf(
  step: Step,
  planned: readonly string[],
  seen: readonly StepState[],
  /**
   * The item landed, **and** `StepsResolved` is what named `planned`.
   *
   * Both halves, because the rule below is meant to be the strict comparison
   * and not a looser one: the plan is the `StepsResolved` the run was given, so
   * a run whose stream has none accuses nothing — and here such a run is reduced
   * against the recipe being read *now*, which may not be the one it got.
   * Calling a point that recipe configures `never-ran` would invent Lingtai's
   * bug out of a recipe the run never saw.
   */
  onRecord: boolean,
  /** A satisfied ticket: a step that recorded nothing was skipped, not forgotten. */
  satisfiedEnding = false,
): StepState {
  if (planned.length === 0 && seen.length === 0) return 'skipped'
  if (satisfiedEnding && seen.length === 0) return 'skipped'
  // Above `failed`, because it is always the ending: the pipeline and the pass
  // both stop there (0041 §4), so a `failed` beside it on the same point is a
  // refusal from an earlier round, about a commit that is no longer the head.
  if (seen.includes('never-ran')) return 'never-ran'
  // Above `failed` for the same reason and with the same ordering argument: the
  // pipeline and the pass both stop here (0057 §4), so a `failed` beside it on
  // the same point came from an earlier round and a commit that has moved.
  if (seen.includes('did-not-finish')) return 'did-not-finish'
  // Above `failed` for the third time and with a reason of its own (`#296`): the
  // pipeline stops here too, and a step that asked and was then sent round again
  // has a *later* verdict on the same action key, which `close` has already
  // written over this one. So a surviving `asked` is the point's last word.
  //
  // Below the two above it, because those two are faults and this is a question:
  // where a point somehow carries both, the fault is the more urgent reading.
  if (seen.includes('asked')) return 'asked'
  // **The comparison, made where a person is already looking.**
  // The log's own plan named actions here, the run recorded nothing at all — no
  // request, no verdict, no approval, no waiver — and the item landed, so there
  // was no later moment for it to run in. `lingtai doctor` asked this too and
  // failed for it until `#257` deleted that row as an invariant the schema
  // already refuses; the mark stays, because before it existed this reached the
  // board as `pending`, which is the word for *configured, not reached yet* and
  // is the one thing this is not (0016 §4).
  //
  // `onRecord` is why this is safe, and it is narrow on purpose — see its own
  // doc. A run still in flight legitimately has points it has not got to, and a
  // refusal stops the pipeline where it stands, so anything looser than *this
  // landed, against the plan this run was given* puts the fail colour on a
  // pipeline that was working.
  //
  // **A `judge:` entry is not counted here, and `progressOf` takes it out of
  // `planned` before this is asked** (#1546). It is a router entry rather than an
  // `Action` (`recipe.ts:1466`: *a `judge:` here never becomes an `Action`*), and
  // *a judge runs between step visits: it gets no `StepEnded` of its own*
  // (`attempt.ts:623-624`), so it records nothing under its name even when it ran —
  // and it runs only when its `when:` reason comes up, which on a clean landing
  // it did not. What a judge leaves is the attempt's last route, so a consultation
  // in an earlier round is not visible here. Only judges are excused: a `human:`
  // or `watch:` that recorded nothing on a landed attempt is still `never-ran`.
  //
  // **Every step but `end`**, and the exclusion is a fact about where the
  // record lives: `end`'s is `EndActionsResolved` on the *work item's* stream
  // (`end-step.ts`), and this reduce reads the run's. A silent
  // `end` here is a question this stream cannot answer, not a step that did not
  // run — `lingtai doctor` has its own check for that one, against the stream
  // that holds it.
  //
  // It read *four and not five* until the vocabulary widened, and the exclusion
  // is still exactly one name. A step with nothing declared at it — since `#266`
  // that is any of the ten a recipe leaves empty, and no longer a step nothing
  // implements, because there are none — is
  // reached by the line above rather than by this one: its `planned` is empty,
  // so it is `skipped` before this rule is asked, and an empty `actions` list
  // is never an accusation.
  if (onRecord && step !== 'end' && seen.length === 0) return 'never-ran'
  if (seen.includes('running')) return 'running'
  if (seen.includes('failed')) return 'failed'
  const settled = seen.filter((s) => s === 'passed' || s === 'waived')
  // Fewer verdicts than actions means the point is part-way through, which is
  // not the same as done — the pipeline stops at the first refusal, so a point
  // can also end here having never reached its later actions.
  if (settled.length < planned.length || settled.length === 0) return 'pending'
  return seen.includes('waived') ? 'waived' : 'passed'
}

/**
 * What a rule or a default built-in wrote as its `why`, from before replies carried `judged`. A
 * reply with no marker is only ruled out by one of these: a route recorded before #1546 has no
 * `judged` whoever answered it, so a missing marker is not evidence that nobody was asked.
 */
const RULE_WHY: readonly RegExp[] = [
  /^the work is declared already on the base/,
  /^the evidence did not satisfy every Done-when item/,
  /^origin did not answer the land/,
  /^the registry answered with a 5xx/,
  /^the \S+ answer could not be read; asking the same agent again/,
  /^a merge conflict .* is the agent's to resolve/,
  /^the "[^"]*" judge: a "[^"]*" is mechanical/,
]

/**
 * Only a declared judge's answer: `judged` marks one, and a reply without it (every one recorded
 * before #1546, and a rule's) is the judge's unless it carries a rule's own words (`RULE_WHY`) or
 * the base-red candidate. A recorded `cause` is a runtime judge's answer and always counts.
 */
function answeredByJudge(reply: JudgeReply): boolean {
  if (reply._tag === 'Unreadable') return true
  if (reply._tag !== 'Selected') return false
  if (reply.judged === true || reply.cause !== undefined) return true
  return reply.candidate !== 'base-red' && !RULE_WHY.some((r) => r.test(reply.why))
}

/**
 * What the attempt's last route says about each `judge:` declared at `step` (#1546): `passed` when
 * that route was at the judge's own `when:` reason and the judge was asked, `skipped` otherwise.
 *
 * The reason match keeps a built-in's route out (a route at `red` is answered by `BUILT_IN_FOR`
 * unless a judge is declared there), and only a judge's reply counts (`answeredByJudge`): a rule's pick
 * (`fix-lines` after a refused check, a landing retried, a conflict round) and a default built-in's
 * are `Selected` too but nobody consulted the declared judge, and `NotAsked` left it nothing to
 * choose. `Unreadable` counts: it was asked.
 * Two judges sharing a `when:` at one step: only the first, which is the one the router takes.
 */
function judgeVerdicts(state: AttemptState, step: Step): Map<string, 'passed' | 'skipped'> {
  const out = new Map<string, 'passed' | 'skipped'>()
  const route = state.route
  const reason = route === null ? null : judgeWhenOfTag(route.offer.proposal._tag)
  const taken = new Set<string>()
  for (const j of state.resolved?.judges ?? []) {
    if (j.step !== step) continue
    const consulted = route !== null && reason === j.when && answeredByJudge(route.reply) && !taken.has(j.when)
    if (consulted) taken.add(j.when)
    out.set(j.name, consulted ? 'passed' : 'skipped')
  }
  return out
}

/**
 * Where the run is, drawn from its `AttemptState` (#827). The board reads no events
 * here: `AttemptState` holds the instants (`openedAt`, `agentStartedAt`, `askedAt`,
 * `laneWaitedAt`, `step.since`) and the recorded plan (`resolved`); this picks
 * the labels and budgets, which are the board's.
 *
 * Returns null for a state nothing has been reduced into — a run whose first
 * event has not landed has no progress to describe, and a card saying `0s`
 * about one would be inventing a start.
 */
export function progressOf(
  state: AttemptState,
  plan: StepPlan = new Map(),
  /**
   * How this item ended: `landed` (not merely over), `satisfied` (found already
   * done, so steps that recorded nothing are `skipped`), or still going.
   *
   * It cannot be read off the run's own stream: the merge lane appends
   * `IntegrationSucceeded` to its own stream and `TicketLanded` goes on the
   * work item's, so the caller is the only one holding the fact. Passing it is
   * what turns *a point that recorded nothing* from `pending` into `never-ran`.
   *
   * A **closed** item is not this, however finished it is: the pipeline stops
   * at the first refusal (0041 §4), so its later points recorded nothing
   * because nothing should have run in them. See `RailCandidate.ending`.
   */
  ending: 'landed' | 'satisfied' | null = null,
  options: { superseded?: boolean } = {},
): AttemptProgress | null {
  if (state.openedAt === null) return null

  const steps = STEPS.map((step) => {
    // The log first, the recipe second. `StepsResolved` is appended after the
    // `prepared` gates have already run, so for the first seconds of a run it
    // is the only thing that can say a point exists — and once it lands it is
    // the record, because a recipe read now may not be the one this run got.
    const recorded = state.resolved?.steps.find((s) => s.step === step)
    const planned = plannedAt(step, recorded?.actions ?? (plan.get(step) ?? []).map((a) => a.name))
    const prefix = `${step}:`
    const mine: (readonly [string, StepState])[] = Object.entries(state.steps)
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, v]) => [k.slice(prefix.length), v.verdict] as const)
    const questions = new Map<string, string>(
      Object.entries(state.steps)
        .filter(([k, v]) => k.startsWith(prefix) && v.verdict === 'asked' && v.evidence !== null && v.evidence !== '')
        .map(([k, v]) => [k.slice(prefix.length), v.evidence as string] as const),
    )
    // `claim` runs before the walk and gets no step events (#463), but an attempt
    // stream exists only after a claim passed (`conduct.ts`), so it is drawn
    // passed. A verdict the stream does carry wins over the one made up here.
    if (step === 'claim') {
      for (const name of planned) if (!mine.some(([n]) => n === name)) mine.push([name, 'passed'])
    }
    // The step in flight is drawn running on `${step}:` (an empty action name),
    // after the keys an earlier round left — `extra` below names it.
    if (state.step?.step === step) mine.push(['', 'running'])
    // Judges out of what `stateOf` compares, then back into the cells (#1546). With no recorded
    // recipe (`judges` null) nothing is known about judge-ness and today's rule stands.
    const judged = state.resolved?.judges ?? null
    const judges =
      judged === null
        ? new Map<string, { when: string }>()
        : new Map(judged.filter((j) => j.step === step).map((j) => [j.name, { when: j.when }] as const))
    const verdicts = judgeVerdicts(state, step)
    // Only once the item is over: a run still going may yet reach its judge's reason, so the step is
    // `pending` as it always was, and only a consulted judge is drawn.
    const over = ending !== null
    const asked = over ? planned.filter((name) => !judges.has(name)) : planned
    let stepState = stateOf(
      step,
      asked,
      mine.map(([, v]) => v),
      // Landed, *and* against the plan the log says this run was given. A
      // stream with no `StepsResolved` falls back to today's recipe above, and
      // today's recipe cannot accuse a run of skipping a point it was never given.
      ending === 'landed' && recorded !== undefined,
      ending === 'satisfied' && step !== 'end',
    )
    // A step holding nothing but judges is passed when one was consulted, skipped otherwise.
    if (over && asked.length === 0 && stepState === 'skipped' && ending !== 'satisfied') {
      if ([...verdicts.values()].includes('passed')) stepState = 'passed'
    }
    // After `stateOf` has its argument, so a passed judge is not counted as settled twice.
    for (const [name, verdict] of verdicts) {
      if ((over || verdict === 'passed') && !mine.some(([n]) => n === name)) mine.push([name, verdict])
    }
    const byAction = new Map(mine)
    // The plan's order first, because that is the order they run in; then
    // anything the log has that the plan does not name. An approval at a point
    // the recipe leaves empty is that case, and dropping it would draw a point
    // a person is being asked about as having nothing in it.
    const extra = mine.map(([name]) => name).filter((name) => !planned.includes(name))
    const actions = [...planned, ...extra].map((name) => {
      // A point that ran nothing at all says so in every cell rather than
      // leaving them reading as *not reached yet*.
      const st: StepState =
        byAction.get(name) ??
        (stepState === 'never-ran' ? 'never-ran' : stepState === 'skipped' ? 'skipped' : 'pending')
      const question = st === 'asked' ? questions.get(name) : undefined
      return {
        name,
        ...(judges.has(name) ? { judge: judges.get(name) } : {}),
        state: st,
        ...(question !== undefined ? { question } : {}),
      }
    })
    return { step, planned, state: stepState, actions }
  })

  const now = nowOf(state)
  const { routed, marked } = routedOf(
    state,
    steps,
    now === null ? null : stepOf(now.label),
    options.superseded === true,
  )
  return {
    since: state.openedAt.toISOString(),
    now,
    steps,
    routed,
    marked,
    planKnown: state.resolved != null || plan.size > 0,
  }
}

/**
 * The step the attempt came from when it arrives at the router with no route naming one: `review`, which every
 * pass walks to reach `proposed` (0103 §1). A `review` with no actions is `skipped` and was still walked, so its
 * state says nothing about whether it was visited.
 */
const BEFORE_ROUTER: Step = 'review'

/**
 * Whether a wait on a person that the log recorded is still the attempt's current one. The route is never
 * cleared and `state.step` is null between any two steps, so neither says it: an answered question leaves its
 * route behind, and an approved sign-off leaves its `asked` verdict. What orders them is the commit a verdict
 * was made against (`StepState.onSha`), not which steps have a verdict at all: a step that ran in an earlier
 * visit still has one.
 *
 * - From `proposed`: the attempt's hold is a sign-off at `proposed:` (a later hold at `merge` replaces
 *   `lifecycle.step`), and neither `merge` nor `end` has a verdict on the commit it asked about, which is what
 *   running after it would have left. An older visit's verdict is on another commit.
 * - From any other step: that step has a verdict that did not settle it (anything but passed or waived: asked,
 *   failed, did not finish); the answer's pass replaces it. The head alone is not compared: publishing the
 *   preserved work of an interrupted step moves `headSha` past the verdict's `onSha` without answering anything.
 *   What does answer it is the step passing on the head while the verdict is on an older commit.
 */
function waitIsCurrent(state: AttemptState, from: Step): boolean {
  if (state.step !== null) return false
  if (from === 'proposed') {
    const held = state.lifecycle
    if (held.status !== 'awaiting-approval' || !held.step.startsWith('proposed:')) return false
    return !Object.entries(state.steps).some(
      ([key, s]) => (key.startsWith('merge:') || key.startsWith('end:')) && s.onSha === held.onSha,
    )
  }
  const ofStep = Object.entries(state.steps).filter(([key]) => key.startsWith(`${from}:`))
  // A rerun of the step that passed on the head has answered every verdict on an older commit: the conductor's
  // synthetic sign-off (`build:conductor:judge`) is not an action the rerun replaces, so it stays `asked` on the
  // commit the wait was about. A verdict on the head itself is never answered this way.
  const settledOnHead = ofStep.some(
    ([, s]) => (s.verdict === 'passed' || s.verdict === 'waived') && s.onSha === state.headSha,
  )
  return ofStep.some(
    ([, s]) => s.verdict !== 'passed' && s.verdict !== 'waived' && !(settledOnHead && s.onSha !== state.headSha),
  )
}

/**
 * The routing line and the marked segment (0103 §1; #1810). The state keeps only the last route, so one line.
 *
 * `person` is drawn only while the wait is still current (`waitIsCurrent`) and never on a superseded attempt:
 * the route is never cleared, and a question answered leaves `WaitOnPerson` standing while the attempt goes on.
 */
function routedOf(
  state: AttemptState,
  steps: readonly StepProgress[],
  at: Step | null,
  superseded: boolean,
): { routed: RoutedLine | null; marked: Step | null } {
  const route = state.route
  const under = (): Step | null => {
    if (route === null) return null
    const from = fromOf(route.offer.proposal)
    return from === 'proposed' ? BEFORE_ROUTER : from
  }
  let line: RoutedLine | null = null
  if (route !== null) {
    const from = under()
    let move: ReturnType<typeof routeMove> | null = null
    try {
      move = routeMove(route.offer, route.reply, route.decision)
    } catch {
      move = null
    }
    if (from !== null && move !== null)
      line = lineOf(from, move, !superseded && waitIsCurrent(state, fromOf(route.offer.proposal)))
  }

  // A sign-off declared at `proposed:` is newer than any stored route: the route is written before the pass
  // walks on to `proposed`. It is drawn under the step the attempt came from.
  const proposed = steps.find((p) => p.step === 'proposed')
  const heldAtRouter = proposed?.state === 'asked' && waitIsCurrent(state, 'proposed')
  const came = BEFORE_ROUTER
  if (heldAtRouter && !superseded) {
    return { routed: personLine(came, proposed), marked: came }
  }

  let marked: Step | null = at
  if (at === 'proposed') {
    // A judge being asked: the route in the state may belong to an earlier visit.
    const refusedAt = state.refusal === null ? null : stepOf(state.refusal.key)
    const routeVersion = route?.offer.ended?.version ?? -1
    if (state.refusal !== null && state.refusal.endedVersion > routeVersion && refusedAt !== null) {
      marked = refusedAt === 'proposed' ? came : refusedAt
    } else {
      // No route and no refusal to name it: the nearest step the attempt reached, so a live card still marks one.
      marked = (route === null ? null : under()) ?? came
    }
  }
  // A person being waited on: the wait is the router's and the step is the one it came from, whatever `at` says.
  if (line?.form === 'person' && (at === null || at === 'proposed')) marked = line.under
  return { routed: line, marked }
}

function personLine(under: Step, router?: StepProgress): RoutedLine {
  return {
    under,
    form: 'person',
    ...(router === undefined ? {} : { router }),
    title: `waiting on you: the router asked a person after ${under}`,
  }
}

/** What each move says. Exhaustive on `RouteMove['_tag']`: a new move fails `pnpm typecheck` rather than drawing nothing. */
function lineOf(under: Step, move: ReturnType<typeof routeMove>, showPerson: boolean): RoutedLine | null {
  switch (move._tag) {
    case 'FixRefusal':
      return { under, form: 'back', to: move.to, title: `${under} went back to ${move.to}` }
    case 'MergeBaseBranch':
      return {
        under,
        form: 'back',
        to: 'build',
        title: `${under}: the base was merged in and the walk resumed at build`,
      }
    case 'LandAgain':
      return { under, form: 'back', to: 'merge', title: `${under}: landing again from merge` }
    case 'RerunStep':
      // The router asking itself again is not a place on the line.
      return move.step === 'proposed'
        ? null
        : { under, form: 'back', to: move.step, title: `${under} went back to ${move.step}` }
    case 'CheckDone':
      return { under, form: 'on', title: `${under} went on` }
    case 'Requeued':
      return { under, form: 'new-attempt', title: `${under} ended this attempt: ${move.cause._tag}` }
    case 'WaitOnPerson':
      return showPerson ? personLine(under) : null
  }
}

/**
 * The budget line a held item's rail carries (`#415`): the rounds a pass has
 * spent against its ceiling, and the restarts this ticket has left against
 * its own.
 *
 * **One function, so the card and the task page cannot word one hold's
 * budget two ways** — the argument `describeArm` and `describeWait` already
 * make, moved here rather than beside them because the ceilings this reads
 * come off `AttemptState` and `spend`, not off `task_view`'s columns.
 *
 * Both ceilings are the caller's to resolve — **the event where the log has
 * one, the recipe only where it does not** (`roundsOf`, `newAttemptsOf`): the
 * event records what the pass actually ran under, and a recipe read now may
 * have moved since. A zero ceiling reads `no rounds` or `no restarts left`
 * rather than `0 of 0` — except a restarts ceiling of 0 with none taken, which
 * is left out, since nothing configured and nothing spent says nothing — because a ceiling nothing bought and a ceiling
 * nothing configured are one fact — *nothing is bought here* — and `0 of 0`
 * reads as a typo of it instead.
 *
 * **Null is the third ceiling, and it is not zero.** A caller whose recipe
 * would not resolve has no denominator to hand in at all — not a zero one —
 * and inventing one would answer a question it cannot: `planFor`'s own doc
 * draws that as no denominator rather than as zero, which is `Phase.budgetMs`'s
 * rule read the same way. Null reads as the count alone, with no ceiling
 * claimed either way.
 */
export function describeHeld({
  spent,
  granted,
  roundsOf,
  newAttempts,
  newAttemptsOf,
}: {
  /** The highest automatic round this run's stream has spent — granted rounds are not in it. */
  spent: number
  /**
   * The rounds a person granted, each with the bill of its fixer run — the
   * `implement` round the grant bought (0118 §7), not the whole lap, which
   * the cold reviewer also spends in.
   */
  granted: Granted
  /** The resolved rounds ceiling, already event-then-recipe. Zero means none; null means unreadable. */
  roundsOf: number | null
  /** How many approaches this ticket has abandoned so far. */
  newAttempts: number
  /** The resolved restarts ceiling, already event-then-recipe. Zero means none; null means unreadable. */
  newAttemptsOf: number | null
}): string {
  const rounds = roundsOf === null ? `${spent} rounds` : roundsOf > 0 ? `${spent} of ${roundsOf} rounds` : 'no rounds'
  const restartsLine =
    newAttemptsOf === null
      ? `${newAttempts} restart${newAttempts === 1 ? '' : 's'}`
      : newAttemptsOf > 0
        ? `${Math.max(0, newAttemptsOf - newAttempts)} restart${Math.max(0, newAttemptsOf - newAttempts) === 1 ? '' : 's'} left`
        : 'no restarts left'
  const grants = granted.map((g) => `round ${g.round} granted, ${grantedBill(g.costUsd)}`)
  // A ceiling of 0 with none taken is no fact to a reader: nothing was configured and nothing spent.
  const unconfigured = newAttemptsOf === 0 && newAttempts === 0
  return [rounds, ...grants, ...(unconfigured ? [] : [restartsLine])].join(' · ')
}

/**
 * Cents rounded once, and a run that did not say what it cost reads
 * `unpriced` rather than `$0.00` (0110 §4/§7) — `billText`'s rule, spelled
 * here because `lib/spend.ts` reaches the projector's runner and this file is
 * in `rail.tsx`'s client graph.
 */
function grantedBill(costUsd: number | null): string {
  return costUsd === null ? 'unpriced' : `$${(Math.round(costUsd * 100) / 100).toFixed(2)}`
}
