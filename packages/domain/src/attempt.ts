import { z } from 'zod'

/**
 * The Run aggregate: `pass-{ulid}`, alive for hours, noisy.
 *
 * This is where the old loop's telemetry went to die. Guard blocks went to
 * stderr inside a log nobody parsed — 132 of them across 56 of 73 runs, 77% of
 * runs tripping the guard, and not one of them ever seen. Cost records went to a
 * `.jsonl` that also contained raw `pnpm build` output, so 9,555 of its 42,147
 * lines were not JSON and the file would not parse. Every number this reducer
 * exposes is a number that existed before and could not be read.
 *
 * The load-bearing subtlety is `onSha`. A gate verdict is about **a diff**, not
 * about a ticket. In the old system approval was a label, and a label survives
 * any amount of rewriting — so a force-push inherited its own approval. Here a
 * verdict records the sha it was made against, and `stepsOn(state)` returns only
 * the verdicts that match the current head. Nothing has to remember to
 * invalidate anything; a new head simply has no verdicts yet.
 */
import { isReached, reviewSummaryOf, verifyRan, type Reached, type StepOutcome } from './action.ts'
import { type BlockedLine, mergeBlocked } from './blocked-line.ts'
import type { Envelope } from './envelope.ts'
import type { Invocation, PayloadOf, RunFailureKind, RuntimeId, Severity, SpentFor } from './events.ts'
import { unclearText } from './implement-outcome.ts'
import { routeMove, type StoredRoute } from './routing.ts'
import { ruledKeysOf } from './verify-evidence.ts'
import { STEPS, type Finding, type Step } from './vocabulary.ts'

/**
 * `never-ran` is not a verdict about the diff, and is here because the absence
 * of one has to be readable ([0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md)
 * §1, one layer up). The gate's agent never started — a quota, a signed-out
 * runtime — so nothing was judged. Reducing it into `failed` is what `#133` is
 * about; reducing it into `passed` would be worse.
 *
 * `did-not-finish` is the neighbouring absence
 * ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md) §1): the
 * agent *started* and ended with no receipt. Nothing was judged there either,
 * and it is its own value rather than `never-ran`'s because the two cost
 * opposite things — one stands the conductor down for an account-wide wall,
 * and the other is local and retried once.
 *
 * `asked` is the third absence and the only one with a question in it (`#296`,
 * 0058 §3c): the agent stopped and asked something, so nothing was judged here
 * either. Beside `did-not-finish` rather than inside it because the two are
 * opposite things to a person — one is a question and the other is broken
 * machinery — and for a fortnight the difference was a substring of a `because`.
 */
export type StepVerdict = 'passed' | 'failed' | 'never-ran' | 'did-not-finish' | 'asked' | 'waived'

export interface StepFinding {
  file: string
  line: number | null
  claim: string
  /** No failure scenario, no finding. An observation without one is an opinion. */
  failureScenario: string
  /** The ladder is `SEVERITIES` in `./events.ts` and is not restated here. */
  severity: Severity
}

/**
 * One wrapped invocation's sandbox record (#1161), keyed by the wrap's `commandId`. Never by `runId`, which is
 * minted once per claim and shared by every action of the attempt, nor by step and action, which repeat across fix
 * rounds. `boundary` is null for a refusal record whose boundary event is missing.
 */
export interface SandboxInvocation {
  readonly commandId: string
  readonly step: Step
  readonly action: string
  readonly runtime?: string
  readonly runId: string | null
  /** The stream version of the first event that named this invocation. */
  readonly version: number
  readonly boundary: PayloadOf<'SandboxBoundaryRecorded'>['boundary'] | null
  /** The last `SandboxConnectionsRefused`. Null where none was appended: the read found nothing, or has not happened. */
  readonly refusals: PayloadOf<'SandboxConnectionsRefused'>['read'] | null
  /** A `StepEnded` for this invocation's step arrived after it: the refusals were read by then. */
  readonly ended: boolean
  /** A `RunFailed` arrived while this invocation was still open: its refusals were never read. A later invocation of a continued attempt is not marked. */
  readonly lost?: boolean
}

export interface StepState {
  step: string
  /** The plugin of the reached action this state came from (#1161); absent on a waiver or an approval, which name none. */
  plugin?: string
  verdict: StepVerdict
  /** The commit this verdict is about. A verdict on any other sha is stale. */
  onSha: string
  evidence: string | null
  findings: readonly StepFinding[]
  /** The reviewer's summary of the change, on the review action that wrote it (0103 §3, #893). Absent, never empty. */
  summary?: string
  /** The reviewer read the first `read` of `of` of a clipped diff (#892). Absent when it read the whole. */
  clipped?: { read: number; of: number }
  /** Set for a waiver, and for an approval. A waiver is recorded, never silent. */
  by: string | null
  reason: string | null
}

export type AttemptLifecycle =
  | { status: 'pending' }
  /** The worktree is being made workable. No agent has started. */
  | { status: 'running' }
  | { status: 'awaiting-input'; prompt: string }
  | { status: 'gating'; headSha: string }
  | { status: 'awaiting-approval'; step: string; onSha: string; question: string }
  | { status: 'finished'; exitCode: number; turns: number; durationMs: number }
  /**
   * `prepare-failed` has no matching `RunFailed` kind, and that is on purpose.
   * The lifecycle is a reading of several events, and a prepare step that
   * refused is not a run that failed — it is a run that never began. Emitting
   * `RunFailed` for it would put "the agent broke it" on a card where no agent
   * ever ran.
   */
  | {
      status: 'failed'
      /**
       * Every `RunFailed.kind`, and the one the lifecycle adds. Read off the
       * catalogue rather than written out again, so a kind gained there — as
       * `never-started` was (0031 §1) — is a kind a card can already be in.
       */
      kind: RunFailureKind | 'prepare-failed'
      detail: string
    }

export type AttemptStatus = AttemptLifecycle['status']

/**
 * **The sha an approval is about.** `lifecycle.onSha` for a declared
 * `human:`/`--no-merge` signoff, and for every other wait that offers
 * `Approve`, `headSha`. An empty sha is no sha: an awaiting-approval signoff
 * with an empty `onSha` does not fall back to the head, since approving a
 * different commit from the one asked about is not that approval.
 */
export function approvalSha(state: Pick<AttemptState, 'lifecycle' | 'headSha'>): string | null {
  return state.lifecycle.status === 'awaiting-approval' ? state.lifecycle.onSha || null : state.headSha || null
}

export interface AttemptState {
  lifecycle: AttemptLifecycle

  ticketId: string | null
  runtime: RuntimeId | null
  model: string | null
  promptVersion: string | null
  baseSha: string | null
  worktree: string | null
  /**
   * How the runtime was actually invoked: the command, the argv, the tier and
   * the limits as applied. Null for a v1 `RunStarted`, and for a runtime that
   * cannot describe its own invocation (#88).
   */
  invocation: Invocation | null

  /** Current head of the agent's branch. Changes invalidate gate verdicts. */
  headSha: string | null
  /** The last `RunProducedDiff`, whole. `headSha` has a second writer, so it is not a copy of this. */
  produced: PayloadOf<'RunProducedDiff'> | null

  /** Files the agent wrote, in order, so the card can show them live. */
  touched: readonly { path: string; op: 'edit' | 'write' | 'delete' }[]
  /**
   * Turns at which the context was compacted. Compaction means the work item was
   * scoped too large — a metric, not noise.
   */
  compactedAtTurns: readonly number[]
  prompts: number
  /**
   * The prompt as handed over, which is the one input to a run that is
   * otherwise unrecoverable (#88).
   *
   * Last one wins, and an unattended run submits exactly one — `claude -p` is a
   * single prompt and the follow-ups only exist where a person is typing. Null
   * until something records one, and null for a v1 `RunPrompted`, which carried
   * only a length.
   */
  prompt: string | null
  /**
   * The last `RunPrompted`'s own version and byte count. Not `promptVersion`,
   * which is `RunStarted`'s. Kept for a v1 event too, which has no text.
   */
  promptMeta: { version: string; bytes: number } | null
  /**
   * What the markers in `prompt` stand for (#928), as the record carried it.
   * Null where the prompt was recorded whole. Expanding it is the board's.
   */
  promptRefs?: PayloadOf<'RunPrompted'>['refs'] | null

  /** Latest verdict per gate name, each carrying the sha it was made against. */
  steps: Readonly<Record<string, StepState>>

  /**
   * The last step entered and not yet ended, with the round it was entered on
   * (D12). A `StepEnded` for a different step leaves it; `RunFinished` and
   * `RunFailed` do not touch it, so a run that died inside a step still says
   * which — whether the run is over is `lifecycle`'s to say.
   */
  step: { step: Step; round: number; since: Date } | null
  /** The `at` of the first event reduced, whatever its type. Set once. */
  openedAt: Date | null
  /** The `at` of the last `RunStarted`. */
  agentStartedAt: Date | null
  /** The `at` of the last `StepEnded` that set the lifecycle to awaiting-approval. Never cleared. */
  askedAt: Date | null
  /** The `at` of the last `MergeLaneWaited`. Never cleared. */
  laneWaitedAt: Date | null
  /** The last `StepsResolved`: the plan the run was given, with the hash of the recipe it came from. */
  resolved: {
    readonly configHash: string
    readonly steps: readonly { readonly step: Step; readonly actions: readonly string[] }[]
    /**
     * The `judge:` entries the recorded recipe declared (#1546), in plan order. They are
     * router entries and never an `Action`, so they record no `StepEnded` of their own.
     * Null when the event carried no `recipe` (the #930 to 0128 §4 window): nothing
     * recorded them there, and today's recipe is never read back onto it.
     */
    readonly judges: readonly { readonly step: Step; readonly name: string; readonly when: string }[] | null
  } | null
  /**
   * The highest round an `implement` step started on or a `FixRound` route
   * reached, 0 before either. Not `step.round`, which is any step's.
   */
  implementRound: number
  /**
   * Every round a `FixRound` route opened, in log order. Nothing removes one:
   * which of them a person's grant paid for is `spend`'s to say.
   */
  roundsOpened: readonly number[]

  /** The last `RunFailed`. A later `RunFinished` does not undo it (D3); only a `StepRedone` clears it, because the rerun is the run now (#1201). */
  failure: { readonly kind: RunFailureKind; readonly detail: string } | null
  /** The last refused verdict, by `step:action` key. Not cleared by a later pass or a new head. */
  refusal: {
    readonly key: string
    readonly evidence: string
    readonly findings: readonly Finding[]
    /** The `StepEnded` that refused: its version on the stream and the action's name (#932). */
    readonly endedVersion: number
    readonly action: string
  } | null

  receipt: { exitCode: number; turns: number; durationMs: number } | null

  /** The last `PassRouted` or `ProposalRouted`, as written — the raw payload, not `routeNext`'s answer. */
  route: StoredRoute | null
  /** The last `RunRefsPublished`, whatever its outcome — a later `unrecorded` row replaces a `published` one. */
  published: PayloadOf<'RunRefsPublished'> | null
  /** Every `RunKeptUncommitted`, in order. */
  kept: readonly PayloadOf<'RunKeptUncommitted'>[]
  /**
   * Every wrapped invocation's sandbox record, in the order first heard of (#1161). Absent until a sandbox event is
   * reduced, so a state stored before it is still today's shape.
   */
  sandbox?: readonly SandboxInvocation[]
  /** The base merges this attempt's routes made (#1200; 0108 §8). Absent until one is reduced, read as 0. */
  baseMerges?: number
  /** The conflict rounds this attempt's routes bought (#1200). Absent until one is reduced, read as 0. */
  conflictRounds?: number
  /** The redos of a step (`StepRedone`, #1201; `RerunStep` routes, #1224); absent reads as 0. */
  stepRedos?: number
  /** The landings again after origin refused one (`LandAgain` routes, #1221); apart from `stepRedos`; absent reads as 0. */
  landingRetries?: number
  /** The `rerun-cases` routes this attempt took (`RerunStep` of `build`, #1825): once per attempt; absent reads as 0. */
  casesReruns?: number
  /** The `rerun-blocked` routes this attempt took (#1826): spent against the lines held, never a count; absent reads as 0. */
  blockedReruns?: number
  /**
   * The failed lines a judge read as the tooling's and a ticket was filed for (#1826, 0108 §25), from every route that named
   * one: a continuation after a stop is handed them, as it is the visits and the spent reruns. Absent reads as none.
   */
  blockedLines?: BlockedLine[]
  /**
   * Set once a `land-not-passed` rerun was taken (#1859): the one `build` it buys lands a `brief` ticket's red as
   * *acceptance not passed*, and the end of a build whose every `verify` ran clears it (a build stopped before one keeps it). The string is what the PR says under the red heading ('' where nothing was said).
   */
  landing?: string
  /** The `run:` checks the last `StepRedone` offered a `build` rerun to carry (#1919), until the `StepStarted` of `build` spends them (the `admit` and `prepared` before it, and a `prepared` redo, keep them): a continuation after a stop reads them from here. */
  carried?: { name: string; evidence: string; fromSha: string }[]
  /** The keys of the lines a judge ruled on a second time (a route whose proposal is an agent disputing its line, or a `StepStarted` of a visit that ruling split, #1827); absent is none. */
  reRuled?: readonly string[]

  version: number
  lastSeq: bigint | null
}

export const emptyAttempt: AttemptState = {
  lifecycle: { status: 'pending' },
  ticketId: null,
  runtime: null,
  model: null,
  promptVersion: null,
  baseSha: null,
  worktree: null,
  invocation: null,
  headSha: null,
  produced: null,
  failure: null,
  refusal: null,
  touched: [],
  compactedAtTurns: [],
  prompts: 0,
  prompt: null,
  promptMeta: null,
  steps: {},
  step: null,
  openedAt: null,
  agentStartedAt: null,
  askedAt: null,
  laneWaitedAt: null,
  resolved: null,
  implementRound: 0,
  roundsOpened: [],
  receipt: null,
  route: null,
  published: null,
  kept: [],
  version: 0,
  lastSeq: null,
}

/**
 * The gate verdicts that are actually about the current head.
 *
 * A force-push moves `headSha`, and every verdict made against the old one stops
 * counting here without anything having to revoke it. That is the whole reason
 * `onSha` is on the event.
 */
export function stepsOn(state: AttemptState): StepState[] {
  if (state.headSha === null) return []
  return Object.values(state.steps).filter((g) => g.onSha === state.headSha)
}

/**
 * Whether the attempt produced a head after its last `build` step ended. Nothing in the reduced state says so: `headSha`
 * is moved by `RunProducedDiff` and `RunProposedCompletion` and by nothing else, while `StepEnded` records the build's
 * verdicts on the commit they were made on, which a clean base merge makes a head the reducer never saw. So the order of
 * the events is the only evidence: a build verdict is about an earlier head than the attempt's now exactly when one of
 * those two events named a head after it, which is a fixer's round that has not been built yet.
 *
 * False where the stream shows no `build` step ended: there is no verdict then for it to outdate.
 */
export function headMovedSinceBuild(events: readonly { type: string; data: unknown }[]): boolean {
  let head: string | null = null
  // The commit the last `build` ended on: the one its own actions name, which a clean base merge makes a head the
  // reducer has not been told of; the last reported head only where the outcome names none.
  let builtOn: string | null | undefined
  let moved = false
  for (const e of events) {
    const d = e.data as { headSha?: unknown; outcome?: { step?: unknown; actions?: unknown } } | null
    if ((e.type === 'RunProducedDiff' || e.type === 'RunProposedCompletion') && typeof d?.headSha === 'string') {
      head = d.headSha
      // A head that only publishes the commit the build ran on, late, is not new work.
      if (builtOn !== undefined) moved = head !== builtOn
    } else if (e.type === 'StepEnded' && d?.outcome?.step === 'build') {
      const actions = Array.isArray(d.outcome.actions) ? (d.outcome.actions as { onSha?: unknown }[]) : []
      const named = actions.map((a) => a?.onSha).filter((x): x is string => typeof x === 'string' && x !== '')
      builtOn = named.length > 0 ? named[named.length - 1]! : head
      moved = false
    }
  }
  return moved
}

/**
 * The files the agent touched: each path once, at the position of its first
 * touch, with the op of its last.
 */
export function filesOf(state: AttemptState): { path: string; op: 'edit' | 'write' | 'delete' }[] {
  const files = new Map<string, { path: string; op: 'edit' | 'write' | 'delete' }>()
  for (const t of state.touched) files.set(t.path, { path: t.path, op: t.op })
  return [...files.values()]
}

function withStep(state: AttemptState, step: StepState): Readonly<Record<string, StepState>> {
  // Re-recorded last, so the order of `steps` is the order each action last ran: a key that is
  // only overwritten keeps its first position, and a retry on the same head would read as older.
  const { [step.step]: _replaced, ...rest } = state.steps
  return { ...rest, [step.step]: step }
}

/**
 * The one ladder: a reached action read as the `StepVerdict` every surface
 * shows — `AttemptState.steps`, `task_view`'s cards and the board. An exhaustive
 * switch over `yields` × `result._tag`, with no default and no fallback; a
 * `NotReached` action has no verdict and cannot be passed (`isReached`).
 */
export function verdictOf(action: Reached): StepVerdict {
  switch (action.yields) {
    case 'verdict':
      switch (action.result._tag) {
        case 'Completed':
          return action.result.assessment.verdict === 'accepted' ? 'passed' : 'failed'
        case 'AnswerUnreadable':
        case 'DiffTooLarge':
        case 'EnvironmentFailed':
          return 'failed'
        case 'Interrupted':
          return 'did-not-finish'
        case 'NeverStarted':
          return 'never-ran'
        case 'Waived':
          return 'waived'
      }
    // eslint-disable-next-line no-fallthrough
    case 'commit':
      switch (action.result._tag) {
        case 'Completed':
          // `question` first: an agent that asked is `asked` whether or not it
          // also committed. A `head` of `null` is *produced nothing*.
          if (action.result.question !== null) return 'asked'
          // What the agent declared decides, where it declared (#1250).
          if (action.result.outcome != null) {
            switch (action.result.outcome._tag) {
              case 'Unclear':
                return 'asked'
              case 'Implemented':
              case 'AlreadyDone':
                return 'passed'
              case 'AgentFailed':
              case 'Disputed':
                return 'did-not-finish'
            }
          }
          return action.result.head !== null ? 'passed' : 'did-not-finish'
        case 'Interrupted':
          return 'did-not-finish'
        case 'NotDone':
          return 'failed'
        case 'NeverStarted':
          return 'never-ran'
        case 'Waived':
          return 'waived'
      }
    // eslint-disable-next-line no-fallthrough
    case 'design':
      switch (action.result._tag) {
        case 'Drafted':
          return 'passed'
        case 'Asked':
          return 'asked'
        case 'AnswerUnreadable':
          return 'failed'
        case 'Interrupted':
        case 'NotDone':
          return 'did-not-finish'
        case 'NeverStarted':
          return 'never-ran'
        case 'Waived':
          return 'waived'
      }
    // eslint-disable-next-line no-fallthrough
    case 'signoff':
      switch (action.result._tag) {
        case 'Completed':
          return action.result.requested === null ? 'passed' : 'asked'
        case 'NotDone':
          return 'failed'
        case 'Waived':
          return 'waived'
      }
    // eslint-disable-next-line no-fallthrough
    case 'merge':
      switch (action.result._tag) {
        case 'Completed':
          return action.result.integration._tag === 'Integrated' ? 'passed' : 'failed'
        case 'Waived':
          return 'waived'
      }
    // eslint-disable-next-line no-fallthrough
    case 'worktree':
      switch (action.result._tag) {
        case 'Completed':
          return 'passed'
        case 'NotDone':
          return 'did-not-finish'
        case 'Waived':
          return 'waived'
      }
    // eslint-disable-next-line no-fallthrough
    case 'nothing':
      switch (action.result._tag) {
        case 'Completed':
          return 'passed'
        case 'NotDone':
          return 'failed'
        case 'Waived':
          return 'waived'
      }
  }
}

/** The question a reached action carries, if it asked one — a string, not a verdict. */
function questionOf(action: Reached): string | null {
  switch (action.yields) {
    case 'commit':
      return action.result._tag === 'Completed'
        ? (action.result.question ??
            (action.result.outcome?._tag === 'Unclear' ? unclearText(action.result.outcome) : null))
        : null
    case 'design':
      return action.result._tag === 'Asked' ? action.result.question : null
    case 'signoff':
      return action.result._tag === 'Completed' ? (action.result.requested?.question ?? null) : null
    default:
      return null
  }
}

/** One reached `Action` (0120 §1) as the `StepState` this aggregate keeps. */
function stepStateOf(key: string, action: Reached, outcome: StepOutcome): StepState {
  const verdict = verdictOf(action)
  // `reviewSummaryOf` reads a whole outcome; hand it this one action so the summary stays on the action that wrote it.
  const review = reviewSummaryOf({ ...outcome, actions: [action] })
  return {
    step: key,
    plugin: action.plugin,
    onSha: action.onSha,
    by: null,
    reason: null,
    verdict,
    evidence: verdict === 'waived' ? null : (questionOf(action) ?? action.evidence),
    findings:
      action.yields === 'verdict' && action.result._tag === 'Completed' ? action.result.assessment.findings : [],
    ...(review?.summary === undefined ? {} : { summary: review.summary }),
    ...(review?.clipped === undefined ? {} : { clipped: review.clipped }),
  }
}

/** The invocation `d` names, updated or added. A refusal with no boundary still gets its row (#1161). */
function withSandbox(
  state: AttemptState,
  d: PayloadOf<'SandboxBoundaryRecorded'> | PayloadOf<'SandboxConnectionsRefused'>,
  change: Partial<Pick<SandboxInvocation, 'boundary' | 'refusals'>>,
  version: number,
): readonly SandboxInvocation[] {
  const all = state.sandbox ?? []
  if (all.some((i) => i.commandId === d.commandId))
    return all.map((i) => (i.commandId === d.commandId ? { ...i, ...change } : i))
  const row: SandboxInvocation = {
    commandId: d.commandId,
    step: d.step,
    action: d.action,
    ...(d.runtime === undefined ? {} : { runtime: d.runtime }),
    runId: d.runId,
    version,
    boundary: change.boundary ?? null,
    refusals: change.refusals ?? null,
    ended: false,
  }
  return [...all, row]
}

/** One recorded `judge:` entry, read leniently: anything that is not this shape is not a judge. */
const RecordedJudge = z.object({ name: z.string(), judge: z.string(), when: z.string() })

/**
 * The `judge:` entries a `StepsResolved`'s recorded recipe declared, per step (#1546). Null when
 * the event carries no `recipe`. `domain` keeps `zod` as its only dependency, so this reads the
 * record by hand instead of importing the recipe package; it decides nothing from it.
 */
function judgesOf(recipe: Record<string, unknown> | undefined): { step: Step; name: string; when: string }[] | null {
  if (recipe === undefined) return null
  const steps = recipe['steps']
  const out: { step: Step; name: string; when: string }[] = []
  if (typeof steps !== 'object' || steps === null) return out
  for (const step of STEPS) {
    const entries = (steps as Record<string, unknown>)[step]
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      const parsed = RecordedJudge.safeParse(entry)
      if (parsed.success) out.push({ step, name: parsed.data.name, when: parsed.data.when })
    }
  }
  return out
}

export function reduceAttemptEvent(state: AttemptState, event: Envelope): AttemptState {
  const at = { version: event.version, lastSeq: event.seq, openedAt: state.openedAt ?? event.at }

  switch (event.type) {
    case 'RunStarted': {
      const d = event.data as PayloadOf<'RunStarted'>
      return {
        ...state,
        ...at,
        lifecycle: { status: 'running' },
        ticketId: d.ticketId,
        runtime: d.runtime,
        model: d.model,
        promptVersion: d.promptVersion,
        baseSha: d.baseSha,
        worktree: d.worktree,
        invocation: d.invocation,
        agentStartedAt: event.at,
      }
    }

    case 'RunPrompted': {
      const d = event.data as PayloadOf<'RunPrompted'>
      // A prompt with a `for` was handed to another call (#923) and is read off
      // the stream beside that call's `RunSpent`; the attempt's `prompt` stays
      // the implementer's. That is the record with no `for` (written by the hook
      // before #928) or the one the conductor writes for `implement` round 0.
      // **Nor is every `implement` round-0 record the implementer's** (#1752): the cases agent runs at `implement`
      // beside it, and the pipeline's own record of it carries the `actionKind` the conductor's never does.
      if (
        d.for !== undefined &&
        !(d.for._tag === 'Action' && d.for.step === 'implement' && d.for.round === 0 && d.actionKind === undefined)
      )
        return state
      // The count is what it always was; the text is what #88 added. A v1 event
      // has none, and leaving the previous one in place would be a lie about
      // which prompt this run was given.
      const { promptRefs: _stale, ...kept } = state
      return {
        ...kept,
        ...at,
        prompts: state.prompts + 1,
        prompt: d.prompt,
        // Only where the record carries refs, so a state folded from events that
        // never had any is the one it was before #928.
        ...(d.refs === undefined ? {} : { promptRefs: d.refs }),
        promptMeta: { version: d.promptVersion, bytes: d.bytes },
      }
    }

    case 'RunTouchedFile': {
      const d = event.data as PayloadOf<'RunTouchedFile'>
      return { ...state, ...at, touched: [...state.touched, d] }
    }

    case 'RunContextExhausted': {
      const d = event.data as PayloadOf<'RunContextExhausted'>
      return { ...state, ...at, compactedAtTurns: [...state.compactedAtTurns, d.turn] }
    }

    case 'RunAwaitingInput': {
      const d = event.data as PayloadOf<'RunAwaitingInput'>
      // The board lights up instead of the run burning to the wall clock.
      return { ...state, ...at, lifecycle: { status: 'awaiting-input', prompt: d.prompt } }
    }

    case 'RunProducedDiff': {
      const d = event.data as PayloadOf<'RunProducedDiff'>
      return {
        ...state,
        ...at,
        produced: d,
        headSha: d.headSha,
        lifecycle: state.lifecycle.status === 'awaiting-input' ? { status: 'running' } : state.lifecycle,
      }
    }

    case 'RunProposedCompletion': {
      const d = event.data as PayloadOf<'RunProposedCompletion'>
      // The moment the gate pipeline fires.
      return { ...state, ...at, headSha: d.headSha, lifecycle: { status: 'gating', headSha: d.headSha } }
    }

    case 'RunFinished': {
      const d = event.data as PayloadOf<'RunFinished'>
      return {
        ...state,
        ...at,
        receipt: d,
        lifecycle: { status: 'finished', exitCode: d.exitCode, turns: d.turns, durationMs: d.durationMs },
      }
    }

    case 'RunFailed': {
      const d = event.data as PayloadOf<'RunFailed'>
      return {
        ...state,
        ...at,
        failure: { kind: d.kind, detail: d.detail },
        lifecycle: { status: 'failed', kind: d.kind, detail: d.detail },
        ...(state.sandbox?.some((i) => !i.ended) === true
          ? { sandbox: state.sandbox.map((i) => (i.ended ? i : { ...i, lost: true })) }
          : {}),
      }
    }

    // No per-action step any more (0120's own Consequences: the board loses
    // which action of a step is running), so nothing keys a `StepState` by it.
    // `StepStarted` sets `step` and raises `implementRound` when it is an
    // `implement` start; `lingtai attach`'s run log is where a running step's
    // current action is now.
    // A rerun in place raises the count by its own number, never by one: a replay cannot double it (#1201).
    case 'StepRedone':
    case 'StepRerunInPlace': {
      const d = event.data as PayloadOf<'StepRedone'>
      // The cut-off's failure is not the attempt's: the rerun is the run now, so a recovery reads as one.
      // #1919: a `prepared` redo (a registry 503 while a continuation prepares) is not the rerun the checks were offered
      // to, so it keeps them; any other row's candidates replace the earlier row's.
      const { carried: _earlier, ...rest } = state
      return {
        ...rest,
        ...(d.carried === undefined || d.carried.length === 0
          ? d.step === 'prepared' && state.carried !== undefined
            ? { carried: state.carried }
            : {}
          : { carried: d.carried }),
        ...at,
        failure: null,
        // A blocked rerun's `rerun` is its own ordinal and spends no step redo (#1826).
        ...(d.cause === 'acceptance-blocked' || d.cause === 'acceptance-landing'
          ? {}
          : { stepRedos: Math.max(state.stepRedos ?? 0, d.rerun) }),
        // #1825: a flaky rerun is spent where its `StepRedone` is durable, not where its best-effort route is written,
        // so a continuation whose route append failed still has it. Idempotent, as `stepRedos` is: a replay cannot double it.
        ...(d.cause === 'acceptance-flaky' ? { casesReruns: Math.max(state.casesReruns ?? 0, 1) } : {}),
        // #1826, the same for a blocked rerun: its own ordinal, so a stop before the route append keeps it spent.
        // And the lines it was bought by, which the same row holds: an ordinal restored without them would be owed nothing.
        ...(d.cause === 'acceptance-blocked' && d.blocked !== undefined
          ? { blockedReruns: Math.max(state.blockedReruns ?? 0, d.blocked) }
          : {}),
        // #1859: a landing rerun lasts one `build` (the next `StepEnded` of a `build` whose every `verify` ran clears it; one stopped before a `verify` keeps it); its words are on the row that is durable.
        ...(d.cause === 'acceptance-landing' ? { landing: d.landing ?? '' } : {}),
        // The lines held are on every redo's row, whichever route it was (#1826): a flaky rerun's too.
        ...(d.blockedLines === undefined || d.blockedLines.length === 0
          ? {}
          : { blockedLines: mergeBlocked(state.blockedLines ?? [], d.blockedLines) }),
      }
    }

    case 'StepStarted': {
      const d = event.data as PayloadOf<'StepStarted'>
      // #1826: a split round's visit carries the judge's whole answer, filings included, and is durable where the route's own
      // append is best-effort: the lines it blocked are the attempt's even if that route never reached the log.
      // #1827: and the lines a second ruling was about (`ruled`), for the same reason, so the count survives a lost route.
      const filed = (d.lineRound?.lines ?? []).flatMap((l) => (l.blocked === undefined ? [] : [l.blocked]))
      const ruledHere = d.lineRound?.ruled ?? []
      // #1919: only the `build` the rerun goes back to spends them: a continuation walks `admit` and `prepared` first, and a
      // stop there must still find the checks its `StepRedone` recorded.
      const { carried: _spent, ...started } = state
      return {
        ...(d.step === 'build' ? started : state),
        ...at,
        ...(filed.length === 0 ? {} : { blockedLines: mergeBlocked(state.blockedLines ?? [], filed) }),
        ...(ruledHere.length === 0 ? {} : { reRuled: [...new Set([...(state.reRuled ?? []), ...ruledHere])] }),
        step: { step: d.step, round: d.round, since: event.at },
        implementRound: d.step === 'implement' ? Math.max(state.implementRound, d.round) : state.implementRound,
      }
    }

    // A fix round's route reaches its round whichever step it names (`to`).
    // `routeNext` throws `ImpossibleRouteError` on a stored route it cannot
    // replay, as the projections already do; nothing here hides that.
    case 'PassRouted':
    case 'ProposalRouted': {
      const d = event.data as PayloadOf<'PassRouted'> | PayloadOf<'ProposalRouted'>
      // The move needs no proposal, so a route whose evidence is on a `StepEnded`
      // before a snapshot is still replayed (#932).
      const next = routeMove(d.offer, d.reply, d.decision)
      // #1827: a route for an agent disputing its line is that line's second ruling, whatever it chose. The count is read off the
      // routes, so a continuation after a stop has it from the log and not from the process that stopped.
      const proposed = d.offer.proposal
      const ruled: { reRuled?: readonly string[] } =
        proposed._tag === 'ImplementerDisagrees' || proposed._tag === 'CasesDisagrees'
          ? { reRuled: [...new Set([...(state.reRuled ?? []), ...ruledKeysOf(proposed.output, proposed.lines)])] }
          : {}
      // A route follows whatever judged it, and a judge runs between step visits: it gets no `StepEnded` of its own,
      // so its wrapped invocation is over when the route is recorded (#1161).
      const ended =
        state.sandbox?.some((i) => !i.ended) === true
          ? { sandbox: state.sandbox.map((i) => (i.ended ? i : { ...i, ended: true })) }
          : {}
      // #1826: the lines a taken route filed and blocked are the attempt's from here on, so a continuation has them.
      const filed =
        d.decision._tag === 'Selected' && d.reply._tag === 'Selected'
          ? (d.reply.lines ?? []).flatMap((l) => (l.blocked === undefined ? [] : [l.blocked]))
          : []
      const settled =
        filed.length === 0 ? ended : { ...ended, blockedLines: mergeBlocked(state.blockedLines ?? [], filed) }
      if (next._tag === 'LandAgain') {
        return {
          ...state,
          ...settled,
          ...at,
          ...ruled,
          landingRetries: Math.max(state.landingRetries ?? 0, next.retry),
          route: d,
        }
      }
      if (next._tag === 'RerunStep') {
        return {
          ...state,
          ...settled,
          ...at,
          ...ruled,
          ...(next.step === 'build' && (next.blocked !== undefined || next.landing === true)
            ? {}
            : { stepRedos: Math.max(state.stepRedos ?? 0, next.retry) }),
          ...(next.step === 'build' && next.landing === true
            ? {}
            : next.step === 'build' && next.blocked !== undefined
              ? { blockedReruns: Math.max(state.blockedReruns ?? 0, next.blocked) }
              : next.step === 'build'
                ? { casesReruns: Math.max(state.casesReruns ?? 0, 1) }
                : {}),
          route: d,
        }
      }
      if (next._tag === 'MergeBaseBranch') {
        return {
          ...state,
          ...settled,
          ...at,
          ...ruled,
          baseMerges: Math.max(state.baseMerges ?? 0, next.merge),
          route: d,
        }
      }
      return next._tag === 'FixRefusal'
        ? {
            ...state,
            ...settled,
            ...at,
            ...ruled,
            implementRound: Math.max(state.implementRound, next.round),
            roundsOpened: [...state.roundsOpened, next.round],
            ...(next.conflict !== undefined
              ? { conflictRounds: Math.max(state.conflictRounds ?? 0, next.conflict) }
              : {}),
            // #1825: a split round with a `flaky` line makes its own `build` that line's one rerun (0108 §25).
            ...(d.reply._tag === 'Selected' && d.reply.lines?.some((l) => l.cause === 'flaky') === true
              ? { casesReruns: Math.max(state.casesReruns ?? 0, 1) }
              : {}),
            route: d,
          }
        : { ...state, ...settled, ...at, ...ruled, route: d }
    }

    case 'SandboxBoundaryRecorded': {
      const d = event.data as PayloadOf<'SandboxBoundaryRecorded'>
      return { ...state, ...at, sandbox: withSandbox(state, d, { boundary: d.boundary }, event.version) }
    }

    case 'SandboxConnectionsRefused': {
      const d = event.data as PayloadOf<'SandboxConnectionsRefused'>
      return { ...state, ...at, sandbox: withSandbox(state, d, { refusals: d.read }, event.version) }
    }

    case 'StepEnded': {
      const d = event.data as PayloadOf<'StepEnded'>
      let next = state
      if (state.sandbox?.some((i) => i.step === d.outcome.step && !i.ended) === true) {
        next = {
          ...next,
          sandbox: state.sandbox.map((i) => (i.step === d.outcome.step && !i.ended ? { ...i, ended: true } : i)),
        }
      }
      // A review round replaces the earlier ones' summaries: an action it did not reach keeps its old
      // verdict, but not an old summary, so insertion order never has to stand for recency (#893).
      if (d.outcome.step === 'review') {
        const steps: Record<string, StepState> = {}
        for (const [k, s] of Object.entries(state.steps)) {
          if (!k.startsWith('review:')) steps[k] = s
          else {
            const { summary: _summary, clipped: _clipped, ...kept } = s
            steps[k] = kept
          }
        }
        next = { ...next, steps }
      }
      for (const action of d.outcome.actions) {
        if (!isReached(action)) continue
        const key = `${d.outcome.step}:${action.name}`
        next = { ...next, steps: withStep(next, stepStateOf(key, action, d.outcome)) }
        if (
          action.yields === 'verdict' &&
          action.result._tag === 'Completed' &&
          action.result.assessment.verdict === 'refused'
        ) {
          next = {
            ...next,
            refusal: {
              key,
              evidence: action.evidence,
              findings: action.result.assessment.findings,
              endedVersion: event.version,
              action: action.name,
            },
          }
        }
        if (action.yields === 'signoff' && action.result._tag === 'Completed' && action.result.requested !== null) {
          next = {
            ...next,
            askedAt: event.at,
            lifecycle: {
              status: 'awaiting-approval',
              step: key,
              onSha: action.onSha,
              question: action.result.requested.question,
            },
          }
        }
      }
      const ended = d.outcome.step
      // #1859: a landing is the one `build` it told to land; the `verify` that build ran spends it, so a later red is judged on
      // its own. A build an earlier `run:` check stopped before `verify` spent nothing: the redo that follows still lands.
      const { landing: _landing, ...kept } = next
      return { ...(verifyRan(d.outcome) ? kept : next), ...at, step: state.step?.step === ended ? null : state.step }
    }

    case 'StepsResolved': {
      const d = event.data as PayloadOf<'StepsResolved'>
      return { ...state, ...at, resolved: { configHash: d.configHash, steps: d.steps, judges: judgesOf(d.recipe) } }
    }

    case 'MergeLaneWaited':
      return { ...state, ...at, laneWaitedAt: event.at }

    case 'RunRefsPublished':
      return { ...state, ...at, published: event.data as PayloadOf<'RunRefsPublished'> }

    case 'RunKeptUncommitted':
      return { ...state, ...at, kept: [...state.kept, event.data as PayloadOf<'RunKeptUncommitted'>] }

    default:
      // See the note in ticket.ts: ignored, not rejected.
      return { ...state, ...at }
  }
}

/**
 * The paid call an account limit cut off, and the prompt it was handed if that was recorded (#1205): the `for` of
 * the last event that names an action's call, a `RunSpent` (a crashed call bills too) or a `RunPrompted`. The
 * call is named by that and never by the last *prompt*, which a failed prompt append leaves on an earlier call;
 * its prompt is the last one recorded for the same `for`, or null where none was.
 */
export function cutOffPromptOf(
  runEvents: readonly Envelope[],
): { readonly for: Extract<SpentFor, { _tag: 'Action' }>; readonly prompt: PayloadOf<'RunPrompted'> | null } | null {
  const same = (a: Extract<SpentFor, { _tag: 'Action' }>, b: SpentFor | undefined) =>
    b?._tag === 'Action' && a.step === b.step && a.name === b.name && a.round === b.round && a.grant === b.grant
  for (let i = runEvents.length - 1; i >= 0; i--) {
    const event = runEvents[i]!
    if (event.type !== 'RunSpent' && event.type !== 'RunPrompted') continue
    const named = (event.data as { for?: SpentFor }).for
    if (named?._tag !== 'Action') continue
    for (let j = runEvents.length - 1; j >= 0; j--) {
      const candidate = runEvents[j]!
      if (candidate.type !== 'RunPrompted') continue
      const d = candidate.data as PayloadOf<'RunPrompted'>
      if (same(named, d.for)) return { for: named, prompt: d }
    }
    return { for: named, prompt: null }
  }
  return null
}

/**
 * **A redo that was waiting when the run stopped** (#1398): the last `StepRedone` of the run, when no `StepStarted`
 * came after it (#1919: bar the `admit` and `prepared` a continuation walks, and a `prepared` redo, for a `build` rerun that carries checks). `said` is what that row recorded, the tail of the message that could not be read. Null otherwise.
 */
export function pendingRedoOf(runEvents: readonly Envelope[]): {
  readonly step: 'design' | 'implement' | 'review' | 'build'
  readonly said: string
  readonly refused?: string
} | null {
  // #1919: the `admit` and `prepared` a continuation walks before the step it goes back to are read past, but only for a
  // `build` rerun that carries checks; every other redo is spent by the first `StepStarted`, as before.
  let preparing = false
  for (let i = runEvents.length - 1; i >= 0; i--) {
    const event = runEvents[i]!
    if (event.type === 'StepStarted') {
      const step = (event.data as PayloadOf<'StepStarted'>).step
      if (step !== 'admit' && step !== 'prepared') return null
      preparing = true
      continue
    }
    if (event.type !== 'StepRedone' && event.type !== 'StepRerunInPlace') continue
    const d = event.data as PayloadOf<'StepRedone'>
    // #1919: a `prepared` redo (registry 503) does not replace the `build` rerun pending behind it: read past it.
    if (d.step === 'prepared' && (d.carried === undefined || d.carried.length === 0)) continue
    // #1919: a `build` rerun that names carried checks is pending too, so a stop before its `StepStarted` is continued
    // and the checks its row recorded reach the next claim rather than being run again.
    if (d.step === 'build' && d.carried !== undefined && d.carried.length > 0) return { step: 'build', said: d.said }
    if (preparing) return null
    if (d.unread !== true) return null
    return d.step === 'design' || d.step === 'implement' || d.step === 'review'
      ? { step: d.step, said: d.said, ...(d.refused === undefined ? {} : { refused: d.refused }) }
      : null
  }
  return null
}

/**
 * **What a step's last ending quoted back** (#1965): the `said` tail and, where a block was found and refused, the `refused`
 * reason an `AgentFailed` outcome recorded on the step's last `StepEnded`. A person's `RedoStep` after the automatic redos
 * were spent has no `StepRedone` to read them from. Null where that ending was not an `AgentFailed` with a tail.
 */
export function unreadOutcomeOf(
  runEvents: readonly Envelope[],
  step: Step,
): { readonly said: string; readonly refused?: string } | null {
  for (let i = runEvents.length - 1; i >= 0; i--) {
    const event = runEvents[i]!
    if (event.type !== 'StepEnded') continue
    const outcome = (event.data as PayloadOf<'StepEnded'>).outcome
    if (outcome.step !== step) return null
    for (const action of outcome.actions) {
      if (action.result._tag !== 'Completed') continue
      const o = 'outcome' in action.result ? action.result.outcome : undefined
      if (o?._tag === 'AgentFailed' && o.said !== undefined)
        return { said: o.said, ...(o.refused === undefined ? {} : { refused: o.refused }) }
    }
    return null
  }
  return null
}

/**
 * **The judge's split of the fix round whose visit began last** (#1825, 0108 §25): the `lineRound` on the latest
 * `StepStarted` of `implement`, which is the cut-off visit where a stop interrupted it. Null where that visit was not
 * a split round's, or no `implement` began.
 */
export function lineRoundStartedOf(
  runEvents: readonly Envelope[],
): NonNullable<PayloadOf<'StepStarted'>['lineRound']> | null {
  for (let i = runEvents.length - 1; i >= 0; i--) {
    const event = runEvents[i]!
    if (event.type !== 'StepStarted') continue
    const d = event.data as PayloadOf<'StepStarted'>
    if (d.step === 'implement') return d.lineRound ?? null
  }
  return null
}

/**
 * **A split round's `flaky` line still owed its one run** (#1825, 0108 §25): the latest split visit's judge answer holds a
 * `flaky` line and no `build` has begun since. A fixer that asked a question and was answered began a visit of its own,
 * with no `lineRound`, so the answer is read past it: a second question must not forget what the first one carried.
 */
export function flakyOwedOf(runEvents: readonly Envelope[]): boolean {
  for (let i = runEvents.length - 1; i >= 0; i--) {
    const event = runEvents[i]!
    if (event.type !== 'StepStarted') continue
    const d = event.data as PayloadOf<'StepStarted'>
    if (d.step === 'build') return false
    if (d.step === 'implement' && d.lineRound !== undefined) return d.lineRound.lines.some((l) => l.cause === 'flaky')
  }
  return false
}

/**
 * The sha `step` began at on its latest arrival in this attempt (#1246): the last `StepStarted` that names one.
 * A redo writes the value it was handed, so every redo of one arrival reads the same sha; a fix round's arrival
 * is a new head and writes its own. Null where no row carries it (an attempt begun before the field).
 */
export function stepStartedAtOf(runEvents: readonly Envelope[], step: string): string | null {
  for (let i = runEvents.length - 1; i >= 0; i--) {
    const event = runEvents[i]!
    if (event.type !== 'StepStarted') continue
    const d = event.data as PayloadOf<'StepStarted'>
    if (d.step === step && typeof d.startedAt === 'string') return d.startedAt
  }
  return null
}

/** `StepRedone`, or the `StepRedone` rows written under its retired name (#1241): one meaning. */
export function isStepRedo(type: string): boolean {
  return type === 'StepRedone' || type === 'StepRerunInPlace'
}

/**
 * Whether a held run left a clean pushed head a fix round can continue from, and
 * if not, why. The conductor's grant, `lingtai status` and the board all ask
 * this; each words the answer itself.
 */
export type SavedHead =
  | { readonly _tag: 'Saved'; readonly head: string; readonly ref: string }
  | { readonly _tag: 'WipHead'; readonly arm: string; readonly armSha: string; readonly recorded: boolean }
  | { readonly _tag: 'BranchDiverged'; readonly arm: string; readonly branch: string }
  | { readonly _tag: 'NoSavedHead' }

/**
 * The rules, in the order the grant checks them: a WIP head first, then a
 * diverged branch, then no head at all. A row without `branchCarries` is carried.
 */
export function savedHeadOf(state: AttemptState): SavedHead {
  const saved = state.published
  if (saved === null) return { _tag: 'NoSavedHead' }
  // A WIP commit on the arm does not taint the clean head already published on
  // the issue branch. Continue that head; never cut from the WIP arm.
  const cleanBranch =
    (saved.outcome === 'published' || saved.outcome === 'already-published') && saved.branchCarries !== false
  if (saved.armSha != null && !cleanBranch) {
    const armSha = saved.armSha
    return {
      _tag: 'WipHead',
      arm: saved.arm,
      armSha,
      recorded: state.kept.some((k) => k.sha === armSha && k.ref === saved.arm),
    }
  }
  if (saved.outcome === 'arm-only') return { _tag: 'BranchDiverged', arm: saved.arm, branch: saved.branch }
  if (!cleanBranch || !saved.headSha || !saved.branch) return { _tag: 'NoSavedHead' }
  return { _tag: 'Saved', head: saved.headSha, ref: saved.branch }
}

/**
 * Where a stopped attempt is re-cut (#1205, #1218, #1244): `at` is the commit, `atRef` the ref that must still carry
 * it (`null`: none does). Nothing is carried onto the cut: a WIP is committed to the branch (0108 §20, #1243), so the
 * saved head already holds it. `atBase` is a head with nothing committed, which is the attempt's own base commit — the
 * caller names it, because the state alone does not. `cannot` says why the head is not one to continue. The
 * conductor's re-cut and the person's `RerunStep` ask this one table, and the board asks it to say whether the move
 * can be made.
 */
export type RerunHead =
  | { readonly at: string; readonly atRef: string | null }
  | { readonly atBase: true }
  | { readonly cannot: string }

/** A WIP kept on an arm before WIP was committed to the branch: nothing continues it, and a re-cut would publish over it. */
const wipOnAnArm = (sha: string, arm: string): RerunHead => ({
  cannot: `the saved work ${sha.slice(0, 7)} is a WIP on ${arm}, kept before WIP was committed to the branch; start a new attempt`,
})

export function rerunHeadOf(state: AttemptState): RerunHead {
  const head = savedHeadOf(state)
  const published = state.published
  switch (head._tag) {
    case 'Saved': {
      // A row written since #1243 never carries an `armSha`: the WIP is the branch head itself. One that does, beside
      // a different head, holds work only the arm has.
      if (published?.armSha != null && published.armSha !== head.head)
        return wipOnAnArm(published.armSha, published.arm)
      return { at: head.head, atRef: head.ref }
    }
    case 'WipHead':
      return wipOnAnArm(head.armSha, head.arm)
    case 'BranchDiverged':
      return {
        cannot: `${head.branch} was not published: ${head.arm} holds the work, and the branch is somebody else's`,
      }
    case 'NoSavedHead': {
      // Nothing committed is a fact the publish records; its absence is not one.
      if (published?.armSha != null) {
        return { cannot: `the kept work ${published.armSha.slice(0, 7)} on ${published.arm} was never recorded` }
      }
      if (published?.outcome !== 'nothing-committed') return { cannot: 'the run recorded no saved head' }
      return { atBase: true }
    }
  }
}

/**
 * The refusal a fixer was still answering, or `undefined`: `refusal` is not
 * cleared by a later pass, so it counts only while its own gate's latest verdict
 * is still `failed` (#935).
 */
export function standingRefusal(state: AttemptState): NonNullable<AttemptState['refusal']> | undefined {
  const { refusal } = state
  if (refusal === null) return undefined
  return state.steps[refusal.key]?.verdict === 'failed' ? refusal : undefined
}

export function reduceAttempt(events: readonly Envelope[]): AttemptState {
  return events.reduce(reduceAttemptEvent, emptyAttempt)
}

/**
 * **How many findings the last route's round was bought on**, or `null` when it
 * is not known (#932). A route that kept the copy answers from it. One that
 * names its `StepEnded` answers from `refusal` when that is the refusal it
 * names — the reducer never resolves from events, so a snapshot taken after the
 * `StepEnded` changes nothing.
 */
export function roundFindingsOf(state: AttemptState): number | null {
  const route = state.route
  if (route === null) return null
  const proposal = route.offer.proposal
  if (proposal._tag !== 'ReviewFindings') return 0
  if (proposal.findings !== undefined) return proposal.findings.length
  const ended = route.offer.ended
  const { refusal } = state
  if (ended === null || ended === undefined || refusal === null) return null
  return refusal.endedVersion === ended.version && refusal.action === ended.action ? refusal.findings.length : null
}

/** The run stream's `StepEnded` outcomes, keyed by their version on it — what `resolveOffer` reads. */
export function stepEndedsOf(events: readonly Envelope[]): (version: number) => StepOutcome | undefined {
  const byVersion = new Map<number, StepOutcome>()
  for (const e of events) {
    if (e.type === 'StepEnded') byVersion.set(e.version, (e.data as PayloadOf<'StepEnded'>).outcome)
  }
  return (version) => byVersion.get(version)
}
