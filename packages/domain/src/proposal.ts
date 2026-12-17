/**
 * 0120 §2's `Proposal`: why the pass is at `proposed`. Each variant names the
 * step it comes from and carries the evidence that belongs to it; `fromOf`,
 * which derives the step for every variant that names only one, is #459's —
 * it reads this type rather than owning a copy of it. `#471` adds a `from` to
 * every variant reachable from more than one step, `InputNeeded` no longer
 * alone in that.
 *
 * Declared here for #458 because `WaitReason.ProposedEscalated` (`wait.ts`)
 * carries a `Proposal`. #459's own *What to write* already says to move this
 * here and keep the export if #458 lands first — so #459 imports `Proposal`
 * from this file rather than declaring its own.
 *
 * Zod, not `Data.TaggedEnum`: 0101 §4 keeps `@lingtai/domain`'s only
 * dependency `zod`.
 */
import { z } from 'zod'

import { TriageQuestion } from './triage.ts'
import { Finding, RefusalReason, RUN_FAILURE_KINDS, Step } from './vocabulary.ts'

/**
 * **The eighteen reasons a pass arrives at `proposed`**, which is what a
 * `judge:` entry's `when:` names — and `SpentFor`'s `Judge` variant
 * (`events.ts`) needs this as a value import.
 */
export const JudgeWhen = z.enum([
  'red',
  'verify-failed',
  'conflict',
  'needs-input',
  'findings',
  'setup-refused',
  'check-refused',
  'answer-unreadable',
  'fixer-disagrees',
  'merge-refused',
  'budget-exhausted',
  'base-moved',
  'sandbox-refused',
  'already-done',
  'environment',
  'acceptance-red',
  'implementer-disagrees',
  'cases-disagrees',
])
export type JudgeWhen = z.infer<typeof JudgeWhen>

/**
 * **Reasons a recipe may no longer name and the log still holds** (0108 §21, #1250): a run that
 * committed nothing is `AgentFailed` and redone, so `nothing-produced` is not a reason anybody
 * is asked about. A stored `RunSpent{for: Judge}` names it, and nothing on the log may become
 * unreadable (0118 §1) — so it is read through `StoredJudgeWhen` and offered through `JudgeWhen`.
 */
export const RETIRED_JUDGE_WHEN = ['nothing-produced'] as const
export const StoredJudgeWhen = z.enum([...JudgeWhen.options, ...RETIRED_JUDGE_WHEN])
export type StoredJudgeWhen = z.infer<typeof StoredJudgeWhen>

/**
 * 0120 §2's mapping from a proposal's tag to the `when:` a judge answers it under.
 * Null for `DiffTooLarge`: it is never offered to a judge (0108 §14), and it is not
 * mapped to `findings`, so a `judge … when: findings` cannot seem to cover it.
 */
export function judgeWhenOfTag(tag: StoredProposal['_tag']): JudgeWhen | null {
  switch (tag) {
    case 'BuildRed':
      return 'red'
    case 'AcceptanceRed':
      return 'acceptance-red'
    case 'VerifyRed':
      return 'verify-failed'
    case 'MergeConflict':
      return 'conflict'
    case 'InputNeeded':
      return 'needs-input'
    case 'ReviewFindings':
    case 'ReviewEmpty':
      return 'findings'
    case 'SetupRefused':
      return 'setup-refused'
    case 'CheckRefused':
      return 'check-refused'
    case 'AnswerUnreadable':
      return 'answer-unreadable'
    case 'NothingProduced':
      // Retired (#1250): nothing proposes it, and a person's answer to an old wait is not a judge's.
      return 'needs-input'
    case 'FixerDisagrees':
      return 'fixer-disagrees'
    case 'ImplementerDisagrees':
      return 'implementer-disagrees'
    case 'CasesDisagrees':
      return 'cases-disagrees'
    case 'MergeRefused':
      return 'merge-refused'
    case 'BaseMoved':
      return 'base-moved'
    case 'AlreadyDone':
      return 'already-done'
    case 'BudgetExhausted':
      return 'budget-exhausted'
    case 'SandboxRefused':
      return 'sandbox-refused'
    case 'EnvironmentFailed':
      return 'environment'
    case 'DiffTooLarge':
      return null
  }
}

/** `build`'s own refusal, with the rounds spent (0120 §2 table). */
export const BuildRed = z.object({ _tag: z.literal('BuildRed'), output: z.string() })
export type BuildRed = z.infer<typeof BuildRed>

/**
 * A `build` stopped by its `verify:` — the ticket's acceptance cases were red (0108 §18, #1824).
 * The same payload as `BuildRed`; a separate tag because the router reads the reason from the tag alone.
 */
export const AcceptanceRed = z.object({ _tag: z.literal('AcceptanceRed'), output: z.string() })
export type AcceptanceRed = z.infer<typeof AcceptanceRed>

/**
 * **An agent given a line of a red acceptance disputes that it is its own** (#1827, 0108 §18, §25). Two tags and not one with a
 * `by`, because `judgeWhenOfTag` maps a tag alone to the `when:` a judge answers under. Both carry the red text that bought the
 * round (the same evidence as `AcceptanceRed`), each disputed line with the judge's *first* ruling and the sentence it names (a
 * line's identity: the cases agent's edits renumber), and the agent's own words.
 */
const DisputedLine = z.object({
  line: z.number().int(),
  cause: z.enum(['code', 'cases', 'tooling', 'flaky']),
  why: z.string(),
  /** The sentence of the cases the line is, read from the red text: what is shown of it. */
  sentence: z.string(),
  /** What a dispute is counted against (`redLineKey`): the line's use case and its sentence, never its line number, so a renumbering buys no second ruling and identical lines share one. */
  key: z.string(),
})

const ImplementerDisagrees = z.object({
  _tag: z.literal('ImplementerDisagrees'),
  output: z.string(),
  lines: z.array(DisputedLine),
  objection: z.string(),
})
type ImplementerDisagrees = z.infer<typeof ImplementerDisagrees>

const CasesDisagrees = z.object({
  _tag: z.literal('CasesDisagrees'),
  output: z.string(),
  lines: z.array(DisputedLine),
  objection: z.string(),
})
type CasesDisagrees = z.infer<typeof CasesDisagrees>

/** A refusing `review`, with a finding that carries a failure scenario. */
export const ReviewFindings = z.object({ _tag: z.literal('ReviewFindings'), findings: z.array(Finding) })
export type ReviewFindings = z.infer<typeof ReviewFindings>

/** A refusing `review` where no finding carries a failure scenario. */
export const ReviewEmpty = z.object({ _tag: z.literal('ReviewEmpty'), said: z.string(), findings: z.array(Finding) })
export type ReviewEmpty = z.infer<typeof ReviewEmpty>

/** A `design` that asked, or an `implement` commit that asked — the only variant two steps can produce. */
export const InputNeeded = z
  .object({
    _tag: z.literal('InputNeeded'),
    from: z.enum(['design', 'implement']),
    /** In triage's shape (#1253); empty where the question was prose. */
    questions: z.array(TriageQuestion),
    /** The prose question: an `implement`'s, or one written before #1253. */
    said: z.string().optional(),
  })
  .refine((q) => q.questions.length > 0 || q.said !== undefined, {
    message: 'a question carries questions or the prose it was asked in',
  })
export type InputNeeded = z.infer<typeof InputNeeded>

/**
 * The merge lane's own conflict. `output` is the lane's own text — `evidence`
 * at the step, same as `BuildRed`/`VerifyRed`'s — and the three path fields
 * are `null` where the action's result carried none (`#466`).
 */
export const MergeConflict = z.object({
  _tag: z.literal('MergeConflict'),
  output: z.string(),
  paths: z.array(z.string()).nullable(),
  baseSha: z.string().nullable(),
  headSha: z.string().nullable(),
})
export type MergeConflict = z.infer<typeof MergeConflict>

/**
 * The base moved on files the branch also changed, and the trial merge was
 * clean (#593). The three fields are `null` where the action's result carried
 * none; a `null` `toSha` leaves nothing to merge, so the offer has no
 * `merge-base` candidate.
 */
export const BaseMoved = z.object({
  _tag: z.literal('BaseMoved'),
  paths: z.array(z.string()).nullable(),
  fromSha: z.string().nullable(),
  toSha: z.string().nullable(),
})
export type BaseMoved = z.infer<typeof BaseMoved>

/** The base moved, and the re-verify on it went red. */
export const VerifyRed = z.object({ _tag: z.literal('VerifyRed'), output: z.string() })
export type VerifyRed = z.infer<typeof VerifyRed>

/**
 * `prepared` refused, or a non-`verdict` action did not finish — #471's
 * seven, added beside the original six with no caller yet (#472).
 *
 * **Not exported individually, unlike the six above.** `action.ts` exports an
 * `AnswerUnreadable` and is re-exported at the package root (`index.ts`'s
 * `export *`), so a second top-level binding of the same name would make the
 * name ambiguous there (TS2308) the moment anything imported it. `wait.ts`'s
 * `SetupRefused` and `MergeRefused` could not collide: its variants are
 * unexported, and the file is a subpath rather than part of the root. Nothing
 * outside this file imports any of the original six by name either (checked
 * before writing these), so leaving all seven of #471's variants unexported
 * costs no caller anything.
 */
const SetupRefused = z.object({ _tag: z.literal('SetupRefused'), from: Step, output: z.string() })
type SetupRefused = z.infer<typeof SetupRefused>

/** A declared check at `proposed` or before the lane at `merge` that refused. */
const CheckRefused = z.object({
  _tag: z.literal('CheckRefused'),
  from: Step.extract(['proposed', 'merge']),
  output: z.string(),
  /**
   * The action that refused (#465). `wait.ts`'s `continuationOf` used to
   * re-derive this from the run's own last `StepEnded` at `from`, read at
   * the moment a continuation asked rather than at the moment this proposal
   * was made — wrong the first time (that "last" visit is the merge-anyway
   * signoff `conduct.ts` appends after the step's own, named
   * `conductor:judge`) and wrong again once a second check refuses at the
   * same step, when it drifts to naming whatever decided the later visit.
   * Naming the action here, once, at the moment it refused, is what a
   * continuation reads back unchanged no matter how many later visits the
   * same step gets.
   *
   * `.nullable().optional()` only for what is already on the log: a
   * `ProposedEscalated{CheckRefused}` persisted before this field existed
   * parses with `action: undefined`, and `continuationOf` falls back to the
   * old re-derivation for exactly that case.
   */
  action: z.string().nullable().optional(),
})
type CheckRefused = z.infer<typeof CheckRefused>

/** The agent answered, and the machine could not read it. */
const AnswerUnreadable = z.object({
  _tag: z.literal('AnswerUnreadable'),
  from: Step.extract(['design', 'review', 'proposed', 'merge']),
  raw: z.string(),
})
type AnswerUnreadable = z.infer<typeof AnswerUnreadable>

/**
 * The diff was longer than the reviewer would read whole, so none was paid
 * (0108 §14). Unexported for the reason `AnswerUnreadable` above is: `action.ts`
 * exports a `DiffTooLarge` of its own.
 */
const DiffTooLarge = z.object({
  _tag: z.literal('DiffTooLarge'),
  from: Step.extract(['design', 'review', 'proposed', 'merge']),
  size: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative(),
})
type DiffTooLarge = z.infer<typeof DiffTooLarge>

/** `implement` at round 0 cleared and committed nothing — there is only the ticket to argue with. */
const NothingProduced = z.object({ _tag: z.literal('NothingProduced'), said: z.string().nullable() })
type NothingProduced = z.infer<typeof NothingProduced>

/** `implement` in a fix round cleared and committed nothing — the fixer disagrees with the reviewer. */
const FixerDisagrees = z.object({
  _tag: z.literal('FixerDisagrees'),
  said: z.string().nullable(),
  /** What the cases agent answered to the fixer's objection after a `verify:` red (#1714): *the cases stand*, and why. */
  cases: z.string().optional(),
  /**
   * The findings the fixer named, each with its reason (#1763, 0108 §9): what `Approve` voids. Absent on a row written
   * before, and where a number named no finding the log holds — an unknown value, and nothing is voided.
   */
  disputed: z.array(z.object({ finding: Finding, why: z.string() })).optional(),
})
type FixerDisagrees = z.infer<typeof FixerDisagrees>

/** The lane refused for one of the seven reasons that are neither a conflict nor a red re-verify (those are `MergeConflict`/`VerifyRed` above). */
const MergeRefused = z.object({
  _tag: z.literal('MergeRefused'),
  // `moves.ts:16-19`'s own reason for the omitted `default`: a reason
  // `RefusalReason` gains tomorrow fails this at the type level.
  reason: RefusalReason.exclude(['conflict', 'verify-failed', 'base-moved']),
  output: z.string(),
  /**
   * How many times this pass landed again from the same head, and over how many
   * minutes it waited, before the retries ran out (#1221). Absent means it did
   * not, and the sentence is the one it always was. Not a copied field: it is
   * stored with the route, so a replay says the same.
   */
  landedAgain: z.object({ times: z.number().int(), minutes: z.number() }).optional(),
})
type MergeRefused = z.infer<typeof MergeRefused>

/**
 * **A step the sandbox refused, or could not provide** (0127 §14, #1157). It
 * replaces `BuildRed`, `VerifyRed`, `SetupRefused` or `CheckRefused` where the
 * step's outcome carries a refusal: allowing a host, or installing the
 * sandbox, is the operator's, so only a person is offered it.
 *
 * `cause: 'connections'` carries the refused hosts and no `said`;
 * `cause: 'unavailable'` carries srt's sentence in `said` and no hosts.
 * `output` is the evidence of the proposal it replaced.
 */
const SandboxRefused = z.object({
  _tag: z.literal('SandboxRefused'),
  from: Step,
  cause: z.enum(['connections', 'unavailable']),
  hosts: z.array(z.string()),
  said: z.string().nullable(),
  output: z.string(),
})
type SandboxRefused = z.infer<typeof SandboxRefused>

/**
 * **The environment a step ran in did not work** (0108 §18, §24, #1648, #1689): a `verify:`'s cases would not
 * start, a model did not answer, or a port failed for good. Nothing was judged about the change, so no round
 * is bought and no judge is asked: a person is. `said` is the sentence they read; `detail`, `retries` and
 * `repair` are a port failure's own words, retries and repair command, absent where it was not a port's.
 * Any step has one.
 */
const EnvironmentFailedProposal = z.object({
  _tag: z.literal('EnvironmentFailed'),
  from: Step,
  said: z.string(),
  detail: z.string().optional(),
  retries: z.number().int().nonnegative().optional(),
  repair: z.string().nullable().optional(),
  /** A person's answer that was refused, not applied (#1812): no question is asked of it, and no `personAsks` spent. */
  answerRefused: z.literal(true).optional(),
})
type EnvironmentFailedProposal = z.infer<typeof EnvironmentFailedProposal>

/** A turn or dollar ceiling, from any step. */
const BudgetExhausted = z.object({
  _tag: z.literal('BudgetExhausted'),
  from: Step,
  // The same two values `wait.ts` extracts from `RUN_FAILURE_KINDS`, written out
  // rather than imported (`wait.ts`'s own ESM-cycle reason).
  kind: z.enum(RUN_FAILURE_KINDS).extract(['out-of-turns', 'out-of-usd']),
  turns: z.number().nullable(),
  costUsd: z.number().nullable(),
  detail: z.string(),
})
type BudgetExhausted = z.infer<typeof BudgetExhausted>

/**
 * `implement` found the work already on the base and declared it, item by item (#1251, 0108 §21).
 * The head did not move. `baseSha` is the attempt's own base; `bodyVersion` the version of the
 * claimed body the items were read from.
 */
const AlreadyDone = z.object({
  _tag: z.literal('AlreadyDone'),
  items: z.array(z.object({ item: z.string(), evidence: z.string() })),
  baseSha: z.string(),
  bodyVersion: z.number().int(),
})
type AlreadyDone = z.infer<typeof AlreadyDone>

/** Why the pass is at `proposed` — 0120 §2's fourteen reasons, and #1251's fifteenth. */
export const Proposal = z.discriminatedUnion('_tag', [
  BuildRed,
  AcceptanceRed,
  ReviewFindings,
  ReviewEmpty,
  InputNeeded,
  MergeConflict,
  BaseMoved,
  VerifyRed,
  SetupRefused,
  CheckRefused,
  AnswerUnreadable,
  DiffTooLarge,
  NothingProduced,
  FixerDisagrees,
  ImplementerDisagrees,
  CasesDisagrees,
  MergeRefused,
  SandboxRefused,
  EnvironmentFailedProposal,
  BudgetExhausted,
  AlreadyDone,
])
export type Proposal = z.infer<typeof Proposal>

/**
 * **The evidence a stored route does not repeat** (0100 §14, #932): for each
 * variant that carries any, the fields that are a copy of the deciding
 * action's `evidence` (`output`, `said`) or its assessment's `findings` on the
 * `StepEnded` the route names. A variant not listed is stored whole.
 */
const COPIED = {
  BuildRed: ['output'],
  AcceptanceRed: ['output'],
  ReviewFindings: ['findings'],
  ReviewEmpty: ['said', 'findings'],
  MergeConflict: ['output'],
  VerifyRed: ['output'],
  SetupRefused: ['output'],
  CheckRefused: ['output'],
  MergeRefused: ['output'],
} as const satisfies Partial<Record<Proposal['_tag'], readonly string[]>>

/** The copied fields of one variant, or none. */
export function copiedFieldsOf(tag: Proposal['_tag']): readonly string[] {
  return (COPIED as Partial<Record<string, readonly string[]>>)[tag] ?? []
}

/**
 * `Proposal` as a route stores it: the same variants, with the fields in
 * `COPIED` optional. Present on a route written before #932 (which kept the
 * copy) and on one whose `StepEnded` could not be named (`ended: null`);
 * absent on one that names its `StepEnded`.
 */
export const StoredProposal = z.discriminatedUnion('_tag', [
  BuildRed.partial({ output: true }),
  AcceptanceRed.partial({ output: true }),
  ReviewFindings.partial({ findings: true }),
  ReviewEmpty.partial({ said: true, findings: true }),
  InputNeeded,
  MergeConflict.partial({ output: true }),
  BaseMoved,
  VerifyRed.partial({ output: true }),
  SetupRefused.partial({ output: true }),
  CheckRefused.partial({ output: true }),
  AnswerUnreadable,
  DiffTooLarge,
  NothingProduced,
  FixerDisagrees,
  ImplementerDisagrees,
  CasesDisagrees,
  MergeRefused.partial({ output: true }),
  SandboxRefused,
  EnvironmentFailedProposal,
  BudgetExhausted,
  AlreadyDone,
])
export type StoredProposal = z.infer<typeof StoredProposal>

/** Every `Proposal` variant is a `StoredProposal` variant — a new one added to the first and not the second fails here. */
const _sameTags: [Proposal['_tag']] extends [StoredProposal['_tag']]
  ? [StoredProposal['_tag']] extends [Proposal['_tag']]
    ? true
    : never
  : never = true
void _sameTags

/** The proposal a route stores when it names its `StepEnded`: the copied fields removed. */
export function stripEvidence(proposal: Proposal): StoredProposal {
  const omit = copiedFieldsOf(proposal._tag)
  if (omit.length === 0) return proposal
  return Object.fromEntries(Object.entries(proposal).filter(([k]) => !omit.includes(k))) as StoredProposal
}

/**
 * The step a proposal came from (0120 §2's table). Every variant reachable
 * from more than one step carries its own `from`; the rest name one step.
 */
export function fromOf(proposal: StoredProposal): Step {
  switch (proposal._tag) {
    case 'BuildRed':
    case 'AcceptanceRed':
      return 'build'
    case 'ReviewFindings':
    case 'ReviewEmpty':
      return 'review'
    case 'InputNeeded':
    case 'SetupRefused':
    case 'CheckRefused':
    case 'AnswerUnreadable':
    case 'DiffTooLarge':
    case 'SandboxRefused':
    case 'EnvironmentFailed':
    case 'BudgetExhausted':
      return proposal.from
    case 'NothingProduced':
    case 'FixerDisagrees':
    case 'ImplementerDisagrees':
    case 'CasesDisagrees':
    case 'AlreadyDone':
      return 'implement'
    case 'MergeConflict':
    case 'BaseMoved':
    case 'VerifyRed':
    case 'MergeRefused':
      return 'merge'
  }
}

/**
 * **What the merge lane's own refusal becomes — one mapping, two callers**
 * (`#502`). `attempt-next.ts`'s `mergeCompletedRefused` reads it off a live
 * `Integration` result; `approve.ts`'s own re-attempt after an approval reads
 * it off `IntegrateResult` instead, never off the log — both land here so a
 * conflict is classified the same way whichever one ran the lane.
 *
 * `conflict` is the three fields a real conflict carries, or `null` where the
 * caller has none (`IntegrateResult.conflict` is set only for `reason:
 * 'conflict'`, and `Integration.IntegrationRefused` never carries them at
 * all).
 */
export function mergeRefusalProposal(
  reason: RefusalReason,
  output: string,
  conflict: { paths: string[] | null; baseSha: string | null; headSha: string | null } | null,
  baseMoved: { paths: string[] | null; fromSha: string | null; toSha: string | null } | null = null,
): Proposal {
  if (reason === 'base-moved') {
    return {
      _tag: 'BaseMoved',
      paths: baseMoved?.paths ?? null,
      fromSha: baseMoved?.fromSha ?? null,
      toSha: baseMoved?.toSha ?? null,
    }
  }
  if (reason === 'conflict') {
    return {
      _tag: 'MergeConflict',
      output,
      paths: conflict?.paths ?? null,
      baseSha: conflict?.baseSha ?? null,
      headSha: conflict?.headSha ?? null,
    }
  }
  if (reason === 'verify-failed') return { _tag: 'VerifyRed', output }
  return { _tag: 'MergeRefused', reason, output }
}
