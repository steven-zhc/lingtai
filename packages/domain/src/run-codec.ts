/**
 * A `AttemptState`, stored and read back (0124 §1, #844).
 *
 * The run twin of `ticket-codec.ts`, with the same rules (#833): `bigint` is a
 * string (`lastSeq`), a `Date` an ISO string, absent and `null` stay apart, and
 * a value of another shape is refused by name rather than filled from
 * `emptyAttempt`. The payload copies inside the state are the event schemas
 * themselves, so a shape is defined once. No registry, no version.
 *
 * The first projection to store a run's state is `task_view`, so this lands
 * with it (ADR 0124 §1: a reducer's codec lands with the first projection that
 * stores its state).
 */
import { z } from 'zod'

import { emptyAttempt, reduceAttemptEvent, type AttemptState } from './attempt.ts'
import { BlockedLine } from './blocked-line.ts'
import {
  Finding,
  Invocation,
  RunKeptUncommitted,
  RunProducedDiff,
  RunRefsPublished,
  SandboxBoundary,
  SandboxConnectionsRefused,
  RUN_FAILURE_KINDS,
  RuntimeId,
  Step,
} from './events.ts'
import { PromptRefEntry } from './prompt-ref.ts'
import type { Reducer } from './reducer.ts'
import { StoredRoute } from './routing.ts'
import { firstDifference } from './ticket-codec.ts'

const IsoDate = z.iso.datetime().transform((s) => new Date(s))
const Seq = z.string().regex(/^\d+$/, 'expected a bigint stored as a string of digits')

const Lifecycle = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({ status: z.literal('running') }),
  z.strictObject({ status: z.literal('awaiting-input'), prompt: z.string() }),
  z.strictObject({ status: z.literal('gating'), headSha: z.string() }),
  z.strictObject({
    status: z.literal('awaiting-approval'),
    step: z.string(),
    onSha: z.string(),
    question: z.string(),
  }),
  z.strictObject({
    status: z.literal('finished'),
    exitCode: z.number(),
    turns: z.number(),
    durationMs: z.number(),
  }),
  z.strictObject({
    status: z.literal('failed'),
    kind: z.enum([...RUN_FAILURE_KINDS, 'prepare-failed']),
    detail: z.string(),
  }),
])

// Keys in the order the reduce writes them, so a decoded state encodes to the same text as one that never
// left memory: an incremental reduce and a rebuild then store identical rows.
const StepState = z.strictObject({
  step: z.string(),
  plugin: z.string().optional(),
  onSha: z.string(),
  by: z.string().nullable(),
  reason: z.string().nullable(),
  verdict: z.enum(['passed', 'failed', 'never-ran', 'did-not-finish', 'asked', 'waived']),
  evidence: z.string().nullable(),
  findings: z.array(Finding),
  summary: z.string().optional(),
  clipped: z.strictObject({ read: z.number(), of: z.number() }).optional(),
})

// Keys in the order `withSandbox` writes them.
const SandboxInvocation = z.strictObject({
  commandId: z.string(),
  step: Step,
  action: z.string(),
  runtime: z.string().optional(),
  runId: z.string().nullable(),
  version: z.number(),
  boundary: SandboxBoundary.nullable(),
  refusals: SandboxConnectionsRefused.shape.read.nullable(),
  ended: z.boolean(),
  lost: z.boolean().optional(),
})

const StoredRun = z.strictObject({
  lifecycle: Lifecycle,
  ticketId: z.string().nullable(),
  runtime: RuntimeId.nullable(),
  model: z.string().nullable(),
  promptVersion: z.string().nullable(),
  baseSha: z.string().nullable(),
  worktree: z.string().nullable(),
  invocation: Invocation.nullable(),
  headSha: z.string().nullable(),
  produced: RunProducedDiff.nullable(),
  failure: z.strictObject({ kind: z.enum(RUN_FAILURE_KINDS), detail: z.string() }).nullable(),
  refusal: z
    .strictObject({
      key: z.string(),
      evidence: z.string(),
      findings: z.array(Finding),
      endedVersion: z.number(),
      action: z.string(),
    })
    .nullable(),
  touched: z.array(z.strictObject({ path: z.string(), op: z.enum(['edit', 'write', 'delete']) })),
  compactedAtTurns: z.array(z.number()),
  prompts: z.number(),
  prompt: z.string().nullable(),
  promptMeta: z.strictObject({ version: z.string(), bytes: z.number() }).nullable(),
  /** #928; absent on a row written before it. */
  promptRefs: z.array(PromptRefEntry).nullable().optional(),
  steps: z.record(z.string(), StepState),
  step: z.strictObject({ step: Step, round: z.number(), since: IsoDate }).nullable(),
  openedAt: IsoDate.nullable(),
  agentStartedAt: IsoDate.nullable(),
  askedAt: IsoDate.nullable(),
  laneWaitedAt: IsoDate.nullable(),
  resolved: z
    .strictObject({
      configHash: z.string(),
      steps: z.array(z.strictObject({ step: Step, actions: z.array(z.string()) })),
      judges: z.array(z.strictObject({ step: Step, name: z.string(), when: z.string() })).nullable(),
    })
    .nullable(),
  implementRound: z.number(),
  roundsOpened: z.array(z.number()),
  receipt: z.strictObject({ exitCode: z.number(), turns: z.number(), durationMs: z.number() }).nullable(),
  route: StoredRoute.nullable(),
  published: RunRefsPublished.nullable(),
  kept: z.array(RunKeptUncommitted),
  version: z.number(),
  lastSeq: Seq.transform((s) => BigInt(s)).nullable(),
  // Last, where the reduce first writes it: a key the state gains later goes after the ones it always had.
  /** #1161; absent until a sandbox event is reduced. */
  sandbox: z.array(SandboxInvocation).optional(),
  /** #1200; each absent until its route is reduced, read as 0. */
  baseMerges: z.number().int().optional(),
  conflictRounds: z.number().int().optional(),
  stepRedos: z.number().int().optional(),
  landingRetries: z.number().int().optional(),
  /** #1825; absent until a `rerun-cases` route is reduced, read as 0. */
  casesReruns: z.number().int().optional(),
  /** #1826; absent until a `rerun-blocked` route is reduced, read as 0. */
  blockedReruns: z.number().int().optional(),
  /** #1826; absent until a route that blocked a tooling line is reduced, read as none. */
  blockedLines: z.array(BlockedLine).optional(),
  /** #1827; the keys of the lines a judge has ruled on a second time, absent until a dispute's route is reduced. */
  reRuled: z.array(z.string()).optional(),
  /** #1859; absent until a `StepRedone` of cause `acceptance-landing` is reduced. */
  landing: z.string().optional(),
  /** #1919; the `run:` checks a stopped acceptance rerun was to carry, absent until a `StepRedone` that names some is reduced. */
  carried: z.array(z.object({ name: z.string(), evidence: z.string(), fromSha: z.string() })).optional(),
})

/** Thrown for a stored state that is not a `AttemptState` of today's shape. */
export class RunCodecError extends Error {
  override readonly name = 'RunCodecError'
}

/** 0124 §1's codec for this reduce. `bigint` as a string, `Date` as ISO, absent and `null` kept apart. */
export function encodeRun(state: AttemptState): string {
  return JSON.stringify(state, (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value))
}

/** The parse behind both decoders: the state, or what is wrong with the stored value. */
function parseStored(stored: unknown): { ok: true; state: AttemptState } | { ok: false; what: string } {
  let value = stored
  if (typeof stored === 'string') {
    try {
      value = JSON.parse(stored)
    } catch {
      return { ok: false, what: 'not JSON' }
    }
  }
  const parsed = StoredRun.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    return { ok: false, what: `${issue.path.length === 0 ? 'run_state' : issue.path.join('.')}: ${issue.message}` }
  }
  const state = parsed.data as AttemptState
  const differs = firstDifference(value, JSON.parse(encodeRun(state)), 'run_state')
  if (differs !== null) return { ok: false, what: `${differs}: not part of today's shape` }
  return { ok: true, state }
}

/**
 * A string (SQLite) or a parsed value (Postgres `jsonb`), back to a `AttemptState`.
 * Throws, naming the run and `lingtai projection rebuild <projection>`, on any other shape.
 */
export function decodeRun(stored: unknown, projection: string, runId?: string): AttemptState {
  const r = parseStored(stored)
  if (r.ok) return r.state
  throw new RunCodecError(
    `${projection}${runId === undefined ? '' : ` ${runId}`}: the stored run state is not today's shape (${r.what}); ` +
      `run \`lingtai projection rebuild ${projection}\``,
  )
}

/** The attempt reduce as a snapshottable reducer (0124 §1). A snapshot is discarded, not rebuilt, so no remedy is named. */
export const attemptReducer: Reducer<AttemptState> = {
  name: 'attempt',
  // 2: a `RunPrompted` for implement round 0 now folds into `prompt` (#928); a
  // version-1 snapshot may have been cut by a reducer that ignored it.
  // 3: a `ProposalRouted` folds like a `PassRouted` (#932), and `refusal` names
  // the `StepEnded` version and action it came from.
  // 4: a `StepState` keeps the review's `summary` and `clipped` (#893); a snapshot
  // cut before this lacks them.
  // 5: the sandbox events fold into `sandbox` (#1161); a version-4 snapshot was cut by a reducer that ignored them.
  // 6: route moves fold into `baseMerges` and `conflictRounds` (#1200); a version-5 snapshot was cut by a reducer that ignored them.
  // 7: a `land-again` route folds into `transientRetries` (#1221); a version-6 snapshot was cut by a reducer that ignored it.
  // 8: a `StepRerunInPlace` folds into `transientRetries` and clears `failure` (#1201); a version-7 snapshot was cut by a reducer that ignored it.
  // 9: a `rerun-setup` or `ask-again` route folds into `transientRetries` (#1224); a version-8 snapshot was cut by a reducer that ignored it.
  // 10: `transientRetries` is split into `stepRedos` (`StepRerunInPlace`, `RerunStep`) and `landingRetries` (`LandAgain`) (#1239); a version-9 snapshot holds the one counter.
  // 11: a route's `FixRefusal`/`MergeBaseBranch`/`NewAttempt` and a ceiling's bound name replace the old tags (#1241); a version-10 snapshot holds the old ones, and a `StepRedone` folds as a `StepRerunInPlace` did.
  // 12: a `RunKeptUncommitted` names its commit's ref as `ref`, not `arm` (#1243); a version-11 snapshot holds `arm`.
  // 13: an `InputNeeded` and an `Asked` carry `questions` (#1253); a version-12 snapshot holds `question` alone.
  // 14: a `CheckDone` route folds as any other route and an `AlreadyDone` outcome reads (#1251); the fixture now holds `TicketSatisfied`'s catalogue.
  // 15: `StepsResolved`'s recorded recipe folds into `resolved.judges` (#1546); a version-14 snapshot holds no judges.
  // 16: the fixture now holds `FindingsVoided` (#1763); the fold is as it was.
  // 17: a `rerun-cases` route, a `fix-lines` route with a `flaky` line and a `StepRedone` of cause `acceptance-flaky` fold into `casesReruns` (#1825); a version-16 snapshot was cut by a reducer that ignored them.
  // 18: a route that blocked a tooling line folds into `blockedLines` (#1826); a version-17 snapshot was cut by a reducer that ignored them.
  // 19: a `StepRedone` of cause `acceptance-blocked` folds its own `blocked` ordinal into `blockedReruns` (#1826); a version-18 snapshot was cut by a reducer that took it from the best-effort route alone.
  // 20: a `StepRedone` of cause `acceptance-blocked` also folds the lines it was recorded with into `blockedLines` (#1826); a version-19 snapshot of a stopped blocked rerun holds the ordinal and none of them.
  // 21: a blocked rerun no longer counts into `stepRedos`, and every `StepRedone` folds the lines it was recorded with into `blockedLines` (#1826); a version-20 snapshot was cut by a reducer that did neither.
  // 22: a route whose proposal is `ImplementerDisagrees` or `CasesDisagrees` and a `StepStarted` whose `lineRound` names `ruled` fold their lines' keys into `reRuled` (#1827); a version-21 snapshot was cut by a reducer that did not keep them.
  // 23: a `StepRedone` of cause `acceptance-landing` folds into `landing` and spends no `stepRedos` (#1859); a version-22 snapshot was cut by a reducer that ignored it.
  // 24: a `StepRedone` that names `carried` checks folds them into `carried`, and the `StepStarted` of `build` clears them (a `prepared` redo keeps them) (#1919); a version-23 snapshot was cut by a reducer that ignored them.
  version: 24,
  initial: emptyAttempt,
  reduceEvent: reduceAttemptEvent,
  encode: encodeRun,
  decode: (stored) => {
    const r = parseStored(stored)
    if (r.ok) return r.state
    throw new RunCodecError(`attempt snapshot: the stored state is not today's shape (${r.what})`)
  },
}
