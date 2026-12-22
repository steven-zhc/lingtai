/**
 * 0120 §4's `AttemptNext`, `RequeueCause`, `Spent`, `nextOf` and `spentAfter`.
 *
 * `nextOf` reads the deciding action (`decidingAction`, `action.ts`) by step
 * and yield, never by plugin, and never returns `FixRound` — only a route
 * spends one (0120 §3). `spentAfter` applies what a route already computed,
 * without a second judgement.
 *
 * Imports leaves only — `action.ts`, `proposal.ts`, `wait.ts`,
 * `vocabulary.ts` — never `events.ts` (`vocabulary.ts`'s ESM
 * cycle).
 *
 * **`Landed` is already exported from the root** (`integration.ts:37`), so
 * this file's own `Landed` variant schema stays unexported, like every other
 * variant here — except `FixRound` and `Restart`, exported beside `AttemptNext`
 * and `RequeueCause` so `routing.ts` (#460) can build its `CandidateNext`
 * from the same two schemas rather than declaring second copies: a
 * `FixRound` offer reuses this file's `FixRound` outright, and a `restart`
 * offer wraps this file's `Restart` in `{ _tag: 'Requeued', cause: Restart }`.
 */
import { z } from 'zod'

import { Action, cleared, decidingAction, Integration, reviewedCasesOf, StepOutcome } from './action.ts'
import { disputedText, unclearText } from './implement-outcome.ts'
import { mergeRefusalProposal, Proposal } from './proposal.ts'
import { readEvidenceOfRed, redLineKey } from './verify-evidence.ts'
import { Finding, Step, STEPS } from './vocabulary.ts'
import { AttemptRef, WaitReason } from './wait.ts'

/**
 * A `StepOutcome` that cannot occur under 0120 §1's legality table plus the
 * plugin table, and 0118 §1's narrower `step` fields — thrown rather than
 * silently coerced, following `MissingUpcasterError`'s precedent
 * (`upcast.ts:189`).
 */
export class ImpossibleOutcomeError extends Error {
  override readonly name = 'ImpossibleOutcomeError'
  readonly step: Step
  readonly yields: string

  constructor(step: Step, yields: string, detail: string) {
    super(`${step}/${yields}: ${detail}`)
    this.step = step
    this.yields = yields
  }
}

const Advance = z.object({ _tag: z.literal('Advance'), to: Step })
const Propose = z.object({ _tag: z.literal('Propose'), proposal: Proposal })

/** A fix round's own shape, reused whole by `routing.ts`'s `CandidateNext` (#460). */
export const FixRound = z.object({
  _tag: z.literal('FixRefusal'),
  to: Step.extract(['design', 'implement']),
  round: z.number().int(),
  /**
   * Set on a merge conflict's round (#653): the count of conflict rounds this
   * makes, drawn from its own budget. `round` then stays what `rounds` already
   * was, so nothing that reads `round` as the review's counter is reset by it.
   */
  conflict: z.number().int().optional(),
})
export type FixRound = z.infer<typeof FixRound>

/** A restart's own shape, reused by `routing.ts`'s `CandidateNext` inside `{ _tag: 'Requeued', cause: Restart }` (#460). */
export const Restart = z.object({ _tag: z.literal('NewAttempt'), newAttempt: z.number().int() })
export type Restart = z.infer<typeof Restart>

const NeverStartedCause = z.object({ _tag: z.literal('NeverStarted'), scope: z.enum(['conductor', 'work-item']) })

/**
 * The command a `build` action refused fails on the base commit too (#1208, 0108 §13): the ticket is
 * released keeping its head and the base decides when it is taken again. `evidence` is not carried — it is
 * on the `BaseChecked` this names.
 */
const BaseRedCause = z.object({
  _tag: z.literal('BaseRed'),
  runId: z.string(),
  headSha: z.string(),
  base: z.string(),
  baseSha: z.string(),
  command: z.string(),
  boundary: z.string(),
})

/** 0120 §4's reasons `Requeued` ends a pass, and 0108 §13's red base. */
export const RequeueCause = z.discriminatedUnion('_tag', [Restart, NeverStartedCause, BaseRedCause])
export type RequeueCause = z.infer<typeof RequeueCause>

const Requeued = z.object({ _tag: z.literal('Requeued'), cause: RequeueCause })
const WaitOnPerson = z.object({ _tag: z.literal('WaitOnPerson'), reason: WaitReason })
const Landed = z.object({ _tag: z.literal('Landed'), integrated: z.string() })

/**
 * The base merged into the branch by the system, and the walk resumed at `build`
 * (#593). `merge` is the count this makes — the third mover of `onSha`, and the
 * only next that spends neither a round nor a restart. Reused whole by
 * `routing.ts`'s `CandidateNext`, the way `FixRound` is.
 */
export const MergeBase = z.object({
  _tag: z.literal('MergeBaseBranch'),
  toSha: z.string(),
  merge: z.number().int(),
})
export type MergeBase = z.infer<typeof MergeBase>

/**
 * The landing run again from the head the steps already passed, after the lane's
 * own tries ended `unreachable` or `remote-error` (#1221; 0108 §15). `retry` is
 * the count this makes, against `landingRetries`. It moves no `onSha`
 * and spends no round: a rule's move, never offered to a chooser.
 */
export const LandAgain = z.object({
  _tag: z.literal('LandAgain'),
  retry: z.number().int(),
})
export type LandAgain = z.infer<typeof LandAgain>

/**
 * **The review run on evidence, not on a diff** (#1251, 0108 §18, §21): `implement` declared the work
 * already on the base, and `review` is handed each Done-when item with what satisfies it, at the
 * base's sha. A rule's move, never offered to a chooser; it spends nothing and moves no `onSha`. The
 * items ride on the route so a walk that dies during the check rebuilds check mode from the log.
 */
export const CheckDone = z.object({
  _tag: z.literal('CheckDone'),
  baseSha: z.string(),
  bodyVersion: z.number().int(),
  items: z.array(z.object({ item: z.string(), evidence: z.string() })),
})
export type CheckDone = z.infer<typeof CheckDone>

/**
 * A step run again in place, chosen by a rule (#1224; 0108 §18): `rerun-setup` for a `prepared` an
 * install's registry refused, `ask-again` for an agent whose answer could not be read. `retry` is
 * the count this makes, against `stepRedos`; it spends no round and no restart, and
 * is never offered to a chooser.
 */
export const RerunStep = z.object({
  _tag: z.literal('RerunStep'),
  step: z.enum(['prepared', 'design', 'build', 'review', 'proposed', 'merge']),
  retry: z.number().int(),
  /**
   * `rerun-blocked` (#1826): the build run again because every red line is one a ticket was filed for, so that it passes
   * them. It is the `blocked`th of its kind (owed by progress, `Spent.blockedHeld`; it spends no `stepRedos` and keeps its own ordinal in `blockedReruns`) and **never the attempt's one flaky run** (`casesReruns`): a tooling line
   * is not a flake, and filing one must not leave a later `flaky` answer with nothing to run.
   */
  blocked: z.number().int().optional(),
  /**
   * `land-not-passed` (#1859): the build run once more, told to land a `brief` ticket's red as *acceptance not passed*, so the
   * pass's last `build` carries the record the PR body reads. It spends nothing: no `stepRedos`, no flaky run, no blocked ordinal.
   */
  landing: z.literal(true).optional(),
})
export type RerunStep = z.infer<typeof RerunStep>

/** 0120 §4's next move, with what it spends. */
export const AttemptNext = z.discriminatedUnion('_tag', [
  Advance,
  Propose,
  FixRound,
  MergeBase,
  LandAgain,
  CheckDone,
  RerunStep,
  Requeued,
  WaitOnPerson,
  Landed,
])
export type AttemptNext = z.infer<typeof AttemptNext>

/**
 * Rounds spent this pass, restarts spent on the work item (0120 §4), and the
 * base merges the system made this pass (#593), and the conflict rounds (#653) — absent is none. Reduced from
 * events, never parsed.
 */
export type Spent = {
  rounds: number
  newAttempts: number
  baseMerges?: number
  conflictRounds?: number
  /** Redos of a step (`RerunStep` routes, `StepRerunInPlace`), against `stepRedos`. */
  stepRedos?: number
  /** Landings again (`LandAgain` routes), against `landingRetries`; never spends a step redo. */
  landingRetries?: number
  /** The `rerun-cases` routes taken (`RerunStep` of `build`, #1825): once per attempt, and also a `stepRedos`. */
  casesReruns?: number
  /** The `rerun-blocked` routes taken (#1826): a rerun is owed while `blockedHeld` is at least this. */
  blockedReruns?: number
  /** The distinct failed lines held as blocked by tooling (#1826): what each blocked rerun has to have been bought by. */
  blockedHeld?: number
  /**
   * The keys of the lines a judge has ruled on a second time this attempt (#1827, 0108 §25): the union of the `lines` on
   * every route whose proposal is an agent disputing its line, and of the `ruled` on every `StepStarted` of a visit it split.
   * A line is its use case and its sentence and not its number, because the cases agent's edits renumber. Absent is none.
   */
  reRuled?: readonly string[]
}

type NextOfResult = Extract<AttemptNext, { _tag: 'Advance' | 'Propose' | 'WaitOnPerson' | 'Requeued' | 'Landed' }>

/**
 * What `nextOf` answers after a step ends — never `FixRound`: a step that
 * falls short proposes, and only a route (0120 §3) spends a round.
 */
export function nextOf(outcome: StepOutcome, run: AttemptRef): NextOfResult {
  const step = outcome.step
  if (step === 'claim' || step === 'end') {
    throw new ImpossibleOutcomeError(step, 'none', 'claim and end run outside runPass (0120 §6)')
  }

  const action = decidingAction(outcome)

  if (
    action !== null &&
    action.yields === 'merge' &&
    action.result._tag === 'Completed' &&
    action.result.integration._tag === 'Integrated'
  ) {
    return { _tag: 'Landed', integrated: action.result.integration.mergeSha }
  }

  // #1714: a fixer's `Disputed` after a `verify:` red is answered by the cases agent in the same round. Where it
  // changed the cases the round goes on to `build`; where they stand, the objection reaches a person with both answers.
  const reviewed = reviewedCasesOf(outcome)
  if (reviewed !== null && disputedOf(outcome) !== null) {
    return reviewed.answer._tag === 'change'
      ? { _tag: 'Advance', to: STEPS[STEPS.indexOf(step) + 1]! }
      : {
          _tag: 'Propose',
          proposal: { _tag: 'FixerDisagrees', said: disputedOf(outcome), cases: reviewed.answer.why },
        }
  }

  if (action !== null && !cleared(action)) {
    return environmentFailedOr(outcome, sandboxRefusedOr(outcome, fellShortAs(step, action, run)))
  }

  if (step === 'merge') {
    throw new ImpossibleOutcomeError(step, 'merge', 'merge cleared without an Integrated action')
  }

  return { _tag: 'Advance', to: STEPS[STEPS.indexOf(step) + 1]! }
}

/**
 * **A visit of a fix round a judge split by line, as the log records it** (#1825, 0108 §25): whose visit it is, the judge's
 * whole answer, and the red text that answer was about. `role` and `lines` are `StepStarted.lineRound`, durable before the
 * agent was dispatched; `output` is the `AcceptanceRed`'s.
 */
export type SplitVisit = {
  readonly role: 'code' | 'cases'
  readonly lines: readonly {
    readonly line: number
    readonly cause: 'code' | 'cases' | 'tooling' | 'flaky'
    readonly why: string
  }[]
  readonly output: string
}

/**
 * **An agent given a line of a red acceptance disputes that it is its own** (#1827, 0108 §18, §25), read off the visit that
 * ended and the role the log says it had: the implementer's `Disputed` (only the lines it names), or the cases agent's own
 * `stand` (its whole visit). Null for anything else — including a `stand` a person's cases, an unreadable reply or a refused
 * change recorded, which no agent said.
 */
export function disputeOf(outcome: StepOutcome, visit: SplitVisit | null, plainOutput = ''): Proposal | null {
  if (outcome.step !== 'implement') return null
  // No split visit: the round was bought plainly (no judge declared at `acceptance-red`, or one that named no line), so the
  // lines are unknown and the dispute goes to a person under its own reason. It is read where `nextOf` reads the same
  // `Disputed` after a cases review, whose answer is the cases agent standing.
  if (visit === null) {
    const reviewed = reviewedCasesOf(outcome)
    const said = disputedOf(outcome)
    if (reviewed === null || said === null || reviewed.answer._tag === 'change') return null
    return {
      _tag: 'ImplementerDisagrees',
      output: plainOutput,
      lines: [],
      objection: `${said}; the cases agent answered: ${reviewed.answer.why}`,
    }
  }
  // The lines an agent disputes are the ones it named (the implementer's `Disputed` indexes, which are acceptance-file line
  // numbers on a visit of a split round) among the ones it was given; the cases agent's `stand` answers its whole visit.
  const named = visit.role === 'code' ? disputedLinesOf(outcome) : null
  const own = visit.lines.filter(
    (l) => l.cause === visit.role && (named === null || named.some((n) => n.index === l.line)),
  )
  if (own.length === 0) return null
  const objection =
    visit.role === 'code'
      ? named === null
        ? null
        : named.map((n) => `line ${n.index}: ${n.why}`).join('\n')
      : (() => {
          const answer = reviewedCasesOf(outcome)?.answer
          return answer?._tag === 'stand' && answer.disputed === true ? answer.why : null
        })()
  if (objection === null) return null
  const read = readEvidenceOfRed(visit.output)
  const lines = own.map((l) => {
    const red = read.find((r) => r.stepLine === l.line)
    return {
      line: l.line,
      cause: l.cause,
      why: l.why,
      sentence: red?.step ?? red?.useCase ?? '',
      key: redLineKey(red, l.line),
    }
  })
  return {
    _tag: visit.role === 'code' ? 'ImplementerDisagrees' : 'CasesDisagrees',
    output: visit.output,
    lines,
    objection,
  }
}

/**
 * `nextOf` for a visit that may be a split round's: the dispute where an agent disputed its line, and otherwise whatever
 * `nextOf` answers. Run where `nextOf` is run, with the visit's role read from the log and never from memory, so a restart
 * between the visit's `StepEnded` and the route's append proposes the same thing.
 */
export function nextOfIn(
  outcome: StepOutcome,
  run: AttemptRef,
  visit: SplitVisit | null,
  plainOutput = '',
): NextOfResult {
  const dispute = disputeOf(outcome, visit, plainOutput)
  return dispute === null ? nextOf(outcome, run) : { _tag: 'Propose', proposal: dispute }
}

/** One `Action` narrowed to a single `yields`, the way each helper below takes it. */
type OfYields<Y extends Action['yields']> = Extract<Action, { yields: Y }>

/** The deciding action did not clear: §2's `Propose` cells, or §4's terminal for everything else. No `default` — a new `yields` must be given a case here. */
function fellShortAs(step: Step, action: Action, run: AttemptRef): NextOfResult {
  switch (action.yields) {
    case 'verdict':
      return verdictFellShort(step, action, run)
    case 'signoff':
      return signoffFellShort(step, action, run)
    case 'commit':
      return commitFellShort(step, action, run)
    case 'design':
      return designFellShort(step, action, run)
    case 'worktree':
      return worktreeFellShort(step, action)
    case 'merge':
      return mergeFellShort(step, action)
    case 'nothing':
      return nothingFellShort(step, action)
  }
}

/** No `default` — a new `verdict` result `_tag` must be given a cell here. */
function verdictFellShort(step: Step, action: OfYields<'verdict'>, run: AttemptRef): NextOfResult {
  switch (action.result._tag) {
    case 'Completed':
      return verdictRefusedAs(step, action.name, action.plugin, action.evidence, action.result.assessment.findings)
    case 'NeverStarted':
      return requeuedNeverStarted(action.result.scope)
    case 'AnswerUnreadable':
      return answerUnreadable(step, action.result.raw)
    case 'DiffTooLarge':
      return diffTooLarge(step, action.result.size, action.result.limit)
    case 'EnvironmentFailed': {
      // It judged nothing, at any step: a person, with no round bought (0108 §18, #1689).
      const { _tag: _, ...failure } = action.result
      return { _tag: 'Propose', proposal: { _tag: 'EnvironmentFailed', from: step, ...failure } }
    }
    case 'Interrupted':
      return interruptedAs(step, action.result.cause, action.evidence, run)
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/** No `default` — a new `signoff` result `_tag` must be given a cell here. */
function signoffFellShort(step: Step, action: OfYields<'signoff'>, run: AttemptRef): NextOfResult {
  switch (action.result._tag) {
    case 'Completed':
      return signoffRequired(step, action.name, action.result.requested!.question, run)
    case 'NotDone':
      return setupRefused(step, action.evidence)
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/** No `default` — a new `commit` result `_tag` must be given a cell here. */
function commitFellShort(step: Step, action: OfYields<'commit'>, run: AttemptRef): NextOfResult {
  switch (action.result._tag) {
    case 'Completed': {
      const declared = action.result.outcome
      // What the agent declared (#1250, 0108 §21): each outcome has its own destination.
      switch (declared?._tag) {
        case 'AgentFailed':
          // Redone by rule, the way a crash is (`redoAgentFailed`): the wait is the same shape.
          return {
            _tag: 'WaitOnPerson',
            reason: {
              _tag: 'AgentCrashed',
              run,
              step: 'implement',
              cause: 'crash',
              // Our own sentence only: the agent's prose is not a runtime's failure text, and
              // `wallOf` reads this detail for an account limit.
              detail: declared.why ?? 'the agent declared no outcome',
            },
          }
        case 'Disputed':
          return {
            _tag: 'Propose',
            proposal: {
              _tag: 'FixerDisagrees',
              said: disputedText(declared.findings),
              ...disputedFindingsOf(declared.findings),
            },
          }
        case 'Unclear':
          return {
            _tag: 'Propose',
            proposal: {
              _tag: 'InputNeeded',
              from: 'implement',
              questions: declared.questions,
              ...(declared.questions.length === 0 ? { said: action.result.question ?? unclearText(declared) } : {}),
            },
          }
        case 'AlreadyDone':
          return {
            _tag: 'Propose',
            proposal: {
              _tag: 'AlreadyDone',
              items: declared.items,
              baseSha: declared.baseSha ?? '',
              bodyVersion: declared.bodyVersion ?? 0,
            },
          }
        case 'Implemented':
        case undefined:
        case null:
          // A row written before #1250: a question it asked.
          return {
            _tag: 'Propose',
            proposal: { _tag: 'InputNeeded', from: 'implement', questions: [], said: action.result.question ?? '' },
          }
      }
    }
    case 'Interrupted':
      return interruptedAs(step, action.result.cause, action.evidence, run)
    case 'NotDone':
      return setupRefused(step, action.evidence)
    case 'NeverStarted':
      return requeuedNeverStarted(action.result.scope)
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/** No `default` — a new `design` result `_tag` must be given a cell here. */
function designFellShort(step: Step, action: OfYields<'design'>, run: AttemptRef): NextOfResult {
  switch (action.result._tag) {
    case 'Drafted':
      throw new ImpossibleOutcomeError(step, action.yields, 'Drafted always clears')
    case 'Asked': {
      // At `design` before #1752 and at `implement` now, where the cases agent asks beside the implementer.
      const designFrom = step === 'implement' ? 'implement' : 'design'
      const { questions, question } = action.result
      return {
        _tag: 'Propose',
        proposal:
          questions !== undefined && questions.length > 0
            ? { _tag: 'InputNeeded', from: designFrom, questions }
            : { _tag: 'InputNeeded', from: designFrom, questions: [], said: question },
      }
    }
    case 'AnswerUnreadable':
      // The cases agent's, at `implement` (#1752): the cases were unreadable and the change was not judged, so it is
      // the step's environment (`environmentFailedOr` says it to a person) and not an unreadable verdict.
      return step === 'implement' ? setupRefused(step, action.evidence) : answerUnreadable(step, action.result.raw)
    case 'Interrupted':
      return interruptedAs(step, action.result.cause, action.evidence, run)
    case 'NotDone':
      return setupRefused(step, action.evidence)
    case 'NeverStarted':
      return requeuedNeverStarted(action.result.scope)
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/** No `default` — a new `worktree` result `_tag` must be given a cell here. */
function worktreeFellShort(step: Step, action: OfYields<'worktree'>): NextOfResult {
  switch (action.result._tag) {
    case 'NotDone':
      return setupRefused(step, action.evidence)
    case 'Completed':
      throw new ImpossibleOutcomeError(step, action.yields, 'Completed always clears')
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/** No `default` — a new `merge` result `_tag` must be given a cell here. */
function mergeFellShort(step: Step, action: OfYields<'merge'>): NextOfResult {
  switch (action.result._tag) {
    case 'Completed':
      return mergeCompletedRefused(step, action.result.integration, action.evidence)
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/** No `default` — a new `nothing` result `_tag` must be given a cell here. */
function nothingFellShort(step: Step, action: OfYields<'nothing'>): NextOfResult {
  switch (action.result._tag) {
    case 'NotDone':
      return setupRefused(step, action.evidence)
    case 'Completed':
      throw new ImpossibleOutcomeError(step, action.yields, 'Completed always clears')
    case 'Waived':
    case 'NotReached':
      throw new ImpossibleOutcomeError(step, action.yields, action.result._tag)
  }
}

/**
 * **A step whose environment did not work goes to a person, at any step** (0108 §24, #1689). Where the outcome
 * carries an environment failure — a port failure that is `lasting`, or `unknown` after its retry, which the
 * pipeline's catch read — and the answer is not an advance, the answer is `EnvironmentFailed`, whatever red the
 * deciding action's own result mapped to: nothing was judged about the change. It is applied outside
 * `sandboxRefusedOr`, because a revoked token explains a refused host and not the other way round.
 */
function environmentFailedOr(outcome: StepOutcome, answer: NextOfResult): NextOfResult {
  const environment = outcome.environment
  if (environment === undefined) return answer
  if (answer._tag !== 'Propose' && answer._tag !== 'WaitOnPerson') return answer
  return { _tag: 'Propose', proposal: { _tag: 'EnvironmentFailed', from: outcome.step, ...environment } }
}

/**
 * **A step the sandbox refused or could not provide goes to a person** (0127
 * §14, #1157). Where the answer is one of the four red proposals a refused
 * host or a lost sandbox would explain, and the outcome carries one, it is
 * `SandboxRefused` instead — a fix round an agent cannot win is not bought.
 * A step that failed for another reason while a host was refused lands here
 * too: that errs toward a person, and is not told apart.
 * `unavailable` wins over `connections`: the sandbox was lost, and hosts from
 * earlier runs are secondary.
 */
function sandboxRefusedOr(outcome: StepOutcome, answer: NextOfResult): NextOfResult {
  const sandbox = outcome.sandbox
  if (sandbox === undefined || answer._tag !== 'Propose') return answer
  const proposal = answer.proposal
  if (
    proposal._tag !== 'BuildRed' &&
    proposal._tag !== 'AcceptanceRed' &&
    proposal._tag !== 'VerifyRed' &&
    proposal._tag !== 'SetupRefused' &&
    proposal._tag !== 'CheckRefused'
  ) {
    return answer
  }
  const hosts = sandbox.refused ?? []
  if (sandbox.unavailable === undefined && hosts.length === 0) return answer
  const from = outcome.step
  return {
    _tag: 'Propose',
    proposal:
      sandbox.unavailable !== undefined
        ? {
            _tag: 'SandboxRefused',
            from,
            cause: 'unavailable',
            hosts: [],
            said: sandbox.unavailable,
            output: proposal.output,
          }
        : { _tag: 'SandboxRefused', from, cause: 'connections', hosts, said: null, output: proposal.output },
  }
}

/** A refusing `verdict`, by step (0120 §2's table). No `default` — `claim`, `end` cannot carry one, and `admit`, `design`, `implement` never legally run a `verdict`. */
function verdictRefusedAs(
  step: Step,
  actionName: string,
  plugin: string,
  evidence: string,
  findings: Finding[],
): NextOfResult {
  switch (step) {
    case 'prepared':
      return setupRefused(step, evidence)
    case 'build':
      // A build stopped by its `verify:` is the acceptance cases red (0108 §18, #1824), not a red `run:` check.
      return {
        _tag: 'Propose',
        proposal: { _tag: plugin === 'verify' ? 'AcceptanceRed' : 'BuildRed', output: evidence },
      }
    case 'review': {
      // `fix.ts:375`'s `actionable`: a finding without a failure scenario is an opinion.
      const actionable = findings.some((f) => f.failureScenario.trim() !== '')
      return actionable
        ? { _tag: 'Propose', proposal: { _tag: 'ReviewFindings', findings } }
        : { _tag: 'Propose', proposal: { _tag: 'ReviewEmpty', said: evidence, findings } }
    }
    case 'proposed':
    case 'merge':
      return checkRefused(step, actionName, evidence)
    case 'claim':
    case 'admit':
    case 'design':
    case 'implement':
    case 'end':
      throw new ImpossibleOutcomeError(step, 'verdict', `a verdict refusal cannot happen at ${step}`)
  }
}

/** The merge lane's own refusal, having already excluded `Integrated` (`nextOf`'s first check). */
function mergeCompletedRefused(step: Step, integration: Integration, evidence: string): NextOfResult {
  switch (integration._tag) {
    case 'Conflicted':
      return {
        _tag: 'Propose',
        proposal: mergeRefusalProposal('conflict', evidence, {
          paths: integration.paths,
          baseSha: integration.baseSha,
          headSha: integration.headSha,
        }),
      }
    case 'BaseMoved':
      return {
        _tag: 'Propose',
        proposal: mergeRefusalProposal('base-moved', evidence, null, {
          paths: integration.paths,
          fromSha: integration.fromSha,
          toSha: integration.toSha,
        }),
      }
    case 'IntegrationRefused':
      return { _tag: 'Propose', proposal: mergeRefusalProposal(integration.reason, evidence, null) }
    case 'Integrated':
      throw new ImpossibleOutcomeError(step, 'merge', 'Integrated already handled before nextOf falls short')
  }
}

/** `out-of-turns`/`out-of-usd` is a budget; every other cause is a crash, at the steps 0118's `AgentCrashed` allows. */
function interruptedAs(
  step: Step,
  cause: 'crash' | 'timeout' | 'aborted' | 'out-of-turns' | 'out-of-usd',
  detail: string,
  run: AttemptRef,
): NextOfResult {
  if (cause === 'out-of-turns' || cause === 'out-of-usd') {
    return {
      _tag: 'Propose',
      proposal: { _tag: 'BudgetExhausted', from: step, kind: cause, turns: null, costUsd: null, detail },
    }
  }
  // A thrown action (#1585) can stop at `admit`, `prepared` and `build` too, so
  // only `claim` and `end` are refused; `nextOf` throws for those first.
  if (step === 'claim' || step === 'end') {
    throw new ImpossibleOutcomeError(step, 'agent', `AgentCrashed{${cause}} cannot happen at ${step}`)
  }
  return { _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed', run, step, cause, detail } }
}

function answerUnreadable(step: Step, raw: string): NextOfResult {
  if (step !== 'design' && step !== 'review' && step !== 'proposed' && step !== 'merge') {
    throw new ImpossibleOutcomeError(step, 'verdict|design', `AnswerUnreadable cannot happen at ${step}`)
  }
  return { _tag: 'Propose', proposal: { _tag: 'AnswerUnreadable', from: step, raw } }
}

function diffTooLarge(step: Step, size: number, limit: number): NextOfResult {
  if (step !== 'design' && step !== 'review' && step !== 'proposed' && step !== 'merge') {
    throw new ImpossibleOutcomeError(step, 'verdict', `DiffTooLarge cannot happen at ${step}`)
  }
  return { _tag: 'Propose', proposal: { _tag: 'DiffTooLarge', from: step, size, limit } }
}

function setupRefused(step: Step, why: string): NextOfResult {
  return { _tag: 'Propose', proposal: { _tag: 'SetupRefused', from: step, output: why } }
}

function checkRefused(step: Step, actionName: string, evidence: string): NextOfResult {
  if (step !== 'proposed' && step !== 'merge') {
    throw new ImpossibleOutcomeError(step, 'verdict', `CheckRefused cannot happen at ${step}`)
  }
  return { _tag: 'Propose', proposal: { _tag: 'CheckRefused', from: step, output: evidence, action: actionName } }
}

function signoffRequired(step: Step, actionName: string, question: string, run: AttemptRef): NextOfResult {
  if (step !== 'proposed' && step !== 'merge') {
    throw new ImpossibleOutcomeError(step, 'signoff', `SignoffRequired cannot happen at ${step}`)
  }
  return { _tag: 'WaitOnPerson', reason: { _tag: 'SignoffRequired', run, step, action: actionName, question } }
}

function requeuedNeverStarted(scope: 'conductor' | 'work-item'): NextOfResult {
  return { _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope } }
}

/**
 * The findings a `Disputed` named, each with its reason, for the proposal to carry (#1763). Only when every number named a
 * finding the outcome stored: one that did not leaves the row without `disputed`, which is an unknown value and voids nothing.
 */
export function disputedFindingsOf(findings: readonly { why: string; finding?: Finding | undefined }[]): {
  disputed?: { finding: Finding; why: string }[]
} {
  const named = findings.flatMap((f) => (f.finding === undefined ? [] : [{ finding: f.finding, why: f.why }]))
  return findings.length > 0 && named.length === findings.length ? { disputed: named } : {}
}

/** The entries of the agent's `Disputed` (#1827), each with the number it named; `null` where it declared otherwise. */
export function disputedLinesOf(outcome: StepOutcome): readonly { index: number; why: string }[] | null {
  for (const action of outcome.actions) {
    if (
      action.yields === 'commit' &&
      action.plugin === 'agent' &&
      action.result._tag === 'Completed' &&
      action.result.outcome?._tag === 'Disputed'
    )
      return action.result.outcome.findings
  }
  return null
}

/** What the agent said when it declared `Disputed` (#1250), finding by finding; `null` where it declared otherwise. */
export function disputedOf(outcome: StepOutcome): string | null {
  for (const action of outcome.actions) {
    if (
      action.yields === 'commit' &&
      action.plugin === 'agent' &&
      action.result._tag === 'Completed' &&
      action.result.outcome?._tag === 'Disputed'
    )
      return disputedText(action.result.outcome.findings)
  }
  return null
}

/**
 * What a `AttemptNext` spends, applied without a second judgement (0120 §4):
 * `FixRound` sets this pass's rounds (a conflict round sets `conflictRounds`
 * and leaves `rounds` alone, #653), a `Restart` sets the item's restarts
 * and resets rounds to 0, and everything else — including
 * `Requeued{NeverStarted}` — leaves `spent` unchanged.
 */
export function spentAfter(spent: Spent, next: AttemptNext): Spent {
  switch (next._tag) {
    case 'FixRefusal':
      return next.conflict === undefined
        ? { ...spent, rounds: next.round }
        : { ...spent, conflictRounds: next.conflict }
    case 'MergeBaseBranch':
      return { ...spent, baseMerges: next.merge }
    case 'LandAgain':
      return { ...spent, landingRetries: next.retry }
    case 'RerunStep':
      if (next.step === 'build' && next.landing === true) return spent
      if (next.step === 'build' && next.blocked !== undefined) {
        return { ...spent, blockedReruns: next.blocked }
      }
      return next.step === 'build'
        ? { ...spent, stepRedos: next.retry, casesReruns: Math.max(spent.casesReruns ?? 0, 1) }
        : { ...spent, stepRedos: next.retry }
    case 'Requeued':
      return next.cause._tag === 'NewAttempt' ? { ...spent, rounds: 0, newAttempts: next.cause.newAttempt } : spent
    case 'Advance':
    case 'Propose':
    case 'CheckDone':
    case 'WaitOnPerson':
    case 'Landed':
      return spent
  }
}
