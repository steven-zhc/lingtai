/**
 * From `@lingtai/actions/action` rather than the package's main entry: that
 * barrel also re-exports `command.ts`, which this file never calls. Staying
 * narrow here is harmless but no longer avoids anything — the board's own
 * program already carries the whole barrel unconditionally, through
 * `apps/board/test/next-globals.ts` (#454), and that program is green with
 * `command.ts` in it because `command.ts` itself now casts its `spawn` env to
 * `NodeJS.ProcessEnv` (#454). What #445 found was never `NodeJS.WriteStream`:
 * Next's `types/global.d.ts` makes `ProcessEnv.NODE_ENV` required, which
 * `command.ts`'s `Record<string, string>` env lacked — TS2769 on the `spawn`
 * overload it then matched instead, TS2339 on the `never` that fell out of it.
 */
import {
  NEEDS_INPUT,
  NO_DESIGN,
  fromPromiseAction,
  runActionPipelineEffect,
  type ActionPort,
  type PipelineOptions,
  type Action,
  type ActionContext,
  type ActionEvent,
  type ActionFinding,
  type ActionResult,
  type ActionVerdict,
  type PipelineResult,
  type SentBack,
  type TheDesign,
} from '@lingtai/actions/action'
import { FAILED } from '@lingtai/actions/spans'
/**
 * The pass: the ten steps as data, and the loop that runs them.
 *
 * **`conduct.ts` calls this, and has since `#256`.** It landed importing
 * nothing and imported by nothing, and that was the ticket rather than an
 * oversight (`#253`): the old engine was 2961 lines of five gate points wrapped
 * around code nobody could name or replace, and the shape of the work was never
 * surgery on it — it was *write the new pass beside it, and delete it*
 * ([the-pipeline.md](../../../doc/design/the-pipeline.md) §2). So it landed
 * wired to nothing: a reviewer read it against
 * [0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) and
 * [0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) rather than
 * against a diff, and a mistake here could not touch the conductor that was
 * running. The blast radius was zero until T5 wired it.
 *
 * ## What is here, and what is deliberately not
 *
 * Here: how a step is represented, how the recipe drives it, what a step is
 * handed and what it hands back, **where a step that did not pass goes**, and
 * what it reports when it rests. **The ten bodies in this file are empty** —
 * `NOT_BUILT_YET` is all ten of them, and the two that do more than pass do only
 * what the loop cannot let them leave unsaid — because the bodies are their own
 * tickets and they are filling in a contract this file has already fixed. That is
 * the point of the split: whoever writes `claim`, `admit`, `prepared`, `design`,
 * `implement` and `end` has something that runs to write against, and whoever
 * writes `build`, `review`, `proposed` and `merge` after them has the same.
 *
 * **All ten are now written, beside this file rather than in it** — `bodiesFor`
 * in [`attempt-steps.ts`](attempt-steps.ts) (`#259`, then `#254`), which is what a
 * caller hands `bodies` below. That object stays the default, because *nothing
 * was handed in* must go on doing the thing with no consequences rather than the
 * thing with a GitHub client and a paid judge behind it.
 *
 * **The routing is here and the judgement is not**, and that division is 0061
 * §3's in as many words: *`judge:` decides which step is next. The workflow
 * decides which steps it may choose from.* So the loop knows that a step which
 * did not pass arrives at `proposed`, it works out **the set of destinations on
 * offer**, it counts the rounds spent, it refuses a destination it did not
 * offer, and it moves the pass where it is told. Which of the offered
 * destinations is right for a given `reason` is a `judge:` plugin at `proposed`,
 * and it is asked by `bodiesFor`'s body rather than by anything here. Where no
 * judge is handed in, `NOT_BUILT_YET.proposed` sends a refusal to a person and
 * lets a clean way through past — every refusal is yours and nothing else is
 * held, which is what a system with no judge built should do.
 *
 * ## An empty step is a pass, not a skip
 *
 * A recipe may omit any step and the resolved recipe holds all ten
 * ([0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §5,
 * `StepMap` in `@lingtai/recipe`), so the loop meets `[]` at nine steps out of
 * ten today — a plugin declares itself at four of them — and it must keep
 * going. **The one thing it must never do is `continue` past a step that *was*
 * configured**: four of `end`'s six cells were declarable, drawn, and silently
 * dropped by exactly that line (`#61`, and the comment at `end-step.ts`'s kind
 * guard). So every step the pass reaches runs its declared list and lands an
 * entry in `AttemptOver.steps`, and a configured step whose body does not exist
 * yet **throws** rather than passing quietly — *configured and did not run* must
 * not look like *empty* ([0016](../../../doc/decisions-archive/0016-the-settled-model.md)
 * §4). The loop reports that throw as the step's own ending rather than losing
 * the pass to it, which is the same rule once more: a pass that vanished must
 * not look like one that never started.
 *
 * ## What survives from the old file
 *
 * ```ts
 * runActionPipeline({ step, actions, context, emit })   // packages/actions/src/action.ts
 * ```
 *
 * That is *run this step's plugins* and it does not change. The loop calls it
 * and does not reimplement it; what this file adds beside it is the one mapping
 * from a `PipelineResult` to a step's ending, so the five verdicts the pipeline
 * can produce are read in one place rather than at every call site.
 */
import {
  decidingAction,
  stoppedByVerify,
  verifyRan,
  decideRoute,
  disputedOf,
  nextOfIn,
  ruledKeysOf,
  fixRoundsLeft,
  offerFor,
  redoAgentFailed,
  reviewSummaryOf,
  rerunInPlace,
  routeNext,
  STEPS,
  BOUNDS,
  type JudgeReply,
  baseRedText,
  type AttemptNext,
  type PayloadOf,
  type Proposal,
  type RouteDecision,
  type RouteOffer,
  type Step,
  type StepOutcome,
  type WaitId,
} from '@lingtai/domain'
import { keepEvidenceLines, mergeBlocked, needsAPerson } from '@lingtai/domain'
import type { BlockedLine, CeilingReached, PortFailure, RuntimeId, TriageQuestion } from '@lingtai/domain'

/** Which kind of redo a `StepRedone` is (#1480): the same five values as the event's `cause`. */
type StepRedoneCause =
  | 'transient'
  | 'crash'
  | 'agent-did-not-finish'
  | 'registry-5xx'
  | 'answer-unreadable'
  | 'acceptance-flaky'
  | 'acceptance-blocked'
  | 'acceptance-landing'
import type { AttemptRef } from '@lingtai/domain/wait'
import { kindOfAction, type Recipe, type StepAction } from '@lingtai/recipe'
import { Cause, type Context, Duration, Effect, Exit } from 'effect'

// `whatArrived`, `Judging`, `Judged`: `attempt-steps.ts` still holds them, and
// this closes an ESM cycle with the module that imports values from this one
// (`NOT_BUILT_YET`) — safe because neither side reads the other's export at
// module-evaluation time, only inside a function called later.
import { whatArrived, type Judged, type Judging } from './attempt-steps.ts'
import type { TerminalOutcome } from './end-step.ts'
import { causeBoundsFor, ceilingOf, routedVisit, replyFor } from './proposed-route.ts'
// Aliased: this file exports its own `outcomeOf`, over a `AttemptEnd` rather
// than over a step's actions — two functions with one name would be exactly
// the collision #466's own header warns against (`step-outcome.ts`'s own doc
// comment).
import { outcomeOf as stepOutcomeOf, REQUEUE_THIS_ITEM } from './step-outcome.ts'

// ------------------------------------------------------- the ten, as data ----

/**
 * The four steps the workflow lets refuse, and no others
 * ([0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) §2).
 *
 * **Refusal is not an ordinary return value**, which is why it cannot be a
 * plugin's to invent: in this codebase it buys a fix round — ~31 turns, ~$3.40
 * — holds the work item, and may reach a person. If a `claim` plugin could
 * refuse, not one of those consequences would have a meaning. So the set is
 * part of the fixed pipeline, and a plugin at a refusing step supplies the
 * *judgement*, never the *consequence*.
 *
 * It is a list here rather than a `refuses: true` on ten rows because the four
 * are also a **type** below, and a boolean per row could not be one.
 */
export const REFUSING_STEPS = ['prepared', 'build', 'proposed', 'merge'] as const satisfies readonly Step[]

/** One of the four. `StepEnding`'s `refused` is reachable only from these. */
export type RefusingStep = (typeof REFUSING_STEPS)[number]

/**
 * One of the other six — `claim`, `admit`, `design`, `implement`, `review`,
 * `end`.
 *
 * They are not steps that always pass: `admit`, `design` and `implement` reach
 * `proposed` carrying `needs-input`, and `review` returns findings and judges
 * nothing (0058 §3b). **Arriving at the router and refusing are different
 * things, and only one of them is charged for.**
 */
export type SettlingStep = Exclude<Step, RefusingStep>

/**
 * **The only step that routes** (0058 §3, §3b).
 *
 * A type of one, so that `StepRouted` is reachable from `proposed`'s body and
 * from no other — the same trick `RefusingStep` plays for the four. That
 * `proposed` is two jobs merged, the inspection and the router, is 0058's own
 * *What is not decided*; this file keeps them merged and tells them apart by
 * **how `proposed` was reached** — not through `StepWork.arriving` any more
 * (`#462`): the inspection is the ordinary spine visit, calling this step's
 * own body; the router's own visit is built directly by `routeProposal` in
 * `runAttempt`'s loop, which never calls that body at all.
 */
export type RoutingStep = 'proposed'

/**
 * Whether a step's plugins produce verdicts or run for effect.
 *
 * Nine produce verdicts and go through `runActionPipeline`. `end` is the
 * exception and is the reason this is a field rather than an assumption: its
 * three kinds — `close:`, `labels:`, `refs:` — are effects, they never reach
 * the `Action` interface, and `actionsFromRecipe("end", …)` refuses them by
 * name. They are resolved by `resolveEndActions` and carried out by `tell.ts`.
 */
export type PluginsAre = 'verdicts' | 'effects'

/** One of the ten, and the three things about it the workflow fixes. */
export interface StepSpec {
  readonly step: Step
  /** True for exactly `REFUSING_STEPS`. Derived, so the two cannot disagree. */
  readonly refuses: boolean
  /** True for `proposed` alone. Derived, for the same reason. */
  readonly routes: boolean
  readonly plugins: PluginsAre
}

/**
 * The ten steps, in the order the pass reaches them.
 *
 * Reduced over `STEPS` rather than written out, for the reason that tuple is
 * exported at all: *each place writing its own list is how one of them ends up
 * missing a step and nobody notices* (`events.ts`). So the order here is the
 * enum's, and a step added to the vocabulary appears in the loop without an
 * edit to this file.
 */
export const ATTEMPT: readonly StepSpec[] = STEPS.map((step) => ({
  step,
  refuses: (REFUSING_STEPS as readonly Step[]).includes(step),
  routes: step === 'proposed',
  // `end` alone, and named by the step rather than by a second list: one
  // exception written as a condition reads better than a table of nine `true`s.
  plugins: step === 'end' ? 'effects' : 'verdicts',
}))

/** The ten rows by name, because the loop moves by name rather than by index. */
const SPEC: Readonly<Record<Step, StepSpec>> = Object.fromEntries(ATTEMPT.map((spec) => [spec.step, spec])) as Record<
  Step,
  StepSpec
>

/**
 * The step after this one on the spine, or `null` at `end`.
 *
 * The spine is `STEPS` and nothing else — *the order in the file is the order of
 * the pass* (0061 §1). Every departure from it is a route, and a route is
 * `proposed`'s to choose.
 */
function after(step: Step): Step | null {
  return STEPS[STEPS.indexOf(step) + 1] ?? null
}

// ------------------------------------------------- what a step hands back ----

/**
 * **Where the step left the worktree — the one seam by which `onSha` advances**,
 * and it is on every ending because it is a fact about the tree rather than
 * about the judgement.
 *
 * `onSha` is *the commit this verdict is about, and the only thing that makes it
 * stale* (`ActionContext`), and `stepsOn()` (`packages/domain/src/attempt.ts`) shows
 * a verdict only where it equals the item's head. So a pass that judged `A`
 * while the tree stood at `B` has paid for every verdict and can show none of
 * them. The workflow cannot work the value out — it runs no git — and the caller
 * cannot either, because the commit happens in the middle of the walk: the agent
 * at `implement` makes it, and `admit` is where the worktree is cut at all. So
 * the step that moved the tree says so, and the loop carries it to every visit
 * after it.
 *
 * Absent is *the tree did not move*, which is eight of the ten and all but one
 * of the endings the pipeline produces. **The exception is `admit`'s, and it is
 * `#268`'s** — the cut is a `worktree:` action now (0065 §4), so the one action
 * that *makes* a tree rather than judging one reports where it left it on
 * `ActionResult.head` and `endingOf` carries it here. Every other verdict is
 * about the head it was handed and sets nothing.
 */
export interface LeftTheTreeAt {
  /** The commit the step's own work left the worktree at, when it moved it. */
  readonly head?: string
}

/**
 * **What `design`'s own plugins wrote**, and absent at the other nine (`#265`).
 *
 * `LeftTheTreeAt`'s sibling and it is here for that field's reason: the pass runs
 * no agent of its own, so the one action that produced a document is the only
 * thing that knows what it says, and `implement`'s brief needs it one step later.
 * Carried on the ending rather than remembered in a closure, because `reached` is
 * this pass's own record and a variable beside it would be a second one.
 *
 * **Only on a pass, and only ever `design`'s.** A step whose plugins did not pass
 * produced no document — a draft that did not finish is `did-not-finish`, and its
 * design is the `""` the pass came in with — so this rides on `StepPassed` alone
 * rather than on every ending the way `head` does.
 *
 * Absent and `""` are different facts and both are kept: *nothing here drafted*
 * is the nine steps and every unconfigured `design`, and *the agent answered that
 * this change needs none* is a document it wrote. `implement` is briefed
 * identically either way (0058 §3), and a person reading the card is not.
 *
 * **Three facts since `#297`, and the third is where the document was kept.**
 * `TheDesign` is the shape, and the paragraph deciding what crosses this
 * boundary is on it: the document *and* the locator travel, the document is the
 * source of truth, and nothing above the plugin that wrote the locator reads it
 * (0066 §3, §4). The key here still carries *drafted at all*; the value carries
 * the other two.
 *
 * **Still in memory and still not on an event.** This is the visit's ending,
 * which `runAttempt` holds; what reaches the log is `evidence`, and 0066 §3's whole
 * point is that a locator is what belongs there. Widening this widens nothing a
 * replay pays for.
 */
export interface WroteTheDesign {
  /**
   * What the step's own work produced and where it kept it, when it produced
   * something. `TheDesign`.
   */
  readonly design?: TheDesign
}

/** Nothing to report. The pass moves to the next step on the spine. */
export interface StepPassed extends LeftTheTreeAt, WroteTheDesign {
  readonly ending: 'passed'
}

/**
 * A judgement about the change: something the recipe declared said no.
 *
 * Three fields because 0058 §3c asks for three — **which step** (the loop
 * stamps it, in `AttemptOver`), **what refused** (`at`, the action's own name),
 * and **a reason** (`because`, machine-readable, beside `detail`, which is the
 * words). A route that forgets is a person reading *waiting on you* with no way
 * to learn why without opening a run log.
 *
 * **`because` is a string and not an enum, on purpose.** The values belong to
 * the steps that produce them and the steps do not exist yet: `merge`'s four
 * are `RefusalReason`'s and are already on the log, and `prepared`'s, `build`'s
 * and `proposed`'s land with those bodies. A closed union written here before
 * anything produced a value would be `#61`'s shape one level up — a vocabulary
 * declared, recorded, drawn and never emitted — which is the failure this whole
 * file is arranged around. What this ticket fixes is the *shape*: a token
 * beside prose, because `proposed` routes on the first and `waiting` displays
 * the second ([0043](../../../doc/decisions-archive/0043-evidence-is-plain-text.md)).
 *
 * **No value of `because` decides where the pass goes**, and since `#296` that
 * is a property of the types rather than a claim in a comment: the one that did
 * — `NEEDS_INPUT` on a `did-not-finish` — is the `StepAsked` ending. Every token
 * left is read by a judge and by a person, and neither of them needs it
 * enumerated here.
 */
export interface StepRefused extends LeftTheTreeAt {
  readonly ending: 'refused'
  readonly because: string
  /** The action that refused, or null where the step refused without one. */
  readonly at: string | null
  readonly detail: string
}

/**
 * Nothing is wrong and nothing may proceed until a person says so.
 *
 * Not a refusal: a `human:` action asking a question has judged nothing, and
 * reducing it into `failed` would put *the build is broken* on a card whose
 * build is fine (`action.ts`, `needs-approval`). Which steps can reach it is
 * the `human:` plugin's `at` — `proposed` alone since `#270` — and not
 * this type's, which is why `held` is not restricted to the four the way
 * `refused` is.
 *
 * **And it does not go to the router.** 0058 §3b says `waiting` has exactly one
 * way in and that it is `proposed`'s to choose; a declared `human:` action is
 * not a second way in, it is the recipe having already decided that this pass
 * asks a person. Handing it to a judge would be asking whether to ask, after
 * the question was put.
 */
export interface StepHeld extends LeftTheTreeAt {
  readonly ending: 'held'
  readonly at: string
  readonly question: string
}

/**
 * The step ran and produced no judgement of any kind, and there is **no
 * question in it**.
 *
 * **Kept apart from a refusal from the start, because it costs different
 * money** ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md)):
 * a refusal buys a fix round and holds the item, and this buys none of it.
 *
 * What ends this way is *an agent that started and left no receipt* — a crash, a
 * spent turn budget, a body that threw — and the several mechanical declines
 * that are nobody's judgement either: `claim`'s `passed-over`, `not-claimed` and
 * `claim-unconfirmed`, `end`'s `END_UNRESOLVED`, and a `failed` at one of the
 * five steps the workflow does not let refuse. 0057 §2 is the rule for all of
 * them and it is *the pass stops*: there is nothing for a judge to route.
 *
 * **`StepAsked` was inside this type until `#296`**, told apart by
 * `because === NEEDS_INPUT`. That is why `because` is still here and why it is no
 * longer read for control flow: every value it carries now is for a judge and a
 * person, and the one the *workflow* branched on is the ending below.
 */
export interface StepDidNotFinish extends LeftTheTreeAt {
  readonly ending: 'did-not-finish'
  readonly because: string
  readonly at: string | null
  readonly detail: string
  /** Set where the tree could not be put back for a reason that will not mend, so a person is told how (#1690). */
  readonly environment?: NonNullable<ActionResult['environment']>
}

/**
 * **The step stopped and asked something** — 0058 §3c, and the one report with a
 * destination.
 *
 * `admit`, `design` and `implement` can reach it: the agent itself asked a
 * question instead of finishing, or answered a question where a document was
 * asked for. (`RunAwaitingInput` is a note on the card and nothing here reads
 * it — the hook that appends it answers the agent `{ allow: true }` and the
 * run carries on.) It arrives at `proposed`, whose call is `waiting` with the
 * question or *that step again, stating its assumption* — and nothing but the
 * step that asked knows the question, which is why `offerFor`'s `InputNeeded`
 * cell (`@lingtai/domain`'s `routing.ts`) offers that step and no other from
 * here.
 *
 * **It cost 0057's grouping nothing to split it out** (`#296`). This buys no fix
 * round either, so by *cost* it is still `did-not-finish`'s twin and 0057 §1–3
 * covers both; what it does not share is *destination*, and that was a
 * `did-not-finish` whose `because` happened to equal `NEEDS_INPUT`. `because` is
 * a plain `string` carrying a dozen unlike words, so the compiler could not tell
 * the one the workflow branched on from the ones only a person reads: a token
 * spelled `needs input`, a plugin that set none, an action that forgot — each is
 * a legal `string` and each silently loses the destination and stops a pass that
 * had a question in it. `#279` is the same class caught after it cost $8.97.
 *
 * **No `because`.** *It asked* is the whole of the reason, and a field that could
 * only ever hold one value is the free-form string this ending exists to be rid
 * of. `detail` is the question, in the agent's own words (0043).
 */
export interface StepAsked extends LeftTheTreeAt {
  readonly ending: 'asked'
  /** The action whose agent asked, or null where the step's own work did. */
  readonly at: string | null
  /** The question, as text (`askedText`). */
  readonly detail: string
  /** The question in triage's shape, where the step asked that way (#1253). */
  readonly questions?: readonly TriageQuestion[]
}

/**
 * **The token an action says *it asked* with, and the direction a `judge:` is
 * declared at** — no longer a value the workflow compares anything to (`#296`).
 *
 * It is `ActionResult.because` on the way up: the two `agent` actions that can be
 * asked a question set it, `runActionPipeline` reads it *once* and answers
 * `askedAt`, and `endingOf` turns that into `StepAsked`. Above the pipeline
 * nothing spells it to decide where a pass goes; what is left is `whenOf`
 * (`proposed-route.ts`) handing it to `proposed` as the `when:` a recipe
 * writes, which is a name in a vocabulary rather than a branch.
 *
 * **It moved to `@lingtai/actions` in `#266` and is re-exported here**, because
 * the agent at `implement` is a plugin and a second definition of one word is the
 * drift `worktree-action.ts` names.
 */
export { NEEDS_INPUT, NO_DESIGN, type SentBack, type TheDesign }

/**
 * The step was reached and its agent never started.
 *
 * A fifth ending and not a flavour of the fourth: `never-ran` is the wall that
 * is about the *account* rather than about the diff — a quota, a signed-out
 * runtime — and its consequence is that the conductor stands down and the item
 * goes back to the queue ([0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md)
 * §3). `did-not-finish` is local to one crash and stands only the pass down
 * (0057 §3). A caller that had to read `detail` to tell them apart would be the
 * second reader of a sentence 0031 §1 exists to prevent.
 *
 * **It does not go to the router either**, and for a reason the other four
 * cases make loud: the only judge worth an agent is itself an agent (0061 §3),
 * and an account that has just refused one agent will refuse the next. Paying
 * to ask *what shall we do about the quota* is the one route that cannot work.
 */
export interface StepNeverRan extends LeftTheTreeAt {
  readonly ending: 'never-ran'
  readonly at: string
  /** The runtime that was dispatched and met the wall (#1011); `at` is the action's name, or the judge's runtime. */
  readonly runtime: RuntimeId
  readonly detail: string
  /** The wall is this project's (a pause, the day's ceiling) and not the account's: nothing is locked for it (#1648). */
  readonly projectLocked?: true
}

/**
 * Where a pass that did not simply pass goes next — a step, or a person.
 *
 * `Step | "waiting"` rather than the four the drawing names, because **which
 * four are on offer is a fact the workflow computes per arrival** and not a
 * fact about the type (0061 §3: *the workflow decides which steps it may choose
 * from*). `offerFor` (`@lingtai/domain`) is that computation, and a judge's own
 * `offering` (`Judging` in `attempt-steps.ts`) is built from its `available` set;
 * a destination outside it is refused by name, which is 0061 §8's rule used
 * once more — *a step refuses a destination it did not offer.*
 *
 * `waiting` is not a step (0058 §3): it is where a pass rests until a person
 * moves it, and 0058 §3b's property worth keeping is that it has exactly one
 * way in.
 */
export type Destination = Step | 'waiting'

/**
 * `proposed` sent the pass somewhere — **the only ending that is a decision
 * rather than a report**, and reachable from `proposed`'s body alone.
 *
 * `to` is one of the destinations the workflow offered. `why` is the judge's own
 * words and is what `waiting` displays beside the arriving step's `detail`;
 * [0043](../../../doc/decisions-archive/0043-evidence-is-plain-text.md) already says
 * evidence is plain text and not a structure to be parsed.
 */
export interface StepRouted extends LeftTheTreeAt {
  readonly ending: 'routed'
  readonly to: Destination
  readonly why: string
  /**
   * Where the decision **wanted** to go, where that is not where it went — and
   * absent everywhere else, which is every route that got what it asked for.
   *
   * It is deliberately not held to `offering`: the whole of what it records is a
   * choice the offer did not contain, and `theWorkflowsToSay` checks `to` for
   * that reason. Which limit refused it is not a body's to say either — the
   * workflow counts the rounds and the restarts (0061 §3) — so `take` names the
   * ceiling and this says only what was wanted (`RouteTaken`, `#271`).
   */
  readonly chose?: Destination
}

/** The seven ways a step ends: six reports, and `proposed`'s one decision. */
export type StepEnding = StepPassed | StepRefused | StepHeld | StepDidNotFinish | StepAsked | StepNeverRan | StepRouted

/** The six a step *reports*. Exactly the six `runActionPipeline` can produce. */
export type StepReport = Exclude<StepEnding, StepRouted>

/**
 * **What a given step may hand back — the type, rather than a comment.**
 *
 * `refused` is subtracted for the six that may not refuse, so a `claim` body
 * returning one does not compile; `routed` is added for `proposed` alone, so no
 * other body can move the pass. That is 0058 §2's *the workflow fixes which
 * steps may refuse* and §3's *the only step that routes*, said in the one place
 * a body's author cannot read past.
 *
 * The runtime says both too — `theWorkflowsToSay` below — because a body reached
 * through `StepBodies[Step]` has been widened to the union and the compiler has
 * stopped looking.
 */
export type EndingAt<S extends Step> = S extends RoutingStep
  ? StepReport | StepRouted
  : S extends RefusingStep
    ? StepReport
    : Exclude<StepReport, StepRefused>

// --------------------------------------------------------- the step bodies ----

/** One action's verdict, with the findings behind it, as the pipeline reports it. */
export type ActionOutcome = PipelineResult['results'][number]

/**
 * One visit to a step, and how it ended — with everything its plugins said.
 *
 * It is both what `AttemptOver.steps` holds and what a later step's body reads.
 * `results` is carried here rather than left on the log because the reader acts
 * on it: `proposed` is *the only step that routes* (0058 §3c) and it routes on
 * `build`'s verdict and `review`'s findings, neither of which is a `StepEnding`
 * — a review that found a blocker and a review that found nothing both end
 * `passed`. That is the reason `PipelineResult.results` carries findings rather
 * than leaving them on `StepFailed`, one layer up: reading the log back to
 * discover what the action just said would be a second source of truth for one
 * sentence.
 *
 * **A visit and not a step**, because a pass may reach one step twice: a round
 * back to `implement` visits `implement`, `build`, `review` and `proposed`
 * again. `AttemptOver.steps` is therefore in *visit* order and may repeat a name.
 *
 * `results` is `[]` at `end`, whose list is effects and never reaches a
 * pipeline; at any step whose list was empty; and at a `proposed` the pass
 * arrived at by routing, whose plugins are not re-run — built directly by
 * `routeProposal`'s own `record()` call (`#462`), which never calls this
 * step's body at all.
 */
export interface StepReached {
  readonly step: Step
  readonly ending: StepEnding
  readonly results: readonly ActionOutcome[]
  /**
   * **This visit's own `StepOutcome`** (`#466`, 0120 §1) — `adapters.ts`'s
   * `outcomeOf`, built from the same `results` beside it, and `undefined`
   * where no pipeline ran: a routing visit (`routeProposal`'s own `record()`
   * call) and `end`, whose plugins are effects rather than verdicts. Nothing
   * reads it yet but the proof against #461's fixture (`test/one-attempt.ts`'s
   * `once()`); #467
   * is what puts `nextOf` in charge of what a visit carrying one does next.
   */
  readonly outcome?: StepOutcome
}

/**
 * What the loop hands a step's body.
 *
 * `actions` is `recipe.steps[step]` verbatim, including the `[]` a recipe that
 * omitted the step resolves to — a body sees what was declared, and the loop
 * has already run it where the plugins produce verdicts. So a body is only ever
 * called after its own plugins passed, and its job is the step's *own* work:
 * cutting the worktree at `admit`, dispatching the agent at `implement`,
 * routing at `proposed`.
 */
export interface StepWork<S extends Step = Step> {
  readonly step: S
  readonly actions: readonly StepAction[]
  /** Whether this step may refuse. The workflow's fact, never a plugin's. */
  readonly refuses: boolean
  /**
   * Every visit the pass has already made, in order, with how each ended and
   * what its plugins said. Empty at `claim`; nine long at `end` on a pass that
   * sailed through, and longer on one that took a round.
   *
   * **A body that cannot see backwards cannot route**, and `proposed` is the
   * one step whose whole job is routing (0058 §3c): it decides on `build`'s
   * verdict and `review`'s findings. `emit` is write-only and `context` is
   * `{ runId, onSha, cwd, env, log?, round? }`, so without this the router
   * would have to read the log back for a sentence the pass is holding in
   * memory — which is the second source of truth `PipelineResult.results`
   * exists to avoid one layer down.
   */
  readonly reached: readonly StepReached[]
  /**
   * **Which ending the pass reached — at `end`, and nowhere else.**
   *
   * `end` is the one step whose declared effects are filtered by `when:`, and
   * `resolveEndActions(events, end, outcome)` takes that outcome as its third
   * argument (`end-step.ts`). A body handed no value for it could only run
   * every declared cell on every ending — `lingtai:hold` on an item that landed
   * — or run none of them, which is the declared-drawn-never-fired failure
   * (`#61`) this file opens by naming.
   *
   * The type says *at `end`, and nowhere else*: it is `TerminalOutcome` for
   * `StepWork<"end">` and `null` for the other nine. So `end`'s body needs no
   * narrowing to pass it on, and no other body can read an outcome that has
   * not been decided yet — the outcome is *where the pass came to rest*, and
   * only `end` runs after that is known. `outcomeOf` is the rule.
   */
  readonly outcome: S extends 'end' ? TerminalOutcome : null
  /**
   * **This visit's context, and the same object its plugins were just run
   * with** — so a body dispatching an agent and the pipeline that judges what
   * the agent wrote are talking about one commit, in one round.
   *
   * Three of its fields move as the pass walks and the loop rebuilds them per
   * visit: `onSha` (the head, which a body advances by returning one on its
   * ending — `LeftTheTreeAt`), `round` (the pass's own count of the rounds it
   * bought), and `recheck` (what this round was bought on, 0038 §2). The rest is
   * the caller's and never changes.
   */
  readonly context: ActionContext
  readonly emit: (event: ActionEvent) => Promise<void> | void
}

export type StepBody<S extends Step = Step> = (work: StepWork<S>) => Effect.Effect<EndingAt<S>>

/**
 * All ten, and all ten required.
 *
 * A `Partial` here would be the skip this file exists to make impossible: a
 * step whose body were absent would have to mean *pass*, and *nothing is
 * configured* and *something is configured and did not run* must not look the
 * same (0016 §4).
 */
export type StepBodies = { readonly [S in Step]: StepBody<S> }

/** The body of a step whose own work is nothing beyond its plugins. */
const nothingBeyondThePlugins = (): Effect.Effect<StepPassed> => Effect.succeed<StepPassed>({ ending: 'passed' })

/**
 * The ten bodies, empty — and each one says what will be in it.
 *
 * This is what `#253` left for the two tickets after it, written down where
 * somebody about to fill one in will meet it. Eight of them pass, because the
 * loop has already run their plugins by the time they are called and a step with
 * no own work has nothing left to do. Two do not, and both for the same reason:
 * they are the two places where *pass* would be a lie the loop cannot detect.
 *
 * **All ten are written and are not here** — `bodiesFor` in
 * [`attempt-steps.ts`](attempt-steps.ts) (`#259`, then `#254`) — and this object is
 * still all ten, still the default, and still what runs when a caller hands
 * nothing in. So the rows below say what the step is *for*, which has not
 * changed, rather than what any running body does: not one of them is still
 * waiting to be written somewhere.
 */
export const NOT_BUILT_YET: StepBodies = {
  /** Pick the ticket — `discover`/`claim`, and `queue:`'s four fields. */
  claim: nothingBeyondThePlugins,
  /**
   * Start work on it; the worktree is cut here, so this is where the `head` a
   * pass is judged against first has a value. May report `needs-input`.
   */
  admit: nothingBeyondThePlugins,
  /** The tree is ready to be worked in. **Refuses** — the cheapest one in the pass. */
  prepared: nothingBeyondThePlugins,
  /** A document, before any code — **or nothing, which is an answer** (0058 §3). */
  design: nothingBeyondThePlugins,
  /**
   * One agent, in that worktree — and **it reports the `head` it committed**,
   * which is the whole of what moves `onSha` on a fix round. May report
   * `needs-input`.
   */
  implement: nothingBeyondThePlugins,
  /**
   * **Refuses**, and a red one skips `review` — which is the loop's doing
   * rather than this body's: a refusal here goes to `proposed`, so `review` is
   * never reached and no agent is paid to read a diff that does not compile.
   */
  build: nothingBeyondThePlugins,
  /**
   * Reads the diff, returns findings, judges nothing — the findings are its
   * plugins' and travel on `StepReached.results`; `endingOf` is where *no
   * verdict of its own* is enforced.
   */
  review: nothingBeyondThePlugins,
  /**
   * **Refuses, and routes nothing — since `#462` that is every body's row,
   * not only this one's.**
   *
   * The routing this step's name used to carry is `runAttempt`'s own loop now
   * (`routeProposal`, through `proposed-route.ts`), off `nextOf`'s `Propose`
   * rather than off this body's answer. So the floor `#253` set — *a pass
   * with no judge built sends every refusal to a person* — is kept the same
   * way it is for a caller that hands in a real `judge:`: `replyFor` reads an
   * absent `AttemptOptions.judge` as `noJudge`, falls back to `BUILT_IN_FOR`
   * where that answers, and lands on a person where neither does.
   */
  proposed: nothingBeyondThePlugins,
  /**
   * **Refuses**, and reports a `reason` and a `detail` rather than deciding —
   * the lane is `bodiesFor`'s port, and over the whole log it has refused 32
   * times: 26 `verify-failed`, 6 `conflict`. Somebody else's work landed and the
   * diff stopped being true, which is a fact about the world rather than a
   * verdict about the change.
   */
  merge: nothingBeyondThePlugins,
  /**
   * Runs on every ending and cannot refuse — and its effects are **not**
   * actions.
   *
   * So this body cannot be `nothingBeyondThePlugins`: the loop did not run
   * `end`'s list, because there is no pipeline for an effect to be an action in
   * (`actionsFromRecipe`'s last refusal). A declared `close:` reaching here and
   * being answered *passed* would be the exact `#61` failure this file opens by
   * naming, so it throws. An `end` the recipe left empty passes, which is every
   * step a recipe omits.
   *
   * The body that *can* carry them out is `bodiesFor`'s
   * ([`attempt-steps.ts`](attempt-steps.ts)), and it makes exactly the call this throw
   * names.
   */
  end: ({ actions, outcome }) =>
    Effect.sync((): StepPassed => {
      if (actions.length === 0) return { ending: 'passed' }
      throw new Error(
        `the \`end\` step has ${actions.length} effect(s) declared — ${actions
          .map((a) => `"${a.name}"`)
          .join(', ')} — and this attempt has no body to carry them out. ` +
          // The outcome is quoted into the call the body will make, because it is
          // the argument a body had no value for until `StepWork` carried one:
          // the effects are filtered by `when:`, and a body that cannot read the
          // outcome can only run every cell or none, which is `#61` either way.
          `\`resolveEndActions(events, end, "${outcome}")\` resolves them onto the item's own stream ` +
          'and `tell.ts` does them; ' +
          'throwing rather than passing, because a step that was configured and did not run must not ' +
          'look like one that was empty (0016 §4, #61).',
      )
    }),
}

// ---------------------------------------------------------- what is on offer ----

/**
 * What the workflow may spend on the back edges, as three numbers (`#462`).
 *
 * **They are handed in rather than read off the recipe, and that is 0061 §4's
 * rule rather than a shortcut**: *a setting has exactly one home, and a step
 * that needs another step's receives the value rather than declaring it again.*
 * 0061 §2 puts `rounds` on `implement` and `restarts` on `claim` — the steps
 * each one bounds, *though the step that counts both is `proposed`* — and T3
 * has not moved them out of `runtime.limits` yet. So the pass takes the values;
 * it does not care which key they came from, and it will not need editing when
 * they move.
 *
 * **`restarts`/`newAttemptsSpent` rather than one precomputed `restartsLeft`**,
 * since `#462`: `offerFor` (`@lingtai/domain`) wants a total policy and what
 * has already been spent as two separate numbers — the same split `rounds`
 * already has against this pass's own `roundsSpent` — rather than the
 * subtraction done once at the call site.
 */
export interface Ceilings {
  /**
   * How many times this pass may go back into the spine after a build or review
   * refusal — `runtime.limits.attempt.refusalFixes` (0108 §8), which a person's
   * grant may cap and `attemptCeiling` prices into `implement`'s runs
   * ([0040](../../../doc/decisions-archive/0040-rounds-bound-depth-restarts-bound-breadth.md)).
   * Spent as `Spent.rounds` until the log rename.
   *
   * **This is what makes the loop bounded**, and the bound is structural rather
   * than a guard: every back edge spends one, and when they are spent `offerFor`
   * stops offering a step. A judge that answers `implement` anyway is refused
   * by name.
   */
  readonly refusalFixes: number
  /**
   * How many times this pass may send the agent back to resolve a merge
   * conflict — `runtime.limits.attempt.conflictResolutions`, never grant-capped
   * (#1200). Spent as `Spent.conflictRounds` until the log rename.
   */
  readonly conflictResolutions: number
  /**
   * How many new attempts this **item** may spend in total — its ceiling, not what
   * is left of it.
   *
   * Zero, or equal to `newAttemptsSpent`, means `claim` is not on offer and a spent
   * pass rests with a person. Above `newAttemptsSpent` it may be chosen, and
   * choosing it **ends this pass**: a restart is a requeue (0058 §3b), the item
   * is released, and the queue's next pass orders by kind and then by number as
   * it always does — so *the next ticket taken may not be this one*.
   */
  readonly newAttempts: number
  /** How many new attempts this item has already spent — its history, not this pass's. */
  readonly newAttemptsSpent: number
  /** How many times this ticket has stopped to ask a person — `BOUNDS.personAsks` bounds it (0108 §6). */
  readonly personAsksSpent?: number
}

/** Nothing on the back edges, which is what a caller that says nothing gets. */
const NOTHING_SPARE: Ceilings = {
  refusalFixes: 0,
  conflictResolutions: 0,
  newAttempts: 0,
  newAttemptsSpent: 0,
  personAsksSpent: 0,
}

// ------------------------------------------------------------- the loop ----

/**
 * `ActionEvent` (the pipeline's own `RunSpent`) plus the two events `runStep`
 * writes around it — `StepStarted` before, `StepEnded` after, from the
 * `StepOutcome` it already builds (`#502`, 0120 phase 2). One union because
 * both reach the log through the same `emit`.
 */
export type AttemptEvent =
  | ActionEvent
  | { type: 'StepStarted'; data: PayloadOf<'StepStarted'> }
  | { type: 'StepEnded'; data: PayloadOf<'StepEnded'> }
  | { type: 'StepRedone'; data: PayloadOf<'StepRedone'> }

export interface AttemptOptions {
  /**
   * The resolved recipe. Only `steps` is read, and it holds all ten (0061 §5),
   * so `recipe.steps[step]` is a lookup that cannot miss.
   */
  readonly recipe: Pick<Recipe, 'steps' | 'sandbox'>
  /**
   * **What the walk starts from, and not what every visit is handed.**
   *
   * `runId`, `cwd`, `env` and `log` are the pass's throughout. The other three
   * move while it runs and the loop rebuilds them per visit, so a caller sets
   * them once and never again: `onSha` is the base until a step says it moved
   * the tree (`LeftTheTreeAt`), `round` is replaced by the pass's own count of
   * the rounds it bought, and `recheck` is replaced at every route back into the
   * spine by what that round was bought on (`contextFor`).
   *
   * A frozen context here was `#253`'s first refusal, and it is worth naming:
   * every verdict a fix round pays for is stamped with the head *before* the fix,
   * so `stepsOn()` filters all of them out and the board shows a change with no
   * build and no review — while `AttemptOver.steps` says ten steps passed.
   */
  readonly context: ActionContext
  /**
   * Every event the pipeline produces, in order, before the next action
   * starts — and since `#502` the two `runStep` itself writes around it,
   * `StepStarted` and `StepEnded` (`AttemptEvent`, below).
   *
   * Passed straight through: the pipeline does not touch the store and neither
   * does this, for the reason `PipelineOptions` gives — *an action that ran but
   * whose verdict was never recorded is the failure this design exists to
   * remove.*
   */
  readonly emit: (event: AttemptEvent) => Promise<number | void> | number | void
  /**
   * Where an agent action's prompt is recorded (#923), handed to the pipeline
   * beside `emit`. Not `emit`: that append re-raises the pass when refused, and
   * a prompt that could not be recorded must not stop the dispatch.
   */
  readonly recordPrompt?: PipelineOptions['recordPrompt']
  /**
   * The ten bodies.
   *
   * `bodiesFor` in [`attempt-steps.ts`](attempt-steps.ts) is what a caller with a
   * machine under it hands here — all ten of them.
   * **`NOT_BUILT_YET` is the default and stays it**: a pass handed nothing must do
   * the thing with no consequences, not the thing with a GitHub client behind it,
   * so *forgot to pass them* cannot claim a ticket.
   */
  readonly bodies?: StepBodies
  /** What the back edges may spend. Nothing, when a caller says nothing. */
  readonly ceilings?: Ceilings
  /**
   * How a step's declared list becomes actions that can run.
   *
   * **Handed in, and required.** `actionsFromRecipe` is what does it, and its
   * three dependencies — a reviewer, the diff's file list, an environment
   * resolver — are all things only a caller with a machine under it can build;
   * they are what `conduct.ts` assembles as `stepDeps` today. So turning a
   * declared list into a runnable action is neither the sequence nor the
   * outcome rules, and by 0058 §2b it is therefore not the pass's. Two things
   * follow and both are wanted: a cell no plugin declares itself at is refused by
   * `actionsFromRecipe`, at the caller, by name — and a test can exercise the
   * whole loop without spawning a process, paying an agent or asking a person,
   * which is what puts this file's tests in the half of the suite the `build`
   * point runs (0060 §1).
   */
  readonly actionsAt: (step: Step, actions: readonly StepAction[]) => readonly Action[]
  /** `AttemptPortOptions.sandboxAt`. */
  readonly sandboxAt?: (step: Step) => StepOutcome['sandbox']
  /**
   * `proposed` — **which of the offered steps the recipe's `judge:` for this
   * direction answers**, or that it declared none (`#462`). Moved here from
   * `AttemptPorts` (`attempt-steps.ts`), since a judge is asked by `routeProposal`
   * now rather than by a step's own body — the seam is the same one
   * `judgeDeclaredAt`/`askTheAgent` answer through, only the caller moved.
   *
   * Absent where a caller says nothing: `replyFor` (`proposed-route.ts`)
   * reads that as `noJudge`, so a test that never declares a judge needs no
   * fake for one.
   */
  readonly judge?: (on: Judging) => Promise<Judged>
  /**
   * **Merge the base into the worktree's branch, in the tree the pass is
   * holding** (#593) — what a `MergeBase` route runs. `toSha` is the base the
   * merge lane's clean trial merge was proved against; the answer is the merge
   * commit the tree now stands at, or why git said no.
   *
   * A port because `runAttempt` runs no git (`attempt-steps.ts`'s own header). Absent
   * where a caller says nothing, and the route then ends at a person: a merge
   * this pass cannot make is not one it pretends to have made.
   */
  /** Whether the ticket carries a split (#1251): see `AttemptPortOptions.splitParent`. */
  readonly splitParent?: boolean
  readonly mergeBase?: (toSha: string) => Promise<{ readonly head: string } | { readonly failed: string }>
  /** `AttemptPortOptions.stepRedoWaits`: a test walking on the real clock hands none, and waits none. */
  readonly stepRedoWaits?: readonly Duration.Input[]
  /** `AttemptPortOptions.resetToHead`, as a promise (#1245). */
  readonly resetToHead?: () => Promise<ResetAnswer>
  /** `AttemptPortOptions.saveHead`, as a promise (#1398). */
  readonly saveHead?: () => Promise<{ readonly failed: string } | null>
  /**
   * **Whether the command a `build` action refused fails on the base too** (#744, 0108 §13) —
   * asked before a `BuildRed` buys a round, and only when a round is on offer. `mergedOnto` is
   * the base this pass merged in, or null where the cut stands. `red` releases the ticket `BaseRed`
   * keeping its head (#1208), with no round bought and no judge asked; `notRed` is today's route,
   * whether the base was green or could not be checked. Absent where a caller says nothing.
   */
  /** Whether the ticket is known to be `brief` (#1859); see `AttemptPortOptions.brief`. */
  readonly brief?: () => boolean | null
  readonly baseIsRed?: (asked: { readonly action: string; readonly mergedOnto: string | null }) => Promise<
    | {
        readonly red: {
          readonly command: string
          readonly base: string
          readonly baseSha: string
          readonly evidence: string
          /** The boundary the answer was recorded under (0108 §13). */
          readonly boundary: string
          /** The fix(base) ticket already opened for this red, or none yet (#1837). Never stored on the cause. */
          readonly fix?: { readonly externalRef: string } | null
        }
      }
    | { readonly notRed: string }
  >
  /**
   * **The project's base was red when this attempt was claimed** (#1208, 0108 §13): `action` is the `build`
   * action whose command the red record names. Asked once, on the attempt's own base commit, between `admit`
   * and `prepared` and before any agent is paid; a red answer releases the ticket `BaseRed`. Never set for a
   * continuation, whose base is not the one the record is about. Needs `baseIsRed`.
   */
  readonly baseFirst?: { readonly action: string }
  /**
   * **Where an approved wait continues the run** (#465, 0120 §6) — absent for
   * an ordinary pass, which starts at `admit` as it always has.
   *
   * `admit` and `prepared` still run: the worktree a held pass left is gone
   * ("removed when this scope closes"), and a check declared at `merge` needs
   * an installed tree, so the walk visits both before it jumps. A refused
   * cut or a refused `prepared` check is `admit`/`prepared` reporting its own
   * ending exactly as it would on a fresh pass — this is a reading of 0120
   * §6's *"continues the run at the step its wait arose at"*, not a
   * departure from it: nothing between `prepared` and `step` is skipped
   * because it was judged before, only because this file has nothing to
   * re-judge there until the tree exists again.
   */
  readonly from?: {
    /** The round it resumes was a split one with a `flaky` line (#1825, #1830): its `build` is the one run, and a red returns to the judge. Read off the log on every resume path. */
    readonly flakyOwed?: true
    /** The step the wait arose at — `design` through `review` are skipped to reach it, and `proposed` too when this is `merge`. */
    readonly step: Step
    /**
     * Every action this item's approvals have waived at `step`, and the wait
     * each one answers — empty for a continuation with nothing to waive
     * (`FixerDisagrees`, `MergeRefused`, and their `ProposedEscalated` kin:
     * the lane or the router runs again, unwaived). Applied only to **this
     * step's first visit** in the walk: a fix round that sends it back
     * through `step` on a new head is not the head the approvals were about.
     *
     * **A list, not one entry** — the caller (`conduct.ts`) accumulates
     * every `Approve` this item has recorded for the step, not only the
     * latest: a step whose list holds two actions that each stop the pass
     * can never be got past one waiver at a time, because each continuation
     * that remembered only the wait it was itself answering let the other
     * run again unwaived.
     */
    readonly waive: readonly { readonly name: string; readonly waitId: WaitId }[]
    /**
     * `Approve` on a `DiffTooLarge` wait (#892): the head the review may read
     * clipped. Applied to this step's first visit only, like `waive`, and the
     * review action compares it with its own `onSha`.
     */
    readonly readClipped?: {
      readonly onSha: string
      /** Clipped reviews that already passed on this head: kept, not dispatched again. */
      readonly kept?: readonly {
        readonly name: string
        readonly summary?: string
        readonly findings: readonly ActionFinding[]
        readonly evidence: string
        readonly clipped: { readonly read: number; readonly of: number }
      }[]
    }
    /**
     * What the held run had already spent, so a continuation does not start
     * the round budget over — `ceilings.refusalFixes` bounds the pass's total, not
     * this one visit's.
     */
    readonly roundsSpent?: number
    /**
     * How many of `roundsSpent` were a person's `FixRefusal` rounds (#1258). The allowance `ceilings.refusalFixes` is the
     * system's own automatic fixes, so these are taken out of what it is judged against — earlier human rounds must not
     * use up what triage or the router may still spend. Unused when a person's grant or `roundLimit` caps the lap.
     */
    readonly personRounds?: number
    /**
     * **A ticket released for a red base, taken again** (#1211, 0108 §13): at the first visit of `build` the base
     * is checked at `toSha` (`action` is the `build` action to ask; null: no action runs the red command any
     * more) and, unless that is red again, a base merge onto it is routed as any base move is — counted in the
     * attempt's base merges, answered by the same judge, failing the same way — and `build` runs on the merge.
     */
    readonly baseRed?: { readonly toSha: string; readonly fromSha: string; readonly action: string | null }
    /** The base merges and conflict rounds the attempt's stream already holds: per attempt, not per pass (0108 §8, #1200). */
    readonly baseMergesSpent?: number
    readonly conflictRoundsSpent?: number
    /** The reruns in place the attempt's stream already holds (0108 §8, #1201): per attempt, so a continuation keeps it. */
    readonly stepRedosSpent?: number
    /** The `rerun-cases` routes the stream already holds (#1825): once per attempt, so a continuation keeps it. */
    readonly casesRerunsSpent?: number
    /** The `rerun-blocked` reruns the stream already holds (#1826), its `StepRedone` rows and its routes alike: owed against the lines held, apart from `stepRedos`, so a continuation keeps the count. */
    readonly blockedRerunsSpent?: number
    /** The tooling lines the stream already holds as filed and blocked (#1826): a continuation passes them in `build` as the attempt did. */
    readonly blockedLines?: readonly BlockedLine[]
    /** Set once a `land-not-passed` rerun is on the stream (#1859): the one `build` whose `verify` runs after it lands a `brief` ticket's red, and a continuation passes it until then; the words go to the PR. */
    readonly landing?: string
    /** The `run:` checks the stream's last `StepRedone` offered a `build` rerun to carry (#1919): a continuation at `build` carries those that passed on the head it starts on. */
    readonly carried?: readonly { readonly name: string; readonly evidence: string; readonly fromSha: string }[]
    /** The keys of the lines a judge has ruled on a second time (#1827): once per line per attempt, so a continuation keeps them. */
    readonly reRuledSpent?: readonly string[]
    /** The landings again the stream already holds (#1221, #1239): apart from `stepRedosSpent`, and never in a dispatch id. */
    readonly landingRetriesSpent?: number
    /**
     * **The first visit of `step` redoes the step the stop cut off, whole, on the saved head** (0108 §11, §12,
     * #1246): from its first action, with the recorded prompt (null: a fresh brief) under a new dispatch id and
     * the §12 paragraph (`why`) ending it. No `StepRedone` is written and `stepRedos` is not spent. `startedAt` is
     * the sha the step first began at, read from the log (absent: the head it was re-cut at). `accountReruns` is this
     * redo's number among the attempt's; every redo's suffix is `stepRedosSpent + landingRetriesSpent + accountReruns` (a landing retry dispatches nothing, but an attempt begun before #1239 counted it here), so
     * the two kinds never repeat an id.
     */
    readonly redo?: {
      readonly for: { readonly step: Step; readonly name: string; readonly round: number }
      readonly prompt: string | null
      readonly accountReruns: number
      readonly why: string
      readonly startedAt?: string
      /** The tail of the unreadable message the interrupted redo was about to quote (#1398). */
      readonly unread?: string
      /** Why a block in it was refused (#1965). */
      readonly refused?: string
      /** The round it resumes was bought by a red `verify:` (#1714), so the cases agent still reviews the cases. */
      readonly verifyRed?: true
      /**
       * The round it resumes was split by a judge, line by line (#1825): the judge's answer and the refusal it read, from
       * the cut-off visit's `StepStarted` and the `build` before it. The cut-off visit is `role`'s.
       */
      readonly lineRound?: ResumedLineRound
    }
    /**
     * **The first visit of `step` continues what a person answered** (#1254, 0108 §22): the step asked, the answers are in
     * the body under `key`'s section, and the worktree stands at the saved head. Like `redo` it is a rerun in place —
     * `accountReruns` is the number its dispatch suffix carries — but it replays no recorded prompt: the brief is built
     * fresh, from the body that now holds the answers.
     */
    readonly answered?: {
      readonly key: string
      readonly accountReruns: number
      readonly startedAt?: string
      /** An answer picked targets the cases (#1812): this visit runs the cases agent alone, and no implementer. */
      readonly cases?: true
      /** The other answers picked are the implementer's (#1812): it runs as the visit after the cases agent's, never beside it. */
      readonly implementToo?: true
    }
    /** A base merge an earlier lap made that no review has seen yet (#594): the section it is owed. */
    readonly landedOnBase?: {
      readonly paths: readonly string[]
      readonly fromSha: string
      readonly toSha: string
      readonly conflicted?: readonly string[]
      readonly branchSha?: string
    }
    /**
     * A granted conflict round's proof (#1120): the base the lane found conflicting. Absent
     * on an old wait, which keeps the brief that tells the agent to merge. On that
     * continuation's first `implement` visit the conductor merges it in first.
     */
    readonly conflict?: { readonly baseSha: string; readonly paths: readonly string[] }
    /**
     * A conflict round's merge that no review has seen yet, read off the log (#1120): a
     * continuation that resumes the review is still owed the conflict block and question.
     */
    readonly conflictResolved?: { readonly baseSha: string; readonly paths: readonly string[] }
    /** The head the last review read before the base merge a continuation resumes after (#1274). */
    readonly reviewedHead?: string
    /** The review that read `reviewedHead` refused (#1534): the head seeds a delta, never a carry past `review`. */
    readonly reviewedHeadRefused?: true
    /** What that refused review found (#1534): the recheck a continuation's first review is held to, as `findings` is for a grant. */
    readonly reviewedHeadFindings?: readonly ActionFinding[]
    /** A check of declared evidence the held run had started and not finished (#1251): the resumed review stays a check. */
    readonly alreadyDone?: {
      readonly baseSha: string
      readonly bodyVersion: number
      readonly items: readonly { readonly item: string; readonly evidence: string }[]
    }
    /** The head a person approved on this run, no agent commit since (#1279): a continuation after the system's own merges still carries it. */
    readonly approvedHead?: string
    /** This continuation answers that approval itself, rather than following it (#1279). */
    readonly approvedNow?: true
    /** A prior human grant caps automatic fix routing across later continuations. */
    readonly roundLimit?: number
    /** The grant is triage's (#1258): only a person's grant caps a lap to one round, so triage's follows the recipe. */
    readonly byTriage?: true
    /** One fix dispatch authorized by the wait resolution, consumed on the first implement visit. */
    readonly grant?: SentBack
    /** The wait a person's grant resolved (#1280), written on the grant's `StepStarted`; absent for triage's. */
    readonly grantWait?: WaitId
    readonly findings?: readonly ActionFinding[]
  }
}

/** What `AttemptOptions.mergeBase` answers. */
/**
 * What a reset of the worktree to the attempt's head answered: the head it left, or that it failed, with the port
 * failure git's own error carried where it carried one (#1690).
 */
type ResetAnswer = { readonly head: string } | { readonly failed: string; readonly failure?: PortFailure }

type MergeBaseAnswer = { readonly head: string } | { readonly failed: string }
/**
 * What `AttemptPortOptions.mergeForConflict` answers (#1120): the merge is standing in
 * the worktree with these paths marked, or it could not be made to. `overlap` is the
 * files both sides changed since `fromSha`; absent, the marked paths stand for it.
 */
export type ConflictMergeAnswer =
  | {
      readonly conflicted: {
        readonly paths: readonly string[]
        readonly fromSha: string
        readonly overlap?: readonly string[]
        /** `HEAD` before the merge was started (#1121). */
        readonly branchSha?: string
      }
    }
  | { readonly failed: string }
/** What `AttemptOptions.baseIsRed` is asked, and what it answers. */
type BaseIsRedAsked = Parameters<NonNullable<AttemptOptions['baseIsRed']>>[0]
type BaseIsRedAnswer = Awaited<ReturnType<NonNullable<AttemptOptions['baseIsRed']>>>

/**
 * `AttemptOptions` with the ports that are Effects (#1053): the judge, the base
 * merge and the base check, and `actionsAt` answering `ActionPort`s. **Each error
 * channel is `never`, and a port's failure is a defect.** `recordPrompt`,
 * `bodies` and `ceilings` are the same as on `AttemptOptions`. **`emit` is an
 * Effect the pass yields** (#1081), so a refused append is a defect in it and
 * leaves the pipeline as one; `AttemptOptions.emit`, the faces' port, stays a
 * promise and is lifted once, by `attemptPortsFrom`.
 */
export interface AttemptPortOptions {
  readonly recipe: AttemptOptions['recipe']
  readonly context: AttemptOptions['context']
  readonly emit: (event: AttemptEvent) => Effect.Effect<number | void>
  readonly recordPrompt?: AttemptOptions['recordPrompt']
  readonly bodies?: AttemptOptions['bodies']
  readonly ceilings?: AttemptOptions['ceilings']
  readonly from?: AttemptOptions['from']
  readonly actionsAt: (step: Step, actions: readonly StepAction[]) => readonly ActionPort[]
  /**
   * What the sandbox did to the step that just ran (#1157), asked once right after its actions return and
   * **draining** what it read, so a fix round's second visit sees only its own. Absent where nothing is sandboxed.
   */
  readonly sandboxAt?: (step: Step) => StepOutcome['sandbox']
  readonly judge?: (on: Judging) => Effect.Effect<Judged>
  /**
   * Whether the ticket carries a split (#1251, 0108 §21): a parent whose children did the work ends
   * `satisfied` the moment the check passes; any other ticket waits for a person to confirm.
   */
  readonly splitParent?: boolean
  readonly mergeBase?: (toSha: string) => Effect.Effect<MergeBaseAnswer>
  /** The waits before each step redo and each `land-again`, indexed by the count already made; absent is `BOUNDS.stepRedoWaits` (#1221). */
  readonly stepRedoWaits?: readonly Duration.Input[]
  /**
   * The sha the worktree stands at right now (#1246): what a fresh `StepStarted` records, because `onSha` is the
   * pipeline's logical head and a drafting agent may have committed past it without reporting one. Absent, or
   * failing, the step is recorded at `onSha`.
   */
  readonly headNow?: () => Effect.Effect<string | null>
  /** Appends one route durably, answering false when the store refused; a `land-again` is taken only once it did (#1221). */
  readonly appendRoute?: (route: RouteTaken) => Effect.Effect<boolean>
  /**
   * Starts the merge of the lane's `baseSha` in the attempt's own worktree, with `--no-commit`,
   * before a conflict round's agent does (#1120). Effect-only: it is not on `AttemptOptions`.
   */
  readonly mergeForConflict?: (baseSha: string) => Effect.Effect<ConflictMergeAnswer>
  /** Whether the base is already in `HEAD`: a conflict merge a cut-off fixer committed is not made again (#1245). */
  readonly mergeAlreadyIn?: (baseSha: string) => Effect.Effect<boolean>
  /**
   * Puts the worktree back to the attempt's head before a step is redone whole (0108 §12, #1245): tracked
   * changes dropped, untracked files removed, ignored files and the planted env file kept. It answers the
   * head it stands at, or why it could not be made to; a step is never redone on a tree nobody can vouch for,
   * so an attempt handed none ends a redo at a person.
   */
  readonly resetToHead?: () => Effect.Effect<ResetAnswer>
  /**
   * **Records the head a redo after an unreadable outcome will reset to, before its `StepRedone` is written** (#1398): a process killed
   * during the wait finalizes nothing, so the head the next claim continues from must already be on the run's
   * stream. An attempt handed none records none, and a stop during its wait is then not continued. `failed` names a
   * save that did not leave a head the next claim can continue from: the redo is then not written (it ends at a person).
   */
  readonly saveHead?: () => Effect.Effect<{ readonly failed: string } | null>
  /** Rebuilds a committed conflict merge's fork point and overlap for a resumed review (#1120). */
  readonly conflictEvidence?: (baseSha: string) => Effect.Effect<{
    readonly fromSha: string
    readonly overlap: readonly string[]
    readonly branchSha?: string
  } | null>
  readonly baseIsRed?: (asked: BaseIsRedAsked) => Effect.Effect<BaseIsRedAnswer>
  /**
   * Whether the ticket is known to be `brief` (#1859), read where `verify` reads it (`conduct.ts`'s `ticketIsBrief`), so the router
   * and the rule that lands never disagree. `null` (not read) and absent are `spec`: neither is ever offered a landing.
   */
  readonly brief?: () => boolean | null
  /** `AttemptOptions.baseFirst`. */
  readonly baseFirst?: AttemptOptions['baseFirst']
}

/**
 * `emit` as the promise port the actions pipeline and a body's `StepWork` take
 * (\`ActionEvent\` → \`Promise<void>\`), run with the services of the fiber that
 * built it. Never \`Effect.runPromise\`: that would drop the pass's span (#1081).
 */
function emitAsPromiseWith(
  emit: AttemptPortOptions['emit'],
  services: Context.Context<never>,
): (event: AttemptEvent) => Promise<void> {
  return (event) => Effect.runPromiseWith(services)(emit(event)).then(() => undefined)
}

/**
 * The promise ports lifted to Effects with `Effect.promise`, the rest copied key
 * by key (never spread: an `undefined` key would read as present).
 */
/**
 * The ruling a landing says in the PR (#1859): the judge's cause and reason for each line, from this answer's lines or, for an
 * automatic landing that asked nobody again, from the lines the dispute carries. Only where none is held is it the router's
 * own sentence, which is never a judge's ruling dressed as one.
 */
function rulingWords(proposal: Proposal, reply: JudgeReply | { readonly neverStarted: unknown }): string[] {
  const answered = 'lines' in reply && Array.isArray(reply.lines) ? reply.lines : []
  const held = 'lines' in proposal ? proposal.lines : []
  const lines: readonly { line: number; cause: string; why: string }[] = answered.length > 0 ? answered : held
  if (lines.length > 0) return lines.map((l) => `ruling: line ${l.line} is ${l.cause}: ${l.why}`)
  return '_tag' in reply && reply._tag === 'Selected' ? [`ruling: ${reply.why}`] : []
}

export function attemptPortsFrom(options: AttemptOptions): AttemptPortOptions {
  const { judge, mergeBase, baseIsRed, resetToHead } = options
  return {
    recipe: options.recipe,
    context: options.context,
    // `resolve(emit(event))` so a synchronous `number | void` is accepted as a promise is.
    emit: (event) => Effect.promise(() => new Promise<number | void>((resolve) => resolve(options.emit(event)))),
    ...(options.recordPrompt === undefined ? {} : { recordPrompt: options.recordPrompt }),
    ...(options.bodies === undefined ? {} : { bodies: options.bodies }),
    ...(options.ceilings === undefined ? {} : { ceilings: options.ceilings }),
    ...(options.from === undefined ? {} : { from: options.from }),
    actionsAt: (step, actions) => options.actionsAt(step, actions).map(fromPromiseAction),
    ...(options.sandboxAt === undefined ? {} : { sandboxAt: options.sandboxAt }),
    ...(judge === undefined ? {} : { judge: (on: Judging) => Effect.promise(() => judge(on)) }),
    ...(mergeBase === undefined ? {} : { mergeBase: (toSha: string) => Effect.promise(() => mergeBase(toSha)) }),
    ...(options.stepRedoWaits === undefined ? {} : { stepRedoWaits: options.stepRedoWaits }),
    ...(resetToHead === undefined ? {} : { resetToHead: () => Effect.promise(() => resetToHead()) }),
    ...(options.saveHead === undefined ? {} : { saveHead: () => Effect.promise(() => options.saveHead!()) }),
    ...(baseIsRed === undefined
      ? {}
      : { baseIsRed: (asked: BaseIsRedAsked) => Effect.promise(() => baseIsRed(asked)) }),
    ...(options.brief === undefined ? {} : { brief: options.brief }),
    ...(options.baseFirst === undefined ? {} : { baseFirst: options.baseFirst }),
    ...(options.splitParent === undefined ? {} : { splitParent: options.splitParent }),
  }
}

/**
 * One decision `proposed` made, in the order it made them — **and the log's own
 * shape for it** (`PassRouted`, `#271`).
 *
 * Every field here is appended, so this is what *why the pass took this path*
 * says after the run log is deleted. The two that are not a body's answer are
 * `chose` and `ceiling`, and both are the workflow's for one reason: a route is
 * a plugin's decision and the budget it is spent against is not (0061 §3, 0064
 * §7).
 */
export interface RouteTaken {
  /**
   * The step whose outcome was judged — the one that did not pass, or `proposed`
   * itself where the judgement was made on the way through, which is where a
   * `review`'s findings are read.
   */
  readonly from: Step
  /**
   * Where the decision wanted to go — `to` on every route nothing intervened in.
   *
   * It differs where the destination was not on offer: the built-in that answers
   * a red build wants `implement` and settles for a person when the rounds are
   * spent, and a declared judge that answers outside the set is overruled. Both
   * read as `waiting` on `to` alone, and they are not the same thing to somebody
   * deciding what to do about it.
   */
  readonly chose: Destination
  readonly to: Destination
  readonly why: string
  /**
   * Which ceiling refused `chose`, or null — including on every route that went
   * where it wanted.
   *
   * Named here because this is where both halves are known: the choice arrives
   * on the ending and the offer it was made against is the loop's. Null with
   * `chose !== to` is a choice nothing this loop bounds refused — a judge
   * answering a step the arrival never reached, which the offer refuses on its
   * own grounds. `ceilingFor` is the reading, off `Offer`'s two sets.
   */
  readonly ceiling: Ceiling | null
  /**
   * The triple `PassRouted` actually stores (0120 §3, §5; `events.ts`'s own
   * doc on `PassRouted`) — `offer`, `reply` and `decision` are not a pure
   * function of one another, so the event keeps all three rather than the
   * five derived fields above, which stay on `RouteTaken` because
   * `conduct.ts` reads `from`/`to`/`why`/`ceiling` directly for its own
   * run-log line, `restartReason` and `nextPrompt`'s brief.
   */
  readonly offer: RouteOffer
  readonly reply: JudgeReply
  readonly decision: RouteDecision
  /**
   * The `StepEnded` the proposal was taken from (0100 §14, #931): the version
   * `emit` answered when that visit's event was appended, and the deciding
   * action's name. Null where the visit wrote none. Kept beside `offer` and
   * merged in only at the append, so the offer a judge is shown is unchanged.
   * Recorded at the emit because the routes are appended in one batch after the
   * walk — position cannot say which `StepEnded` it was.
   */
  readonly ended: { readonly version: number; readonly action: string } | null
  /** Already appended before the walk returned (a `land-again`, #1221), so the batch skips it. */
  readonly appended?: boolean
}

/** The limits that take a destination off the offer. `base-merges` is the free one (#593): it bounds a base that keeps moving, and costs no agent. */
export type Ceiling = CeilingReached['ceiling']

/**
 * **The pass's own terminal, 0120 §6's seam** — the three `AttemptNext` tags that
 * actually end a walk, named here rather than inline so `conduct.ts` and
 * `runAttempt` read one type for it.
 *
 * `claim` and `end` run outside `runAttempt` (`claimStep` below, and the walk's
 * own last call to `SPEC.end`), so a `AttemptEnd` is always the *spine's* own
 * terminal — never `claim`'s three declines, which `claimStep`'s caller reads
 * off its `StepReached` directly, and never `end`'s own ending, which cannot
 * change what already happened.
 */
export type AttemptEnd =
  | Extract<AttemptNext, { _tag: 'Requeued' | 'WaitOnPerson' | 'Landed' }>
  /** The ticket is already satisfied by the base and a review checked each item (#1251): nothing to land. */
  | {
      readonly _tag: 'Satisfied'
      readonly baseSha: string
      readonly bodyVersion: number
      readonly items: readonly { readonly item: string; readonly evidence: string }[]
    }

/**
 * **What `runAttempt` hands back** — the terminal, the evidence it is worded
 * from, and the walk's own audit trail.
 */
export interface AttemptOver {
  /** The pass's own terminal — 0120 §6's `AttemptEnd`, and `outcomeOf`'s input. */
  readonly end: AttemptEnd
  /**
   * **The step that reported something the pass stopped for**, or null where
   * nothing did.
   *
   * It names the step, which is the third of the three things 0058 §3c asks a
   * refusal to carry; the other two are on the ending. On a routed pass it is
   * the step that **did not pass**, not the `proposed` that routed it: what a
   * person on *Waiting on you* needs is the install that failed, and the route
   * that brought it to them is `routes`.
   *
   * **Still here though `end` carries the terminal now**, because `end` alone
   * is `landed`/`blocked`/`failed` and the sentence a person or a judge reads
   * is worded from the step and the ending, not from the tag: a `signoff`'s request,
   * the wait's branches in `conduct.ts` and the stand-down all read `stopped` rather than
   * `end`. Null is a pass that got through, or one the router sent to a person
   * on the way through with nothing of its own to report — `build` and `review`
   * both passed and what `proposed` judged was `review`'s findings. `end._tag`
   * tells those apart from a landing; `unanswered` tells a real `WaitOnPerson`
   * from one this file manufactured because nothing else could classify the
   * stop.
   *
   * **How `end` itself ended is `end`'s own entry in `steps`**, which is the
   * only place it is written down and the only place to read it.
   */
  readonly stopped: { readonly step: Step; readonly ending: StepReport } | null
  /**
   * **True exactly where this file could not read the stop any further
   * than *something other than `passed`***: `nextOf` threw, or a visit ended
   * some other way with no deciding action for `nextOf` to read at all.
   *
   * Every one of those is forced into a `AttemptEnd` anyway, because `end`
   * cannot be skipped — `never-ran` becomes `Requeued{NeverStarted{scope:
   * 'conductor'}}`, same as an agent meeting the account-wide wall always
   * has; anything else becomes `WaitOnPerson{AgentCrashed{cause: 'crash'}}`
   * (a tree that could not be put back for a lasting reason is the `EnvironmentFailed` wait instead, #1690),
   * so a person is told rather than the pass vanishing. `stopped` is where
   * the actual ending survives, and `conduct.ts` reads it instead
   * of `end.reason` exactly where this is `true`.
   */
  readonly unanswered: boolean
  /**
   * Every **visit**, in order, with how it ended — and `end` last, always.
   *
   * Nine entries on a pass that got through, and more on one that took a
   * round; the list is the anti-skip assertion either way, since a `continue`
   * anywhere in the loop would drop one. `claim`'s own visit is not here — it
   * ran before this walk started — which is why nine replaces the ten this
   * field used to promise.
   */
  readonly steps: readonly StepReached[]
  /**
   * Every decision `proposed` made, in order — the pass's own audit of the loops
   * it bought.
   *
   * Empty on a pass that sailed through and was let past. One entry per
   * judgement, so the ones whose `to` is a step are the rounds spent and the
   * reason each was spent on.
   */
  readonly routes: readonly RouteTaken[]
}

/**
 * The ending the pass reached, in the vocabulary `end` filters its effects on.
 *
 * **This is the pass's to say and not a body's** — 0058 §2b, *the core is the
 * sequence and the outcome rules.* The mapping is the one the conductor already
 * runs, read off its call sites rather than invented here:
 *
 * - `Landed` — `landed` (`conduct.ts`, the landed ending), and that stays true
 *   where `end`'s own body then stumbled: `main` moved either way, and `end`
 *   is never what stopped a pass (`AttemptOver.stopped`);
 * - `WaitOnPerson` — `blocked`. A refusal a person now holds, a question put
 *   to one, an agent that started and left no receipt, or the router deciding
 *   a person is next, all end with a person holding the question and the item
 *   on *Waiting on you* (`conduct.ts`, the blocked ending — where the item is
 *   blocked rather than released);
 * - `Requeued` — `failed`, whether the cause is an agent that never started or
 *   **a restart**. The wall is about the account rather than the diff, so the
 *   claim is released and the item goes back to the queue
 *   ([0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md) §3); a
 *   restart releases it for the opposite reason, having decided a fresh
 *   approach is worth more than another round (0040). Both are what `failed`
 *   means at `end-step.ts` — *a run that ended without a diff worth merging and
 *   put the item back in the queue.*
 *
 * `closed` is the fourth and no pass produces it: it is a person deciding the
 * ticket is over ([0044](../../../doc/decisions-archive/0044-a-close-is-a-terminal-outcome.md)),
 * and `close.ts` resolves `end` for it on its own path.
 */
export function outcomeOf(end: AttemptEnd): TerminalOutcome {
  switch (end._tag) {
    case 'Landed':
      return 'landed'
    case 'Satisfied':
      return 'satisfied'
    case 'Requeued':
      return 'failed'
    case 'WaitOnPerson':
      return 'blocked'
  }
}

/** What is wrong with a reset after a review's failed restore, or null when HEAD is the head that was reviewed (#1599). */
function resetProblemAt(onSha: string, back: ResetAnswer): string | null {
  return 'failed' in back
    ? `the reset also failed: ${back.failed}`
    : back.head === onSha
      ? null
      : `the reset left HEAD at ${back.head.slice(0, 7)} and the review was of ${onSha.slice(0, 7)}`
}

/**
 * **`admit` through `end`, in order, driven by the recipe — `claim` is
 * `claimStep`'s, called before this** (0120 §6, `#463`).
 *
 * ```ts
 * const claimed = await claimStep({ recipe, context, emit, actionsAt });
 * // claimed.ending.ending === 'passed', or there is no item to run this on
 * const over = await runAttempt({ recipe, context, emit, actionsAt });
 * over.end;      // the terminal — Requeued, WaitOnPerson or Landed
 * over.stopped;  // null, or the step that stopped it and why
 * over.routes;   // what `proposed` decided, each time it decided
 * ```
 *
 * The control flow is four sentences and nothing else:
 *
 * 1. walk the spine — `STEPS` from `admit` on, in order — running each step's
 *    plugins and then its body;
 * 2. a step that did not pass is read by `nextOf` (`#472`, 0120 §4): every one
 *    of 0058 §3b's seven fall-shorts answers `Propose` now, and `Propose`
 *    always visits `proposed`'s router (`routeProposal`) rather than
 *    `proposed`'s own way-through body — a `prepared` refusal and a check
 *    before the `merge` lane included, whether or not any `judge:` answers
 *    the direction it routes under. Only `AgentCrashed` and
 *    `SignoffRequired` still answer `WaitOnPerson` directly and never visit
 *    `proposed` at all;
 * 3. a route is a destination from the set the workflow offered: a step, and the
 *    walk resumes there having spent a round; or `waiting`; or `claim`, which
 *    requeues and ends the pass;
 * 4. `end` runs, whatever happened, against the `AttemptEnd` the walk settled —
 *    manufactured, where nothing else could classify the stop, by
 *    `unansweredEnd`.
 *
 * Everything a step *does* is its body's and its plugins', which is 0058 §2b —
 * *the core is the sequence and the outcome rules; everything that acts is a
 * plugin.*
 *
 * **It terminates**, and structurally rather than by a guard: the only edges
 * that re-enter the spine are the ones `offerFor` offers, it offers none once
 * `roundsSpent` reaches `ceilings.refusalFixes`, and a destination it did not offer
 * is refused. So the walk is at most `rounds + 1` laps long, conflict rounds and base merges (counted per attempt) apart.
 */
export function runAttemptEffect(options: AttemptPortOptions): Effect.Effect<AttemptOver> {
  return Effect.gen(function* () {
    const bodies = options.bodies ?? NOT_BUILT_YET
    const ceilings = options.ceilings ?? NOTHING_SPARE
    const steps: StepReached[] = []
    const routes: RouteTaken[] = []
    let stopped: AttemptOver['stopped'] = null
    let unanswered = false
    let end: AttemptEnd | null = null
    /** The merge commit a `Landed` visit reported, read back once the walk is over. */
    let landed: string | null = null
    let roundsSpent = options.from?.roundsSpent ?? 0
    /**
     * The base merges the system made this attempt (#593). Seeded from `options.from`:
     * the bound is per attempt (0108 §8), so an `Approve` over a spent `base-moved`
     * reaches a person again at the next move, and `Requeue` starts over.
     */
    let baseMergesSpent = options.from?.baseMergesSpent ?? 0
    let stepRedosSpent = options.from?.stepRedosSpent ?? 0
    let casesRerunsSpent = options.from?.casesRerunsSpent ?? 0
    let blockedRerunsSpent = options.from?.blockedRerunsSpent ?? 0
    /** The lines a judge ruled on a second time, by key (#1827): what `offerFor` reads to refuse a third ruling. */
    let reRuledSpent: readonly string[] = options.from?.reRuledSpent ?? []
    /** A split round with a `flaky` line makes its `build` the one run that line is owed (#1825): set by the route, until that build is recorded. */
    let acceptanceOnceNext = false
    /**
     * **The failed lines a judge read as the tooling's and a ticket was filed for** (#1826, 0108 §25): each is on the route
     * that took it (`Selected.lines`), and every `build` after it passes them as blocked, matched by environment, use case, the case's own words and
     * sentence — never by line number. A new attempt starts with none; a continuation after a stop is handed the ones its stream holds
     * (`AttemptState.blockedLines`), as it is the visits and the spent reruns.
     */
    let blockedLines: readonly BlockedLine[] = options.from?.blockedLines ?? []
    /**
     * **One `build`'s** (#1859): a `land-not-passed` rerun is taken, the `build` it buys lands a `brief` ticket's red as *acceptance
     * not passed*, and the record of a build whose every `verify` ran clears it (one stopped before a `verify` keeps it), so a later red with a fix round on offer is routed to it as ever.
     */
    let landing: string | undefined = options.from?.landing
    /** The checks a recovered `build` rerun may carry (#1919), read from the log's last `StepRedone`; spent by the first visit. */
    let recoveredCarry = options.from?.step === 'build' ? options.from.carried : undefined
    let landingRetriesSpent = options.from?.landingRetriesSpent ?? 0
    // What this pass's rule landed again, for the sentence a hold says once the retries are spent (#1221).
    const landedAgainThisPass = { times: 0, minutes: 0 }
    /** The merge-conflict fix rounds this attempt (#653), per attempt for the same reason. */
    let conflictRoundsSpent = options.from?.conflictRoundsSpent ?? 0
    /**
     * **What a step redone whole is handed** (#1245): the context the cut-off visit had and the visits before
     * it. The brief is derived from the visit list (`designOn`, `sentBackTo`), not from the context alone, and
     * the cut-off visit is on `steps` by now — so the redo is given the list as the first arrival saw it.
     */
    let rerun = null as {
      readonly reached: readonly StepReached[]
      readonly context: ActionContext
      /** The `run:` checks the redone visit carries instead of running (#1919). */
      readonly carried?: readonly { readonly name: string; readonly evidence: string; readonly fromSha: string }[]
    } | null
    /** What the visit being routed was handed, for an `ask-again` to redo it from (#1224). */
    let lastVisit: {
      readonly context: ActionContext
      readonly reached: readonly StepReached[]
      /** The sha the visit's `StepStarted` recorded (#1246): what a redo of it carries forward, not the logical head. */
      readonly startedAt?: string
      /** The `StepOutcome` the visit appended as `StepEnded` (#1919): a rerun's carried checks are read from it. */
      readonly outcome?: StepOutcome
    } | null = null
    /** The one place `StepRedone` is appended: a crash's rerun and a rule's both spend the count before the wait. */
    const emitStepRedone = (
      step: Step,
      retry: number,
      said: string,
      wait: Duration.Input,
      cause: StepRedoneCause,
      unread = false,
      refused?: string,
      blocked?: number,
      landed?: string,
      carried?: readonly { readonly name: string; readonly evidence: string; readonly fromSha: string }[],
    ) =>
      options.emit({
        type: 'StepRedone',
        data: {
          runId: options.context.runId,
          step,
          rerun: retry,
          said,
          waitMs: Duration.toMillis(Duration.fromInputUnsafe(wait)),
          ...(unread ? { unread: true } : {}),
          ...(refused === undefined ? {} : { refused }),
          ...(blocked === undefined ? {} : { blocked }),
          ...(landed === undefined ? {} : { landing: landed }),
          ...(carried === undefined || carried.length === 0 ? {} : { carried: [...carried] }),
          // Every redo carries the lines held (#1826): a flaky rerun's row is as durable as a blocked one's, and a stop before the route batch must not lose them.
          ...(blockedLines.length === 0 ? {} : { blockedLines: [...blockedLines] }),
          cause,
        },
      })
    const roundLimit =
      options.from?.roundLimit ?? (options.from?.grant && !options.from.byTriage ? roundsSpent : ceilings.refusalFixes)
    // Judged against the allowance, a person's rounds are not spent from it; a cap taken from the absolute count is not.
    const limitIsAllowance = options.from?.roundLimit === undefined && !(options.from?.grant && !options.from.byTriage)
    const personRounds = limitIsAllowance ? Math.min(options.from?.personRounds ?? 0, roundsSpent) : 0
    // A restart is automatic fix routing too, and a bigger kind than a round: the lap
    // that spends a human grant ends at a person rather than at a restart nobody
    // decided. A continuation from `Approve` carries no grant and keeps the recipe's (#570).
    const restartLimit =
      options.from?.grant !== undefined && !options.from.byTriage ? ceilings.newAttemptsSpent : ceilings.newAttempts

    /** Where on the spine the walk is. `null` once there is nothing left but `end`. */
    let at: Step | null = 'admit'

    /**
     * The step after this one — `after(step)` on an ordinary pass, and
     * `options.from.step` the one time the walk leaves `prepared` on a
     * continuation (`AttemptOptions.from`'s own doc). `prepared` is visited at
     * most once a lap, so there is nothing to guard beyond asking which step
     * is being left.
     */
    const nextStep = (from: Step): Step | null =>
      from === 'prepared' && options.from !== undefined && options.from.step !== 'admit'
        ? options.from.step
        : after(from)

    /**
     * The three fields of the context that move while the pass runs, and the one
     * place any of them is written.
     *
     * `onSha` is the head the tree stands at — the base the caller handed in until
     * a step says it moved it. `roundsSpent` is `round`. `recheck` is what the
     * round the pass is in was bought on, and is empty on the first lap because
     * nothing has been refused yet.
     */
    let onSha = options.context.onSha
    /** The sentence of a review's failed restore, until a reset has put the tree back (#1599). */
    let unrestored: { readonly said: string; readonly failure?: PortFailure } | null = null
    /** What is wrong with a reset after a failed restore, or null when the tree is back at the head that was reviewed (#1599). */
    const resetProblem = (back: ResetAnswer): string | null => resetProblemAt(onSha, back)
    let recheck: readonly ActionFinding[] = options.from?.findings ?? options.context.recheck ?? []
    /** What landed on the base, for the review after a `base-moved` merge (#594); cleared by the first fix round after a review has seen it. */
    let landedOnBase: {
      paths: readonly string[]
      fromSha: string
      toSha: string
      conflicted?: readonly string[]
      branchSha?: string
    } | null = options.from?.landedOnBase ?? null
    /** The merge standing in the worktree for the conflict round in flight (#1120); cleared by the next fix round or base merge. */
    let conflictMerge: { baseSha: string; fromSha: string; paths: readonly string[]; branchSha?: string } | null = null
    /** The commit the last base merge brought in; kept for the rest of the pass, so later reviews diff against it (#594). */
    let mergedOnto: string | null = options.from?.landedOnBase?.toSha ?? null
    /**
     * The head the last review in this pass actually read (#671): set when a
     * review visit ends having read it, cleared by a base merge, and passed on
     * the context so the next review looks for new problems only in what changed
     * since. A continuation restores it from the log (#1534), and no other pass shares it.
     */
    let reviewedSha: string | null =
      options.from?.landedOnBase === undefined &&
      options.from?.conflict === undefined &&
      options.from?.conflictResolved === undefined
        ? (options.from?.reviewedHead ?? null)
        : null
    /**
     * `reviewedSha` came from a review that refused (#1534): it measures the next review's delta, but a
     * disjoint base move may not carry a refused review past `review` (#1210). Cleared once this pass sets or
     * clears `reviewedSha` itself.
     */
    let seededFromRefusal = reviewedSha !== null && options.from?.reviewedHeadRefused === true
    // A refused review's findings stay unresolved across the stop: without them the delta demotes a re-raise of one (#1534).
    // A grant's own `findings` (empty for a red build, #1534) never replaces them: the two are joined, each once.
    if (seededFromRefusal && options.from?.reviewedHeadFindings !== undefined) {
      const owed = options.from.reviewedHeadFindings
      recheck = [...recheck, ...owed.filter((f) => !recheck.some((r) => r.failureScenario === f.failureScenario))]
    }
    /** `mergedSinceReview` is measured from a head a person approved: no overlap path stays open (#1279). */
    let baselineApproved = false
    /** A review read `reviewed`; a base merge onto `base` came after it, and no review has read the merged head whole (#1274). */
    let mergedSinceReview: { reviewed: string; base: string; overlap: readonly string[] } | null =
      options.from?.reviewedHead !== undefined && options.from.landedOnBase !== undefined
        ? {
            reviewed: options.from.reviewedHead,
            base: options.from.landedOnBase.toSha,
            overlap: options.from.landedOnBase.paths,
          }
        : null
    /**
     * The merge commit a disjoint base move (#1210) carried the last review to: a
     * review that read the head whole stands for a tree the base's unrelated
     * commits were merged into, so the walk goes past `review` without visiting
     * it. Not a visit and not an outcome — the absence is the record. Never
     * shared between passes.
     */
    let reviewCarriedTo: string | null = null
    /**
     * The head a person approved in this continuation, until the first base merge
     * has used it (#671): that merge's review is of what came after the approval.
     * A grant continuation is a fix round, and a wait before `proposed` was never
     * reviewed.
     */
    let approvedAt: string | null = null
    /**
     * An approval this continuation carries but has not yet seen the head of: `conduct.ts` hands the walk an empty
     * `onSha` until `admit` supplies the tree's head, so the approval is resolved against the first real head (#1279).
     */
    let approvalPending =
      options.from !== undefined &&
      options.from.grant === undefined &&
      // An approval to read the diff clipped is not a head that was read whole (#892).
      options.from.readClipped === undefined &&
      options.from.approvedHead !== undefined &&
      (options.from.step === 'proposed' ||
        options.from.step === 'merge' ||
        (options.from.approvedNow !== true && options.from.step === 'build') ||
        // A resumed review of a conflict round's resolution still carries the approval it was measured from (#1279).
        options.from.conflictResolved !== undefined)
    const resolveApproval = () => {
      if (!approvalPending || onSha === '' || options.from?.approvedHead === undefined) return
      approvalPending = false
      // The resolution of a conflict round was never read by the person: the baseline is theirs, the head is not (#1279).
      if (options.from.conflictResolved !== undefined) {
        // Whatever an earlier clean merge restored, the resolution is read from the approved head, with no overlap open.
        mergedSinceReview = {
          reviewed: options.from.approvedHead,
          base: options.from.conflictResolved.baseSha,
          overlap: [],
        }
        baselineApproved = true
        return
      }
      approvedAt = onSha
      // After the system's own merges the baseline is the approved head, not what an earlier review read (#1279).
      if (onSha !== options.from.approvedHead) {
        mergedSinceReview = {
          reviewed: options.from.approvedHead,
          base: options.from.landedOnBase?.toSha ?? onSha,
          overlap: [],
        }
        baselineApproved = true
        if (options.from.step === 'build') reviewCarriedTo = onSha
      }
    }
    resolveApproval()
    /** Where in `steps` the current lap started, so that `recheck` can be read off it. */
    let lapStart = 0
    /**
     * **The review is run on evidence, not on a diff** (#1251): set by a `check-done` route, cleared
     * by the fix round a refused check buys. `build` and `merge` are not visited while it stands.
     */
    let checking: {
      readonly baseSha: string
      readonly bodyVersion: number
      readonly items: readonly { readonly item: string; readonly evidence: string }[]
    } | null = options.from?.step === 'review' ? (options.from.alreadyDone ?? null) : null
    /** Whether the last `review` visit read: a reviewer that ran and answered readably (#671). */
    let reviewRead = false

    /**
     * What this visit is judged against — rebuilt per visit, never shared.
     *
     * The same object goes to the step's plugins and to its body, because they are
     * judging the same tree in the same round: a `review` handed a different
     * `onSha` from the pipeline that just ran at `build` would be two verdicts
     * about two commits on one card.
     */
    const contextFor = (): ActionContext => ({
      ...options.context,
      onSha,
      round: roundsSpent,
      // The same count `offerFor` decides on (#1658): `verify` on a `brief` ticket lands only when it is zero.
      fixRoundsLeft: fixRoundsLeft({ refusalFixes: roundLimit }, { rounds: roundsSpent - personRounds }),
      conflictRound: conflictRoundsSpent,
      recheck,
      ...(acceptanceOnceNext ? { acceptanceOnce: true as const } : {}),
      ...(blockedLines.length === 0 ? {} : { blocked: blockedLines }),
      ...(landing === undefined ? {} : { landing }),
      ...(landedOnBase === null ? {} : { landedOnBase }),
      ...(conflictMerge === null ? {} : { conflictMerge }),
      ...(mergedOnto === null ? {} : { mergedOnto }),
      ...(reviewedSha === null ? {} : { reviewedSha }),
      ...(mergedSinceReview === null ? {} : { mergedSinceReview }),
      ...(checking === null ? {} : { alreadyDone: { baseSha: checking.baseSha, items: checking.items } }),
    })

    /**
     * One visit, recorded — and the head it left the tree at, if it moved it.
     *
     * Read here rather than in `runStep`, because `onSha` is the walk's and not
     * one visit's: what a step that committed changes is what **every** visit
     * after it is judged against.
     */
    const record = (visit: StepReached): StepReached => {
      steps.push(visit)
      if (visit.step === 'build') {
        acceptanceOnceNext = false
        // #1859: the landing is spent by the `verify` of the one `build` it was told to land; a later red is judged on its own
        // rounds. A build an earlier `run:` check stopped before `verify` spent nothing, so the redo that follows still lands.
        if (visit.outcome === undefined || verifyRan(visit.outcome)) landing = undefined
      }
      if (visit.ending.head !== undefined) onSha = visit.ending.head
      resolveApproval()
      return visit
    }

    // The router's visit as a span (#791), so a judge dispatched inside it is its
    // child: it is `ERROR` by that action alone, like any step.
    const routing = (...args: Parameters<typeof routeProposal>): Effect.Effect<boolean> =>
      inStepSpan('step proposed', contextFor().round ?? 0, routeProposal(...args))
    /**
     * What a conflict round's pre-merge changes in the walk (#1120): the review after
     * the round is shown the base's changes on the overlap and asked what the
     * resolution lost. `reviewedSha` is null, because a delta since the last review
     * would show the base's commits as the fix's; `mergedSinceReview` keeps that review's
     * head so the next one is measured from the merge baseline instead (#1274).
     */
    const applyConflictMerge = (
      baseSha: string,
      got: Extract<ConflictMergeAnswer, { conflicted: unknown }>['conflicted'],
      approved: string | null = null,
    ) => {
      const paths = got.paths
      landedOnBase = {
        paths: [...new Set([...(got.overlap ?? []), ...paths])],
        conflicted: paths,
        fromSha: got.fromSha,
        toSha: baseSha,
        ...(got.branchSha === undefined ? {} : { branchSha: got.branchSha }),
      }
      mergedOnto = baseSha
      // A person's approval is the baseline whatever context was restored from an earlier review (#1279).
      const reviewedBefore =
        approved !== null
          ? mergedSinceReview !== null && baselineApproved
            ? mergedSinceReview.reviewed
            : approved
          : (reviewedSha ?? mergedSinceReview?.reviewed ?? null)
      if (approved !== null) baselineApproved = true
      mergedSinceReview =
        reviewedBefore === null
          ? null
          : {
              reviewed: reviewedBefore,
              base: baseSha,
              overlap: baselineApproved
                ? []
                : [...new Set([...(mergedSinceReview?.overlap ?? []), ...landedOnBase.paths])],
            }
      reviewedSha = null
      seededFromRefusal = false
      reviewCarriedTo = null
      approvedAt = null
      conflictMerge = {
        baseSha,
        fromSha: got.fromSha,
        paths,
        ...(got.branchSha === undefined ? {} : { branchSha: got.branchSha }),
      }
    }
    /** A conflict round that cannot be started is a person's, through the router's own shape. */
    const conflictNotStarted = (proposal: Proposal, why: string): AttemptEnd => ({
      _tag: 'WaitOnPerson',
      reason: {
        _tag: 'ProposedEscalated',
        run: { runId: options.context.runId },
        proposal,
        because: { _tag: 'JudgeHandedOver', why: `the conflict round could not be started: ${why}` },
      },
    })

    /** The wait before redo number `retry`: the same for every entry, an `ask-again` included (0108 §12). */
    const waitFor = (retry: number): Duration.Input =>
      (options.stepRedoWaits ?? BOUNDS.stepRedoWaits)[retry - 1] ?? '0 millis'
    /**
     * **A step run again whole, from the attempt's head** (0108 §12, #1245) — the one place both entries
     * come to: a crash a transient error caused, and a rule's `rerun-setup` or `ask-again`.
     *
     * In order: the count is on the log (`StepRedone`) before anything is waited for, so a daemon that dies
     * during the wait has spent the redo; then the wait; then the worktree is reset to the head — after the
     * WIP Lingtai committed for a cut-off `implement` (§20), which was made inside that dispatch, before the
     * step returned here — and only then is the walk pointed back at the step, with a context built as on its
     * first arrival: the cut-off visit's own `round`, `recheck` and the rest, a `rerun` for its dispatch ids,
     * and `redo` for the agent's one paragraph. No action of the step is skipped, whatever its kind — except
     * for the two acceptance causes (`acceptance-flaky`, `acceptance-blocked`), whose `carry` is the `run:` checks
     * that already passed on this very head in the visit being redone (#1919, 0108 §25: *"the cases run again
     * once"*). Those are recorded as passed and not run again; the `verify:` action runs as before.
     *
     * `true` when the walk goes on at `step`; `false` when it ended at a person, because the tree could not
     * be put back (the redo is spent either way, and the next `StepStarted` says whether a dispatch followed).
     */
    const redoStep = (redo: {
      readonly step: Step
      readonly visit: NonNullable<typeof lastVisit>
      readonly retry: number
      readonly said: string
      /** The tail of a final message no outcome could be read from (#1398): the redo's brief quotes it. */
      readonly unread?: string
      /** Why a block in it was found and refused (#1965): the brief names it. */
      readonly refused?: string
      readonly why: string
      /** Which kind of redo this is (#1480); the board words it. */
      readonly cause: StepRedoneCause
      readonly wait: Duration.Input
      /** A blocked rerun's own number (#1826): written on its `StepRedone`, so the allowance it spends is durable. */
      readonly blocked?: number
      /** A landing rerun's words for the PR (#1859): written on its `StepRedone`, and spends no step redo. */
      readonly landing?: string
      /**
       * `run:` checks that passed in the visit being redone (#1919), offered only by the two acceptance causes.
       * Kept after the reset only when each one's `onSha` is the head the reset left; on any mismatch, none are.
       */
      readonly carry?: readonly CarriedCheck[]
    }): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        // A blocked rerun is owed by the lines held and spends no step redo (#1826): it must not shrink what a later flaky run is offered.
        if (redo.blocked === undefined && redo.landing === undefined) stepRedosSpent = redo.retry
        const cannot = (detail: string): boolean => {
          const ending: StepDidNotFinish = {
            ending: 'did-not-finish',
            because: 'redo-not-started',
            at: null,
            detail: `the ${redo.step} step could not be redone: ${detail}`,
          }
          record({ step: redo.step, ending, results: [] })
          stopped = { step: redo.step, ending }
          unanswered = true
          end = unansweredEnd(redo.step, { runId: options.context.runId }, ending)
          return false
        }
        // Only a redo that quotes an unreadable message has a tail a stop must keep (#1398). A save that did not
        // leave a head to continue from writes no `StepRedone`: a stop during the wait would release with no cause.
        // A rerun that carries checks (#1919) has the same need: a stop in its wait is continued on the saved head.
        const keepsHead = redo.unread !== undefined || (redo.carry !== undefined && redo.carry.length > 0)
        const saved = keepsHead && options.saveHead !== undefined ? yield* options.saveHead() : null
        if (saved !== null) return cannot(`its head could not be saved before the wait — ${saved.failed}`)
        yield* emitStepRedone(
          redo.step,
          // `rerun` is a positive count on the row: a landing spends no step redo, so its `retry` may be 0, and the row says 1 (the reducer reads none of it).
          redo.blocked ?? (redo.landing === undefined ? redo.retry : Math.max(1, redo.retry)),
          redo.said,
          redo.wait,
          redo.cause,
          redo.unread !== undefined,
          redo.refused,
          redo.blocked,
          redo.landing,
          // #1919: durable on the row, so a stop before the rerun's `StepStarted` recovers them from the log.
          redo.carry?.map((c) => ({ name: c.name, evidence: c.evidence, fromSha: c.onSha })),
        )
        if (Duration.toMillis(Duration.fromInputUnsafe(redo.wait)) > 0) yield* Effect.sleep(redo.wait)
        const reset =
          options.resetToHead === undefined
            ? { failed: 'this attempt was handed no way to reset the worktree' }
            : yield* options.resetToHead()
        if ('failed' in reset)
          return cannot(`the worktree could not be put back to the attempt's head — ${reset.failed}`)
        // A review's failed restore may have left the reviewer's commit: the reset keeps it, so HEAD must be the reviewed one.
        const problem = unrestored === null ? null : resetProblem(reset)
        if (problem !== null) return cannot(`${unrestored?.said}; ${problem}`)
        unrestored = null
        // A conflict round's fixer stands in a `--no-commit` merge, which the reset just aborted: stand it up again.
        const merging = redo.visit.context.conflictMerge
        const committed =
          redo.step === 'implement' && merging !== undefined && options.mergeAlreadyIn !== undefined
            ? yield* options.mergeAlreadyIn(merging.baseSha)
            : false
        if (redo.step === 'implement' && merging !== undefined && !committed) {
          const again: ConflictMergeAnswer =
            options.mergeForConflict === undefined
              ? { failed: 'this attempt was handed no way to merge the base in' }
              : yield* options.mergeForConflict(merging.baseSha)
          if ('failed' in again) return cannot(`the conflict merge could not be started again — ${again.failed}`)
        }
        const {
          design: _design,
          recorded: _recorded,
          redo: earlier,
          ...handed
        } = redo.visit.context as ActionContext & { redo?: ActionContext['redo'] }
        const carried =
          redo.carry === undefined || redo.carry.length === 0 || !redo.carry.every((c) => c.onSha === reset.head)
            ? []
            : redo.carry.map((c) => ({ name: c.name, evidence: c.evidence, fromSha: c.onSha }))
        rerun = {
          reached: redo.visit.reached,
          ...(carried.length === 0 ? {} : { carried }),
          context: {
            ...handed,
            // The visit below sets `rerun` again from the ordinary counter (`stepRedosSpent + landingRetriesSpent + accountReruns`),
            // so this is only the handed context's. A blocked rerun spends no step redo (#1826): its ordinal is kept apart, in
            // `blockedRerunsSpent`, and never reaches a dispatch suffix.
            rerun: redo.retry,
            // #1825: the run a judge asked for as a flake is one run, never the pair a first arrival makes.
            ...(redo.cause === 'acceptance-flaky' ||
            redo.cause === 'acceptance-blocked' ||
            redo.cause === 'acceptance-landing'
              ? { acceptanceOnce: true as const }
              : {}),
            ...(blockedLines.length === 0 ? {} : { blocked: blockedLines }),
            ...(landing === undefined ? {} : { landing }),
            redo: {
              why: redo.why,
              startedAt: earlier?.startedAt ?? redo.visit.startedAt ?? redo.visit.context.onSha,
              head: reset.head,
              ...(redo.unread === undefined ? {} : { unread: redo.unread }),
              ...(redo.refused === undefined ? {} : { refused: redo.refused }),
            },
          },
        }
        at = redo.step
        return true
      })

    /**
     * **`proposed`'s route, built from a `Propose` — the one place `offerFor`,
     * `replyFor`, `decideRoute` and `routeNext` (`@lingtai/domain`, through
     * `proposed-route.ts`) are called** (`#462`, 0120 §3). Records the
     * `proposed` visit directly, the way `routedVisit`'s own doc explains —
     * there is no body left to call for it — appends the `RouteTaken`, and
     * applies what `routeNext` answered. `reported` is what a person should be
     * shown if this escalates, and is null for the one case that produces a
     * `Propose` with nothing to report: `review` passing on its own way through,
     * carrying findings above the bar.
     */
    const routeProposal = (
      proposalRaised: Proposal,
      reported: { step: Step; ending: StepReport } | null,
      arrived: { readonly findings: readonly ActionFinding[]; readonly evidence: string },
      ended: RouteTaken['ended'],
    ): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        // The retries spent, this pass's re-landings go on the proposal so the hold says how many (#1221).
        // Stored with the route, so a replay says the same. Only once none is left on offer.
        const spentRetries = landingRetriesSpent >= BOUNDS.landingRetries
        const proposal: Proposal =
          proposalRaised._tag === 'MergeRefused' && spentRetries && landedAgainThisPass.times > 0
            ? { ...proposalRaised, landedAgain: { ...landedAgainThisPass } }
            : proposalRaised
        const policy = {
          // `refusalFixes` is spent as `rounds`, `conflictResolutions` as `conflictRounds` and
          refusalFixes: roundLimit,
          newAttempts: restartLimit,
          conflictResolutions: ceilings.conflictResolutions,
          // Read from the same place `verify` reads it (#1859); an unknown mode is `spec`.
          ...(options.brief?.() === true ? { brief: true } : {}),
          grantCapped: {
            ...(!limitIsAllowance ? { refusalFixes: true as const } : {}),
            ...(options.from?.grant !== undefined && !options.from.byTriage ? { newAttempts: true as const } : {}),
          },
        }
        const spentNow = {
          rounds: roundsSpent - personRounds,
          newAttempts: ceilings.newAttemptsSpent,
          baseMerges: baseMergesSpent,
          conflictRounds: conflictRoundsSpent,
          stepRedos: stepRedosSpent,
          landingRetries: landingRetriesSpent,
          casesReruns: casesRerunsSpent,
          blockedReruns: blockedRerunsSpent,
          blockedHeld: blockedLines.length,
          reRuled: reRuledSpent,
        }
        const offer = offerFor(proposal, policy, spentNow)
        // The route this offer becomes is the lines' second ruling, whatever it chooses (#1827): counted as the reducer counts it.
        if (proposal._tag === 'ImplementerDisagrees' || proposal._tag === 'CasesDisagrees') {
          reRuledSpent = [...new Set([...reRuledSpent, ...ruledKeysOf(proposal.output, proposal.lines)])]
        }
        // **Before the judge** (#744): a declared judge at `red` would otherwise be paid first and
        // then overruled. Only when a round is on offer — without one the pass goes to a person anyway.
        if (
          options.baseIsRed !== undefined &&
          proposal._tag === 'BuildRed' &&
          reported?.ending.ending === 'refused' &&
          reported.ending.at !== null &&
          offer.available.some((c) => c.id === 'fix-lines')
        ) {
          const asked = yield* options.baseIsRed({ action: reported.ending.at, mergedOnto })
          if ('red' in asked) {
            const because = { _tag: 'BaseRed' as const, ...asked.red }
            const cause = {
              _tag: 'BaseRed' as const,
              runId: options.context.runId,
              headSha: onSha,
              base: because.base,
              baseSha: because.baseSha,
              command: because.command,
              boundary: asked.red.boundary,
            }
            // **The route says what happens** (#1208): a candidate of its own, whose `next` is the release, so
            // replaying `routeNext` on the stored triple answers `Requeued{BaseRed}` and not a wait.
            const routedOffer = {
              ...offer,
              available: [...offer.available, { id: 'base-red', next: { _tag: 'Requeued' as const, cause } }],
            }
            const reply: JudgeReply = {
              _tag: 'Selected',
              candidate: 'base-red',
              why: baseRedText(because, asked.red.fix ?? null),
            }
            const decision = decideRoute(routedOffer, reply)
            const routed = routedVisit(routedOffer, reply, decision)
            record({ step: 'proposed', ending: routed, results: [] })
            routes.push({
              from: reported.step,
              chose: routed.chose ?? routed.to,
              to: routed.to,
              why: routed.why,
              ceiling: ceilingOf(routed.chose ?? routed.to, routedOffer),
              offer: routedOffer,
              reply,
              decision,
              ended,
            })
            // **Released, not waited on** (#1208, 0108 §13): nothing about this ticket is a person's to
            // decide, and the base says when it is taken again. The visit and route above keep the sentence.
            stopped = reported
            end = { _tag: 'Requeued', cause }
            return false
          }
        }
        // #1199: what a fixer declined is the round's own findings and its own message.
        const shown =
          offer.proposal._tag === 'FixerDisagrees'
            ? { findings: recheck, evidence: offer.proposal.said ?? '' }
            : offer.proposal._tag === 'ImplementerDisagrees' || offer.proposal._tag === 'CasesDisagrees'
              ? // #1827: the judge reads the red the round was bought on, and the objection is its own field.
                { findings: [], evidence: offer.proposal.output }
              : arrived
        // **Before the judge** (#1221, 0108 §15): origin not answering is a rule's, so a declared judge
        // `when: merge-refused` is never paid while a `land-again` is on offer. A `Selected` reply, because
        // `routeMove` replays this route and refuses a `Selected` decision paired with anything else.
        const landAgain = offer.available.find((c) => c.id === 'land-again')
        // **And a rerun in place** (#1224, 0108 §18): a setup a registry's 5xx refused, or an answer the
        // machine could not read, is answered by the rule before `replyFor` or any judge. An `ask-again`
        // needs the visit it came from; one that has none is left to today's offer.
        const rerunCandidate = offer.available.find(
          (c) => (c.id === 'rerun-setup' || c.id === 'ask-again') && c.next._tag === 'RerunStep',
        )
        const rerunNext = rerunCandidate?.next._tag === 'RerunStep' ? rerunCandidate.next : null
        const rerunWait = rerunNext === null ? '0 millis' : waitFor(rerunNext.retry)
        const landWait =
          landAgain !== undefined && landAgain.next._tag === 'LandAgain'
            ? ((options.stepRedoWaits ?? BOUNDS.stepRedoWaits)[landAgain.next.retry - 1] ?? '0 millis')
            : null
        // **And a merge conflict** (#1273, 0108 §8): any size, while `conflictResolutions` is left and the
        // lane named a base to merge, is the agent's before any judge; spent, `fix-lines` is not offered.
        const conflictCandidate = offer.available.find((c) => c.id === 'fix-lines')
        const conflictRule =
          offer.proposal._tag === 'MergeConflict' &&
          offer.proposal.baseSha !== null &&
          conflictCandidate !== undefined &&
          conflictCandidate.next._tag === 'FixRefusal' &&
          conflictCandidate.next.conflict !== undefined
            ? { id: conflictCandidate.id, round: conflictCandidate.next.conflict }
            : null
        // **The declared evidence is checked by rule** (#1251, 0108 §18): `check-done` is the only move, so no
        // judge declared `when: already-done` is ever paid. And **a refused check is `fixRefusal` by rule**
        // (0108 §21): the unmet items are the criterion already, so a judge declared at `findings` is never asked.
        const checkDone = offer.available.find((c) => c.id === 'check-done' && c.next._tag === 'CheckDone')
        const refusedCheck = checking !== null && offer.proposal._tag === 'ReviewFindings'
        const fixAfterCheck = refusedCheck
          ? offer.available.find((c) => c.id === 'fix-lines' && c.next._tag === 'FixRefusal')
          : undefined
        // Where `fix-lines` is spent the answer is still not a judge's (0108 §21): the offer's own floor, a person.
        const handAfterCheck =
          refusedCheck && fixAfterCheck === undefined
            ? offer.available.find((c) => c.id === 'hand-to-person')
            : undefined
        // **And a landing** (#1859): where nothing but `land-not-passed` and a person is on offer, a `brief` ticket lands rather
        // than waiting for one, and no judge is paid. Where another way is on offer the judge or the by-line answer chooses.
        const landNotPassed = offer.available.find((c) => c.id === 'land-not-passed' && c.next._tag === 'RerunStep')
        const landByRule =
          landNotPassed !== undefined &&
          offer.available.every((c) => c.id === 'land-not-passed' || c.id === 'hand-to-person')
        const reply: JudgeReply | { readonly neverStarted: { readonly agent: RuntimeId; readonly detail: string } } =
          landByRule
            ? {
                _tag: 'Selected',
                candidate: 'land-not-passed',
                why: 'nothing but a person was on offer and the ticket is a brief one: it lands as acceptance not passed',
              }
            : checkDone !== undefined
              ? {
                  _tag: 'Selected',
                  candidate: 'check-done',
                  why: 'the work is declared already on the base: review checks each Done-when item against the evidence, at the base',
                }
              : fixAfterCheck !== undefined
                ? {
                    _tag: 'Selected',
                    candidate: 'fix-lines',
                    why: 'the evidence did not satisfy every Done-when item: each unmet item is a finding, and the agent is sent to do it',
                  }
                : handAfterCheck !== undefined
                  ? {
                      _tag: 'Selected',
                      candidate: 'hand-to-person',
                      why: 'the evidence did not satisfy every Done-when item and no fix round is left: a person decides',
                    }
                  : landAgain !== undefined && landAgain.next._tag === 'LandAgain'
                    ? {
                        _tag: 'Selected',
                        candidate: 'land-again',
                        why: `origin did not answer the land; landing again from ${onSha} after ${Duration.format(Duration.fromInputUnsafe(landWait ?? '0 millis'))}, retry ${landAgain.next.retry} of ${BOUNDS.landingRetries}`,
                      }
                    : rerunNext !== null &&
                        rerunCandidate !== undefined &&
                        (rerunNext.step === 'prepared' || lastVisit !== null)
                      ? {
                          _tag: 'Selected',
                          candidate: rerunCandidate.id,
                          why:
                            rerunNext.step === 'prepared'
                              ? `the registry answered with a 5xx; running ${rerunNext.step} again after ${Duration.format(Duration.fromInputUnsafe(rerunWait))}, retry ${rerunNext.retry} of ${BOUNDS.stepRedos}`
                              : `the ${rerunNext.step} answer could not be read; asking the same agent again after ${Duration.format(Duration.fromInputUnsafe(rerunWait))}, retry ${rerunNext.retry} of ${BOUNDS.stepRedos}`,
                        }
                      : conflictRule !== null && offer.proposal._tag === 'MergeConflict'
                        ? {
                            _tag: 'Selected',
                            candidate: conflictRule.id,
                            why: `a merge conflict ${offer.proposal.paths === null || offer.proposal.paths.length === 0 ? 'with the base' : `in ${offer.proposal.paths.join(', ')}`} is the agent's to resolve (0108 §8), round ${conflictRule.round} of ${policy.conflictResolutions} conflictResolutions`,
                          }
                        : yield* replyFor(
                            offer,
                            shown,
                            options.judge,
                            causeBoundsFor(policy, spentNow, ceilings.personAsksSpent ?? 0),
                          )
        if ('neverStarted' in reply) {
          // 0031 §3, at the third depth the same wall is met at: the judge
          // itself is an agent, and an account-wide wall is the conductor's to
          // answer, never a route.
          const ending: StepNeverRan = {
            ending: 'never-ran',
            at: reply.neverStarted.agent,
            runtime: reply.neverStarted.agent,
            detail: reply.neverStarted.detail,
          }
          record({ step: 'proposed', ending, results: [] })
          stopped = { step: 'proposed', ending }
          end = { _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope: 'conductor' } }
          return false
        }
        const decision = decideRoute(offer, reply)
        const routed = routedVisit(offer, reply, decision)
        const next = routeNext(offer, reply, decision, { runId: options.context.runId })
        if (
          (offer.proposal._tag === 'AcceptanceRed' ||
            offer.proposal._tag === 'ImplementerDisagrees' ||
            offer.proposal._tag === 'CasesDisagrees') &&
          reply._tag === 'Selected' &&
          decision._tag === 'Selected'
        ) {
          const fresh = (reply.lines ?? []).flatMap((l) => (l.blocked === undefined ? [] : [l.blocked]))
          if (fresh.length > 0) {
            blockedLines = mergeBlocked(blockedLines, fresh)
          }
        }

        // **The third mover of `onSha`** (#593), after `admit` and `implement`: the
        // system merges the base in, here and not in a step, and the visit that
        // records the route carries the merge commit as its `head` — `record` stays
        // the one place `onSha` is written.
        let merged: { readonly head: string } | { readonly failed: string } | null = null
        if (next._tag === 'MergeBaseBranch') {
          merged =
            options.mergeBase === undefined
              ? { failed: 'this attempt was handed no way to merge the base in' }
              : yield* options.mergeBase(next.toSha)
        }
        // **The fourth** (#1120): a bought conflict round starts with the lane's base merged
        // in, `--no-commit`, so the fixer stands in the conflict the lane proved. Before
        // `record` as `merged` is, and applied in the `FixRound` case below.
        let conflictAnswer: ConflictMergeAnswer | null = null
        if (next._tag === 'FixRefusal' && next.conflict !== undefined && offer.proposal._tag === 'MergeConflict') {
          conflictAnswer =
            offer.proposal.baseSha === null
              ? { failed: 'the lane named no base sha to merge' }
              : options.mergeForConflict === undefined
                ? { failed: 'this attempt was handed no way to merge the base in' }
                : yield* options.mergeForConflict(offer.proposal.baseSha)
        }
        // Read before `record` moves `onSha` to the merge commit (#671).
        const approvedHeadStands = approvedAt !== null && onSha === approvedAt
        const reviewedHeadStands = reviewedSha !== null && reviewedSha === onSha && !seededFromRefusal
        const chose = routed.chose ?? routed.to
        const taken: RouteTaken = {
          from: reported?.step ?? 'proposed',
          chose,
          to: routed.to,
          why: routed.why,
          ceiling: ceilingOf(chose, offer),
          offer,
          reply,
          decision,
          ended,
        }
        // **A land-again spends a retry, so its route is durable before anything is spent** (#1221): the
        // batch after the walk is best effort and a replay would count none. A store that refuses holds the
        // attempt for a person exactly as it stood, with nothing recorded and nothing waited.
        let appended = false
        if (next._tag === 'LandAgain') {
          appended = options.appendRoute === undefined ? false : yield* options.appendRoute(taken)
          if (options.appendRoute !== undefined && !appended) {
            stopped = reported
            end = {
              _tag: 'WaitOnPerson',
              reason: {
                _tag: 'ProposedEscalated',
                run: { runId: options.context.runId },
                proposal: offer.proposal,
                because: {
                  _tag: 'JudgeHandedOver',
                  why: 'the route to land again could not be recorded, so no retry was spent',
                },
              },
            }
            return false
          }
        }
        record({
          step: 'proposed',
          ending: merged !== null && 'head' in merged ? { ...routed, head: merged.head } : routed,
          results: [],
        })
        routes.push(appended ? { ...taken, appended: true } : taken)

        switch (next._tag) {
          case 'MergeBaseBranch':
            if (merged === null || !('head' in merged)) {
              // A clean merge that fails in a tree the lane just proved clean is a
              // defect, and a person is the floor under it.
              stopped = reported
              end = {
                _tag: 'WaitOnPerson',
                reason: {
                  _tag: 'ProposedEscalated',
                  run: { runId: options.context.runId },
                  proposal: offer.proposal,
                  because: {
                    _tag: 'JudgeHandedOver',
                    why: `the base could not be merged in: ${merged === null ? 'no result' : merged.failed}`,
                  },
                },
              }
              return false
            }
            // Free: neither a round nor a restart. The next lap is judged against the
            // merged tree, so `recheck` is left as it was and only the lap's start
            // moves, to keep a later fix round's `recheck` to what the new lap found.
            baseMergesSpent = next.merge
            // Nothing to diff without the fork point and the paths: the review then
            // falls back to the ordinary prompt. A second merge replaces the value.
            mergedOnto = next.toSha
            conflictMerge = null
            // A person's approval of the head the merge started from keeps the earlier read;
            // any other base move on the branch's files is read against the merge baseline (#1274).
            // **A move on none of the branch's files carries the review** (#1210): `build`
            // runs on the merge commit and `review` is not visited. `null` paths are an
            // unknown overlap, which is a full review. Never a plain delta: after a merge
            // `reviewedSha...HEAD` is the base's commits, so `mergedSinceReview` carries the baseline.
            reviewCarriedTo = null
            const disjoint =
              offer.proposal._tag === 'BaseMoved' && offer.proposal.paths !== null && offer.proposal.paths.length === 0
            if (approvedHeadStands && approvedAt !== null) {
              // A person's approval carries across any clean merge (#1279): `build` runs on the
              // merge commit, `review` is not visited. The baseline stays the head the person
              // read, with no overlap kept open; a red build's fix round is read from it.
              reviewCarriedTo = merged.head
              mergedSinceReview = {
                reviewed: mergedSinceReview !== null && baselineApproved ? mergedSinceReview.reviewed : approvedAt,
                base: next.toSha,
                overlap: [],
              }
              baselineApproved = true
              reviewedSha = null
              seededFromRefusal = false
              landedOnBase = null
              // The approval follows the system's own merges and nothing else.
              approvedAt = merged.head
            } else if (disjoint && reviewedHeadStands) {
              reviewCarriedTo = merged.head
              // Keep which head a review read, for a later overlapping move (#1274): a carried
              // review is not a delta, but the baseline for the next merge is still that head.
              if (reviewedHeadStands && reviewedSha !== null) {
                mergedSinceReview = {
                  reviewed: reviewedSha,
                  base: next.toSha,
                  overlap: mergedSinceReview?.overlap ?? [],
                }
              }
              reviewedSha = null
              seededFromRefusal = false
              landedOnBase = null
            } else {
              // A review read an earlier head, so the next one reads what the head changed against
              // the merge as the base alone would have made it, plus the overlap (#1274). An unknown
              // overlap or an approval-only read is not that: a full review, as before.
              const reviewedBefore = reviewedSha ?? mergedSinceReview?.reviewed ?? null
              mergedSinceReview =
                reviewedBefore !== null && offer.proposal._tag === 'BaseMoved' && offer.proposal.paths !== null
                  ? {
                      reviewed: reviewedBefore,
                      base: next.toSha,
                      overlap: [...new Set([...(mergedSinceReview?.overlap ?? []), ...offer.proposal.paths])],
                    }
                  : null
              reviewedSha = null
              seededFromRefusal = false
              landedOnBase =
                offer.proposal._tag === 'BaseMoved' && offer.proposal.paths !== null && offer.proposal.fromSha !== null
                  ? { paths: offer.proposal.paths, fromSha: offer.proposal.fromSha, toSha: next.toSha }
                  : null
            }
            if (!approvedHeadStands) approvedAt = null
            lapStart = steps.length
            at = 'build'
            return true
          case 'LandAgain': {
            // The route is recorded, so the log says what is being waited for; then the wait. Nothing
            // moves: not `onSha`, not the reviewed head, not the lap, and nothing is built or reviewed again.
            landingRetriesSpent = next.retry
            landedAgainThisPass.times += 1
            landedAgainThisPass.minutes += Duration.toMillis(Duration.fromInputUnsafe(landWait ?? '0 millis')) / 60_000
            yield* Effect.sleep(landWait ?? '0 millis')
            at = 'merge'
            return true
          }
          case 'CheckDone': {
            // Free: no round, no restart, no wait. `review` is visited on evidence and the base's sha; `build`
            // is not (nothing changed), and `onSha`, the reviewed head and the recheck stay as they were.
            checking = { baseSha: next.baseSha, bodyVersion: next.bodyVersion, items: next.items }
            lapStart = steps.length
            at = 'review'
            return true
          }
          case 'RerunStep': {
            // **A rerun spends a retry too, and is durable first** (#1224), as a crash's is: the count goes on
            // the log before the wait. Nothing moves but the count and the step: not `onSha`, the lap, the
            // rounds or the review's head. The route itself goes in the end-of-walk batch.
            // `prepared`'s own visit, or this one's context when nothing recorded it: the step is run whole.
            const visit = (lastVisit as typeof lastVisit) ?? { context: contextFor(), reached: [...steps] }
            // #1825: a judge read a red acceptance as flaky; the build runs again, no agent and no round spent.
            // #1859: a landing spends none of these; it is told to land, and keeps that until the `verify` of a `build` has run, never longer.
            const landingWords =
              next.step === 'build' && next.landing === true
                ? [
                    offer.proposal._tag === 'ImplementerDisagrees' || offer.proposal._tag === 'CasesDisagrees'
                      ? `the ${offer.proposal._tag === 'ImplementerDisagrees' ? 'implementer' : 'cases agent'} disputed: ${offer.proposal.objection.trim()}`
                      : '',
                    ...rulingWords(offer.proposal, reply),
                  ]
                    .filter((w) => w !== '')
                    .join('\n')
                : undefined
            if (landingWords !== undefined) landing = landingWords
            else if (next.step === 'build' && next.blocked !== undefined)
              blockedRerunsSpent = Math.max(blockedRerunsSpent, next.blocked)
            else if (next.step === 'build') casesRerunsSpent = Math.max(casesRerunsSpent, 1)
            return yield* redoStep({
              step: next.step,
              visit,
              retry: next.retry,
              said:
                offer.proposal._tag === 'SetupRefused' || offer.proposal._tag === 'AcceptanceRed'
                  ? offer.proposal.output
                  : offer.proposal._tag === 'AnswerUnreadable'
                    ? offer.proposal.raw
                    : '',
              why:
                next.step === 'prepared'
                  ? 'the registry answered with a 5xx'
                  : next.step === 'build'
                    ? landingWords !== undefined
                      ? 'a brief ticket whose acceptance is still red lands as acceptance not passed'
                      : next.blocked !== undefined
                        ? 'every red line is blocked by tooling'
                        : 'a judge read the red acceptance as flaky'
                    : `the ${next.step} answer could not be read`,
              cause:
                next.step === 'prepared'
                  ? 'registry-5xx'
                  : next.step === 'build'
                    ? landingWords !== undefined
                      ? 'acceptance-landing'
                      : next.blocked !== undefined
                        ? 'acceptance-blocked'
                        : 'acceptance-flaky'
                    : 'answer-unreadable',
              wait: rerunWait,
              ...(next.step === 'build' && next.blocked !== undefined && landingWords === undefined
                ? { blocked: next.blocked }
                : {}),
              ...(landingWords === undefined ? {} : { landing: landingWords }),
              // #1919: only the two acceptance causes carry; the others redo the step whole.
              ...(next.step === 'build' && landingWords === undefined ? { carry: passedChecksOf(visit.outcome) } : {}),
            })
          }
          case 'FixRefusal':
            // The same bookkeeping `take` always did: the lap's own findings
            // become the next lap's `recheck` (0038 §2), and a round is spent.
            // Not for a fixer that declined (#1199): its lap is the `implement`
            // visit alone, which raises nothing, and the round a judge buys must
            // still hold the re-review to the findings it disputed.
            if (offer.proposal._tag !== 'FixerDisagrees') {
              const lap = findingsIn(steps.slice(lapStart))
              // A lap that stopped before any review has not re-read what the seeded refused review found (#1534):
              // those findings stay owed while the seeded head still measures the delta.
              recheck =
                seededFromRefusal && !steps.slice(lapStart).some((v) => v.step === 'review')
                  ? [...recheck, ...lap]
                  : lap
            }
            // A refused check is over: the fix round's own review is an ordinary one (#1251).
            checking = null
            // Dropped once a review has had it; a build that failed first never
            // reached the review, which is still owed the section.
            if (steps.slice(lapStart).some((v) => v.step === 'review')) landedOnBase = null
            lapStart = steps.length
            // The merge standing for the last round is not this round's (#1120).
            conflictMerge = null
            reviewCarriedTo = null
            if (conflictAnswer !== null) {
              if ('failed' in conflictAnswer) {
                stopped = reported
                end = conflictNotStarted(offer.proposal, conflictAnswer.failed)
                return false
              }
              // `offer.proposal` is a `MergeConflict` with a base sha, or the answer is `failed`.
              applyConflictMerge(
                offer.proposal._tag === 'MergeConflict' ? (offer.proposal.baseSha ?? '') : '',
                conflictAnswer.conflicted,
                approvedHeadStands ? approvedAt : null,
              )
            }
            // A conflict round has its own counter and leaves `rounds` where it was (#653).
            if (next.conflict === undefined) roundsSpent = next.round + personRounds
            else conflictRoundsSpent = next.conflict
            // **A judge that read the red line by line splits the round by owner** (#1825): one `refusalFixes` for the
            // round, both visits included. Nothing else sets it, so any other round clears it.
            lineVisits = []
            lineVisitNow = null
            // A plain round (no judge, or one that named no line) keeps the red it was bought for, so an agent's dispute of
            // it is still a fix round a person may grant (#1827): `grantCriterion` has no criterion for an empty output.
            plainRedOutput =
              (offer.proposal._tag === 'AcceptanceRed' ||
                offer.proposal._tag === 'ImplementerDisagrees' ||
                offer.proposal._tag === 'CasesDisagrees') &&
              !(reply._tag === 'Selected' && reply.lines !== undefined)
                ? offer.proposal.output
                : ''
            if (
              (offer.proposal._tag === 'AcceptanceRed' ||
                offer.proposal._tag === 'ImplementerDisagrees' ||
                offer.proposal._tag === 'CasesDisagrees') &&
              reply._tag === 'Selected' &&
              reply.lines !== undefined
            ) {
              lineVisits = visitsOfLines(
                offer.proposal.output,
                reply.lines,
                sentBackTo('implement', steps),
                // #1827: a judge ruled a second time with the objection in front of it; the agents are told so, and the
                // lines are recorded on each visit's `StepStarted`, which is durable where the route's own append may not be.
                offer.proposal._tag === 'AcceptanceRed' ? [] : ruledKeysOf(offer.proposal.output, offer.proposal.lines),
              )
              // A `flaky` line is owed one more run and no agent: the round's own `build` is it, and it is the last, so
              // it is run once and a red goes back to a judge that is not offered another (0108 §25).
              if (reply.lines.some((l) => l.cause === 'flaky')) {
                casesRerunsSpent = Math.max(casesRerunsSpent, 1)
                acceptanceOnceNext = true
              }
            }
            at = next.to
            return true
          case 'Requeued':
            stopped = reported
            end = next
            return false
          case 'WaitOnPerson':
            stopped = reported
            end = next
            return false
          // `routeNext`'s own doc: `HandToPerson` never escapes it, so what it
          // returns is never `Advance`, `Propose` or `Landed` — kept as a throw
          // rather than a silent fallthrough, the same choice `nextOf`'s own
          // `ImpossibleOutcomeError` makes.
          case 'Advance':
          case 'Propose':
          case 'Landed':
            throw new Error(`routeNext answered "${next._tag}", which 0120 §3's own doc says it never does`)
        }
      })

    // **A mixed answer is two visits of `implement`** (#1812): the cases agent's, alone, then the implementer's.
    let implementersTurn = options.from?.answered?.cases === true && options.from.answered.implementToo === true
    /**
     * **A fix round a judge split by line** (#1825, 0108 §25): the visits of `implement` still owed to it, in order — the
     * cases agent's first where the cases have lines, then the implementer's — each with the brief that lists only its own
     * lines. Set by the round's route and read off nothing else, so it is empty on every other round.
     */
    let lineVisits: LineVisit[] = []
    /** The acceptance red a plain (unsplit) fix round was bought for; empty on any other round or after a restart. */
    let plainRedOutput = ''
    /** The visit of the split round that is running now, so a redo of it (which has no routing visit) is the same visit. */
    let lineVisitNow: LineVisit | null = null
    // **A split round a stop cut off, taken up again** (#1825): the round's visits are rebuilt from the judge's answer the
    // cut-off visit's own `StepStarted` recorded, and the first owed is the one that was cut off — the cases agent's
    // before the implementer's, as in the process that stopped, and no implementer where the cases had the lines alone.
    const resumedLines = options.from?.redo?.lineRound
    if (resumedLines !== undefined) {
      const owed = visitsOfLines(
        resumedLines.output,
        resumedLines.lines,
        {
          why: 'a fixing run an account limit cut off, run again',
          asked: null,
          printed: null,
        },
        resumedLines.ruled ?? [],
      )
      lineVisits = owed.slice(
        Math.max(
          0,
          owed.findIndex((v) => v.role === resumedLines.role),
        ),
      )
      // The route set the one-run flag in the process that stopped, and it is not on the log: a `flaky` line is what says the
      // round's `build` is owed it still (the cut-off visit comes before that `build`), so the process that resumes sets it again.
      acceptanceOnceNext = resumedLines.lines.some((l) => l.cause === 'flaky')
    }
    if (options.from?.flakyOwed === true) acceptanceOnceNext = true
    // #1919: a `build` continuation that holds carried checks is a recovered `acceptance-flaky` / `acceptance-blocked` rerun
    // (no other cause carries), so its `verify` is owed the one run that rerun was bought as, as the live redo's context sets.
    if (options.from?.step === 'build' && (options.from.carried?.length ?? 0) > 0) acceptanceOnceNext = true
    let afterCases = false
    let grantedConflictMerged = false
    let baseFirstAsked = false
    let baseRedMerged = false
    let conflictEvidenceRead = false
    while (at !== null && at !== 'end') {
      // A review carried across a disjoint merge (#1210) is neither visited nor recorded.
      if (at === 'review' && reviewCarriedTo !== null && reviewCarriedTo === onSha) {
        reviewCarriedTo = null
        at = nextStep('review')
        continue
      }
      // **The base is asked before the first thing that costs anything** (#1208): the cut has been made at
      // `admit`, and `prepared` is the first step that runs the recipe's own commands. Not a step and not a
      // visit, so `redoStep` has nothing to repeat. Only a red answer ends the pass: unknown is not green, but
      // it is not red either, and the guard at `proposed` asks again.
      if (at === 'prepared' && options.baseFirst !== undefined && options.baseIsRed !== undefined && !baseFirstAsked) {
        baseFirstAsked = true
        const asked = yield* options.baseIsRed({ action: options.baseFirst.action, mergedOnto: null })
        if ('red' in asked) {
          stopped = null
          end = {
            _tag: 'Requeued',
            cause: {
              _tag: 'BaseRed',
              runId: options.context.runId,
              headSha: onSha,
              base: asked.red.base,
              baseSha: asked.red.baseSha,
              command: asked.red.command,
              boundary: asked.red.boundary,
            },
          }
          break
        }
      }
      const spec = SPEC[at]
      // **A resumed review is owed the conflict evidence** (#1120), rebuilt from the committed
      // merge. Read on the first visit past `admit` and `prepared`: until `admit`'s cut has
      // recreated the worktree there is no tree for `conflictEvidence` to ask git about.
      if (!conflictEvidenceRead && at !== 'admit' && at !== 'prepared') {
        conflictEvidenceRead = true
        if (
          options.from?.conflictResolved !== undefined &&
          options.from.landedOnBase === undefined &&
          options.from.conflict === undefined &&
          options.conflictEvidence !== undefined
        ) {
          const asked = options.from.conflictResolved
          const found = yield* options.conflictEvidence(asked.baseSha)
          // Evidence that cannot be rebuilt is not evidence that nothing is owed: a review
          // without the lost-changes question is a person's to decide.
          if (found === null) {
            stopped = null
            end = conflictNotStarted(
              {
                _tag: 'MergeConflict',
                output: '',
                paths: [...asked.paths],
                baseSha: asked.baseSha,
                headSha: null,
              },
              `the committed merge of ${asked.baseSha.slice(0, 7)} could not be found in the history, so the review cannot be asked what it lost`,
            )
            break
          } else {
            landedOnBase = {
              paths: [...new Set([...found.overlap, ...asked.paths])],
              conflicted: asked.paths,
              fromSha: found.fromSha,
              toSha: asked.baseSha,
              ...(found.branchSha === undefined ? {} : { branchSha: found.branchSha }),
            }
            mergedOnto = asked.baseSha
            // The review that passed before the round read `reviewedHead`; the resumed one is measured from it (#1274).
            if (options.from.approvedHead !== undefined) {
              // A person's approval is the baseline, with no overlap kept open (#1279).
              mergedSinceReview = { reviewed: options.from.approvedHead, base: asked.baseSha, overlap: [] }
              baselineApproved = true
            } else if (options.from.reviewedHead !== undefined)
              mergedSinceReview = {
                reviewed: options.from.reviewedHead,
                base: asked.baseSha,
                overlap: landedOnBase.paths,
              }
          }
        }
      }
      // (After the conflict evidence is restored, so the merge's `mergedOnto` is the last word.)
      // **A base released for being red, merged in once it is not** (#1211): the first visit of `build` on the
      // saved head. The check is on the base's head the look read, not on the head's own base, so `mergedOnto`
      // is named. Red again releases the ticket again with the head kept; otherwise the route is the one every
      // base move takes, with the paths unknown (a full review), and it answers `at = 'build'` on the merge.
      if (at === 'build' && options.from?.baseRed !== undefined && !baseRedMerged) {
        baseRedMerged = true
        const { toSha, fromSha, action } = options.from.baseRed
        if (action !== null && options.baseIsRed !== undefined) {
          const asked = yield* options.baseIsRed({ action, mergedOnto: toSha })
          if ('red' in asked) {
            stopped = null
            end = {
              _tag: 'Requeued',
              cause: {
                _tag: 'BaseRed',
                runId: options.context.runId,
                headSha: onSha,
                base: asked.red.base,
                baseSha: asked.red.baseSha,
                command: asked.red.command,
                boundary: asked.red.boundary,
              },
            }
            break
          }
        }
        if (
          yield* routing({ _tag: 'BaseMoved', paths: null, fromSha, toSha }, null, { findings: [], evidence: '' }, null)
        )
          continue
        break
      }
      // **A granted conflict round gets the same pre-merge** (#1120), once, before the
      // continuation's first `implement`. An old wait without a base sha keeps the brief
      // that tells the agent to merge.
      if (at === 'implement' && options.from?.conflict !== undefined && !grantedConflictMerged) {
        grantedConflictMerged = true
        const asked = options.from.conflict
        const got: ConflictMergeAnswer =
          options.mergeForConflict === undefined
            ? { failed: 'this attempt was handed no way to merge the base in' }
            : yield* options.mergeForConflict(asked.baseSha)
        if ('failed' in got) {
          stopped = null
          end = conflictNotStarted(
            {
              _tag: 'MergeConflict',
              output: '',
              paths: [...asked.paths],
              baseSha: asked.baseSha,
              headSha: null,
            },
            got.failed,
          )
          break
        }
        // The review that passed before the round read `reviewedHead`; the merge is measured from it (#1274).
        if (options.from.reviewedHead !== undefined && reviewedSha === null && mergedSinceReview === null)
          mergedSinceReview = { reviewed: options.from.reviewedHead, base: asked.baseSha, overlap: [] }
        applyConflictMerge(asked.baseSha, got.conflicted)
      }
      // **A review's restore failed, so the tree is the reviewer's, not the head's** (#587, #1599). Whatever
      // runs next in this worktree resets first, or the attempt stops: never on a tree it did not leave.
      if (unrestored !== null) {
        const { said: sentence, failure: restoreFailure } = unrestored
        const back =
          options.resetToHead === undefined
            ? { failed: 'this attempt was handed no way to reset the worktree' }
            : yield* options.resetToHead()
        const problem = resetProblem(back)
        if (problem !== null) {
          const plain: StepDidNotFinish = {
            ending: 'did-not-finish',
            because: 'worktree-not-restored',
            at: null,
            detail: `the ${at} step did not start: ${sentence}; ${problem}`,
          }
          // A tree that could not be put back for a lasting reason is a person's, with the repair (0108 §24, #1690).
          // The restore's own failure is read first, but only if it warrants a person: a spent transient one must
          // not mask a reset failure that does. Either alone is enough.
          const resetFailure = 'failure' in back ? back.failure : undefined
          const why =
            restoreFailure !== undefined && needsAPerson(restoreFailure)
              ? restoreFailure
              : resetFailure !== undefined && needsAPerson(resetFailure)
                ? resetFailure
                : undefined
          const ending: StepDidNotFinish = {
            ...plain,
            ...(why !== undefined
              ? {
                  environment: {
                    said: `the ${at} step could not put the worktree back: ${why.row ?? sentence}`,
                    detail: `${sentence}; ${problem}`,
                    retries: why.retries,
                    repair: why.repair,
                  },
                }
              : {}),
          }
          record({ step: at, ending, results: [] })
          stopped = { step: at, ending }
          unanswered = true
          end = unansweredEnd(at, { runId: options.context.runId }, ending)
          break
        }
        unrestored = null
      }
      // The first visit of `from.step` after an account limit: the cut-off call's round, its dispatch suffix and
      // its recorded brief (#1205).
      const accountRerun = options.from?.redo
      // An answer continuation's count is carried like an account rerun's, so an automatic redo of the step keeps its suffix distinct (#1254).
      const accountRerunsSpent = accountRerun?.accountReruns ?? options.from?.answered?.accountReruns ?? 0
      const implementersVisit = afterCases && at === 'implement' && options.from?.answered !== undefined
      afterCases = false
      // **The implementer's visit begins where the cases agent left the tree** (#1812): measured from the asking step's
      // start, the cases agent's commit would satisfy the implementer's receipt and be taken for its work.
      const implementersStart = implementersVisit && options.headNow ? yield* options.headNow() : null
      const baseVisitContext: ActionContext =
        rerun !== null
          ? { ...rerun.context, rerun: stepRedosSpent + landingRetriesSpent + accountRerunsSpent }
          : implementersVisit
            ? {
                ...contextFor(),
                rerun: stepRedosSpent + landingRetriesSpent + options.from!.answered!.accountReruns,
                redo: {
                  why: 'answered',
                  startedAt: implementersStart ?? onSha,
                  head: onSha,
                  answered: options.from!.answered!.key,
                  answeredAfterCases: true as const,
                },
              }
            : accountRerun !== undefined && at === options.from?.step && !steps.some((visit) => visit.step === at)
              ? {
                  ...contextFor(),
                  round: accountRerun.for.round,
                  rerun: stepRedosSpent + landingRetriesSpent + accountRerun.accountReruns,
                  recorded: { name: accountRerun.for.name, prompt: accountRerun.prompt },
                  // The re-cut is already done: the worktree stands at `onSha`, the saved head (#1246).
                  redo: {
                    why: accountRerun.why,
                    startedAt: accountRerun.startedAt ?? onSha,
                    head: onSha,
                    ...(accountRerun.unread === undefined ? {} : { unread: accountRerun.unread }),
                    ...(accountRerun.refused === undefined ? {} : { refused: accountRerun.refused }),
                  },
                }
              : options.from?.answered !== undefined &&
                  at === options.from.step &&
                  !steps.some((visit) => visit.step === at)
                ? {
                    ...contextFor(),
                    rerun: stepRedosSpent + landingRetriesSpent + options.from.answered.accountReruns,
                    redo: {
                      why: 'answered',
                      startedAt: options.from.answered.startedAt ?? onSha,
                      head: onSha,
                      answered: options.from.answered.key,
                      ...(options.from.answered.cases === true ? { answeredCases: true as const } : {}),
                    },
                  }
                : contextFor()
      // **The visit of a round a judge split by line** (#1825): the next one owed, or the one a redo repeats. The
      // implementer's visit after the cases agent's begins where the cases agent left the tree, and so its receipt is
      // measured from there (#1812's reason, which holds unchanged).
      const lineVisit: LineVisit | null =
        at !== 'implement' ? null : rerun !== null ? lineVisitNow : (lineVisits.shift() ?? null)
      lineVisitNow = lineVisit
      const afterTheCasesAgent = lineVisit !== null && lineVisit.role === 'code' && steps.at(-1)?.step === 'implement'
      const lineStart = afterTheCasesAgent && options.headNow ? yield* options.headNow() : null
      const visitContext: ActionContext =
        lineVisit === null
          ? baseVisitContext
          : {
              ...baseVisitContext,
              ...(lineStart === null ? {} : { onSha: lineStart }),
              lineRound: lineVisit,
            }
      const visitedBefore: readonly StepReached[] = rerun === null ? [...steps] : rerun.reached
      // A recovered rerun carries what its `StepRedone` named, but only those that passed on the head this visit starts on.
      const recovered =
        recoveredCarry !== undefined && at === 'build'
          ? recoveredCarry.every((c) => c.fromSha === visitContext.onSha)
            ? recoveredCarry
            : undefined
          : undefined
      if (at === 'build') recoveredCarry = undefined
      const carriedNow = rerun?.carried ?? recovered
      rerun = null
      /**
       * **Once per spine visit, before the pipeline runs** (0120 §1,
       * `events.ts`'s own `StepStarted` doc). `claim` and `end` run outside this
       * loop (`claimStep`, `resolveEndActions`) and never reach here, and a
       * routing visit is built directly by `routeProposal`'s own `record()`
       * calls rather than through `runStep` — so neither gets one either.
       */
      const visiting = at
      let recordedStartedAt: string | undefined
      // The version this lap's `StepEnded` was appended at (#931), caught where it is emitted.
      const endedAt: { version: number | null } = { version: null }
      const reached = yield* runStep(
        spec,
        options,
        bodies,
        visitedBefore,
        {
          context: visitContext,
          // Nothing but `end` is told the outcome, because nothing but `end` runs
          // after it is known.
          outcome: null,
          ...(carriedNow === undefined ? {} : { carried: carriedNow }),
        },
        // Inside the step's span, so its interval covers the `StepEnded` write
        // and a refused append marks it (#791). **Exactly where the step's
        // plugins ran a verdicts pipeline** (`events.ts`'s own rule for
        // `StepEnded`) — `outcome` is `undefined` for a step with nothing
        // declared to judge, which never opened one.
        (visit) =>
          Effect.gen(function* () {
            const recorded = record(visit)
            const version =
              recorded.outcome === undefined
                ? undefined
                : yield* options.emit({
                    type: 'StepEnded',
                    data: { runId: options.context.runId, outcome: recorded.outcome },
                  })
            endedAt.version = typeof version === 'number' ? version : null
            return recorded
          }),
        // Inside the span too: the visit begins at the `StepStarted` write, and a
        // store that is slow to take it or refuses it is the step's time and
        // the step's failure (#791).
        Effect.gen(function* () {
          const actual = visitContext.redo?.startedAt ?? (options.headNow ? yield* options.headNow() : null)
          recordedStartedAt = actual ?? visitContext.onSha
          yield* options.emit({
            type: 'StepStarted',
            data: {
              runId: options.context.runId,
              step: visiting,
              round: visitContext.round ?? 0,
              startedAt: actual ?? visitContext.onSha,
              ...(visiting === 'implement' &&
              options.from?.step === 'implement' &&
              options.from.grantWait !== undefined &&
              !visitedBefore.some((v) => v.step === 'implement')
                ? { grant: options.from.grantWait }
                : {}),
              ...(lineVisit === null
                ? {}
                : {
                    lineRound: {
                      role: lineVisit.role,
                      lines: [...lineVisit.lines],
                      ...(lineVisit.ruled.length === 0 ? {} : { ruled: [...lineVisit.ruled] }),
                    },
                  }),
            },
          })
        }),
      )
      lastVisit = {
        context: visitContext,
        reached: visitedBefore,
        startedAt: recordedStartedAt,
        ...(reached.outcome === undefined ? {} : { outcome: reached.outcome }),
      }
      const unrestoredBy = reached.results.find((r) => r.restoreFailed !== undefined)
      unrestored =
        unrestoredBy?.restoreFailed === undefined
          ? null
          : {
              said: unrestoredBy.restoreFailed,
              ...(unrestoredBy.restoreFailure === undefined ? {} : { failure: unrestoredBy.restoreFailure }),
            }
      // Only a review that was actually read: an unreadable answer, a reviewer
      // that never ran or did not finish, or an action skipped before the agent
      // reached the head read nothing (#671). One reader is enough: a pipeline
      // stops at its first failed verdict, so later reviewers may never run.
      if (at === 'review') {
        const listed = options.recipe.steps.review
        const read = reached.results.some(
          (r, i) =>
            listed[i] !== undefined &&
            kindOfAction(listed[i]) === 'agent' &&
            (r.verdict === 'passed' || r.verdict === 'failed') &&
            r.unreadable !== true,
        )
        // A clipped read covered the first part of the diff only (#892): the head is
        // not one a later review may treat as read, or a defect in the unread tail
        // would be demoted as lying outside the fix delta.
        const clippedRead = reached.results.some((r) => r.clipped !== undefined)
        reviewRead = read
        // A check read no diff (#1251): it is no head a later review may treat as read.
        if (read && !clippedRead && checking === null) {
          reviewedSha = visitContext.onSha
          seededFromRefusal = false
          mergedSinceReview = null
          baselineApproved = false
        }
      }
      const ending = reached.ending
      if (ending.ending === 'routed') {
        // Unreachable: no body may answer `routed` any more (`theWorkflowsToSay`
        // already throws for it at `runStep`). Narrows `StepRouted` out of
        // `ending`'s type for the rest of the lap, the way `StepReport` is
        // defined to exclude it.
        throw new Error(`"${at}" answered "routed", which no body may do since #462`)
      }

      // **#467: the pass acts on `nextOf`'s answer** (0120 §4) rather than on
      // `ARRIVE_AT_THE_ROUTER`/`goesToTheRouter`'s own branches — asked wherever
      // asking it cannot throw by construction. `claim` is never `at` here (it
      // ran before this walk started, through `claimStep`), and a `merge` whose
      // plugins never reached a deciding action (`decidingAction === null`) is
      // the one case `nextOf`'s own doc says throws (`attempt-next.ts:111-113`) —
      // excluded here rather than caught, so an empty `merge:` list keeps
      // today's ending too.
      const outcome = reached.outcome
      // Not `reported`: that is null when `review` passes carrying findings, whose
      // `StepEnded` is still the one the proposal came from.
      const decided = outcome === undefined ? null : decidingAction(outcome)
      const ended =
        endedAt.version !== null && decided !== null ? { version: endedAt.version, action: decided.name } : null
      let next: AttemptNext | null = null
      if (outcome !== undefined && decidingAction(outcome) !== null) {
        try {
          // #1827: an agent disputing its line of a split round is its own proposal, read with the visit's role as the log has it.
          next = nextOfIn(
            outcome,
            { runId: options.context.runId },
            lineVisit === null ? null : { role: lineVisit.role, lines: lineVisit.lines, output: lineVisit.output },
            plainRedOutput,
          )
        } catch (error) {
          // Any `ImpossibleOutcomeError` that still escapes takes `end` with it
          // otherwise, and `end` is the one guarantee `threw` exists to keep —
          // see `runStep`'s own catch, which this mirrors for the same reason.
          stopped = { step: at, ending: threw(spec, error) }
          unanswered = true
          end = unansweredEnd(at, { runId: options.context.runId }, stopped.ending)
          break
        }
      }

      // **A body's own `asked`, built into a `Propose{InputNeeded}` by the shell
      // itself** (`#462`): `design` and `implement` are the two bodies that can
      // ask after plugins that cleared trivially (`next === null`, no deciding
      // action to read) or cleared for real (`next._tag === 'Advance'`), and
      // 0058 §3c's *that step again, stating its assumption* is still
      // `proposed`'s to answer either way.
      if ((next === null || next._tag === 'Advance') && ending.ending === 'asked') {
        const from = at as 'design' | 'implement'
        const proposal: Proposal =
          ending.questions !== undefined && ending.questions.length > 0
            ? { _tag: 'InputNeeded', from, questions: [...ending.questions] }
            : { _tag: 'InputNeeded', from, questions: [], said: ending.detail }
        if (yield* routing(proposal, { step: at, ending }, whatArrived(reached), ended)) continue
        break
      }

      // **A check that cleared ends the walk** (#1251, 0108 §21): nothing is built, proposed or merged. A split
      // parent is `satisfied` at once; any other ticket waits for a person to confirm. A review that did not read
      // anything (none declared, or none that answered) checked nothing, and a person is the floor.
      if (
        checking !== null &&
        at === 'review' &&
        ending.ending === 'passed' &&
        (next === null || next._tag === 'Advance')
      ) {
        const c = checking
        stopped = null
        if (!reviewRead) {
          end = {
            _tag: 'WaitOnPerson',
            reason: {
              _tag: 'ProposedEscalated',
              run: { runId: options.context.runId },
              proposal: { _tag: 'AlreadyDone', items: [...c.items], baseSha: c.baseSha, bodyVersion: c.bodyVersion },
              because: {
                _tag: 'JudgeHandedOver',
                why: 'no reviewer answered at review, so the declared evidence was not checked',
              },
            },
          }
        } else if (options.splitParent === true) {
          end = { _tag: 'Satisfied', baseSha: c.baseSha, bodyVersion: c.bodyVersion, items: [...c.items] }
        } else {
          end = {
            _tag: 'WaitOnPerson',
            reason: {
              _tag: 'SatisfiedUnconfirmed',
              run: { runId: options.context.runId },
              baseSha: c.baseSha,
              bodyVersion: c.bodyVersion,
              items: [...c.items],
              reading:
                (outcome === undefined ? null : reviewSummaryOf(outcome)?.summary) ??
                'the reviewer gave no per-item reading; its answer cleared every item against the evidence above',
            },
          }
        }
        break
      }

      // **The cases agent's visit is done: the implementer's is next** (#1812), on the same step and never beside it.
      if (
        at === 'implement' &&
        implementersTurn &&
        ending.ending === 'passed' &&
        (next === null || next._tag === 'Advance')
      ) {
        implementersTurn = false
        afterCases = true
        continue
      }
      // **The same hand-off for a round a judge split** (#1825): the implementer's visit follows the cases agent's.
      if (
        at === 'implement' &&
        lineVisits.length > 0 &&
        ending.ending === 'passed' &&
        (next === null || next._tag === 'Advance')
      ) {
        continue
      }

      if (next === null) {
        // Today's ending decides — a `merge` with no deciding action (an empty
        // `merge:` list, which the pipeline always passes) is the one case this
        // still reaches on the way through; anything that did not pass here has
        // nothing for `nextOf` to read at all.
        if (ending.ending === 'passed') {
          at = nextStep(at)
          continue
        }
        stopped = { step: at, ending }
        unanswered = true
        end = unansweredEnd(at, { runId: options.context.runId }, ending)
        break
      }

      if (next._tag === 'Advance' || next._tag === 'Landed') {
        // A body that threw or answered `never-ran` on its own (`proposed`'s
        // judge) stops the pass exactly as it does today.
        if (ending.ending !== 'passed') {
          stopped = { step: at, ending }
          unanswered = true
          end = unansweredEnd(at, { runId: options.context.runId }, ending)
          break
        }
        if (next._tag === 'Landed') landed = next.integrated
        at = nextStep(at)
        continue
      }

      if (next._tag === 'Propose') {
        // **Every `Propose` routes, whatever the visit's ending** (`#462`,
        // deleting the old `ending.ending === 'passed'` walk-on that discarded
        // `review`'s own `Propose` and re-derived it one step later). `reported`
        // is null only for that one case — `review` passing on its own way
        // through, carrying findings above the bar — which is the one `Propose`
        // with nothing of its own to report (0058 §3b).
        const reported = ending.ending === 'passed' ? null : { step: at, ending }
        if (yield* routing(next.proposal, reported, whatArrived(reached), ended)) continue
        break
      }

      if (next._tag === 'WaitOnPerson') {
        // `AgentCrashed` and `SignoffRequired` are the only two left here
        // (`#472`): every other fall-short is a `Propose` now, handled by the
        // branch above. No router visit for either — `conduct.ts` (`#466`) reads
        // `next.reason` directly.
        //
        // **Except a crash** (0108 §12, #1201, #1249): any crash but the account's limit is redone
        // in place, with what it was handed. The count is on the stream before the wait, so a daemon
        // that dies during it has spent the retry.
        const reason = next.reason
        if (reason._tag === 'AgentCrashed' && (at === 'design' || at === 'implement' || at === 'review')) {
          // An `implement` that declared nothing usable is `AgentFailed` (#1250): redone by its
          // own rule, whatever words the agent ended on — they are not a runtime's error text.
          const failed =
            decided !== null &&
            decided.yields === 'commit' &&
            decided.result._tag === 'Completed' &&
            decided.result.outcome?._tag === 'AgentFailed'
          const unread =
            failed && decided?.result._tag === 'Completed' && decided.result.outcome?._tag === 'AgentFailed'
              ? decided.result.outcome.said
              : undefined
          const refused =
            failed && decided?.result._tag === 'Completed' && decided.result.outcome?._tag === 'AgentFailed'
              ? decided.result.outcome.refused
              : undefined
          const again = failed
            ? (() => {
                const redo = redoAgentFailed(stepRedosSpent)
                return redo === null ? null : { wait: redo.wait, expected: false }
              })()
            : rerunInPlace(reason.cause, reason.detail, stepRedosSpent)
          if (again !== null) {
            const retry = stepRedosSpent + 1
            const redone = yield* redoStep({
              step: at,
              visit: { context: visitContext, reached: visitedBefore, startedAt: recordedStartedAt },
              retry,
              said: unread ?? reason.detail,
              ...(unread === undefined ? {} : { unread }),
              ...(refused === undefined ? {} : { refused }),
              why: failed
                ? `the agent did not finish: ${reason.detail}`
                : again.expected
                  ? `a transient API error: ${reason.detail}`
                  : `a crash no rule recognises: ${reason.detail}`,
              cause: failed ? 'agent-did-not-finish' : again.expected ? 'transient' : 'crash',
              wait: waitFor(retry),
            })
            if (redone) continue
            break
          }
        }
        stopped = { step: at, ending }
        end = next
        break
      }

      // `next._tag === 'Requeued'`. `NeverStarted` is the only cause `nextOf`
      // gives a step's own ending — a `Restart` is a *route*'s to spend (0120
      // §3), never a step's.
      stopped = { step: at, ending }
      end = next
      break
    }

    // **`end` runs on every ending and cannot refuse** (0058 §3) — nothing can be
    // stopped once a merge has landed, and nothing can be left unfinished because
    // the pass stopped early either. A point that fires on *any* terminal outcome
    // cannot live on one of the paths that reaches one (`end-step.ts`), so it is
    // here, once, after the walk, whichever of the four ways the walk ended.
    //
    // `end` is already set on every path that broke out of the loop; walking
    // off the end of it (the spine passed every step) is the one case that
    // still needs one built here, off whether `merge` actually landed something
    // (`landed`, the last `Landed` visit's own `integrated`) or not — the row
    // "a recipe that declares something *else* at `merge`" (`conduct.ts`) is
    // exactly `landed === null` reaching this line.
    const settled: AttemptEnd =
      end ??
      (landed === null
        ? { _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope: REQUEUE_THIS_ITEM } }
        : { _tag: 'Landed', integrated: landed })
    const outcome = outcomeOf(settled)
    record(
      yield* runStep(SPEC.end, options, bodies, [...steps], {
        context: contextFor(),
        outcome,
      }),
    )

    return { steps, stopped, unanswered, routes, end: settled }
  })
}

/**
 * **`claim`, run before the walk and never inside it** (0120 §6, `#463`):
 * the one step whose body has nothing to route or requeue, so `runAttempt`'s
 * own terminal, `AttemptEnd`, has no row for it. `conduct.ts` calls this first,
 * reads `.ending` itself — `passed`, or one of the three declines
 * (`passed-over`, `not-claimed`, `claim-unconfirmed`) — and calls `runAttempt`
 * only once it answered `passed`.
 *
 * `runStep(SPEC.claim, …)` exactly, with `[]` for `reached` (nothing has run
 * yet) and the same context a claim visit was handed when it was still the
 * walk's own first lap — `onSha` unmoved, `round: 0`, `recheck` from the
 * caller and nothing else, because nothing has been refused yet.
 */
export function claimStepEffect(options: AttemptPortOptions): Effect.Effect<StepReached> {
  const bodies = options.bodies ?? NOT_BUILT_YET
  return runStep(SPEC.claim, options, bodies, [], {
    context: { ...options.context, round: 0, recheck: options.context.recheck ?? [] },
    outcome: null,
  })
}

/**
 * **A stop `nextOf` never classified** — it threw, or a visit ended some way
 * other than `passed` with no deciding action at all for it to read
 * (`decidingAction(outcome) === null`, or no `outcome` at all). `end` cannot
 * be skipped over this (0058 §3), so the walk forces a `AttemptEnd` anyway:
 * `never-ran` is the account-wide wall every other `NeverStarted` dispatch
 * already requeues on (0031 §3); anything else is reported as a crash, except a `did-not-finish` that carries
 * `environment` (a tree that could not be put back for a lasting reason), which is the `EnvironmentFailed`
 * wait with its repair (#1690), so a
 * person is told rather than the pass vanishing with nothing on the log.
 *
 * **Lossy on purpose.** `AgentCrashed`'s own `detail` is this ending's
 * sentence and nothing finer — the real ending survives on `AttemptOver.stopped`
 * regardless, which is what `conduct.ts` reads instead of
 * `end.reason` wherever `AttemptOver.unanswered` says this function built the
 * answer rather than `nextOf`.
 */
function unansweredEnd(step: Step, run: AttemptRef, ending: StepReport): AttemptEnd {
  if (ending.ending === 'never-ran') {
    return { _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope: 'conductor' } }
  }
  // A tree that could not be put back for a lasting reason is the environment's, not the agent's (#1690): a
  // person is offered it with the repair, and no judge is (the cases' environment is the operator's, recipe.ts).
  if (ending.ending === 'did-not-finish' && ending.environment !== undefined) {
    return {
      _tag: 'WaitOnPerson',
      reason: {
        _tag: 'ProposedEscalated',
        run,
        proposal: { _tag: 'EnvironmentFailed', from: step, ...ending.environment },
        because: { _tag: 'NotAsked' },
      },
    }
  }
  return {
    _tag: 'WaitOnPerson',
    reason: {
      _tag: 'AgentCrashed',
      run,
      // The walk never reaches here at `claim`, which it does not visit, or
      // at `end`, which exits the loop (`at !== 'end'`) before this runs —
      // the loop's own type cannot see either exclusion, so it is asserted.
      step: step as Exclude<Step, 'claim' | 'end'>,
      cause: 'crash',
      detail: detailOf(ending),
    },
  }
}

/** What a step said when it did not pass, in the words a person reads (0043). */
function detailOf(ending: StepEnding): string {
  if ('detail' in ending) return ending.detail
  return 'question' in ending ? ending.question : ending.ending
}

/**
 * The two things a visit is handed that depend on *how far the walk has got*
 * rather than on which step it is.
 *
 * Computed by `runAttempt` alone, because neither is derivable inside `runStep`:
 * `outcome` needs where the pass rested, and `context` needs the head the walk
 * has reached, the round it is in and what that round was bought on.
 *
 * **`arriving`/`offering` left with `#462`'s routing move** — every visit
 * `runStep` runs is a spine visit now, since a routing visit is built
 * directly by `runAttempt` (`routeProposal`'s own `record()` calls) rather than
 * through a second call to this step's body.
 */
interface Reaching {
  /**
   * This visit's context — `contextFor()`, and never `options.context`.
   *
   * A visit is judged against a head, in a round, about findings, and all three
   * move: the one a caller handed in is the base the walk started from.
   */
  readonly context: ActionContext
  readonly outcome: TerminalOutcome | null
  /** `run:` checks recorded as passed instead of run, on a `build` rerun an acceptance ruling bought (#1919). */
  readonly carried?: readonly { readonly name: string; readonly evidence: string; readonly fromSha: string }[]
}

/** A `run:` check that passed on `onSha` in the visit being redone: what a rerun may carry rather than run (#1919). */
interface CarriedCheck {
  readonly name: string
  readonly evidence: string
  readonly onSha: string
}

/**
 * The checks of a visit's outcome a rerun may carry (#1919): `run:` actions that completed and were accepted — the
 * passed cell. Not a waived one, one never reached, a refusal, or a red-then-green that was not let through.
 */
function passedChecksOf(outcome: StepOutcome | undefined): readonly CarriedCheck[] {
  return (outcome?.actions ?? []).flatMap((a) =>
    a.plugin === 'run' &&
    a.yields === 'verdict' &&
    a.result._tag === 'Completed' &&
    a.result.assessment.verdict === 'accepted'
      ? [{ name: a.name, evidence: a.evidence, onSha: a.onSha }]
      : [],
  )
}

/**
 * Every finding a lap's plugins raised, in visit order.
 *
 * What one round was bought on, which is what the next round's agents are asked
 * about (0038 §2). It is read off the visits rather than off the log, for the
 * reason `StepReached.results` exists at all: the pass is holding the sentence
 * in memory, and reading it back would be a second source of truth for it.
 */
function findingsIn(lap: readonly StepReached[]): readonly ActionFinding[] {
  return lap.flatMap((visit) => visit.results.flatMap((result) => result.findings))
}

/**
 * **What `design` drafted, for the step that works from it** — and `NO_DESIGN`
 * where it drafted nothing.
 *
 * Read off the `design` step's own visit rather than off a variable somebody
 * carried, for `findingsIn`'s reason: the pass is holding it in memory and a
 * second place to keep it is a second place for it to be wrong. It was
 * `bodiesFor`'s until `#266`, and moved here when `implement`'s body emptied —
 * the only reader is a plugin now, and a plugin is handed the context.
 *
 * **The last `design` visit and not the first**: a pass routed back through it
 * would have a second document, and the one to work from is the one the round
 * was bought for — with the locator that came with *that* document, because the
 * two were made by one action and a pass holding the second draft beside the
 * first draft's location would be pointing `implement` at the wrong copy
 * (`#297`).
 *
 * `NO_DESIGN` rather than a bare `""` since `#297`, and it is the same brief:
 * this step is where *drafted nothing* and *never ran* stop being distinguished,
 * because `implement` works from the issue either way (0058 §3). The
 * distinction survives on the ending, where the card is rendered from.
 */
function designOn(reached: readonly StepReached[]): TheDesign {
  const drafted = reached.filter((visit) => visit.step === 'design').at(-1)
  return drafted?.ending.ending === 'passed' ? (drafted.ending.design ?? NO_DESIGN) : NO_DESIGN
}

/**
 * **Why the pass is at this step a second time, read off the visits** — or
 * `null`, which is every visit on the way through.
 *
 * The route is the last visit when a step is re-entered: `runAttempt` records
 * `proposed`'s decision and then walks straight into the step it chose. The
 * question is the visit before that one, and only where *this* step asked it — a
 * route back to `implement` from a `build` that refused carries findings rather
 * than a question, and `ActionContext.recheck` is where those are.
 *
 * `bodiesFor`'s until `#266`, and here for `designOn`'s reason.
 */
/**
 * **The visits owed to a fix round a judge split by line** (#1825, 0108 §25), in order: the cases agent's where any
 * line is the cases', and the implementer's where any is the code's. Each is sent back with the refusal's text cut to its
 * own lines and the judge's reason for each; a `flaky` line goes to neither (the round's own `build` is its rerun).
 */
/** A split round a stop cut off (#1825): the cut-off visit's owner, the judge's whole answer and the refusal it read. */
export interface ResumedLineRound {
  readonly role: 'code' | 'cases'
  readonly lines: readonly {
    readonly line: number
    readonly cause: 'code' | 'cases' | 'tooling' | 'flaky'
    readonly why: string
  }[]
  readonly output: string
  /** The keys of the lines ruled a second time, which a continuation takes from the log (#1827); none on a first ruling. */
  readonly ruled?: readonly string[]
}

/** One visit of a split round: whose it is, the brief it is sent with, and the judge's whole answer it came from. */
interface LineVisit {
  readonly role: 'code' | 'cases'
  /** The red text the judge's answer was about, which a dispute of this visit's lines carries on (#1827). */
  readonly output: string
  /** The keys of the lines this visit's answer ruled a second time (#1827): recorded on the visit's `StepStarted`. */
  readonly ruled: readonly string[]
  readonly again: SentBack
  readonly lines: readonly {
    readonly line: number
    readonly cause: 'code' | 'cases' | 'tooling' | 'flaky'
    readonly why: string
  }[]
}

function visitsOfLines(
  output: string,
  lines: readonly {
    readonly line: number
    readonly cause: 'code' | 'cases' | 'tooling' | 'flaky'
    readonly why: string
  }[],
  base: SentBack | null,
  ruled: readonly string[] = [],
): LineVisit[] {
  if (base === null) return []
  const brief = (role: 'code' | 'cases', own: typeof lines): LineVisit => {
    const kept = keepEvidenceLines(output, new Set(own.map((l) => l.line)))
    const lead =
      role === 'code'
        ? "A judge read each of these failed lines as the code's, and the cases as right: change the code, not the cases."
        : "A judge read each of these failed lines as the cases' fault: review the cases, and what each sentence was translated to, first."
    // #1827: the judge was told the objection and ruled a second time; a line disputed again goes to a person.
    const again =
      ruled.length > 0
        ? "\n\nThis is the judge's second ruling, made with the objection of the agent first given these lines in front of it. A line disputed after it goes to a person, whatever the judge would say."
        : ''
    const detail = `${kept}\n\n${lead} Its reasons:\n${own.map((l) => `- line ${l.line}: ${l.why}`).join('\n')}${again}`
    const { verifyRed: _verifyRed, ...rest } = base
    return {
      role,
      lines,
      output,
      ruled,
      again: {
        ...rest,
        printed: { ...(base.printed ?? { step: 'build' as const }), detail },
        ...(role === 'cases' ? { verifyRed: true as const } : {}),
      },
    }
  }
  const cases = lines.filter((l) => l.cause === 'cases')
  const code = lines.filter((l) => l.cause === 'code')
  return [...(cases.length > 0 ? [brief('cases', cases)] : []), ...(code.length > 0 ? [brief('code', code)] : [])]
}

function sentBackTo(step: Step, reached: readonly StepReached[]): SentBack | null {
  const judged = reached.at(-1)
  if (judged === undefined || judged.step !== 'proposed') return null
  const route = judged.ending
  if (route.ending !== 'routed' || route.to !== step) return null
  const arrived = reached.at(-2)
  const asked =
    arrived !== undefined && arrived.step === step && arrived.ending.ending === 'asked' ? arrived.ending.detail : null
  // And what it printed, where that is not the question `asked` already holds.
  // The evidence the judge weighed is on the arriving visit's ending, and this
  // is the only thing that carries it as far as the agent buying the round:
  // `context.recheck` is empty on a mechanical route, because a command's
  // refusal raises no findings.
  const printed =
    asked === null && arrived !== undefined && 'detail' in arrived.ending && arrived.ending.detail !== ''
      ? {
          step: arrived.step,
          detail: arrived.ending.detail,
          ...(arrived.step === 'merge' && arrived.ending.ending === 'refused' && arrived.ending.because !== undefined
            ? { because: arrived.ending.because }
            : {}),
        }
      : null
  // #1199, #1250, #1277: a round the fixer declared `Disputed`, which a judge overruled — what it
  // said, finding by finding. A first visit is excluded by `decideImplementOutcome`, which refuses a
  // `Disputed` with nothing offered, and not by the round: a conflict round runs at round 0.
  const objection =
    arrived !== undefined &&
    arrived.step === 'implement' &&
    step === 'implement' &&
    asked === null &&
    arrived.outcome !== undefined
      ? disputedOf(arrived.outcome)
      : null
  // #1714: a round bought by a red `verify:` — the `build` visit's deciding action is the `verify` plugin, which
  // runs after the `run:` checks, so a red `run:` stops `build` before it. The cases agent reviews the cases in it.
  const verifyRed =
    step === 'implement' && arrived !== undefined && arrived.outcome !== undefined && stoppedByVerify(arrived.outcome)
  return {
    why: route.why,
    asked,
    printed,
    ...(objection === null ? {} : { objection }),
    ...(verifyRed ? { verifyRed: true as const } : {}),
  }
}

/**
 * One step visit as a span (#791) — `step claim`, `step <name>` and `step end`
 * come through here, except that `end`'s span is made where its actions run
 * (`tellGitHubAbout`, `tell.ts`) — here it would measure resolving them and
 * not doing them. Its status is `ERROR` when the
 * step refused, failed or never ran, with no message; the round is the only
 * attribute. A routing arrival at `proposed` is built by `runAttempt` and never
 * reaches here, and no action runs there.
 */
function runStep(
  spec: StepSpec,
  options: AttemptPortOptions,
  bodies: StepBodies,
  reached: readonly StepReached[],
  reaching: Reaching,
  /** Runs inside the span, after the body: the write that ends the visit. */
  finish: (visit: StepReached) => Effect.Effect<StepReached> = (visit) => Effect.succeed(visit),
  /** Runs inside the span, before the body: the write that begins the visit. */
  begin: Effect.Effect<void> = Effect.void,
): Effect.Effect<StepReached> {
  if (spec.step === 'end') return Effect.flatMap(runStepBody(spec, options, bodies, reached, reaching), finish)
  return inStepSpan(
    `step ${spec.step}`,
    reaching.context.round ?? 0,
    Effect.gen(function* () {
      yield* begin
      const visit = yield* runStepBody(spec, options, bodies, reached, reaching)
      return yield* finish(visit)
    }),
  )
}

/**
 * An Effect span for a step's visit or the router's (#791). `onExit` comes before
 * `withSpan` so the annotation lands on this span and not the one above it; a
 * failed child reaches its parent through `telemetry.ts`.
 */
function inStepSpan<A>(name: string, round: number, body: Effect.Effect<A>): Effect.Effect<A> {
  return body.pipe(
    Effect.onExit((exit) => (Exit.isFailure(exit) ? Effect.annotateCurrentSpan(FAILED, true) : Effect.void)),
    Effect.withSpan(name, { attributes: { 'lingtai.round': round } }, { captureStackTrace: false }),
  )
}

/**
 * One visit: its plugins, then its own work.
 *
 * Its plugins first because that is the order a refusal needs — at `prepared`
 * the install *is* the step, and a body asked to route on a refusal that had
 * not happened yet would be routing on nothing. A body is therefore called only
 * when the step's plugins passed, and never called at all is not a case: every
 * step's plugins either pass or end the visit.
 *
 * **And it does not throw.** Whatever a body, an `actionsAt` or a workflow
 * assertion raises comes back as an ending, because the one thing that must
 * survive every way a step can go wrong is the pass reaching `end` — see
 * `threw` below.
 */
function runStepBody(
  spec: StepSpec,
  options: AttemptPortOptions,
  bodies: StepBodies,
  reached: readonly StepReached[],
  reaching: Reaching,
): Effect.Effect<StepReached> {
  return Effect.suspend(() => runVisit(spec, options, bodies, reached, reaching))
}

function runVisit(
  spec: StepSpec,
  options: AttemptPortOptions,
  bodies: StepBodies,
  reached: readonly StepReached[],
  reaching: Reaching,
): Effect.Effect<StepReached> {
  const actions = options.recipe.steps[spec.step]
  let results: readonly ActionOutcome[] = []
  /**
   * **The step's own `StepOutcome`, kept beside `results`** (`#466`) — set
   * only where a pipeline ran (`spec.plugins === 'verdicts' && reaching
   * .arriving === null`), and carried onto every return below it, including a
   * body that then threw: the plugins' own verdicts do not stop being true
   * because the step's body failed afterwards. Absent at a routing arrival
   * and at `end`, whose plugins are never a `runActionPipeline`.
   */
  let outcome: StepOutcome | undefined
  /**
   * **Where the step's plugins left the worktree, kept across the body** (`#268`).
   *
   * A body owns the outcome rules and says which ending an answer is; *the tree
   * moved to here* is not one of those, and `admit`'s body is empty. So the fact
   * survives the body rather than being replaced by it, and a body that reports a
   * head of its own wins — `implement`'s does, and its commit is later than
   * anything its plugins could have said.
   */
  let leftTheTreeAt: LeftTheTreeAt = {}
  /**
   * **What the step's plugins drafted, kept across the body** (`#265`).
   *
   * `leftTheTreeAt`'s sibling and kept for its reason: `design`'s body is empty
   * since this ticket, so a document that did not survive the body would not
   * survive at all. No body reports one of its own, so unlike `head` there is
   * nothing for a body to win against — the spread below puts it on the ending a
   * passing body returned.
   */
  let wroteTheDesign: WroteTheDesign = {}

  // Declared outside the generator, so the catch below reports what the step had
  // already learned (`outcome` above all) when the body then threw.
  const visit = Effect.gen(function* () {
    // The fiber's services, taken here so the actions' promise port runs in this
    // step's span (#791). `runPromiseWith` is not counted by the ratchet.
    const emitAsPromise = emitAsPromiseWith(options.emit, yield* Effect.context<never>())
    // Every visit `runStep` runs is a spine visit since `#462` — a routing
    // visit is built directly by `runAttempt` and never reaches here.
    if (spec.plugins === 'verdicts') {
      // Hoisted so the same list goes to the pipeline and to `outcomeOf`
      // (`#466`): `result.results[i]` belongs to `pipelineActions[i]`, and a
      // second call to `actionsAt` is not a guarantee that it returns the
      // same actions in the same order twice.
      /**
       * **Only `options.from.step`'s own first visit** (`AttemptOptions.from`'s
       * own doc) — `reached` already carries every visit this walk has made,
       * so a step that appears there has been visited before and a fix round
       * sending the pass back through it is not the visit the approval named.
       */
      const firstVisitOfFrom = options.from?.step === spec.step && !reached.some((visit) => visit.step === spec.step)
      const waived = firstVisitOfFrom ? options.from?.waive : undefined
      const readClippedAt = firstVisitOfFrom ? options.from?.readClipped?.onSha : undefined
      const readClippedKept = firstVisitOfFrom ? options.from?.readClipped?.kept : undefined
      /** Why this step is run a second time, if it is: a fix round, or a first run an account limit cut off. */
      const again =
        spec.step === 'implement' && reaching.context.lineRound !== undefined
          ? reaching.context.lineRound.again
          : spec.step === 'implement' &&
              options.from?.step === 'implement' &&
              !reached.some((visit) => visit.step === 'implement') &&
              options.from.grant
            ? options.from.grant
            : // An account-resumed fixer is a fix round, not a first implementation (#1205): its dispatch
              // id and its spend are the round's.
              spec.step === 'implement' &&
                firstVisitOfFrom &&
                options.from?.redo !== undefined &&
                options.from.redo.for.round > 0
              ? {
                  why: 'a fixing run an account limit cut off, run again',
                  asked: null,
                  printed: null,
                  // #1714: a round a red `verify:` bought still owes the cases agent's review, and this process has
                  // no visit list to read that off, so the continuation carried it.
                  ...(options.from.redo.verifyRed === true ? { verifyRed: true as const } : {}),
                }
              : sentBackTo(spec.step, reached)
      /**
       * **The cases agent does not run in a fix round** (#1752): an `implement` with `again` set is the round, and
       * the cases it would write were written, or refused, by the first run. A redo of the first `implement` has no
       * `again`, so it runs both. **Except in a round bought by a red `verify:`** (#1714), where it reviews the cases
       * after the fixer. A round a person granted (`options.from.grant`) carries only the criterion's text, so it
       * cannot be tied to a `verify:` red and runs the fixer alone. Filtered here, where the list is hoisted, so
       * `results[i]` still belongs to `pipelineActions[i]`.
       */
      const pipelineActions = options
        .actionsAt(spec.step, actions)
        .filter(
          (action) =>
            !(spec.step === 'implement' && again !== null && again.verifyRed !== true && action.kind === 'acceptance'),
        )
        // **An answer that changes the cases runs the cases agent alone** (#1812): the implementer may not edit them.
        // And where the answers are mixed, the implementer's visit after it runs without the cases agent.
        .filter(
          (action) =>
            !(
              spec.step === 'implement' &&
              reaching.context.redo?.answeredCases === true &&
              action.kind !== 'acceptance'
            ),
        )
        .filter(
          (action) =>
            !(
              spec.step === 'implement' &&
              reaching.context.redo?.answeredAfterCases === true &&
              action.kind === 'acceptance'
            ),
        )
        // **A round a judge split by line** (#1825): the cases agent's visit runs the cases agent alone, and the
        // implementer's runs without it (the first filter above already drops it where `verifyRed` is not set).
        .filter(
          (action) =>
            !(
              spec.step === 'implement' &&
              reaching.context.lineRound?.role === 'cases' &&
              action.kind !== 'acceptance'
            ),
        )
      // Called here, inside the step's span, so the context it captures is this step's.
      // A routing judge is dispatched under `proposed` between visits and never drains what it was refused:
      // discard that, so the read after this visit's actions is this visit's own (#1157).
      options.sandboxAt?.(spec.step)
      const result = yield* runActionPipelineEffect({
        step: spec.step,
        actions: pipelineActions,
        // A passed review whose restore failed: reset here, so a second reviewer reads the head and not the leftovers.
        putBack: () =>
          Effect.gen(function* () {
            if (options.resetToHead === undefined) return 'this attempt was handed no way to reset the worktree'
            return resetProblemAt(reaching.context.onSha, yield* options.resetToHead())
          }),
        ...(waived === undefined ? {} : { waived }),
        ...(readClippedKept === undefined ? {} : { kept: readClippedKept }),
        ...(reaching.carried === undefined ? {} : { carried: reaching.carried }),
        /**
         * **The two facts a plugin cannot read off `onSha`** (`#266`).
         *
         * `design` is what the step before this one drafted and `again` is why
         * this step is being run a second time, and both are reduces over the visit
         * list — which the pipeline has no way to see. They are added here rather
         * than in `contextFor` because one of them is per-step: *sent back to
         * `implement`* and *sent back to `build`* are different answers on the
         * same lap.
         *
         * Every kind is handed them and one kind reads them, exactly as `recheck`
         * is: a `run:` at `build` re-runs unchanged, because a build does not need
         * to be told what the judge said.
         */
        context: {
          ...reaching.context,
          ...(readClippedAt === undefined ? {} : { readClippedAt }),
          design: designOn(reached),
          again,
        },
        emit: emitAsPromise,
        ...(options.recordPrompt === undefined ? {} : { recordPrompt: options.recordPrompt }),
      })
      // Carried out whatever the step then did, because the verdicts are what a
      // later body routes on and a refusal's are the ones it most needs: a
      // `proposed` handed only *`build` refused* cannot tell a findings-bearing
      // refusal that buys a fix round from one that has nothing to fix.
      //
      // Assigned before the body runs, so a body that throws still reports what
      // its own plugins said.
      results = result.results
      leftTheTreeAt = headFrom(result)
      wroteTheDesign = designFrom(result)
      const read = options.sandboxAt?.(spec.step)
      // Under `required: true` a sandbox lost mid-pass goes to a person. Under `required: false` it routes as
      // today: 0127 §14's *later runs go ahead unsandboxed, each marked* is not built here.
      const lost =
        options.recipe.sandbox?.required === true
          ? result.results.find((r) => r.sandboxUnavailable !== undefined)?.sandboxUnavailable
          : undefined
      const sandbox =
        read?.refused === undefined && lost === undefined
          ? undefined
          : {
              ...(read?.refused === undefined ? {} : { refused: read.refused }),
              ...(lost === undefined ? {} : { unavailable: lost }),
            }
      outcome = {
        ...stepOutcomeOf(spec.step, reaching.context.round ?? 0, reaching.context.onSha, pipelineActions, result),
        ...(sandbox === undefined ? {} : { sandbox }),
      }
      const ending = endingOf(spec, result)
      // Not `continue`, and not a swallowed failure: a step whose plugins did
      // not pass has ended, and the body does not run.
      if (ending.ending !== 'passed') {
        // The head the step's plugins left survives a non-passing ending too (#1250): a round that
        // committed partial work and then declared `Disputed` or `AgentFailed` moved the tree, and the
        // walk's `onSha` must follow it, or the next round is compared against a stale start.
        return { step: spec.step, ending: { ...leftTheTreeAt, ...ending } as typeof ending, results, outcome }
      }
    }

    // The cast is the price of `StepBodies` being keyed by the literal step:
    // read at `bodies[spec.step]` with `spec.step: Step` it is a union of ten
    // function types, and calling a union wants the intersection of their
    // parameters. `EndingAt<Step>` distributes to `StepEnding`, so what comes
    // back is checked by `theWorkflowsToSay` on the line below rather than by
    // the compiler.
    const body = bodies[spec.step] as StepBody<Step>
    const ending = yield* body({
      step: spec.step,
      actions,
      refuses: spec.refuses,
      reached,
      // `StepWork<Step>`'s one conditional field distributes over the whole
      // union, so it widens to both of its branches — `TerminalOutcome |
      // null` — and `Reaching` carries a field assignable to it, so it needs
      // no cast.
      outcome: reaching.outcome,
      context: reaching.context,
      emit: emitAsPromise,
    })
    return {
      step: spec.step,
      ending: theWorkflowsToSay(spec, { ...leftTheTreeAt, ...wroteTheDesign, ...ending }),
      results,
      outcome,
    }
  })
  // **A defect is a verdict and an interruption is not** (#1053). `Effect.catchDefect`
  // would recover a cause that also carries an interrupt, turning a drain into
  // *did-not-finish: threw*; so the interrupt is looked for first and passes through
  // untouched. Every error channel here is `never`, so what is left is a defect.
  return Effect.exit(visit).pipe(
    Effect.flatMap((exit) => {
      if (exit._tag === 'Success') return Effect.succeed(exit.value)
      if (Cause.hasInterrupts(exit.cause)) return Effect.failCause(exit.cause)
      return Effect.succeed<StepReached>({
        step: spec.step,
        ending: threw(spec, Cause.squash(exit.cause)),
        results,
        outcome,
      })
    }),
  )
}

/**
 * A step that threw is a step that did not finish, and the pass carries on.
 *
 * `action.ts` does this one layer down and says why — *the alternative is an
 * exception escaping the pipeline and a run ending with no verdict at all* —
 * and up here the same escape costs more, because what it takes with it is
 * `end`: the point 0058 §3 says runs on **every** ending, and the guarantee
 * this whole file is arranged around. An `implement` body whose agent runtime
 * raises, a `merge` whose `git push` throws, an `actionsAt` that refuses to
 * build a cell, or one of this file's own workflow assertions firing would
 * otherwise end the pass with no `AttemptOver`, no resolved `end` effects and no
 * terminal outcome on the item at all — the silent `return 1` that
 * `RefusalReason`'s doc says the old loop was built to remove. A run that
 * vanishes is the one shape an unattended pipeline cannot report.
 *
 * **`did-not-finish` at every one of the ten, and never `refused` or `asked`**: a
 * crash is not a judgement about the change, so it buys no fix round and stands
 * only the pass down (0057 §1–3). That it does not reach the router is still
 * true under `nextOf` (`#467`) rather than by accident: a body only runs, and
 * so only throws, once its own step's plugins have already passed
 * (`runStep`'s own early return below), so `nextOf` reading that same
 * `StepOutcome` answers `Advance` — and the loop's own rule for a `nextOf`
 * that clears against a body that did not stands the pass down rather than
 * routing it (see `runAttempt`'s `Advance`/`Landed` cell). A `Propose` is never
 * on offer here either: it is `nextOf`'s reading of an action that did *not*
 * clear, and a step whose plugins did not clear returns before its body ever
 * runs, so no throw and no route can share one visit. `because: "threw"` is
 * what tells *the step threw* from *an agent started and left no receipt*, a
 * field rather than a sentence (0031 §1), and the message the assertion wrote
 * is on `detail`, which is where a person reads it.
 */
function threw(spec: StepSpec, error: unknown): StepDidNotFinish {
  return {
    ending: 'did-not-finish',
    because: 'threw',
    // No action to name: `runActionPipeline` has already turned a throwing
    // action into a did-not-finish (#1585), so what arrives here is the step's own body or the
    // building of its list.
    at: null,
    detail: `the \`${spec.step}\` step threw: ${error instanceof Error ? error.message : String(error)}`,
  }
}

/**
 * The six endings `runActionPipeline` can produce, read once.
 *
 * Each of the five absences is asked for before `ok`, so a result that somehow
 * carries both cannot read as a pass — and a result carrying neither is a bug
 * in the pipeline rather than a step that quietly succeeded.
 *
 * The step is read alongside the verdicts because one of the five means
 * different things at different steps: see `failedAt` below.
 */
function endingOf(spec: StepSpec, result: PipelineResult): StepReport {
  if (result.neverRanAt !== null) {
    return {
      ending: 'never-ran',
      at: result.neverRanAt.action,
      runtime: result.neverRanAt.runtime,
      detail: result.neverRanAt.detail,
      ...(result.neverRanAt.projectLocked === undefined ? {} : { projectLocked: result.neverRanAt.projectLocked }),
    }
  }
  // **Asked before did-not-finish, and neither reads a string** (`#296`). The
  // pipeline compares `NEEDS_INPUT` once, in the file that defines it, and what
  // arrives here is two fields that are never both set: *the agent asked
  // something* has a destination, and *the agent left no receipt* has none.
  if (result.askedAt !== null) {
    return {
      ending: 'asked',
      at: result.askedAt.action,
      detail: result.askedAt.detail,
      ...(result.askedAt.questions === undefined ? {} : { questions: result.askedAt.questions }),
    }
  }
  if (result.didNotFinishAt !== null) {
    return {
      ending: 'did-not-finish',
      // The pipeline's own name for it, and no finer word: it knows that an
      // agent started and left no receipt and nothing else. **Unless the action
      // had a word of its own** (`#266`), which is `becauseFrom`'s rule one
      // branch down — and none of the words left here is one the workflow reads,
      // which is what the branch above bought.
      because: result.didNotFinishAt.because ?? 'did-not-finish',
      at: result.didNotFinishAt.action,
      detail: result.didNotFinishAt.detail,
      ...(result.didNotFinishAt.environment === undefined ? {} : { environment: result.didNotFinishAt.environment }),
    }
  }
  if (result.heldAt !== null) {
    return { ending: 'held', at: result.heldAt, question: evidenceFrom(result, 'needs-approval') }
  }
  if (result.failedAt !== null) {
    const said = {
      // **The action's own word where it has one, and the pipeline's where it
      // does not** (`#270`).
      //
      // *Something the recipe declared refused* is all the pipeline knows, and
      // `action-refused` is that said in the vocabulary that replaced `gate`: a
      // step is a step and an action is an action. Inventing `verify-failed`
      // here would put a word back on a list that may only shrink — `#232`'s
      // allowlist is down to nothing and `#233` renamed the value.
      //
      // **`becauseFrom` is not that.** The merge lane's `conflict` and
      // `verify-failed` are `RefusalReason`s the lane itself produced and the log
      // already carries, and `nextOf` builds the `MergeConflict`/`VerifyRed`
      // proposal `whenOf` (`proposed-route.ts`) later turns into the direction
      // routed on — so since the lane is a `merge:` action they arrive here on
      // the result rather than being re-derived from a sentence
      // (`ActionResult.because`). Every other kind says nothing and gets the
      // pipeline's word.
      because: becauseFrom(result) ?? 'action-refused',
      at: result.failedAt,
      detail: evidenceFrom(result, 'failed'),
    } as const
    // **A reviewer's `failed` is its findings, and not a verdict about the
    // step** (0058 §3: *a reviewer returns findings with a severity and no
    // verdict*). So `review` passes, carrying them on `results`, and the
    // judgement is made one step later — which is the whole of *`review`
    // returns findings and judges nothing*: 10% of its refusals in fourteen
    // days carried no findings at all, 24 of them
    // ([012](../../../doc/experiments/012-where-the-turns-go.md) §4), and a
    // step that refuses without saying what is wrong is a step whose judgement
    // is worth nothing to the round it buys.
    //
    // Nothing is dropped and nothing is quiet about it: the action's own
    // verdict is on `results` and `StepFailed` is already on the log, which is
    // what a `proposed` reads to decide there is a `findings` direction to
    // judge at all. What it costs is `runActionPipeline`'s own rule — the
    // pipeline stops at the first action that did not pass, so a second
    // reviewer declared after this one is not asked about a diff the first
    // already has findings on.
    if (spec.step === 'review') return { ending: 'passed' }
    // **Which step ran it decides what a `failed` verdict means** (0058 §2).
    // At one of the four it is a refusal, with everything a refusal buys. At
    // the other five an action saying no is an ordinary plugin verdict and not
    // a programming error. Reported as a `did-not-finish` whose `because` is
    // the action's refusal: no fix round is spent at a step the workflow does
    // not let refuse, nothing the action said is dropped, and it does not reach
    // the router, because *a step that may not refuse has not refused* and
    // there is no judgement to route.
    return spec.refuses ? { ending: 'refused', ...said } : { ending: 'did-not-finish', ...said }
  }
  if (result.ok) return { ending: 'passed' }
  throw new Error(
    'runActionPipeline returned `ok: false` with no failed, held, never-ran, did-not-finish or ' +
      'asked action. That is a pipeline that stopped for a reason it did not name, and an attempt ' +
      'cannot report it — see `PipelineResult` in packages/actions/src/action.ts.',
  )
}

/**
 * **Where the step's own plugins left the worktree**, or nothing where none of
 * them moved it (`#268`).
 *
 * At `admit`, one kind produces it — `worktree:` — and there can only be one
 * of those: `StepMap` refuses a second `worktree:` at a step when the recipe
 * resolves. **Since `#390`, `implement` is not that simple a step.** It may
 * carry two head-producing kinds in sequence, `agent:` (`createWorkAction`)
 * and `run:` (`createKeptRunAction`), and nothing at resolve time refuses that
 * pair — `implement: [agent, run]` is exactly the shape the design asks for.
 * What stands in for a uniqueness rule there is this function: *the last one
 * that said anything is the answer*, so a `run:` written after the agent wins
 * over the agent's own commit, and a `run:` written before it (finding nothing
 * yet to commit) answers nothing and loses to the agent's. Ordering in the
 * recipe is what decides it, not a count enforced anywhere else. `design` also
 * produces one — a `file:` destination's own commit (`file-action.ts:280`) —
 * for a `file:` destination alone, since the drafting agent never sets it.
 *
 * Read only on the passing branch, because the tree a refused pipeline was cut
 * into is the one the arrival already carries: a cut that did not happen is
 * `did-not-finish`, and its head is the base the pass came in on.
 *
 * Spread rather than assigned, so that *the tree did not move* stays an absent
 * key — `record` in `runAttempt` advances `onSha` on `!== undefined`, and an
 * explicit `undefined` would read the same to it and differently to a reader.
 *
 * Read by `runStep` and not by `endingOf`, because it must survive the body: a
 * step whose plugins passed goes on to its body, and the body's ending is what
 * the visit reports.
 */
function headFrom(result: PipelineResult): { head?: string } {
  const moved = result.results.filter((each) => each.head !== undefined).at(-1)
  return moved?.head === undefined ? {} : { head: moved.head }
}

/**
 * **What the step's own plugins drafted**, or nothing where none of them did
 * (`#265`).
 *
 * `headFrom`'s sibling, read the same way and for the same reason: one kind
 * produces it — an `agent:` at `design`, which is `createDraftAction` — so the
 * last one that said anything is the answer, and a step declaring two drafts
 * hands `implement` the second, which is the same rule the pipeline already has
 * for a verdict.
 *
 * Spread rather than assigned, so *nothing here drafted* stays an absent key:
 * `designOn` reads it with `??`, and an empty document is a real answer that
 * must not read as an absence — the whole of 0058 §3's *or nothing, which is an
 * answer* lives in that distinction.
 *
 * **And the locator comes off the same result as the document** (`#297`). One
 * action makes both (0066 §3), so reading them off two results would be this
 * function deciding which document a location belongs to — which is the
 * pipeline understanding locators, one step before §4 says it must not. An
 * action that returned a locator and no document is therefore silent here, and
 * that is the whole of the rule.
 */
function designFrom(result: PipelineResult): { design?: TheDesign } {
  const drafted = result.results.filter((each) => each.document !== undefined).at(-1)
  if (drafted?.document === undefined) return {}
  return {
    design: {
      document: drafted.document,
      // Spread for `headFrom`'s reason: *it was kept nowhere* is an absent key,
      // and `TheDesign.locator` is optional so that a reader cannot tell an
      // explicit `undefined` from a destination that said nothing.
      ...(drafted.locator === undefined ? {} : { locator: drafted.locator }),
    },
  }
}

/**
 * **The failing action's own machine-readable reason**, or null where it had none
 * (`#270`).
 *
 * `evidenceFrom`'s sibling and asked the same way — by verdict rather than by
 * name, for the reason written there — and read on the `failed` branch alone: a
 * `needs-approval` carries a question rather than a refusal, and the three
 * absences carry their own fields.
 *
 * One kind produces it, the `merge:` action at `merge`, which is the same shape
 * `head` has at `admit`: the one action whose answer the caller cannot work out
 * for itself reports it, and the caller carries it rather than parsing it back
 * out of prose (`ActionResult.because`).
 */
function becauseFrom(result: PipelineResult): string | null {
  return result.results.filter((r) => r.verdict === 'failed').at(-1)?.because ?? null
}

/**
 * What the action the pipeline stopped at said.
 *
 * **Asked for by verdict, never matched by name.** Nothing makes an action's
 * name unique within a step — `actionsAt` (`recipe.ts:1093`) validates the
 * plugin and the kind, and no refinement in `recipe.ts` or `resolve.ts` refuses
 * a second `check` beside the first — so a lookup by name returns whichever was
 * declared first. A step declaring `check` twice, the first green and the
 * second red, would then report *refused at `check` — tests green*: a refusal
 * carrying the passing check's evidence, and at `needs-approval` a person asked
 * a question nobody asked.
 *
 * The pipeline stops at the first action that did not pass, so the one that
 * ended it is the only result with that verdict and is also the last. The old
 * engine's merge lane read its refusal the same way and said why — *by verdict
 * rather than by position: the pipeline stops at the first one, so it is also
 * the last result — and asking for the verdict says what is meant.*
 */
function evidenceFrom(result: PipelineResult, verdict: ActionVerdict): string {
  return result.results.filter((r) => r.verdict === verdict).at(-1)?.evidence ?? ''
}

/**
 * The runtime half of the one rule the workflow keeps for itself, and **a
 * body's alone**.
 *
 * `EndingAt` says it to anybody writing a body, and the compiler stops looking
 * once a body is read out of `StepBodies[Step]` — which is what this catches:
 * a body may not **refuse at one of the six** (0058 §2). The consequences a
 * refusal buys — a fix round, a held item, a person — are exactly what must
 * not be spent on one nothing meant.
 *
 * A plugin's `failed` verdict at one of the six is none of this and never
 * reaches here: `endingOf` reads it against the step and reports
 * `did-not-finish`, so a reviewer finding a blocker is answered rather than
 * treated as a bug.
 *
 * **Routing left with `#462`**: no body may answer `routed` any more —
 * `proposed`'s is `async () => ({ ending: 'passed' })` — so the two checks
 * that used to hold a body to its offer (`routes`/`routing.affordable`) are
 * gone with the thing they guarded, and `runAttempt`'s own `routeProposal` is
 * what the loop is held to instead.
 *
 * Every throw is caught by `runStep` and reported as the visit's ending,
 * because a programming error is the case where an unattended run most needs
 * `end` to run and the item to carry a terminal outcome. The message is what a
 * person reads on `detail`; what it no longer does is take the pass with it.
 */
function theWorkflowsToSay(spec: StepSpec, ending: StepEnding): StepEnding {
  if (ending.ending === 'refused' && !spec.refuses) {
    throw new Error(
      `the \`${spec.step}\` step refused, and only ${REFUSING_STEPS.join(', ')} may refuse ` +
        `(0058 §2): "${ending.because}" — ${ending.detail}. A step that may not refuse reports ` +
        '`did-not-finish` instead, which buys no fix round (0057) and is not routed.',
    )
  }
  if (ending.ending === 'routed') {
    throw new Error(
      `the \`${spec.step}\` step routed the attempt to \`${ending.to}\`, and no body may route any ` +
        "more (`#462`) — `runAttempt`'s own loop does that now, off `nextOf`'s `Propose`.",
    )
  }
  return ending
}
