/**
 * 0120 §1's `Action`, typed by what it `yields`, and `StepOutcome`, a step
 * ending with every action it declared.
 *
 * Zod, not `Data.TaggedEnum`: 0101 §4 keeps `@lingtai/domain`'s only
 * dependency `zod`, and 0101 §1 wants events as zod schemas so a reader can
 * parse what the log actually holds. `_tag` is the discriminant on each
 * result union, matching the other unions here.
 *
 * Types only — nothing calls these yet. #464 puts `StepOutcome` on the log as
 * `StepEnded`.
 *
 * Imports from `vocabulary.ts` rather than from `events.ts`: `vocabulary.ts`
 * explains why a file here cannot import `events.ts` back without an ESM
 * cycle, and #464's `StepEnded` is the same situation this file is a leaf
 * for.
 */
import { z } from 'zod'

import { BlockedLine } from './blocked-line.ts'
import { ImplementOutcome } from './implement-outcome.ts'
import { TriageQuestion } from './triage.ts'
import { Finding, RefusalReason, Step } from './vocabulary.ts'

/**
 * A wait's own id, 0118 §6's. Declared here, branded, because nothing else
 * owns it yet.
 */
export const WaitId = z.string().brand<'WaitId'>()
export type WaitId = z.infer<typeof WaitId>

/**
 * **A `brief` ticket's acceptance that passed without being green** (0132 §8, #1658): red after the fix rounds, or
 * no cases written. A field and not prose, so the PR's body and the board find it without reading evidence.
 * `reason` is `null` where nothing recorded one. A screenshot is an absolute path, not a URL.
 */
export const AcceptanceNotPassed = z.object({
  /** The `verify.environments` name it ran in: a ticket may carry several `verify` actions, one flag each. */
  environment: z.string(),
  /** `no-script` is the word a row written before #1715 carries for `no-cases`: read, never written. */
  why: z.enum(['red', 'no-cases', 'no-script', 'blocked', 'verification-path', 'untested']),
  /** Absent on a row written before #1715, which called it `scriptPath`. */
  casesPath: z.string().optional(),
  reason: z.string().nullable(),
  /** The changed files on the verification path, for `verification-path` (#1858); absent on a row written before it. */
  files: z.array(z.string()).optional(),
  useCases: z.array(
    z.object({
      name: z.string(),
      line: z.number().int().nonnegative(),
      status: z.enum(['passed', 'failed', 'broken', 'skipped']),
      screenshot: z.string().nullable(),
      /** The lines of it a judge read as the tooling's and the attempt went on with (#1826); absent on a row written before it. */
      blocked: z.array(BlockedLine).optional(),
      /** The steps that could not be tested, with the reason (#2005); absent on a row written before it. */
      untested: z
        .array(z.object({ line: z.number().int().nonnegative(), step: z.string(), reason: z.string() }))
        .optional(),
    }),
  ),
  /** Every `check:` of the run was not tested (#2005); absent on a row written before it. */
  nothingTested: z.literal(true).optional(),
})
export type AcceptanceNotPassed = z.infer<typeof AcceptanceNotPassed>

/** A `verdict` action's completed result: what a check or a reviewer found. */
export const Assessment = z.object({
  verdict: z.enum(['accepted', 'refused']),
  findings: z.array(Finding),
  /** Set when acceptance passed without being green (#1658); absent when it passed. Old rows parse unchanged. */
  acceptance: AcceptanceNotPassed.optional(),
  /** The cold reviewer's summary of the change (0103 §3, #890); absent on a row written before it. */
  summary: z.string().optional(),
  /** Set when the reviewer read only the first `read` of `of` characters of the diff (#892); absent means not clipped. */
  clipped: z.object({ read: z.number().int().nonnegative(), of: z.number().int().nonnegative() }).optional(),
})
export type Assessment = z.infer<typeof Assessment>

/** A `design` action's drafted result. Both fields come from the same action (`action.ts:212`). */
export const Design = z.object({
  document: z.string(),
  /** `""` is "no design needed". */
  locator: z.string().optional(),
})
export type Design = z.infer<typeof Design>

/** A `merge` action's completed result: what the lane did with the diff. */
export const Integration = z.discriminatedUnion('_tag', [
  z.object({ _tag: z.literal('Integrated'), mergeSha: z.string() }),
  z.object({
    _tag: z.literal('Conflicted'),
    /**
     * `null` where the action's own result carries none — `actionOf` reaches
     * this off the merge action's `ActionResult.conflict`, which is only set
     * when the real lane refused with one (`#466`). Never `[]`/`''`: an
     * absent field and an empty one are different facts, and `Hold.Routed`'s
     * own fields are `null` for the same reason.
     */
    paths: z.array(z.string()).nullable(),
    baseSha: z.string().nullable(),
    headSha: z.string().nullable(),
  }),
  z.object({
    _tag: z.literal('BaseMoved'),
    /** `null` where the action's own result carries none — the same reason `Conflicted`'s are (#466). */
    paths: z.array(z.string()).nullable(),
    /** The merge-base the branch was last reviewed against. */
    fromSha: z.string().nullable(),
    /** The base the clean trial merge was proved against: what the system merges in. */
    toSha: z.string().nullable(),
  }),
  z.object({
    _tag: z.literal('IntegrationRefused'),
    reason: RefusalReason.exclude(['conflict', 'base-moved']),
  }),
])
export type Integration = z.infer<typeof Integration>

/** An account wall, an unmet environment: nothing ran, and it was never going to. */
export const NeverStarted = z.object({
  _tag: z.literal('NeverStarted'),
  scope: z.enum(['conductor', 'work-item']),
})
export type NeverStarted = z.infer<typeof NeverStarted>

/** An earlier action in the step fell short, so this one did not run. */
export const NotReached = z.object({ _tag: z.literal('NotReached') })
export type NotReached = z.infer<typeof NotReached>

/** An agent action stopped mid-run, for one of these four causes. */
export const Interrupted = z.object({
  _tag: z.literal('Interrupted'),
  cause: z.enum(['crash', 'timeout', 'aborted', 'out-of-turns', 'out-of-usd']),
})
export type Interrupted = z.infer<typeof Interrupted>

/** The agent answered, and the machine could not read it. */
export const AnswerUnreadable = z.object({
  _tag: z.literal('AnswerUnreadable'),
  raw: z.string(),
})
export type AnswerUnreadable = z.infer<typeof AnswerUnreadable>

/**
 * The diff was longer than the reviewer would read whole (`runtime.budget.diff`),
 * so no reviewer was paid (0108 §14). `size` and `limit` are `diff.length` and the
 * limit it was compared with, in the same unit the clip uses.
 */
export const DiffTooLarge = z.object({
  _tag: z.literal('DiffTooLarge'),
  size: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative(),
})
export type DiffTooLarge = z.infer<typeof DiffTooLarge>

/**
 * The environment a step ran in did not work: a `verify:`'s cases would not start, a step could not be read, a
 * model did not answer (0132, #1648), or a port failed for good — `lasting`, or `unknown` after its retry (0108
 * §24, #1689). It judged nothing about the change, so it is not a refusal and buys no round: it goes to a person.
 * `said` is the sentence they read; `detail`, `retries` and `repair` are a port failure's own words, the retries
 * spent and the command that repairs it. All three are absent where the failure was not a port's, and in an event
 * written before they existed.
 */
export const EnvironmentFailed = z.object({
  _tag: z.literal('EnvironmentFailed'),
  said: z.string(),
  detail: z.string().optional(),
  retries: z.number().int().nonnegative().optional(),
  repair: z.string().nullable().optional(),
  /** A person's answer that was refused, not applied (#1812): it is told and never asked again, so it spends no `personAsks`. */
  answerRefused: z.literal(true).optional(),
})
export type EnvironmentFailed = z.infer<typeof EnvironmentFailed>

/** A mechanical operation did not happen: a file not kept, a tree not cut or not restored. */
export const NotDone = z.object({ _tag: z.literal('NotDone') })
export type NotDone = z.infer<typeof NotDone>

/** Not run: a person approved past it in that wait (0120 §6). */
export const Waived = z.object({
  _tag: z.literal('Waived'),
  waitId: WaitId,
})
export type Waived = z.infer<typeof Waived>

/** What every action carries, whatever it yields. */
export const ActionBase = z.object({
  /** `'run'`, `'agent'`, `'watch'`, `'file'`, …: open (0120 principle 8). */
  plugin: z.string(),
  /** As the recipe writes it. */
  name: z.string(),
  /** Where the branch stood when this action's turn came, run or not. */
  onSha: z.string(),
  /** What the plugin said, for a person; nothing branches on it; `""` when not run. */
  evidence: z.string(),
})
export type ActionBase = z.infer<typeof ActionBase>

const VerdictAction = ActionBase.extend({
  yields: z.literal('verdict'),
  result: z.discriminatedUnion('_tag', [
    z.object({ _tag: z.literal('Completed'), assessment: Assessment }),
    AnswerUnreadable,
    DiffTooLarge,
    EnvironmentFailed,
    Interrupted,
    NeverStarted,
    Waived,
    NotReached,
  ]),
})

const SignoffAction = ActionBase.extend({
  yields: z.literal('signoff'),
  result: z.discriminatedUnion('_tag', [
    // `requested: null` — not triggered.
    z.object({ _tag: z.literal('Completed'), requested: z.object({ question: z.string() }).nullable() }),
    Waived,
    // A mechanical operation did not happen: the dependency a `watch:`/`human:`
    // reads before it can even ask (`deps.changedFiles()`, say) threw.
    NotDone,
    NotReached,
  ]),
})

const CommitAction = ActionBase.extend({
  yields: z.literal('commit'),
  result: z.discriminatedUnion('_tag', [
    // `head`: where a commit left the branch; `null`: nothing committed.
    // `outcome`: what the agent declared and the facts corrected (0108 §21, #1250). Absent on a
    // row written before, and `null` on a kept `run:` — which is not an agent and declares
    // nothing. `question` stays beside it for an `Unclear`, as the sentence readers of the old
    // shape already read.
    z.object({
      _tag: z.literal('Completed'),
      head: z.string().nullable(),
      question: z.string().nullable(),
      outcome: ImplementOutcome.nullable().optional(),
    }),
    // Committed part of it, then stopped.
    Interrupted.extend({ head: z.string().nullable() }),
    // A kept-run could not restore the tree (`kept-run-action.ts:80`).
    NotDone,
    NeverStarted,
    Waived,
    NotReached,
  ]),
})

/** One changed line of the cases file and the sentence of the ticket it was changed on (#1714). */
export const CaseEdit = z.object({
  /** A line of the cases file as it stood before the round. */
  line: z.number().int().min(1),
  /** What the line is now: several lines, or empty where the line is removed. */
  now: z.string(),
  /** A sentence of the ticket body, verbatim. */
  quote: z.string(),
})
export type CaseEdit = z.infer<typeof CaseEdit>

/** One sentence of the cases and the step it was translated to, as committed in `cases.steps.json` (0132 §2). */
export const TranslatedStep = z.object({ sentence: z.string(), step: z.string() })
export type TranslatedStep = z.infer<typeof TranslatedStep>

/** What the cases agent answered in fix round `round` (#1714). */
export const ReviewedCases = z.object({
  round: z.number().int().min(0),
  answer: z.discriminatedUnion('_tag', [
    z.object({
      _tag: z.literal('stand'),
      why: z.string(),
      /**
       * True only where the cases agent itself answered `stand` (#1827): an agent objecting to the line it was given. A person's
       * cases, an unreadable reply and a refused or empty change record `stand` too and are no objection. Absent on a row written before.
       */
      disputed: z.literal(true).optional(),
    }),
    z.object({ _tag: z.literal('change'), edits: z.array(CaseEdit).min(1) }),
  ]),
})
export type ReviewedCases = z.infer<typeof ReviewedCases>

const DesignAction = ActionBase.extend({
  yields: z.literal('design'),
  result: z.discriminatedUnion('_tag', [
    // `head`: a `file:` destination's own commit, where keeping the design
    // moved the branch. Absent for the drafting agent, which never commits.
    z.object({
      _tag: z.literal('Drafted'),
      design: Design,
      head: z.string().nullable().optional(),
      // The acceptance agent's reason for writing no cases, on a `brief` ticket (#1676).
      declined: z.object({ reason: z.string().min(1) }).optional(),
      // The cases agent's answer in a fix round bought by a red `verify:` (#1714): the cases stand, or these lines
      // changed, each quoting the ticket. Absent on every other run of the action.
      reviewed: ReviewedCases.optional(),
      // The translation the run committed beside the cases, in full (0132 §2): what the PR body shows beside each
      // sentence. Set where the run kept the cases or their translation; the last one recorded is the branch's.
      translated: z.array(TranslatedStep).optional(),
    }),
    // `questions`: what was asked in triage's shape (#1253); `question` is its text. Absent on a row written before.
    z.object({
      _tag: z.literal('Asked'),
      question: z.string(),
      draft: z.string().nullable(),
      questions: z.array(TriageQuestion).optional(),
    }),
    AnswerUnreadable,
    Interrupted,
    NotDone,
    NeverStarted,
    Waived,
    NotReached,
  ]),
})

const WorktreeAction = ActionBase.extend({
  yields: z.literal('worktree'),
  result: z.discriminatedUnion('_tag', [
    z.object({ _tag: z.literal('Completed'), head: z.string() }),
    NotDone,
    Waived,
    NotReached,
  ]),
})

const MergeAction = ActionBase.extend({
  yields: z.literal('merge'),
  result: z.discriminatedUnion('_tag', [
    z.object({ _tag: z.literal('Completed'), integration: Integration }),
    Waived,
    NotReached,
  ]),
})

const NothingAction = ActionBase.extend({
  yields: z.literal('nothing'),
  // Did something; the pass asks only whether it did.
  result: z.discriminatedUnion('_tag', [z.object({ _tag: z.literal('Completed') }), NotDone, Waived, NotReached]),
})

/**
 * One operation on the world, typed by what it yields to its step (0120
 * principle 8). A plugin's own detail is its `evidence`, never a type.
 */
export const Action = z.discriminatedUnion('yields', [
  VerdictAction,
  SignoffAction,
  CommitAction,
  DesignAction,
  WorktreeAction,
  MergeAction,
  NothingAction,
])
export type Action = z.infer<typeof Action>

/** An action that ran far enough to have a result of its own: `NotReached` excluded. */
export type Reached = Action & { result: Exclude<Action['result'], NotReached> }

export function isReached(action: Action): action is Reached {
  return action.result._tag !== 'NotReached'
}

/** A step ending, with every action it declared, the ones not run included. */
export const StepOutcome = z.object({
  step: Step,
  round: z.number().int(),
  actions: z.array(Action),
  /**
   * What the sandbox did to this step (#1157), read by `nextOf` and nothing
   * else. Absent when it did nothing, or the step was not sandboxed, or the
   * outcome was written before the field existed.
   * `refused` is the distinct non-telemetry hosts the sandbox refused;
   * `unavailable` is srt's sentence where the host lost the sandbox.
   */
  sandbox: z
    .object({
      refused: z.array(z.string()).optional(),
      unavailable: z.string().optional(),
    })
    .optional(),
  /**
   * The environment failure the deciding action ended on (#1689), read by `nextOf` and nothing else: it answers
   * `EnvironmentFailed` at any step, ahead of the action's own red proposal and of `sandbox`. Absent when the
   * action said nothing of the kind, or the outcome was written before the field existed.
   */
  environment: z
    .object({
      said: z.string(),
      detail: z.string().optional(),
      retries: z.number().int().nonnegative().optional(),
      repair: z.string().nullable().optional(),
      answerRefused: z.literal(true).optional(),
    })
    .optional(),
})
export type StepOutcome = z.infer<typeof StepOutcome>

/**
 * Whether an action cleared, derived from its yield and result alone (0120
 * §1's *Cleared when* table) — never stored. No `default`: with `strict` on,
 * a new `yields` or result `_tag` makes this non-exhaustive and
 * `pnpm typecheck` goes red rather than silently falling through.
 */
export function cleared(action: Action): boolean {
  switch (action.yields) {
    case 'verdict':
      switch (action.result._tag) {
        case 'Completed':
          return action.result.assessment.verdict === 'accepted'
        case 'Waived':
          return true
        case 'AnswerUnreadable':
        case 'DiffTooLarge':
        case 'EnvironmentFailed':
        case 'Interrupted':
        case 'NeverStarted':
        case 'NotReached':
          return false
      }
    case 'signoff':
      switch (action.result._tag) {
        case 'Completed':
          return action.result.requested === null
        case 'Waived':
          return true
        case 'NotDone':
        case 'NotReached':
          return false
      }
    case 'commit':
      switch (action.result._tag) {
        case 'Completed':
          // A declared outcome is the whole answer; only `Implemented` clears.
          return action.result.outcome == null
            ? action.result.question === null
            : action.result.outcome._tag === 'Implemented'
        case 'Waived':
          return true
        case 'Interrupted':
        case 'NotDone':
        case 'NeverStarted':
        case 'NotReached':
          return false
      }
    case 'design':
      switch (action.result._tag) {
        case 'Drafted':
          return true
        case 'Waived':
          return true
        case 'Asked':
        case 'AnswerUnreadable':
        case 'Interrupted':
        case 'NotDone':
        case 'NeverStarted':
        case 'NotReached':
          return false
      }
    case 'worktree':
      switch (action.result._tag) {
        case 'Completed':
          return true
        case 'Waived':
          return true
        case 'NotDone':
        case 'NotReached':
          return false
      }
    case 'merge':
      switch (action.result._tag) {
        case 'Completed':
          return action.result.integration._tag === 'Integrated'
        case 'Waived':
          return true
        case 'NotReached':
          return false
      }
    case 'nothing':
      switch (action.result._tag) {
        case 'Completed':
          return true
        case 'Waived':
          return true
        case 'NotDone':
        case 'NotReached':
          return false
      }
  }
}

/** The last action in the step that is not `NotReached`, or `null` when every action is. */
export function decidingAction(outcome: StepOutcome): Action | null {
  const index = lastDecidingIndex(outcome.actions)
  return index === -1 ? null : outcome.actions[index]!
}

/**
 * Whether a `build` was stopped by its `verify:` — the acceptance cases, not a `run:` check (#1714, #1824).
 * Read off the step outcome so a log written before `AcceptanceRed` existed (a `BuildRed` for the same stop) agrees.
 */
export function stoppedByVerify(outcome: StepOutcome): boolean {
  return outcome.step === 'build' && decidingAction(outcome)?.plugin === 'verify'
}

/**
 * The commits an acceptance red was observed on (#1840): the `onSha` of every `verify` action that ran in a `build`
 * stopped by its `verify:`, empty values (unknown) dropped and repeats removed. Empty where the step was not that.
 */
export function verifiedOn(outcome: StepOutcome): readonly string[] {
  if (!stoppedByVerify(outcome)) return []
  const shas = outcome.actions
    .filter((a) => a.plugin === 'verify' && a.result._tag !== 'NotReached' && a.onSha !== '')
    .map((a) => a.onSha)
  return shas.filter((sha, i) => shas.indexOf(sha) === i)
}

/**
 * Whether a `build`'s `verify:` ran (#1859): every `verify` action was reached, and there is one. A landing is spent by the
 * `verify` it told to land and only by a `build` that cleared, so a `build` an earlier `run:` check stopped before a later `verify` (`verify: api`, `pnpm test`
 * red, `verify: web` not reached) never consumed it: the `verify` that did not run is the one still owed the landing.
 */
export function verifyRan(outcome: StepOutcome): boolean {
  if (outcome.step !== 'build') return false
  const verifies = outcome.actions.filter((a) => a.plugin === 'verify')
  // A `run:` check that refused after the `verify` landed leaves the build red: the redo's `verify` is still owed the landing.
  return verifies.length > 0 && verifies.every((a) => a.result._tag !== 'NotReached') && stepCleared(outcome)
}

function lastDecidingIndex(actions: Action[]): number {
  for (let i = actions.length - 1; i >= 0; i--) {
    if (actions[i]!.result._tag !== 'NotReached') return i
  }
  return -1
}

/**
 * Whether the step cleared: the deciding action cleared, or the step had no
 * actions at all (0120:231-232).
 */
export function stepCleared(outcome: StepOutcome): boolean {
  const deciding = decidingAction(outcome)
  return deciding === null || cleared(deciding)
}

/**
 * The last `head` in the step, skipping a `null` one — a kept-run that
 * committed nothing after an agent that did commit leaves the agent's head
 * (0120:242-243). Four results carry one: `commit` `Completed`, `commit`
 * `Interrupted`, `worktree` `Completed`, and `design` `Drafted` — the last for
 * a `file:` destination alone, since the drafting agent never sets it.
 */
export function headOf(outcome: StepOutcome): string | null {
  let head: string | null = null
  for (const action of outcome.actions) {
    if (action.yields === 'commit' && (action.result._tag === 'Completed' || action.result._tag === 'Interrupted')) {
      if (action.result.head !== null) head = action.result.head
    } else if (action.yields === 'worktree' && action.result._tag === 'Completed') {
      head = action.result.head
    } else if (action.yields === 'design' && action.result._tag === 'Drafted') {
      if (action.result.head !== undefined && action.result.head !== null) head = action.result.head
    }
  }
  return head
}

/**
 * The design of the step's last `Drafted` — a `file:` after an agent wins, with its locator.
 *
 * **An `acceptance:` is skipped** (#1646): it yields `design` for `Asked` and `AnswerUnreadable`, but what it
 * drafts is cases it committed and not a design, so written after the agent it would otherwise answer `''`.
 */
export function designOf(outcome: StepOutcome): Design | null {
  let design: Design | null = null
  for (const action of outcome.actions) {
    if (action.plugin === 'acceptance') continue
    if (action.yields === 'design' && action.result._tag === 'Drafted') design = action.result.design
  }
  return design
}

/**
 * The reason the acceptance agent gave for writing no cases, from one step's outcome (#1676): the last
 * `acceptance` action whose result is `Drafted`. Every outcome without one is `null`, at whatever step it is: the
 * action ran at `design` before #1752 and runs at `implement` now, and a fix round's `implement` has none.
 */
export function reviewedCasesOf(outcome: StepOutcome): ReviewedCases | null {
  for (const action of outcome.actions) {
    if (action.plugin === 'acceptance' && action.result._tag === 'Drafted' && action.result.reviewed !== undefined)
      return action.result.reviewed
  }
  return null
}

/** The sentence/translation pairs the acceptance action committed in this step, or `null` where it committed none. */
export function translatedCasesOf(outcome: StepOutcome): readonly TranslatedStep[] | null {
  for (const action of outcome.actions) {
    if (action.plugin === 'acceptance' && action.result._tag === 'Drafted' && action.result.translated !== undefined)
      return action.result.translated
  }
  return null
}

/** The reason as above. */
export function declinedReasonOf(outcome: StepOutcome): string | null {
  let reason: string | null = null
  for (const action of outcome.actions) {
    if (action.plugin !== 'acceptance') continue
    if (action.result._tag === 'Drafted') reason = action.result.declined?.reason ?? null
  }
  return reason
}

/**
 * What the review of the change recorded about itself: the last `verdict`
 * action of a `review` step that completed, with its `summary` (0103 §3, #890)
 * and `clipped` (#892) where it has them. `null` when it has neither. Every
 * reader calls this and none picks its own.
 */
export function reviewSummaryOf(
  outcome: StepOutcome,
): { summary?: string; clipped?: { read: number; of: number } } | null {
  if (outcome.step !== 'review') return null
  let found: Assessment | null = null
  for (const action of outcome.actions) {
    if (action.yields === 'verdict' && action.result._tag === 'Completed') {
      const a = action.result.assessment
      if (typeof a.summary === 'string' || a.clipped !== undefined) found = a
    }
  }
  if (found === null) return null
  return {
    ...(typeof found.summary === 'string' ? { summary: found.summary } : {}),
    ...(found.clipped === undefined ? {} : { clipped: found.clipped }),
  }
}

/**
 * Every acceptance that passed without being green at this step (#1658): one per `verify` action that carries it, in the
 * order they ran. Empty when none does. Every reader calls this and none walks the actions itself.
 */
export function acceptanceNotPassedOf(outcome: StepOutcome): AcceptanceNotPassed[] {
  const found: AcceptanceNotPassed[] = []
  for (const action of outcome.actions) {
    if (action.yields === 'verdict' && action.result._tag === 'Completed') {
      const a = action.result.assessment.acceptance
      if (a !== undefined) found.push(a)
    }
  }
  return found
}

/**
 * Which `yields` a step accepts (0120 §1's *Legality* table). `claim` and
 * `end` are not in that table and accept nothing. No `default`, for the same
 * reason as {@link cleared}.
 *
 * **`merge`'s ordering is enforced elsewhere, not here.** This function says
 * only that `merge` accepts `signoff` and `merge`; it does not encode that
 * the lane is last (`packages/recipe/src/recipe.ts:2314-2315`, 0065 §8,
 * `#270`) or that the only `signoff` legal there is the one `--no-merge`
 * injects, never a recipe's own (`humanPlugin.at` and `watchPlugin.at` do not
 * serve `merge`, `recipe.ts:719,736`). A second encoding here would be a
 * second place for that rule to live, and nothing calls `accepts` yet.
 */
export function accepts(step: Step, yields: Action['yields']): boolean {
  switch (step) {
    case 'claim':
    case 'end':
      switch (yields) {
        case 'verdict':
        case 'signoff':
        case 'commit':
        case 'design':
        case 'worktree':
        case 'merge':
        case 'nothing':
          return false
      }
    case 'admit':
      switch (yields) {
        case 'worktree':
        case 'nothing':
          return true
        case 'verdict':
        case 'signoff':
        case 'commit':
        case 'design':
        case 'merge':
          return false
      }
    case 'prepared':
      switch (yields) {
        case 'verdict':
        case 'nothing':
          return true
        case 'signoff':
        case 'commit':
        case 'design':
        case 'worktree':
        case 'merge':
          return false
      }
    case 'design':
      switch (yields) {
        case 'design':
        case 'nothing':
          return true
        case 'verdict':
        case 'signoff':
        case 'commit':
        case 'worktree':
        case 'merge':
          return false
      }
    case 'implement':
      switch (yields) {
        case 'commit':
        case 'nothing':
          return true
        case 'verdict':
        case 'signoff':
        case 'design':
        case 'worktree':
        case 'merge':
          return false
      }
    case 'build':
    case 'review':
      switch (yields) {
        case 'verdict':
          return true
        case 'signoff':
        case 'commit':
        case 'design':
        case 'worktree':
        case 'merge':
        case 'nothing':
          return false
      }
    case 'proposed':
      switch (yields) {
        case 'verdict':
        case 'signoff':
          return true
        case 'commit':
        case 'design':
        case 'worktree':
        case 'merge':
        case 'nothing':
          return false
      }
    case 'merge':
      switch (yields) {
        case 'verdict':
        case 'signoff':
        case 'merge':
          return true
        case 'commit':
        case 'design':
        case 'worktree':
        case 'nothing':
          return false
      }
  }
}

/**
 * The invariant 0120:229-233 states: at most one action in a step fails to
 * clear, and the rest after it are `NotReached`. `decidingAction` finds the
 * last non-`NotReached` action by construction, so "everything after it is
 * `NotReached`" holds trivially — this checks the three parts that do not:
 * every action before the deciding one cleared, a `NotReached` follows only
 * a deciding action that did not clear, and a non-empty outcome has a
 * deciding action at all (it is not all `NotReached`).
 *
 * #464's builder of `StepEnded` is what has to keep this true; the other
 * step-level functions above take a well-formed outcome and do not check it
 * themselves.
 */
export function wellFormed(outcome: StepOutcome): boolean {
  const actions = outcome.actions
  if (actions.length === 0) return true

  const index = lastDecidingIndex(actions)
  if (index === -1) return false

  const deciding = actions[index]!
  const before = actions.slice(0, index)
  const after = actions.slice(index + 1)

  if (!before.every((action) => cleared(action))) return false
  if (after.length > 0 && cleared(deciding)) return false

  return true
}
