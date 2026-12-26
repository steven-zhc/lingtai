/**
 * The event catalogue.
 *
 * This file is the one thing in the project worth over-building. Everything
 * else — the board, the scheduler, every projection — is derived from these
 * shapes and can be thrown away in an afternoon. A wrong event name or a
 * missing payload field costs a migration over real history.
 *
 * Three rules hold for every entry:
 *
 *   1. Past tense. An event is something that happened, never an intention.
 *   2. Self-contained. A reader a year from now must not need to join against
 *      GitHub, a log file, or a worktree that no longer exists.
 *   3. Its doc comment ends in one `@summary` sentence, for a reader of the
 *      docs: what happened and who or what did it, in plain words, with no ADR
 *      or issue numbers. `pnpm test` fails for a type without one.
 *
 * Bump `SCHEMA_VER` for a type and add an upcaster rather than changing a
 * payload in place. Adding an optional field is not changing one: it needs no
 * bump and no upcaster, and a row written before it reads as the field absent
 * (ADR 0100 §4).
 */
import { z } from 'zod'

import { StepOutcome, WaitId, declinedReasonOf } from './action.ts'
import { RequeueCause } from './attempt-next.ts'
import { BlockedLine } from './blocked-line.ts'
import { PromptRefEntry } from './prompt-ref.ts'
import { StoredJudgeWhen } from './proposal.ts'
import { StoredProposal, copiedFieldsOf } from './proposal.ts'
import { RouteOffer, JudgeReply, RouteDecision } from './routing.ts'
import { Usage } from './spend.ts'
import { ChildTicket, Dependency } from './split.ts'

/** A frozen split plan's child: `covers` names the parent's Done-when items it takes (#1261). Optional, so older rows parse. */
const PlannedChild = ChildTicket.extend({ covers: z.array(z.string()).optional() })
import {
  Finding,
  RefusalReason,
  RUN_FAILURE_KINDS,
  type RunFailureKind,
  SEVERITIES,
  type Severity,
  Step,
  STEPS,
  WIP_COMMIT_PREFIX,
} from './vocabulary.ts'
import { Resolution, TriageResult, WaitReason } from './wait.ts'

export {
  Finding,
  RefusalReason,
  RUN_FAILURE_KINDS,
  type RunFailureKind,
  SEVERITIES,
  type Severity,
  Step,
  STEPS,
  WIP_COMMIT_PREFIX,
}

// ---------------------------------------------------------------- shared ----

/**
 * There is no `WorkKind` here any more, and its absence is the point.
 *
 * It was `z.enum(["bug", "feature", "enhancement", "tech-debt"])` — a
 * vocabulary guessed at in the core about repositories it cannot see. Nothing
 * ever branched on a specific value: `kind` decides whether an issue is wanted
 * (`recipe.source.kinds.includes`) and where it sits in the priority order (the
 * array's order), and both of those are the recipe's. The enum bought no
 * behaviour and cost a whole queue — a recipe naming `documentation` stopped
 * parsing, so every issue in the project vanished, including the two `bug`s
 * (#76). The same argument 0016 §7 made about the hardcoded `agent:*` skip in
 * `discover.ts`, one field along.
 *
 * `TicketDiscovered.kind` is therefore `z.string()`. That is a *widening*: no
 * upcaster is needed because every stored event still parses. Old code reading
 * a new event will refuse a kind outside its enum, which is the
 * forward-compatibility limit this catalogue already documents.
 */

/**
 * What a project asks its runtime to be able to do. See doc/decisions-archive/0007.
 *
 * `guarded`: the runtime stops the run when the `UserPromptSubmit` hook refuses
 * the prompt — so a hook that cannot reach the conductor stops the run at its
 * first prompt rather than let it record nothing. No hook runs before a tool use. Not "Lingtai guards the tools", which
 * it does not (ADR 0016 §6); containment is the worktree and the filtered
 * environment. `sandboxed` adds a filesystem boundary the runtime enforces.
 */
export const Tier = z.enum(['open', 'guarded', 'sandboxed'])
export type Tier = z.infer<typeof Tier>

/**
 * The ten steps a pass goes through, in the order it reaches them. Moved to
 * `vocabulary.ts` by #445, to break an import cycle; re-exported
 * above under the same name, so no importer of this module changes.
 *
 * **Closed forever** ([ADR 0016](../../../doc/decisions-archive/0016-the-settled-model.md)
 * §3, widened by [0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md)
 * §3). It was five until 2026-09-23 and every one of those five is still here
 * under its own name; what the five could not say is that a pass also *claims*,
 * *designs*, *implements*, *builds* and *reviews* — five things the loop has
 * always done and the model had no word for, so they appeared in no recipe, no
 * event and no column. 0058's Context is that sentence: *the board cannot draw
 * what the model does not name.*
 *
 * A step is a *place*, not a kind of check. What runs there is open and comes
 * from the recipe; where it can run is not. That is what lets extension be
 * unbounded while the core stays finite, and it is why widening the set is a
 * decision with an ADR rather than a convenience.
 *
 * **Four of them may refuse, and every refusal goes to `proposed`** — 0058 §3:
 * `prepared`, `build`, `proposed`, `merge`. `end` is the one that cannot refuse
 * — nothing can be stopped once a merge has landed. Recorded as an imprecision
 * rather than smoothed over: a separate concept for it would cost more than the
 * imprecision does.
 *
 * **Six of the ten have a plugin declared at them and four do not.** `claim`,
 * `admit`, `design` and `implement` name work a pass already does — the queue
 * picks the item, the worktree is cut, the implementing agent is dispatched by
 * `conduct.ts` — and no plugin's `at` carries one of those keys. A recipe that
 * names an action at one of the four is refused when it resolves, which is the
 * plugins' own rule (0064 §4) and not an exception to it: the vocabulary is
 * what the model may *say*, and what a plugin declares itself at is what the
 * code will *run*. The two are allowed to differ only in the direction that is
 * loud.
 *
 * **It was four and six until 2026-09-27**, when `runPlugin` took `build` and
 * `agentPlugin` took `review` (`a417908`). The build and the cold reviewer had
 * shared `proposed:` because it was the only door open, never because they
 * belong together; each has its own step now, and the two that opened are the
 * two this paragraph used to name.
 *
 * `proposed` was called `diff` until
 * [ADR 0018](../../../doc/decisions-archive/0018-the-proposed-point.md). Stored events
 * still carry the old value and are upcast on read; a reader who finds `diff`
 * in the log or in an old recipe is looking at history, not at a bug. 0061 §7
 * spends that history rather than upcasting it to ten steps — by **resetting**
 * the log (`the-pipeline.md`'s T5), which has not happened, so the step that
 * walks it is still load-bearing.
 */

export const RuntimeId = z.enum(['claude-code', 'codex', 'copilot', 'antigravity'])
export type RuntimeId = z.infer<typeof RuntimeId>

/**
 * The runtimes that cannot run inside the sandbox in this release (0127): Antigravity binds a local port and reads
 * the keychain, both of which the policy refuses. A fact about the agent, so it sits beside the id it is about.
 */
export const UNSANDBOXABLE_RUNTIMES: readonly RuntimeId[] = ['antigravity']
export const isUnsandboxableRuntime = (id: string): boolean =>
  (UNSANDBOXABLE_RUNTIMES as readonly string[]).includes(id)

/**
 * A platform whose account a limit can stand on (0126 §2): a runtime, or a code
 * host. Where a value names an account it is this, never `RuntimeId`.
 */
export const Account = z.enum([...RuntimeId.options, 'github'])
export type Account = z.infer<typeof Account>

/**
 * Why an integration did not happen. Moved to `vocabulary.ts` by #445, for the
 * same reason `Step` was; re-exported above under the same name.
 *
 * Every one of these was a silent `return 1` in the old loop's `integrate()`
 * — no log line, no comment, no label, and five re-runs of the same ticket
 * before anyone noticed.
 *
 * Two of the ten values carry their own history, kept here rather than moved
 * onto the bare enum member in `vocabulary.ts`, which cannot hold a doc
 * comment per value the way this list once did:
 *
 *   `push-rejected`  two integrations computed against one base, found where
 *                    git finds it: the ref update is atomic, one push lands
 *                    and the other is rejected as not a fast-forward. It is
 *                    what `lane-busy` below was, discovered one step later and
 *                    by the thing that was always the guarantee (#194).
 *
 *   `lane-busy`      **never written since #194, and never removable.** The
 *                    merge lane used to take a lock and tell the loser this
 *                    before it cut a worktree. Git's ref update was the
 *                    guarantee all along, on one machine and across them, so
 *                    the lock went and the loser is now told `push-rejected`.
 *                    The value stays in the enum because events on this log
 *                    carry it: a reader that can no longer parse it cannot
 *                    read this repository's own history. There is no
 *                    `RETIRED` set for a refusal reason as there is for an
 *                    event type — this comment is the whole of the marking,
 *                    and `attribution.ts` still has a sentence and a move for
 *                    it.
 *
 *   `unreachable`    git could not reach origin for the lane's fetch or push, or
 *                    for the branch push before it, after three tries (#1029).
 *                    Nothing was judged; a rule re-runs the land first, up to
 *                    `landingRetries` times (#1221), and then approve
 *                    re-runs only the land.
 *
 *   `remote-error`   GitHub answered the branch push, the base push or the
 *                    publish with a 5xx on every one of three tries (#1125).
 *                    Nothing was judged; a rule re-runs the land first (#1221),
 *                    and then approve re-runs only the land.
 *
 *   `unexpected`     the merge failed in a way that is not a conflict — a
 *                    dropped store connection, a failed fetch, a failed push
 *                    for a reason that is not `push-rejected`, or any other
 *                    defect the integrator caught rather than reported.
 *                    Carries none of `IntegrationRefused`'s `paths`,
 *                    `baseSha` or `headSha`: nothing about the branch was
 *                    judged, so there is nothing to read back for triage.
 */

// ------------------------------------------------------------- work item ----

/** @summary The conductor found a new ticket to work on, from a GitHub issue, a person, or an agent's follow-up. */
export const TicketDiscovered = z.object({
  project: z.string(),
  source: z.enum(['github-issue', 'manual', 'agent-followup']),
  externalRef: z.string(),
  title: z.string(),
  /** A label of the repository's, not a member of a set this file keeps. */
  kind: z.string(),
  labels: z.array(z.string()),
})

/** @summary The conductor claimed a ticket and began a run on it. */
export const TicketClaimed = z.object({
  runId: z.string(),
  /**
   * Host and pid, and the reason this outlived the lease
   * ([0027](../../../doc/decisions-archive/0027-the-lease-is-deleted.md)): recovery
   * asks *whose* claim this is, not *when* it lapses. A conductor holding
   * `lingtai:daemon` knows no other conductor exists, so a claim naming any
   * other worker is a claim nobody is coming back for.
   */
  worker: z.string(),
  /**
   * What the task is, recorded at the moment Lingtai takes responsibility
   * for it.
   *
   * Here because the queue left the log (0012). `TicketDiscovered` used to be
   * where a title entered, and without it a rebuilt projection had no row at
   * all for anything claimed — every running and landed task simply vanished,
   * since GitHub's *open* issue list cannot supply a title for work that has
   * already merged.
   *
   * Null for a v1 event, and for a claim made without the queue entry to hand.
   * The projection falls back to the issue number, which is honest about not
   * knowing rather than inventing something.
   */
  title: z.string().nullable(),
  kind: z.string().nullable(),
  /**
   * The ticket body the pass fetched and built its prompts from
   * ([0109](../../../doc/decisions/0109-the-core-takes-a-ticket.md) §1).
   * Absent means the event was written before this field existed — not that
   * the body was empty, which is `''`.
   */
  body: z.string().optional(),
  /**
   * The branch this attempt is cut from and lands on, when it is not `branch.personal` by default — recorded only by a
   * team `lingtai:pr-fix` claim (0130 §5, #1341). `pr` is the PR whose branch it is, or `null` when no PR was open and
   * the ticket is an ordinary one on `branch.personal`. Absent on every other claim, and on every claim written before
   * this field existed.
   */
  cutFrom: z.object({ branch: z.string(), pr: z.number().int().nullable() }).optional(),
})

/**
 * A person's approval let a held run go on
 * ([0109](../../../doc/decisions/0109-the-core-takes-a-ticket.md) §5).
 *
 * Before this event the conductor appended a second `TicketClaimed` naming the
 * run already claimed, and every reduce had to notice that. The rule is
 * structural and reads no text: a `TicketClaimed` whose `runId` an earlier
 * `TicketClaimed` on the same stream carries is read as a continuation, and
 * `claimShapeOf` (`claims.ts`) is the one place that says so.
 *
 * @summary A person approved a held run, and it went on.
 */
export const TicketContinued = z.object({
  runId: z.string(),
  worker: z.string(),
  /**
   * The ticket body the pass fetched again for the continuation and built its prompts from
   * ([0109](../../../doc/decisions/0109-the-core-takes-a-ticket.md) §1).
   * Absent means the event was written before this field existed — not that
   * the body was empty, which is `''`.
   */
  body: z.string().optional(),
})

/**
 * Why a work item was released back to the queue — 0120 §5's four causes,
 * reduced from the work item's own `TicketReleased.cause` rather than
 * re-derived from whatever else sits beside it on the stream.
 *
 * `NewAttempt` and `NeverStarted` are `attempt-next.ts`'s own `RequeueCause`
 * variants, spread in rather than redeclared, so the two schemas cannot say
 * two different things about one tag.
 */
export const ReleaseCause = z.discriminatedUnion('_tag', [
  ...RequeueCause.options,
  z.object({ _tag: z.literal('ByPerson'), waitId: WaitId }),
  z.object({ _tag: z.literal('ClaimUnconfirmed') }),
  /**
   * An agent step's run met its runtime's account limit (0108 §11). The attempt stays the ticket's: the
   * first claim after the lock lifts continues `runId` at `step`.
   */
  z.object({
    _tag: z.literal('AccountLimit'),
    runId: z.string(),
    step: z.enum(['design', 'implement', 'review']),
    runtime: RuntimeId,
  }),
  /**
   * The conductor stopped while a step waited to be redone after an unreadable outcome (#1398). The
   * attempt stays the ticket's: the next claim redoes `step` on the saved head, and the redo's brief
   * quotes the `StepRedone.said` of the wait it interrupted.
   */
  z.object({
    _tag: z.literal('StepRedoPending'),
    runId: z.string(),
    step: z.enum(['design', 'implement', 'review', 'build']),
  }),
])
export type ReleaseCause = z.infer<typeof ReleaseCause>

/** @summary The conductor gave up its claim on a ticket, so the ticket can be taken again. */
export const TicketReleased = z.object({ runId: z.string(), reason: z.string(), cause: ReleaseCause.nullable() })

/**
 * What to do about a block, in the vocabulary of the controls that exist.
 *
 * **`approve` is a legitimate value, and most of the time it is the right one**
 * (#83). A card has two moves since #150: `approve` answers a `WaitStarted`'s
 * signoff, and `requeue` ends the wait with a new run, with or
 * without a diff to answer about. `reject` stays in the enum because the log
 * holds it, and has no button of its own: the board reads it as `requeue`
 * (`primaryMove` in `apps/board/src/app/decide.tsx`), so a diagnosis that means
 * *run it again* should say `requeue`. A recommendation the board cannot carry
 * out would be a sentence rather than a recommendation.
 */
export const BlockRecommendation = z.object({
  action: z.enum(['approve', 'reject', 'requeue']),
  /** Why that is the move. The half that makes it a recommendation and not a guess. */
  why: z.string(),
})
export type BlockRecommendation = z.infer<typeof BlockRecommendation>

/**
 * What happened, what was done about it, and what to do now.
 *
 * The whole of what a block could say used to be `question`, and #112 is what
 * that costs: `conflict: agent/112 does not merge into develop: apps/web/…` sat
 * in *Waiting on you* for four days — a git message with a colon in it, in
 * front of an operator who was being asked to diagnose it themselves.
 *
 * The recommendation lives **inside** the diagnosis rather than beside it,
 * because nothing can be recommended without saying what happened first. The
 * other direction is ordinary: a diagnosis with no recommendation is a failure
 * somebody has explained and not yet decided about.
 *
 * `raw` is why this is a widening and not a replacement. A summary that hides
 * the git output is worse than the git output, so the output stays — beside the
 * sentence, not instead of it.
 */
export const BlockDiagnosis = z.object({
  /** The failure, stated in a sentence rather than as a git error. */
  what: z.string(),
  /** What was already done about it and what that produced. Null when nothing was. */
  done: z.string().nullable(),
  /** The failure as it arrived, untouched. Null when there was no raw output. */
  raw: z.string().nullable(),
  recommendation: BlockRecommendation.nullable(),
})
export type BlockDiagnosis = z.infer<typeof BlockDiagnosis>

/**
 * A wait started — 0118 §1's model, on the log directly rather than through
 * the `Hold` translation the phase-1 read model used to need (#502, 0120
 * phase 2).
 *
 * **Strict, deliberately.** zod 4 strips unknown keys from a plain
 * `z.object`, so a payload carrying a second shape beside `reason` would
 * parse silently.
 *
 * **Reset, not upcast.** There is no upcaster from `WorkItemBlocked`: before
 * 1.0 the log is reset rather than carried forward (0118 §1). `waitId` is
 * minted by the writer (`conduct.ts`, `ask.ts`, `approve.ts`) — a UUID, the
 * way a run id is.
 *
 * @summary A ticket stopped to wait for a person's decision.
 */
export const WaitStarted = z.strictObject({
  waitId: WaitId,
  reason: WaitReason,
})

/**
 * A person answered the wait. `note` **is** the answer — `lingtai answer`'s
 * choice, or `lingtai requeue`'s why — and the reducer keeps it (#147): a record
 * that can say what was asked and never what was decided is not a record.
 *
 * `resolution` is 0118 §1's own `Resolution`, so which move a person
 * made is a value rather than re-derived from which other event followed.
 *
 * @summary A person answered a waiting ticket.
 */
export const WaitResolved = z.object({
  waitId: WaitId,
  by: z.string(),
  resolution: Resolution,
  note: z.string(),
  /**
   * **The bound a system resolution spent, and the number the continuation will itself record for it** (#1258). Only a
   * `by: 'triage'` resolution carries it: a person's spends nothing. A reader takes the larger of this and the
   * attempt's own counter, never their sum, so the spend is one whether or not the continuation has run.
   */
  spent: z
    .object({
      bound: z.enum(['refusalFixes', 'conflictResolutions', 'stepRedos']),
      n: z.number().int().positive(),
    })
    .optional(),
  /**
   * The copy of what a resolution wrote into the body (#924): the answer id
   * chosen for each of triage's questions, and the section exactly as handed to
   * the write. Absent when nothing was written; never empty.
   */
  answers: z
    .object({
      picks: z.array(
        z.union([
          z.object({ index: z.number().int().nonnegative(), answerId: z.string() }),
          z.object({ index: z.number().int().nonnegative(), own: z.string() }),
        ]),
      ),
      section: z.string(),
    })
    .optional(),
})

/**
 * One child a split wrote: its plan `key`, the issue `number` a person reads
 * (161) and GitHub's REST `id` (5466453198) — two different integers, never
 * to be confused. **Strict, and not `ChildTicket`**: a writer that spreads
 * `{ ...childTicket, number, id }` would copy the approved title, body and
 * kind here, and the plan stays `WaitResolved{Split}`'s.
 */
export const SplitChild = z.strictObject({
  key: ChildTicket.shape.key,
  number: z.number().int().positive(),
  id: z.number().int().positive(),
})
export type SplitChild = z.infer<typeof SplitChild>

/**
 * A split was written: which children exist, and the blocked-by links between
 * them as written. It is the terminal record — `SplitStarted`,
 * `SplitChildWritten` and `SplitLinkWritten` lead up to it (#608), and it is
 * the only list a close rule may read, since a person can edit sub-issues after
 * the fact. `waitId` names the `WaitResolved{Split}` that carries the
 * approved plan, so a reader joins to it rather than reading a second copy.
 *
 * Appended before that `WaitResolved` (0118 §12). `blockedBy` holds
 * child-to-child links in `Dependency`'s key form; the parent's own hold on
 * each child follows from `children` and is not a row.
 *
 * The checks are consistency only — not `splitPlanProblems`, whose rules are
 * the plan's.
 *
 * @summary A person approved splitting a ticket into smaller ones, and which of them depend on which.
 */
export const TicketSplit = z
  .strictObject({
    waitId: WaitId,
    children: z.array(SplitChild).min(1),
    blockedBy: z.array(Dependency),
  })
  .superRefine((split, ctx) => {
    const keys = new Set(split.children.map((c) => c.key))
    if (keys.size !== split.children.length) {
      ctx.addIssue({ code: 'custom', path: ['children'], message: 'child keys must be unique' })
    }
    if (new Set(split.children.map((c) => c.number)).size !== split.children.length) {
      ctx.addIssue({ code: 'custom', path: ['children'], message: 'child numbers must be unique' })
    }
    split.blockedBy.forEach((d, i) => {
      if (!keys.has(d.ticket) || !keys.has(d.blockedBy)) {
        ctx.addIssue({ code: 'custom', path: ['blockedBy', i], message: 'a link must name two children' })
      }
    })
  })

/**
 * A split write began (#608). `plan` is the plan as the person edited it, and
 * `instance` is the id of the board process writing it — made once per
 * process, so a later reader tells a writer still running from one that is
 * gone. *Interrupted* is derived from that, never written. Every progress event
 * carries `waitId` because a parent can wait again and plan keys repeat.
 *
 * @summary The conductor began creating the child tickets of an approved split on GitHub.
 */
export const SplitStarted = z.strictObject({
  waitId: WaitId,
  plan: z.strictObject({
    children: z.array(PlannedChild),
    blockedBy: z.array(Dependency),
    uncovered: z.array(z.string()).optional(),
  }),
  instance: z.string().min(1),
})

/**
 * A child exists, carries the approved body and kind, and hangs under the parent — read back.
 *
 * @summary The conductor created one child ticket of a split on GitHub and confirmed it exists.
 */
export const SplitChildWritten = z.strictObject({
  waitId: WaitId,
  key: SplitChild.shape.key,
  number: SplitChild.shape.number,
  id: SplitChild.shape.id,
})

/**
 * A child-to-child blocked-by link exists, read back. The parent's own holds are not rows.
 *
 * @summary The conductor set one blocked-by link between two child tickets on GitHub and confirmed it.
 */
export const SplitLinkWritten = z.strictObject({
  waitId: WaitId,
  ticket: Dependency.shape.ticket,
  blockedBy: Dependency.shape.blockedBy,
})

/**
 * A split write stopped at `step` (a name from the writer's steps, or `read GitHub`) for `detail`.
 *
 * @summary Creating the tickets of a split stopped partway, because a step failed or GitHub refused.
 */
export const SplitFailed = z.strictObject({
  waitId: WaitId,
  step: z.string(),
  detail: z.string(),
})

/**
 * The two event types that mean a work item is waiting on somebody — a block
 * starting or ending — named once so a caller that wants *every* wait event
 * on a stream (`converge.ts`'s own candidates, `work-loop.ts`'s completion
 * events) does not spell the pair out itself.
 */
export const WAIT_EVENTS = ['WaitStarted', 'WaitResolved'] as const

/**
 * How "merged is not correct" becomes queryable. #134 and #136 were bugs filed
 * against code that #58 had already merged, and nothing connected them.
 *
 * **Retired** ([0022](../../../doc/decisions-archive/0022-the-seams.md)). Readable
 * for ever, appended never: `RETIRED` below, refused by `store.append`. Its
 * writer went in `3958bb09` (#450's rename) and nothing replaced it.
 *
 * The reducer in `ticket.ts` and the label in `apps/board/src/lib/history.ts` stay,
 * because [0019](../../../doc/decisions-archive/0019-a-second-reset.md) says a
 * type the log may still hold must stay readable: a read that drops rows makes
 * every later append fail its concurrency check.
 *
 * @summary No longer written: a link saying one ticket caused, followed up, or duplicated another.
 */
export const TicketLinked = z.object({
  relation: z.enum(['caused-by', 'follows-up', 'duplicates']),
  otherRef: z.string(),
})

/** @summary A ticket's change was merged into the base branch. */
export const TicketLanded = z.object({ mergeCommit: z.string(), base: z.string() })

/**
 * The work was already on the base, and a review checked each `## Done when` item against the
 * evidence at that base's sha (#1251, 0108 §21): a terminal like `landed`, with nothing landed.
 * `bodyVersion` is the version of the claimed body the items were read from.
 *
 * @summary A ticket ended satisfied by what the base already held.
 */
export const TicketSatisfied = z.object({
  baseSha: z.string(),
  bodyVersion: z.number().int(),
  items: z.array(z.object({ item: z.string(), evidence: z.string() })),
})

/**
 * A person sided with a fixer that disputed review findings, so those findings are void (#1763, 0108 §5, §9): appended in
 * the same append as the `WaitResolved` that decided it, on the ticket's stream. Each finding is copied whole from the
 * list the fixer was offered, because `Disputed` names them by number and the list lives only in the pass that held it.
 *
 * `step` and `action` name the refusing review the findings came from, and `onSha` the head it read: the backlog's key
 * is built from them, so the same finding voided twice is one entry. A reader that wants *what is still owed* subtracts
 * these from the refusal's findings (`voidedOn`).
 *
 * @summary Review findings a person ruled do not stand; each goes to the backlog and leaves the attempt's recheck.
 */
export const FindingsVoided = z.object({
  waitId: z.string(),
  runId: z.string(),
  by: z.string(),
  step: z.string(),
  action: z.string(),
  onSha: z.string().nullable(),
  findings: z.array(z.object({ finding: Finding, why: z.string() })),
})

/**
 * A person decided nobody is going to do this — the second terminal, and the
 * first one that is not an outcome of work (#151).
 *
 * Before it, a lifecycle had two ends: `landed`, and `blocked` forever. Closing
 * a ticket was `gh issue close` by hand, which appends nothing, so the reducer went
 * on saying `backlog` and the board went on offering the card as *Queued* — an
 * item nobody would ever claim, sitting where things that are going to be worked
 * sit. `ticket-lingtai-32` sat there for two days.
 *
 * **Appended, not deleted.** Every event before it stays where it was and a
 * replay reaches the same place; what changes is that the item now has an end,
 * so the queue passes over it *because the log says it is over* rather than
 * because GitHub stopped offering it — which is the offer side, and an accident.
 *
 * **Nothing lifts it.** Reopening the issue does not un-close the item: a work
 * item's stream is the story of one ticket, and grafting a second onto it would
 * carry the attempt count, the findings and the spend of work done under an
 * intent that is no longer the intent, into every prompt after it. If the work
 * is wanted again, open a new ticket.
 *
 * @summary A person closed the ticket without landing it.
 */
export const TicketClosed = z.object({ by: z.string(), reason: z.string() })

/**
 * Capability matching refused the dispatch: a runtime that runs tools could not
 * fail closed. Never silently downgrade.
 *
 * `requiredTier` is on events written before #1158, when a recipe chose a tier;
 * new events do not write it, and every old one still decodes.
 *
 * @summary The conductor refused to start an agent because its runtime cannot fail closed.
 */
export const DispatchRefused = z.object({
  requiredTier: Tier.optional(),
  runtime: RuntimeId,
  missing: z.array(z.string()),
})

// --------------------------------------------------------------- prepare ----

// ------------------------------------------------------------------- run ----

/**
 * How a runtime was actually invoked — not merely which one.
 *
 * `RunStarted` said `runtime: "claude-code"` and stopped there, so *"what
 * command did we run"* had no answer: no argv, no flags, no tier as applied and
 * no limits as applied. Every one of those is something a run can be explained
 * by, and none of them was written down (#88).
 *
 * **The prompt is elided from `args`, deliberately.** `claude -p <prompt>` puts
 * the whole document in argv, and the whole document is already on this stream
 * as `RunPrompted`. One copy is the record; a second one in the event that is
 * read first is 4.6 KB of noise in front of the seven fields somebody opened
 * this to see.
 */
export const Invocation = z.object({
  /** The executable, as spawned. */
  command: z.string(),
  /** argv as applied, with a placeholder where the prompt itself went. */
  args: z.array(z.string()),
  /** The containment this run executed at. Written before #1158 only; absent on a newer event. */
  tier: Tier.optional(),
  /**
   * The limits in force, in the units the runtime was handed them. `usd` is
   * additive (`#370`) — absent on every event written before it, and absent
   * on one written after when the recipe declared no dollar ceiling. This is
   * the bound the recipe *stated*, never a computed price: 0110 §5 forbids
   * reducing money, not naming a ceiling someone wrote down. `turns` is
   * additive the same way (#547): every event already on the log carries a
   * number, and one written for `turns: unbounded` carries none.
   */
  limits: z.object({ turns: z.number().int().optional(), wallMs: z.number().int(), usd: z.number().optional() }),
})
export type Invocation = z.infer<typeof Invocation>

/** @summary An agent's run started on its own worktree, cut from the base commit. */
export const RunStarted = z.object({
  ticketId: z.string(),
  runtime: RuntimeId,
  model: z.string(),
  promptVersion: z.string(),
  baseSha: z.string(),
  /** Hash of the recipe as read from origin/<base>, never from the agent's branch. */
  configHash: z.string(),
  worktree: z.string(),
  /**
   * Added in v2 (#88). Null for a v1 event, which recorded the runtime's name
   * and nothing about how it was called — and null for a runtime that cannot
   * describe its own invocation, because recording nothing is better than
   * recording a reconstruction that might not be what ran.
   */
  invocation: Invocation.nullable(),
})

/**
 * What a paid run was for — [0110](../../../doc/decisions/0110-tokens-on-the-event-money-at-display.md)
 * §9's tagged union, one variant per place `Runtime.run` is called.
 *
 * `Action`'s `round` is non-negative rather than ≥ 1: implement is round 0,
 * and only a fix round counts from 1 (0110 §10). `step`, `name` and `round`
 * together find the `RunSpent` for one action — there is no call id — which
 * holds only while an action's `name` is unique within its step; `actionsAt`
 * in `packages/recipe/src/recipe.ts` refuses a recipe that would break that.
 *
 * `Action.grant` names the person's decision that paid for the round — the
 * `waitId` of the `WaitResolved{FixRefusal}` it spent. It is absent on every automatic round, and
 * optional so a payload written before it existed still parses.
 */
export const SpentFor = z.discriminatedUnion('_tag', [
  z.object({
    _tag: z.literal('Action'),
    step: Step,
    name: z.string(),
    round: z.number().int().nonnegative(),
    grant: WaitId.optional(),
  }),
  /**
   * One model call inside a `verify:`'s cases run (0132, #1648): `step`, `name` and `round` find the action,
   * and `useCase` and `line` find the call, since N calls would otherwise share an `Action`'s key. Billed
   * as an `Action` is: the work at round 0, an answer to a refusal after.
   */
  z.object({
    _tag: z.literal('Acceptance'),
    step: Step,
    name: z.string(),
    round: z.number().int().nonnegative(),
    useCase: z.string(),
    line: z.number().int().nonnegative(),
  }),
  z.object({ _tag: z.literal('Judge'), when: StoredJudgeWhen }),
  z.object({ _tag: z.literal('Triage'), waitId: WaitId }),
  z.object({ _tag: z.literal('Discussion') }),
  /**
   * The small model call that writes a landing's `TICKET.md` summary (#1724). Its own tag: it runs at `merge`, where
   * an `Action`'s key is not unique, since a conflict round and each landing try make another call. Billed as work.
   */
  z.object({ _tag: z.literal('TicketFile') }),
  /**
   * An agent run on a PR's own stream (0130 §6, 0131 §2): the conflict agent (`resolve`) and the reviewer of its
   * resolution (`review`), one per round (#1313) — and the `pr:` agent's summary (#1318), at submit or at a pr-fix's
   * landing. **One member, so every reader of the tag already knows it.**
   */
  z.discriminatedUnion('purpose', [
    z.object({
      _tag: z.literal('Pr'),
      purpose: z.enum(['resolve', 'review']),
      merging: z.enum(['main', 'back', 'outside']),
      commit: z.string().min(1),
      round: z.number().int().positive(),
    }),
    z.object({ _tag: z.literal('Pr'), purpose: z.literal('summary'), at: z.enum(['submit', 'pr-fix']) }),
  ]),
])
export type SpentFor = z.infer<typeof SpentFor>

/**
 * The prompt an agent was handed. The whole of it.
 *
 * This was `{ promptVersion, bytes }`: two numbers about a document, and not
 * the document. Every other input to a run is reconstructible from the log —
 * the recipe by `configHash`, the code by `baseSha`, the environment by the
 * names the recipe required — and the prompt was the only one that was neither
 * recorded nor recoverable. `promptVersion: "ticket@1911"` is a template name
 * and a length, and the ticket body it was filled with can be edited on GitHub
 * afterwards. So the single most expensive thing this system does could not be
 * explained afterwards, which is #88.
 *
 * **Retention, measured rather than assumed.** `#59`'s prompt was 4,593 bytes
 * and this log holds a few hundred events; a thousand runs of that is about
 * 5 MB, against a table whose other rows are already tens of thousands of
 * bytes of gate evidence. There is therefore no retention policy for this
 * field, and inventing one now would be guessing at a shape nothing has. The
 * number that would change that is the share of `events` it accounts for:
 *
 *     select pg_size_pretty(sum(pg_column_size(data))) from events
 *      where type = 'RunPrompted';
 *
 * If that ever rivals the rest of the table the answer is to truncate at append
 * time and say in the payload that it was truncated — never to delete, which
 * the log's no-delete rule forbids in any case. **#927 chose references instead
 * for the cold reviewer's and the fix round's prompts**: they paste the whole
 * diff, up to `runtime.budget.diff`, per round, and `refs` replaces those copies
 * with a marker.
 *
 * @summary The conductor handed the agent its prompt.
 */
export const RunPrompted = z.object({
  promptVersion: z.string(),
  bytes: z.number().int(),
  /**
   * Added in v2 (#88). Null for a v1 event, which recorded only the length.
   *
   * `bytes` stays rather than being derived from this, so a v1 event and a v2
   * event answer "how big was it" the same way.
   */
  prompt: z.string().nullable(),
  /**
   * Added by #923. Which paid call this prompt was handed to: the same `for` its
   * `RunSpent` carries. **Absent means a record the hook wrote**, which is what
   * every event stored before #928 means; the hook writes none now. Every paid
   * call records its prompt here with a `for` — the implementer's is
   * `{ Action, implement, name, round: 0 }`, written by the conductor before it
   * dispatches — and the attempt reducer takes that one (or one with no `for`) as
   * the attempt's `prompt` and leaves it alone for every other.
   */
  for: SpentFor.optional(),
  /**
   * Added by #1752. The kind of the pipeline action that handed this prompt (`acceptance`, `agent`, …), written
   * by the pipeline's own `prompted` and never by the conductor's record of the implementer. **Absent means the
   * implementer's** (or a record from before this field, when no other action recorded at `implement` round 0).
   * The attempt reducer takes a round-0 `implement` prompt as the attempt's own only when this is absent: the
   * cases agent runs at `implement` beside the implementer under the same `for` shape, and a step is not an
   * identity.
   */
  actionKind: z.string().optional(),
  /**
   * Added by #929 (0100 §14). The first line of `<binary> --version` as the
   * runtime that answered this call printed it, read for that call in that
   * call's environment. **Absent means a record written before this field.
   * `null` means the runtime was asked and gave no readable answer, or cannot be
   * asked.** Never `""` or `"unknown"`.
   */
  runtimeVersion: z.string().nullable().optional(),
  /**
   * Added by #927 (0100 §14). Where `prompt` holds a **marker** in place of a
   * value already on the log or in git — the ticket body, a diff — one entry per
   * marker: its `[start, end)` UTF-16 offsets in `prompt`, what it stands for, the
   * UTF-8 size of that value and its `sha256`. Absent means `prompt` is the whole
   * of what was handed, as every event written before this is. `bytes` stays the
   * size of the prompt **as handed**, so it is the same number either way.
   *
   * The offsets are the authority and `prompt` is never searched for a marker
   * (a body can contain the marker text). `expandPrompt` in `@lingtai/domain`
   * puts the values back; a value that no longer resolves is reported, never
   * invented. A clipped insert is not verbatim and is written out, not referenced.
   */
  refs: z.array(PromptRefEntry).optional(),
})

/** @summary An agent edited, wrote, or deleted a file during its run. */
export const RunTouchedFile = z.object({ path: z.string(), op: z.enum(['edit', 'write', 'delete']) })

/**
 * Compaction means the ticket was scoped too large. That is a metric, not noise.
 *
 * @summary An agent ran out of room in its context and had to compact, a sign the ticket was too large.
 */
export const RunContextExhausted = z.object({ turn: z.number().int() })

/** @summary An agent stopped to ask for input instead of carrying on. */
export const RunAwaitingInput = z.object({ prompt: z.string() })

/** @summary An agent's run left a branch with changes on it. */
export const RunProducedDiff = z.object({
  branch: z.string(),
  headSha: z.string(),
  files: z.number().int(),
  insertions: z.number().int(),
  deletions: z.number().int(),
})

/**
 * What a claim left on origin, appended whichever way that went
 * ([0062](../../../doc/decisions-archive/0062-what-a-claim-leaves-behind.md) §1, `#251`).
 *
 * **Because the absence of a ref had four meanings and nothing could tell them
 * apart.** `#250` ran out of turns with two commits in its worktree, pushed
 * neither `agent/250` nor `agent/250-attempt-1`, and was collected — $26.84
 * recovered from unreachable git objects by luck. The only account the
 * finalizer that publishes could give was `runLog.note`, and a run log is a
 * **trace and never a record** (0034 §8): it is deleted when the run lands, it
 * is not on the log a claim is settled by, and a *successful* push wrote
 * nothing to it at all. So *it found nothing*, *it was refused*, *it succeeded*
 * and *it never ran* were one silence, and which of them happened on `#250` is
 * a question no observation can now answer.
 *
 * One type rather than four, and appended on **every** outcome including the
 * ones that are not failures: what the incident needed was not a record of
 * pushes but the answer to *did this happen at all*, and only an event that is
 * always there answers that. Since #468 and #652 a grant decides on it: `run.ts` reduces
 * the last one into `AttemptState.published`, and `savedHeadOf` says whether it left
 * a clean head a fix round can continue from.
 *
 * **Every outcome of the publish, which is not every run.** A run that *landed*
 * has none of these and is meant to: the finalizer that publishes is skipped on
 * a landing (0062 §4 would only have to take the arm ref back off), and the
 * merge lane's own push to the base writes no row. So a stream with
 * `RunStarted`, a terminal event and no `RunRefsPublished` says the publish
 * never ran **only where the run did not land** — read without that, every
 * successful run in the log comes back as a publish that did not fire, which
 * buries the signal this type exists to make.
 *
 * **And it is the store's word for it, so the absence is evidence and not
 * proof.** The append that writes this row is made with its own defect handler
 * and a store that refuses the row is swallowed there on purpose: raising it
 * would abort the publish before the `RunProducedDiff` the next attempt's brief
 * reads, and a ref nobody will fetch is a worse ending than a ref nobody
 * explained. So a publish that ran, pushed, and could not say so leaves the
 * sentence in the run log and in the conductor's output instead, and a reader
 * who finds no row on a run that did not land should look in both before
 * concluding the finalizer never fired.
 *
 * @summary The conductor tried to push a run's branches to the remote, and recorded whether it pushed, had nothing to push, or was refused.
 */
export const RunRefsPublished = z.object({
  /** `agent/<n>` — the ref the next attempt's prompt tells an agent to fetch. */
  branch: z.string(),
  /**
   * `agent/<n>-attempt-<k>` — this claim's own, written by nothing else
   * (0062 §2), so it is still there when `agent/<n>` has moved on.
   */
  arm: z.string(),
  /**
   * The head the refs this outcome names point at, or null when nothing was
   * pushed. On `arm-only` it is the arm's, and `branch` is somebody else's.
   *
   * **On `published` and `already-published` it is `branch`'s own head, never
   * the arm's** (`#468`): a stopped run's WIP commit sits ahead of it on the
   * arm alone, and this row must never read as though `branch` carried that
   * commit too. It is the arm's own head only where `branchCarries` below is
   * `false` — an agent that committed nothing of its own, with only the WIP
   * to publish.
   */
  headSha: z.string().nullable(),
  /**
   * Which of the six it was.
   *
   * `nothing-committed` is an ending with no commits, which publishes nothing on
   * purpose — a ref to an empty branch is a worse lie than the absence (0062
   * §1). `already-published` is this pass's own second call: a stop publishes
   * before it asks a person, and the finalizer then finds the head already
   * where it wanted it — which is the row that says the finalizer ran.
   *
   * **`arm-only` is there because `git push` is not atomic** (`#251`). The two
   * refspecs go in one command and origin judges them one at a time: the arm is
   * forced and nothing else writes it, while `agent/<n>` carries a
   * `--force-with-lease` a sibling claim can invalidate between the cut and the
   * push. Origin then takes the arm, rejects the branch, and `git push` exits
   * non-zero — one bit about two refs. Read as `refused` that is a row saying
   * *nothing was pushed* over commits that are on origin, and the next attempt
   * is told *Nothing* while the one ref that survived goes unfetched, which is
   * the loss this type exists to end. So the publish confirms the arm before it
   * decides, and where the arm is up `RunProducedDiff` names **the arm** rather
   * than a `agent/<n>` that is no longer this run's.
   *
   * **`unrecorded` is the refs being up and the record of them not being**
   * (`#252`). `RunProducedDiff` is the row `attemptBrief` reads and nothing else
   * is, and its append is the one step of the publish that can fail *after*
   * origin has the commits — the dropped Postgres connection CLAUDE.md
   * documents against `#157`, landing on the one row that matters. The publish
   * asks twice for it; where the store refuses both, this row is what is left,
   * and it is not a duplicate of the `published` or `arm-only` row above it:
   * that one says the commits are on origin, this one says **nothing on the log
   * will send the next attempt to fetch them.** `headSha` is where they are and
   * `detail` names the ref that holds them and the store's words. On the endings
   * that publish only from the finalizer — a crash, the wall — there is no third
   * call to hope for, so a claim whose record is lost says so here or nowhere.
   */
  outcome: z.enum(['published', 'nothing-committed', 'already-published', 'arm-only', 'refused', 'unrecorded']),
  /**
   * Whether `branch` points at `headSha` — written only on `published` and
   * `already-published`, and absent on every other outcome (`#468`).
   *
   * **A typed field, never a reader inferring it from `detail`** (0120 §…, *a
   * reason is a type*): `detail` also carries a failed WIP keep's reason on
   * these same two outcomes, and a reader who takes "`detail` is set" to mean
   * "`branch` carries nothing" misreads that case, where `branch` was pushed
   * at exactly `headSha` and `detail` is only saying the keep failed.
   *
   * **Absent means carried.** No event appended before `#468` ever had a WIP,
   * so every row written before this field existed did put `branch` at
   * `headSha` — replaying one finds nothing here and reads it as `true`.
   */
  branchCarries: z.boolean().optional(),
  /**
   * The arm's own head, on `published` and `already-published`, only where it
   * is not `headSha` — a kept WIP commit one ahead of the agent's own last
   * commit, which `branchCarries: true` names as what `branch` carries
   * (`#468`). Absent wherever the arm is at `headSha` too, which is every row
   * with no WIP and every row written before this field existed, so a reader
   * who does not know the field still reads `branch and arm at headSha` and
   * is right.
   *
   * **Never read in place of `RunKeptUncommitted`.** A grant decides on it
   * (`savedHeadOf`: an `armSha` on a row whose branch does not carry it is a WIP
   * head), and the history line uses it so as not to say the arm shares a sha it
   * never had; the WIP's own files, insertions and deletions are that event's.
   */
  armSha: z.string().nullable().optional(),
  /**
   * Git's own words when `refused` or `arm-only`, the store's and the ref they
   * were about when `unrecorded`, and null on `nothing-committed` unless a
   * keep failed — null unless something has to be said, nowhere else.
   *
   * **Since `#468`, not null on `published` and `already-published` either**
   * when a WIP keep failed: `branchCarries` above is what says whether
   * `branch` got `headSha`, and this is only ever the keep's own failure on
   * those two outcomes now.
   */
  detail: z.string().nullable(),
})

/**
 * **A stopped run's dirty tree, kept as its own commit rather than lost with
 * the worktree** (`#468`, `#1243`).
 *
 * `conduct.ts`'s `keepUncommittedWork` commits it on the worktree's `HEAD` the
 * moment the `implement` agent ends abnormally, and appends this after the push
 * that put `sha` on `ref` succeeds, never before — a sha named here must be
 * fetchable. It is its own type rather than a field on `RunProducedDiff`, which
 * is what `approve()` merges and `waive()` binds a waiver to; the sha here is how
 * code tells a WIP commit from the agent's own (0108 §20), and the lane lands a
 * branch that carries one. **One row per abnormal end**, so a claim whose rerun
 * stops a second time has two.
 *
 * `ref` is `agent/<n>` for a row written since `#1243`. A row written before it
 * named the attempt's arm there — the only ref such a WIP was ever on — and
 * `RunRefsPublished.armSha` is how those are told apart.
 *
 * @summary The conductor saved a stopped agent's uncommitted work as a commit of its own, so it was not lost.
 */
export const RunKeptUncommitted = z.object({
  /** `agent/<n>` for a new row; the `agent/<n>-attempt-<k>` arm on a row written before `#1243`. */
  ref: z.string(),
  /** The WIP commit itself. */
  sha: z.string(),
  /** What it is a WIP on top of: the agent's own last commit, or the base. */
  parentSha: z.string(),
  /** `RunFailed.kind`, `'no-commits'`, `'agent-failed'`, or `'interrupted'` — why the agent stopped mid-run. */
  stoppedBy: z.string(),
  files: z.number().int(),
  insertions: z.number().int(),
  deletions: z.number().int(),
})

/**
 * **Retired** (0108 §20, #1244): no attempt carries another's work, so nothing appends this
 * again — see `RETIRED`. The rows already on the log still read.
 *
 * **The conductor applied the previous attempt's kept WIP to this attempt's
 * fresh worktree, uncommitted, before any agent ran** (#1170, 0109 §8). Its
 * own type rather than a field on `RunKeptUncommitted`, which belongs to the
 * run that stopped. `unapplied` is why nothing was applied (the arm could not
 * be fetched, the diff could not be read), and null when something was.
 *
 * @summary No longer written: the conductor carried a stopped run's uncommitted edits into the new worktree before the agent started.
 */
export const RunAppliedKeptWork = z.object({
  /** The run whose `RunKeptUncommitted` this carries. */
  fromRunId: z.string(),
  arm: z.string(),
  sha: z.string(),
  parentSha: z.string(),
  /** Paths now in the worktree, uncommitted. */
  applied: z.array(z.string()),
  /** Paths left at the base's version because the patch did not apply to them. */
  leftOut: z.array(z.string()),
  unapplied: z.string().nullable(),
})

/**
 * The moment the gate pipeline fires.
 *
 * @summary An agent finished and offered its work, so the checks began.
 */
export const RunProposedCompletion = z.object({ headSha: z.string() })

/**
 * `costUsd` and `usage` are gone (#502, 0110 §9): spend has one source,
 * `RunSpent`, and this type carried a second price for the same call.
 *
 * @summary An agent's process ended.
 */
export const RunFinished = z.object({
  exitCode: z.number().int(),
  turns: z.number().int(),
  durationMs: z.number().int(),
})

/**
 * The policy one sandboxed invocation ran under, as `@lingtai/sandbox`'s `resolvedPolicy` returns it. A test in that
 * package parses its value through this schema, so a field added on one side alone fails there.
 */
export const SandboxPolicyValue = z.object({
  allowedDomains: z.array(z.string()),
  /** The entries of `allowedDomains` the project or caller added, as of this run; absent in a record from before it. */
  recipeDomains: z.array(z.string()).optional(),
  allowRead: z.array(z.string()),
  allowWrite: z.array(z.string()),
  denyRead: z.array(z.string()),
  denyWrite: z.array(z.string()),
  weakerNetworkIsolation: z.boolean(),
  srtVersion: z.string(),
})

/**
 * Loopback for one sandboxed command (#1819): open with the TCP ports denied (those listening when it was wrapped), or
 * closed with a fixed sentence saying why. Kept out of `SandboxPolicyValue`, which `resolvedPolicy` computes without
 * reading any port.
 */
export const SandboxLoopback = z.discriminatedUnion('open', [
  z.object({ open: z.literal(true), denied: z.array(z.number().int()) }),
  z.object({ open: z.literal(false), why: z.string() }),
])

/**
 * Which sandbox boundary one invocation ran under. Mirrors the recipe's `sandboxDecision` and not `Tier`, whose
 * `sandboxed` means something else (0007). A reader that finds none for an invocation reads it as *unknown*.
 */
export const SandboxBoundary = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sandboxed'),
    srtVersion: z.string(),
    policy: SandboxPolicyValue,
    /** Whether this command could reach its own local services (#1819); absent in a record from before it. */
    loopback: SandboxLoopback.optional(),
  }),
  z.object({
    kind: z.literal('unsandboxed'),
    reason: z.enum(['off by choice', 'degraded', 'runtime cannot', 'host command']),
    why: z.string().optional(),
  }),
  z.object({ kind: z.literal('refused'), why: z.string() }),
])

/** The keys that name one invocation. `runId` is null for a `run:` command, `runtime` absent. */
const SandboxInvocationKeys = {
  step: Step,
  action: z.string(),
  runtime: z.string().optional(),
  runId: z.string().nullable(),
  commandId: z.string(),
}

/**
 * One invocation's boundary, appended before its child starts so a run that died still has it.
 *
 * @summary The sandbox boundary one action's invocation ran under.
 */
export const SandboxBoundaryRecorded = z.object({
  ...SandboxInvocationKeys,
  boundary: SandboxBoundary,
})

/** One refused host: `host` and `port` are null when srt's line could not be parsed, and `line` keeps it whole. */
export const SandboxRefusedEntry = z.object({
  host: z.string().nullable(),
  port: z.number().int().nullable(),
  line: z.string().optional(),
  count: z.number().int(),
  firstAt: z.string(),
  telemetry: z.boolean(),
})

/**
 * The connections the sandbox refused one invocation. `complete: false` means srt's 100-entry store evicted some,
 * so the list is a lower bound. Appended only when something was refused, the read failed or entries were lost.
 *
 * @summary The outbound connections the sandbox refused one invocation.
 */
export const SandboxConnectionsRefused = z.object({
  ...SandboxInvocationKeys,
  read: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('entries'), entries: z.array(SandboxRefusedEntry), complete: z.boolean() }),
    z.object({ kind: z.literal('unreadable'), reason: z.string() }),
  ]),
})

/**
 * How a run ended when it did not end well.
 *
 * The list is the value and the type is read off it, for the reason
 * `LABEL_STATES` is: a kind that has to be enumerated at runtime — by
 * `repair.ts`'s total record of whose failure each one is — cannot be a bare
 * union written out twice.
 *
 * `never-started` is [0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md)
 * §1, and it is **named for what is checkable and not for the cause we
 * inferred**: zero turns, zero cost, `is_error`. A run that spent nothing and
 * took no turns did not fail at its task, it failed to begin — which covers a
 * quota, a signed-out runtime and an expired credential alike, in a way no
 * wording can take away. Naming it `quota` would put a reading of English prose
 * in the log, and the first re-worded message would turn the name into a lie.
 * The prose is kept whole in `detail`: evidence, not a verdict.
 *
 * `out-of-turns` is `#89`: the runtime stopped the run at the recipe's
 * `runtime.limits.run.turns`. It is not `timeout`, because *"it ran out of turns"*
 * and *"it ran out of time"* are different findings about a ticket, and it is
 * not `crash`, which is where `error_max_turns` used to land beside a segfault.
 *
 * `no-structured-answer` is `#369`'s: the runtime forced the cold reviewer's
 * answer onto `REVIEW_ANSWER_JSON_SCHEMA` and could not make one fit after
 * retrying — Claude Code's `error_max_structured_output_retries`. The agent
 * answered something and the runtime is what lost it, so this is Lingtai's own
 * kind rather than a judgement about the diff, exactly as `out-of-turns` is the
 * repository's for the opposite reason.
 * `out-of-usd` is `#370`, the dollar twin of `out-of-turns` and for the same
 * reason: `error_max_budget_usd` was pinned to `crash` before this, which
 * reported a ceiling working correctly as the runtime falling over.
 *
 * Additive to the enum. No stored event is rewritten and no version is bumped —
 * every payload a previous build wrote still parses against this.
 *
 * Moved to `vocabulary.ts` by #445, for the same reason `Step` was —
 * `proposal.ts` and `wait.ts` extract their ceiling pair from this list
 * (`RUN_FAILURE_KINDS`) and cannot import `events.ts` without a cycle. Re-exported above under the same name.
 */

/** @summary An agent's run failed. */
export const RunFailed = z.object({
  kind: z.enum(RUN_FAILURE_KINDS),
  detail: z.string(),
})

/**
 * One `RunSpent` per paid call (0110 §1, §2): what the call was for, what it
 * billed, and what the runtime said it cost.
 *
 * **`usage` is required, not optional as `RunFinished.usage` is.** A runtime
 * that reported no tokens writes `[]`; *not said* lives in `TokenCounts`'s
 * own optional fields, so this does not add a second spelling of absence.
 * **`costUsd` is required and nullable** — 0110 §4: written, and `null` when
 * the runtime did not say. Neither field ever defaults to zero (0110 §4's
 * `.default(0)` is the bug this schema exists to refuse).
 *
 * `spend` (`#497`) is the one reduce that reads this (0110 §13, §11).
 * `task_view` and `finding_backlog` must keep treating a stream that carries
 * one exactly as they treat one that does not.
 *
 * @summary One paid call to an agent runtime finished, and what it cost was recorded.
 */
export const RunSpent = z.object({
  for: SpentFor,
  runtime: RuntimeId,
  turns: z.number().int(),
  durationMs: z.number().int(),
  usage: Usage,
  costUsd: z.number().nullable(),
})
export type RunSpent = z.infer<typeof RunSpent>

// --------------------------------------------------------------- verdicts ----

/**
 * Verification, code review and human approval are one primitive: a named
 * check that produces a verdict about a specific diff. `onSha` is what makes a
 * verdict about a diff rather than about a ticket — so a force-push invalidates
 * an approval instead of inheriting it, which a label could never do.
 */
/**
 * `step` is the step; `action` is what ran there.
 *
 * Two fields rather than one because "the build failed" and "something at the
 * `proposed` step failed" are different questions, and a single name could not
 * answer both. `onSha` binds the verdict to a commit, which is what makes a force-push
 * invalidate it by arithmetic rather than by anybody noticing.
 *
 * **The field was spelled `gate` until `#247` and the argument for leaving it
 * was that it cost a payload change on nine event types and bought nothing.**
 * What paid for it was the reset: the log this repository runs on was replaced on
 * 2026-09-27 ([013](../../../doc/experiments/013-the-log-before-the-third-reset.md)),
 * so there were no stored payloads to keep faith with and the nine upcasters went
 * with the old names rather than being written for them. An upcaster is
 * registered *by type name*, which is why a rename of the types had nowhere to
 * put one while a log held them — and why this could only ever land beside a
 * reset.
 *
 * `splitStep` in `conductor/src/approve.ts` returns the same spelling and must
 * keep doing so: it spreads into `parsePayload`, which takes `unknown`, so a
 * drift between the two compiles and is refused at append time.
 */
/**
 * The plan for a run: all ten steps, and what will run at each.
 *
 * One event, appended before anything is claimed. It exists because the log
 * could not otherwise say what was *supposed* to happen — `ProjectConfigured`
 * carries a `configHash`, not the configuration, so a step with nothing
 * configured was indistinguishable from a step that did not exist.
 *
 * That distinction is what the whole model rests on ([ADR 0016](../../../doc/decisions-archive/0016-the-settled-model.md)
 * §4). A step nobody configured is skipped, and that is the user's decision; a
 * step that *was* configured and did not run is Lingtai's bug. Comparing this
 * to the verdicts that follow is how the second is detectable, and rendering it
 * is how the board shows an empty step as `skipped` rather than omitting it.
 *
 * **Ten since 2026-09-23, and the count is asserted rather than described.**
 * `.length(10)` is the whole of 0047's claim — *what a run was given is on the
 * log* — made checkable: if the recipe configured `claim` by tag and the log
 * recorded five steps, whether it picked by tag or by assignee would be
 * nowhere ([0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) §5).
 *
 * **It is `schemaVer: 4`, and the step from 3 is the whole of what widening
 * this field cost.** 0061 §7 spends this history by *resetting* it, and that
 * reset is [the-pipeline](../../../doc/design/the-pipeline.md)'s T5, which has
 * not run — so every `StepsResolved` this log holds names five steps, and a
 * `.length(10)` reached with no step in between refuses all of them. Not at
 * the margin either: the refusal escapes `decodeRow` as a bare `ZodError`, so
 * the projectors stop at the first such seq and never advance past it, and
 * every reader of a run's stream dies with them. The step widens a stored plan
 * to all ten and gives the five that did not exist `[]` — which is what those
 * runs were given, because the vocabulary had no word for them and nothing
 * could have been configured there. **`schemaVer` is where that is paid, and
 * only there**: the nine `1 → 2` steps below are about the `diff` rename, they
 * still walk the rows the log holds, and lowering *them* buys nothing.
 *
 * Since v3 it also carries `recipe`, the canonical recipe `configHash` is the
 * hash of ([ADR 0047](../../../doc/decisions-archive/0047-the-recipe-a-run-got-is-on-the-log.md)),
 * so a past run is explicable after the file has moved and after the recipe has
 * no commits to read it at. **It is a record, never a source**: nothing in
 * `conductor`, `recipe`, `actions` or `project` reads it back to decide
 * anything — an attempt resolves from the Project's declared recipe
 * (`loadProject`, 0128 §4, §6) — and
 * `conductor/unit/recorded-recipe.test.ts` holds that line.
 *
 * @summary The conductor worked out the plan for a run: what will happen at each of its ten steps.
 */
export const StepsResolved = z.object({
  runId: z.string(),
  configHash: z.string(),
  /** Every step, in order, with the ordered action names resolved for it. */
  steps: z.array(z.object({ step: Step, actions: z.array(z.string()) })).length(10),
  /**
   * **Present on every event written since 0128 §4.** Optional only because
   * the log holds events written between #930 and 0128 §4 without it, whose
   * body is on `rcp-<configHash>` as one `RecipeRecorded`, and the log is
   * append-only. Absent, not empty — nothing recorded it here, and today's
   * recipe read back onto it would be the log claiming a configuration nobody
   * ran.
   */
  recipe: z.record(z.string(), z.unknown()).optional(),
  /**
   * **Retired, and written no more** (#1722): the path a run's cases were at before the ticket folder, written
   * by the events of the `verify.cases` days. Nothing reads it, and its absence says nothing about where cases
   * were: a run's cases are `<folder>/cases.md`, the folder named by `ticket:` at `design` in the recipe the
   * attempt recorded (`AcceptanceModeDecided`, then `StepsResolved`), `tickets/{{issue}}` where it names none.
   */
  casesPath: z.string().optional(),
})

/**
 * **Retired** (0128 §4). Readable for ever, appended never: `RETIRED` below,
 * refused by `store.append`.
 *
 * It recorded the canonical recipe a `configHash` is the hash of, once, on
 * `rcp-<configHash>` (0100 §14, #930). The Project now holds the declared
 * recipe and a run's `StepsResolved` carries the resolved one again, so a
 * second shared place for a recipe's content is not needed.
 *
 * The rows stay because the log holds them, and a read that drops a row breaks
 * every later append's version (0019, as the note on `OutboxDelivered` says).
 *
 * @summary No longer written: the conductor recorded a recipe, once, under the hash that names it; a run's `StepsResolved` carries it again.
 */
export const RecipeRecorded = z.object({
  configHash: z.string(),
  /**
   * `canonical(recipe)` as an object: parsed, `undefined` dropped, keys sorted —
   * exactly what `hashRecipe` hashes, so `hashRecipe(recipe) === configHash` and
   * a reader can verify it without trusting the writer. Names environment
   * variables and never their values (0021, 0047 §4).
   */
  recipe: z.record(z.string(), z.unknown()),
})

/**
 * What the `end` point resolved to, and the outcome it resolved against.
 *
 * `end` is the point that cannot refuse: its actions run for effect.
 *
 * This event exists because **resolving them is a decision and carrying them
 * out is not**. The conductor reads the recipe — which is what the conductor
 * does — and appends what it resolved; `tell.ts` then does it, inline, and
 * appends whether GitHub took it.
 *
 * The original reason was narrower: the outbox that carried the effects was a
 * projection, and a projection may read the log and nothing else, so it could
 * never read a recipe. 0022 deleted the outbox and the reason outlived it — a
 * rebuild that had to re-resolve `end` would depend on a recipe that has since
 * changed, and would produce a different answer for the same history.
 *
 * @summary The conductor worked out what to do at the end of a run, given how the run ended.
 */
export const EndActionsResolved = z.object({
  /**
   * The four endings. `closed` joined them with `#151` (0044): `end` is the
   * point that fires on every terminal outcome, so a fourth outcome that this
   * schema refused was a point that could not resolve for it — the refusal a
   * test found rather than a reader, which is the argument for the enum being
   * here at all.
   */
  outcome: z.enum(['landed', 'blocked', 'failed', 'closed', 'satisfied']),
  /**
   * `refs` is the third, and it is the one that **deletes** (`#240`): the
   * `agent/<n>-attempt-<k>` refs a landed ticket's abandoned approaches left on
   * `origin`, and `branch` says whether `agent/<n>` goes with them. It carries
   * no ref names, for the reason the other two carry no issue number — the
   * stream says which work item this is, and a list resolved minutes before the
   * delete would be a list that can disagree with what is actually there.
   *
   * **Additive to the union**, so no stored event is rewritten and no version
   * is bumped.
   */
  actions: z.array(
    z.union([
      z.object({ name: z.string(), close: z.literal(true) }),
      z.object({ name: z.string(), labels: z.array(z.string()) }),
      z.object({ name: z.string(), refs: z.literal(true), branch: z.boolean() }),
    ]),
  ),
})

/**
 * One step begins — once per step, never once per action (`StepRequested`,
 * the per-action event this replaced, is gone with it: the run log carries
 * which action is running, `lingtai attach`).
 *
 * @summary A step of a run began.
 */
export const StepStarted = z.object({
  runId: z.string(),
  step: Step,
  /** This pass's own count of the rounds it has bought, 0 on the first lap. */
  round: z.number().int(),
  /**
   * The sha the step began at on this arrival (0108 §12, #1246): the head it was first handed, carried unchanged
   * onto every redo of it, so a continuation in a new process measures what the step added from the log rather
   * than from memory. Absent on a row written before it existed — and a reader falls back to the head it re-cut at.
   */
  startedAt: z.string().optional(),
  /**
   * The person's decision that paid for this round — the `waitId` of the `WaitResolved{FixRefusal}` it spent, as
   * `SpentFor.Action.grant` (#1280). Written on the first implement visit of a person's grant only; absent on every
   * automatic or triage round, and optional so a payload written before it existed still parses.
   */
  grant: z.string().optional(),
  /**
   * **A visit of a fix round a judge split by line** (#1825, 0108 §25): whose visit it is — the implementer's for the code's
   * lines or the cases agent's for the cases' — and the judge's whole answer, line by line. Written on the visit's own
   * `StepStarted`, which is durable before the agent is dispatched, so a continuation after an account limit knows the round
   * was split, whose visit was cut off and whose visit is still owed, whatever happened to the route's own append.
   */
  lineRound: z
    .object({
      role: z.enum(['code', 'cases']),
      lines: z.array(
        z.object({
          line: z.number().int(),
          cause: z.enum(['code', 'cases', 'tooling', 'flaky']),
          why: z.string(),
          /** What was filed for a `tooling` line (#1826); a visit's brief never lists it, but the round is the judge's whole answer. */
          blocked: BlockedLine.optional(),
          /** The evidence of a `tooling` line (#1826); optional so a round written before it still parses. */
          tooling: z
            .object({
              part: z.enum(['seed', 'translation', 'runner']),
              quote: z.string(),
              read: z.string(),
              expected: z.string(),
            })
            .optional(),
        }),
      ),
      /**
       * The keys (`redLineKey`: a line's use case and its sentence, never its line number) of the lines this answer ruled on a
       * second time, with an agent's objection in front of the judge (#1827). Present only on a visit of such a ruling; it is what the count of lines ruled twice is rebuilt from where the
       * route's own append was lost. Optional so a payload written before it existed still parses.
       */
      ruled: z.array(z.string()).optional(),
    })
    .optional(),
})

/**
 * How bad a defect is, **worst first**.
 *
 * The order is the rubric's own, and it is load-bearing rather than
 * presentational: *at or below the bar* is a comparison of two positions in
 * this list, so a `backlog:` bar of `minor` files a minor and lets a major
 * refuse. `severest` in `packages/conductor/src/fix.ts` walks it in this
 * direction for the same reason.
 *
 * **Exported because it is the only copy of the ladder, and that is a claim
 * tests hold rather than a comment** (`#237`). Five places used to spell the
 * three names out and none of them linked here: `parseFindings` and
 * `verdictFor` in `packages/actions/src/agent-action.ts`, `severest`, and the
 * `StepFinding` and `ActionFinding` interfaces in `packages/domain/src/attempt.ts`
 * and `packages/actions/src/action.ts`. Each reads this array, or the `Severity` it
 * yields, so a fourth severity added here reaches all of them at once —
 * `packages/actions/unit/agent-action.test.ts` and
 * `packages/conductor/unit/fix.test.ts` walk the array against those
 * consumers, so a copy re-introduced is a red test.
 *
 * What a new member does **not** reach by arithmetic is a **bar**, because a
 * bar is a position in this list somebody chose. There are two of them today
 * and they are one rule read twice: `verdictFor`'s, which says what refuses,
 * and `backlogProjection`'s in `packages/projector/src/backlog.ts`, which says
 * what is filed. `decideBacklog` in `packages/conductor/src/backlog.ts` is
 * that one comparison as a function, and the `backlog:` plugin's schema in
 * `packages/recipe/src/recipe.ts` is this array again.
 *
 * Moved to `vocabulary.ts` by #445, along with `Finding` below, for the same
 * reason `Step` was — `proposal.ts`'s `ReviewFindings` and `ReviewEmpty` carry `Finding[]`. Re-exported
 * above under the same names.
 */

/**
 * A pass carries its findings too (`#135`).
 *
 * A `minor` does not refuse, so a review whose worst finding is one passes —
 * and before this field everything it said was flattened into `evidence`, on a
 * gate nobody opens because it passed. `evidence` is what a person reads and
 * `findings` is what a program reads; neither replaces the other. A pass with
 * nothing to say carries an empty array, never an absent field
 * ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md) §5).
 */
/**
 * **What a refusal is about: these lines, or this approach** (`#223`, `#293`).
 *
 * `lines` is *the change is the right change and part of it is wrong* — a
 * missing branch, a docblock that misdescribes what was built, an off-by-one.
 * `approach` is *no edit to these lines fixes this*: the shape is wrong, and the
 * round that follows should start again rather than patch.
 *
 * **Nothing reads it, and that is the whole of `#293`.** `#223` wants the two
 * spent on differently — a fix round for the first, a restart for the second —
 * and that arithmetic needs a rate nobody has. Five review refusals on
 * 2026-09-27/28 looked like `lines` by eye, and n=5 by eye is not a number this
 * repository designs from. So the reviewer says which, the log holds it, no pass
 * behaves differently, and the branch is bought when the rate is a query.
 *
 * **Absent is a third value, and today it is the common one.** Every reviewer
 * written before this — and every answer that omits the key or spells it
 * something else — classifies nothing, and a default would be a seam inventing
 * the classification rather than the adapter stating it (0031 §1, and `#223`'s
 * own rule). A count whose missing rows were filled in with a default is a count
 * of the default.
 */
export const REFUSED_ABOUT = ['lines', 'approach'] as const
export type RefusedAbout = (typeof REFUSED_ABOUT)[number]

/**
 * **What a cold review answers, as a schema rather than a sentence** (`#369`).
 *
 * `Finding.strict()` rather than `Finding` itself: `Finding` still has to parse
 * a stored `StepEnded` payload's own findings, and tightening it in place
 * would refuse an old event the moment a key it never carried arrived on a new
 * one. This is a derived, stricter copy made for a runtime flag to carry, never
 * for the log to be read against.
 *
 * **All-required, and `about` is required but nullable rather than optional —
 * a decision, not a quirk.** `codex exec --output-schema` is OpenAI structured
 * output, whose strict mode refuses an optional property and refuses a schema
 * without `additionalProperties: false` at every object level; one schema for
 * both runtimes therefore has to be the strict shape, and Claude Code accepts
 * it too. Making *did not say* an explicit `null` is also the fix for what the
 * ticket measured losing: every one of four runs filled `about` when omitting
 * it was available, because an absent key is a thing a model has to think to
 * leave out and `null` is a value it has to choose.
 */
export const ReviewAnswer = z
  .object({
    // Required but nullable, like `about`: strict structured output refuses an
    // optional property, so the stored `Finding`'s optional keys are made so here
    // (`class`, #672; `reachableBecause`, #670).
    findings: z.array(
      Finding.extend({ class: z.string().nullable(), reachableBecause: z.string().nullable() }).strict(),
    ),
    about: z.enum(REFUSED_ABOUT).nullable(),
    // Required but nullable, like `about` (0103 §3, #890): a short markdown
    // summary of the whole change. A request, not a gate.
    summary: z.string().nullable(),
  })
  .strict()
export type ReviewAnswer = z.infer<typeof ReviewAnswer>

/**
 * `ReviewAnswer` as JSON Schema — the one shape each runtime takes by its own
 * flag, `claude --json-schema <inline>` and `codex exec --output-schema
 * <file>` (`#369`). `$schema` is stripped because it is a statement about the
 * generator and not about the answer, and a binary that balks at an unknown
 * top-level key would refuse the whole schema over it.
 */
export const REVIEW_ANSWER_JSON_SCHEMA: Record<string, unknown> = (() => {
  const schema = z.toJSONSchema(ReviewAnswer) as Record<string, unknown>
  delete schema.$schema
  return schema
})()

/**
 * One step ends, carrying every action it declared (0120 §1) — the one
 * event this replaced five with: `StepPassed`, `StepFailed`, `StepAsked`,
 * `StepDidNotFinish`, `StepNeverRan` were one event each per *action*;
 * `outcome.actions` now carries all of them for the step, in order, the
 * ones not run included as `NotReached`.
 *
 * **Rule: a `StepEnded` exists exactly where the step's plugins actually
 * ran a verdicts pipeline.** So there is none for `claim` or `end` — both
 * run outside `runAttempt` (0120 §6) — and none for a routed `proposed` visit,
 * whose fact is `PassRouted` instead.
 *
 * A body that then throws (an agent runtime raising, a workflow assertion
 * firing) leaves this `StepEnded` exactly as the verdicts pipeline wrote
 * it — the throw is the *body's*, one layer above the outcome, and reaches
 * the log only as whatever `WaitStarted{AgentCrashed}` or requeue it
 * resolves to; there is no second `StepEnded` for it.
 *
 * @summary A step of a run ended, with the result of every action it ran.
 */
export const StepEnded = z.object({
  runId: z.string(),
  outcome: StepOutcome,
})

/** The heads an attempt's stream proposed (`RunProposedCompletion`), oldest first: what Lingtai's own commits are known by (#1752). */
export function proposedHeadsIn(events: readonly { readonly type: string; readonly data: unknown }[]): string[] {
  return events.flatMap((e) => {
    if (e.type !== 'RunProposedCompletion') return []
    const head = (e.data as { headSha?: unknown } | null)?.headSha
    return typeof head === 'string' ? [head] : []
  })
}

/**
 * The acceptance agent's reason for writing no cases, from the **last** `StepEnded` among a stream's events whose
 * outcome holds an `acceptance` action, and from it alone (#1676, #1752): a redone step that wrote cases answers
 * `null` however an earlier one ended, and a last one that does not parse answers `null` rather than falling back
 * to an earlier. **Not keyed on a step**: the action runs at `implement`, and a fix round's `implement` holds none,
 * so keying on the step would let it wipe the reason; an attempt that began when it ran at `design` reads the same.
 */
export function declinedReasonIn(events: readonly { readonly type: string; readonly data: unknown }[]): string | null {
  let last: unknown = undefined
  for (const e of events) {
    if (e.type !== 'StepEnded') continue
    const actions = (e.data as { outcome?: { actions?: unknown } } | null)?.outcome?.actions
    // A fix round's review of the cases (#1714) is not the first run's answer: it carries `reviewed` and is skipped.
    const acceptance = Array.isArray(actions)
      ? actions.filter((a) => (a as { plugin?: unknown } | null)?.plugin === 'acceptance')
      : []
    if (
      acceptance.length > 0 &&
      !acceptance.some((a) => (a as { result?: { reviewed?: unknown } } | null)?.result?.reviewed !== undefined)
    ) {
      last = e.data
    }
  }
  if (last === undefined) return null
  const parsed = StepEnded.safeParse(last)
  return parsed.success ? declinedReasonOf(parsed.data.outcome) : null
}

/**
 * The design note `design` last kept, from the **last** `StepEnded` among a stream's events whose outcome is the
 * `design` step's and holds a drafted design (#1828): the document exactly as it was committed, since `file:` returns
 * it beside the locator. A draft with no locator was never kept and is skipped. A `design` that only asked drafted nothing, so the earlier note stands; one that drafts again
 * replaces it. `null` where there is none, and a worktree edit to the note appends nothing and moves nothing.
 */
export function designDocumentIn(events: readonly { readonly type: string; readonly data: unknown }[]): string | null {
  let latest: string | null = null
  for (const e of events) {
    if (e.type !== 'StepEnded') continue
    const parsed = StepEnded.safeParse(e.data)
    if (!parsed.success || parsed.data.outcome.step !== 'design') continue
    // Every drafted design in the step is weighed on its own, so a later draft nobody kept cannot hide a note an
    // earlier action in the same step did keep: provenance is judged before the last is taken, not after.
    for (const action of parsed.data.outcome.actions) {
      if (action.plugin === 'acceptance' || action.yields !== 'design' || action.result._tag !== 'Drafted') continue
      const design = action.result.design
      // Kept means a locator: the drafting agent's own answer carries none, and only `file:` commits the note, so a
      // draft nobody kept is no authority (#1828). A `file:` that kept nothing answers `''` and replaces the list.
      if (design.locator !== undefined || design.document === '') latest = design.document
    }
  }
  return latest
}

// --------------------------------------------------------------- backlog ----

/**
 * A person accepted a minor finding
 * ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md)
 * §5, `#137`).
 *
 * **This is the decision, not the issue.** *Lingtai proposes; a person decides
 * it exists* — and a person's decision is a fact the log can hold, where an
 * issue is a fact only the repository can. So it is appended first, at version
 * 0 of the finding's own stream, before the store is asked for anything: a
 * decline or a second accept that races it loses at the append, and it is the
 * only accept there will ever be for this finding.
 *
 * What the ticket will say is fixed here too (`kind`, `labels`), so that
 * opening it again after a failure opens the same ticket and not whatever the
 * retry happened to type.
 *
 * Followed by `FindingProposed` once the store has the ticket. Until then the
 * entry is *accepted, not yet opened*, and opening it is safe to repeat: the
 * store's `propose` is idempotent on the finding's key.
 *
 * @summary A person accepted a minor review finding, to be worked as a ticket of its own.
 */
export const FindingAccepted = z.object({
  project: z.string(),
  /** `findingKey` — stable across attempts of one ticket. */
  key: z.string(),
  by: z.string(),
  kind: z.string(),
  labels: z.array(z.string()),
})

/**
 * The ticket store has the ticket an accepted finding asked for (`#137`).
 *
 * Appended after the store answered, never before, and only onto a stream whose
 * last event is `FindingAccepted` — so there is one of these per finding, and
 * the ref it records is *the* ticket. An opener that loses the append to
 * another one with a different ref closes its own as a duplicate: the log
 * decides which issue is the finding's, and nothing is left open that the log
 * does not name.
 *
 * The finding itself is not repeated: it is on the `StepEnded` the backlog
 * reduced, and `key` is how the two are joined.
 *
 * @summary The ticket that an accepted finding asked for now exists in the ticket store.
 */
export const FindingProposed = z.object({
  project: z.string(),
  key: z.string(),
  by: z.string(),
  /** The store's own identity for the ticket: `"212"` on GitHub. */
  externalRef: z.string(),
  url: z.string().nullable(),
})

/**
 * A person declined a minor finding.
 *
 * Recorded because *a decision nobody can see is one that gets asked twice*:
 * the next attempt's review will very likely say the same thing, and the
 * backlog keys it to the same entry, which this has already closed. Only ever
 * at version 0 — an accepted finding is not declined afterwards.
 *
 * @summary A person declined a minor review finding.
 */
export const FindingDeclined = z.object({
  project: z.string(),
  key: z.string(),
  by: z.string(),
  reason: z.string(),
})

// ----------------------------------------------------------- integration ----

/**
 * A pass reached `merge` while another pass's landing held the lane (#639).
 * Appended only when it had to wait, so a lone pass's log is unchanged.
 *
 * @summary A run was ready to merge but waited, because another run was landing.
 */
export const MergeLaneWaited = z.object({
  behind: z.union([z.object({ runId: z.string(), issue: z.string() }), z.object({ pr: z.string() })]),
})

/** @summary The conductor tried to merge a run's branch into the base branch. */
export const IntegrationAttempted = z.object({ ticketId: z.string(), branch: z.string(), headSha: z.string() })
/**
 * `paths`/`baseSha`/`headSha` are gone (#502): a conflict's three fields now
 * live on the merge action's own result, `StepEnded`'s `Conflicted` — the
 * lane's own serialising, the daemon's wake and the board all read `reason`
 * and `detail` here and the three fields there.
 *
 * @summary The merge of a run's branch into the base branch was refused.
 */
export const IntegrationRefused = z.object({
  ticketId: z.string(),
  branch: z.string(),
  reason: RefusalReason,
  detail: z.string(),
})
/** @summary A run's branch was merged into the base branch. */
export const IntegrationSucceeded = z.object({
  ticketId: z.string(),
  branch: z.string(),
  base: z.string(),
  mergeCommit: z.string(),
  /**
   * Whether the pass that made this landing was to join the draft with it: team mode and `base` its recipe's
   * `branch.personal`, as the pass resolved the recipe it holds. It is bound here, to the attempt, so a recovery after
   * a crash reads what the pass decided and not a recipe edited since. Absent on an event written before it existed,
   * and recovery then reads the recipe in force at the event.
   */
  draft: z.boolean().optional(),
})
/** @summary The conductor ran a project's check command on the base branch and recorded whether it passed. */
export const BaseChecked = z.object({
  /** The branch, e.g. `main`. */
  base: z.string(),
  /** The commit the command ran on — the first third of the key. */
  baseSha: z.string(),
  /** The `run:` text exactly — the second third. */
  command: z.string(),
  /**
   * The third: `unsandboxed`, or the fingerprint of the policy it ran under. A cache key, not a
   * `SandboxBoundary`. Absent on an event written before it existed, which reads as `unsandboxed`.
   */
  boundary: z.string().optional(),
  ok: z.boolean(),
  exitCode: z.number().int(),
  durationMs: z.number().int().nonnegative(),
  /** `boundedEvidence` of the output; `''` when `ok`. */
  evidence: z.string(),
  /**
   * On a red-then-green (0108 §17, #1207): the failing tests the first run printed, when they could be named.
   * Absent otherwise, and on an event written before it existed.
   */
  flaky: z.array(z.string()).optional(),
  /** The pass that ran it, for "who ran this". */
  runId: z.string(),
})
/** @summary The conductor opened the one ticket that makes a red base green and recorded which one it is. */
export const BaseFixProposed = z.object({
  project: z.string(),
  base: z.string(),
  /** The commit the red it answers was recorded on. */
  baseSha: z.string(),
  /** `base-red:<base>:<first red sha since the last green>`. */
  key: z.string(),
  /** The store's own identity for the ticket: `"212"` on GitHub. */
  externalRef: z.string(),
  url: z.string().nullable(),
})

// --------------------------------------------------------------- route ----

/**
 * **`proposed` chose, and the log holds the offer, the reply and the
 * decision it chose from** (0120 §3, §5) — the one event this replaced
 * `FixRequested`, `PassRestarted` and `FixDeclined` with.
 *
 * **Retired by `ProposalRouted` (#932)**: it repeated the findings and command
 * output of the `StepEnded` it routed, and 0100 §14 rules that copy out. It is
 * kept for ever to be read, and `store.append` refuses it.
 *
 * A `Selected{candidate: 'restart'}` decision also appends
 * `TicketReleased{cause: Restart{restart}}` on the work item's stream, in
 * that order — what `PassRestarted` carried (the abandoned branch, its head,
 * the findings still live) is on the *previous* run, which the next
 * prompt's `lastRun` already reads (`attempts.ts`), so there is nothing left
 * for the release to repeat.
 *
 * On the **run's** stream, appended after the walk returns: the pass is the
 * thing that knows the offer, the reply and the decision together, and
 * `conduct.ts` writes what it returns.
 *
 * @summary No longer written: the step after review chose where the ticket goes next; `ProposalRouted` replaced it.
 */
export const PassRouted = z.object({
  runId: z.string(),
  offer: RouteOffer,
  reply: JudgeReply,
  decision: RouteDecision,
})

/**
 * **`proposed` chose, and the log holds the offer, the reply and the decision
 * it chose from** (0120 §3, §5) — `PassRouted` without the copy (#932).
 *
 * `offer` depends on the recipe and the spend at that moment; `reply` on the
 * judge. Neither is a pure function of the other two, so both are stored.
 * `next` is not: a reader replays `routeMove` / `routeNext` (`routing.ts`)
 * rather than trusting a derived field.
 *
 * **The proposal's findings, command output and `said` are not repeated**
 * (0100 §14): they are on the run's `StepEnded` that `offer.ended` names — its
 * `version` on this stream and the deciding action's name — and a reader gets
 * the full proposal from `resolveOffer`. Where no `StepEnded` produced the
 * proposal (`ended: null`) the evidence has nowhere else to live, so the
 * proposal is stored whole. A value a reducer needs in its own state (a
 * `WaitStarted`'s reason) is the exception 0100 §14 names, and stays where it
 * is read.
 *
 * A `Selected{candidate: 'restart'}` decision also appends
 * `TicketReleased{cause: Restart{restart}}` on the work item's stream, in that
 * order. On the **run's** stream, appended after the walk returns.
 *
 * @summary The step after review chose where the ticket goes next; the log keeps the offer, and names the StepEnded that holds the evidence.
 */
export const ProposalRouted = z
  .object({
    runId: z.string(),
    offer: RouteOffer.extend({
      proposal: StoredProposal,
      ended: z.object({ version: z.number().int().positive(), action: z.string() }).nullable(),
    }),
    reply: JudgeReply,
    decision: RouteDecision,
  })
  .superRefine((d, ctx) => {
    const p = d.offer.proposal as Record<string, unknown>
    const copied = copiedFieldsOf(d.offer.proposal._tag)
    const present = copied.filter((f) => p[f] !== undefined)
    // A route that names its `StepEnded` carries none of the copy; one that
    // cannot carries all of it.
    const ok = d.offer.ended === null ? present.length === copied.length : present.length === 0
    if (!ok) {
      ctx.addIssue({
        code: 'custom',
        message:
          d.offer.ended === null
            ? `a ProposalRouted with no \`ended\` must carry ${copied.join('/')}`
            : `a ProposalRouted that names its StepEnded must not repeat ${copied.join('/')}`,
        path: ['offer', 'proposal'],
      })
    }
  })

/**
 * **A run that stopped is run again in place** (0108 §12, #1201): the same role, the same
 * brief, the same worktree, after `waitMs`. #1224 uses it for two rule routes as well — a `prepared`
 * an install's registry refused, and an agent whose answer could not be read. On the attempt's stream, appended before the wait so a
 * daemon that dies during it has already spent the count.
 *
 * `rerun` is this one's number among the attempt's — the reducer takes the larger, so a replay
 * cannot count it twice. Not a `ProposalRouted`: a crash has no `proposed` visit to route.
 *
 * @summary A step that stopped is run again in place, after a wait that grows; `cause` says which kind of stop it was.
 */
export const StepRedone = z.object({
  runId: z.string(),
  step: z.string(),
  rerun: z.number().int().positive(),
  /** The words that said the rerun was in order: a runtime's, a registry's, or the unreadable answer. */
  said: z.string(),
  waitMs: z.number().int().nonnegative(),
  /** Written by #1224–#1249 rows only; nothing reads it since #1249 (`stepRedos` is the bound), kept so old rows parse. */
  askedAgain: z.boolean().optional(),
  /** Set where `said` is the tail of a message no outcome could be read from (#1398): only such a redo quotes it again after a stop. */
  unread: z.boolean().optional(),
  /** Set beside `unread` where a block was found and refused (#1965): what it got wrong, so a stop's continuation names it. */
  refused: z.string().optional(),
  /**
   * Set on an `acceptance-blocked` redo (#1826): this one's number among the attempt's blocked reruns, which have a bound of their
   * own, owed by progress. It is spent here, where the redo is durable, and not only on the route that is appended
   * after the pass, so a stop between the two cannot give the allowance back. The reducer takes the larger.
   */
  blocked: z.number().int().positive().optional(),
  /**
   * The lines held as blocked when the redo was recorded (#1826), on every redo that has any, whatever its cause: a flaky
   * rerun carries them as well as a blocked one, since the run it buys passes them too. They are written here for the same
   * reason `blocked` is: this row is durable and the route batch is best-effort, so a continuation that read only the route
   * would hold the ordinal with no lines and be owed no rerun. The reducer merges them into the attempt's own.
   */
  blockedLines: z.array(BlockedLine).optional(),
  /**
   * The `run:` checks that passed in the visit this redo goes back to (#1919), on an `acceptance-flaky` or
   * `acceptance-blocked` redo of `build` only: the candidates a rerun carries rather than runs, each with the sha it passed
   * on. Written here, where the redo is durable, so a daemon that stops between this row and the rerun's `StepStarted`
   * recovers them from the log and not from memory. A rerun carries one only if that sha is the head it starts on.
   */
  carried: z.array(z.object({ name: z.string(), evidence: z.string(), fromSha: z.string() })).optional(),
  /**
   * Set on an `acceptance-landing` redo (#1859): the words that go to the PR under the red heading (the dispute and the
   * ruling), `''` where there are none. Durable here for the reason `blocked` is, so a continuation after a restart still lands.
   */
  landing: z.string().optional(),
  /** Why the step was redone (#1480). Rows written before #1480 have no `cause`, and say nothing about it. */
  cause: z
    .enum([
      'transient',
      'crash',
      'agent-did-not-finish',
      'registry-5xx',
      'answer-unreadable',
      'acceptance-flaky',
      'acceptance-blocked',
      'acceptance-landing',
    ])
    .optional(),
})

/**
 * `StepRedone`'s retired name (0108): the log holds rows written under it, the same payload, and a reducer reads
 * both alike. Nothing appends it again — see `RETIRED`.
 *
 * @summary No longer written: a step run again in place, under the name it had before; the rows already on the log read as the new one.
 */
export const StepRerunInPlace = StepRedone

// --------------------------------------------------------------- control ----

/** Whose pause a `ConductorPaused` is. */
export const PauseCause = z.enum(['person', 'setup', 'account-limit', 'day-ceiling'])
export type PauseCause = z.infer<typeof PauseCause>

/**
 * What an operator told the conductor to do.
 *
 * In the log because it is a decision somebody made, and `ApprovalGranted` is
 * already exactly that shape — "who stopped the conductor at four o'clock"
 * should not need a different mechanism than "who approved this merge"
 * ([0013](../../../doc/decisions-archive/0013-daemon-hosts-the-work.md)).
 *
 * It also means a command issued while the daemon is restarting is *waiting*
 * when it comes back, rather than being a race somebody has to handle.
 *
 * Liveness deliberately does **not** go here. A heartbeat every few seconds
 * fails the log's admission test — is this worth remembering later — and would
 * bury everything that is.
 *
 * @summary The conductor paused itself over a tier a runtime cannot provide, and takes no new work until a person resumes it.
 */
export const ConductorPaused = z.object({
  by: z.string(),
  reason: z.string(),
  /**
   * When this pause lifts by itself, as an ISO instant — or null, which is
   * every pause a person makes, **and also the conductor's own pause over a
   * refused dispatch** (0102 §3's narrowing, `holdsAcrossStarts` below) —
   * `until === null` alone no longer tells a reader *this is a person's*.
   *
   * [0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md) §5: a run
   * that never started is an account-wide condition with a *time* attached, and
   * the alternative to reducing that time is what happened — the limit lifted at
   * 23:00 and the queue was still idle at 23:12, waiting out a guess. A
   * person's pause carries no expiry and must not start carrying one: the whole
   * point of it is that it holds until they say otherwise.
   *
   * Defaulted rather than required, so that every `ConductorPaused` written
   * before this field existed still parses as the pause it was.
   */
  until: z.string().nullable().default(null),
  /**
   * Obey this pause whatever a daemon's own watermark says (`#405`,
   * `readControl` in `packages/daemon/src/control.ts`).
   *
   * `since`-scoped reads (0102 §3) exist so a signal aimed at one daemon is not
   * the next one's to obey — true of a pause a person makes, because a restart
   * starts fresh and that pause's reason no longer applies. (An account's limit
   * is not a pause: `standDownAccount` locks `acct-{runtime}`, which a restart
   * does not lift.) It is false of a refused dispatch: the setup a restart just loaded
   * is the same setup that could not provide the tier, so the new daemon must
   * not take work either. Defaulted, so every pause written before this field
   * existed is read as not holding across a start, which is what it was.
   */
  holdsAcrossStarts: z.boolean().default(false),
  /**
   * Whose pause this is. Absent on every pause written before it existed
   * (0100 §4), and read as null. Optional with no default, so that no stored
   * or fixture row gains a key it did not have.
   */
  cause: PauseCause.optional(),
})

/** @summary A person resumed the conductor after the setup's pause. */
export const ConductorResumed = z.object({ by: z.string() })

/** @summary Today's spend reached the daily ceiling; no new work starts until it is lifted. */
export const DayCeilingReached = z.object({
  /** The local calendar day, YYYY-MM-DD. */
  day: z.string(),
  reportedUsd: z.number(),
  estimatedUsd: z.number(),
  /** The figure that was reached: the configured one, or today's raised one. */
  ceilingUsd: z.number(),
})

/** @summary The daily ceiling was lifted: a new day, the configuration, or a person raising today's figure. */
export const DayCeilingLifted = z.union([
  z.object({ day: z.string(), why: z.enum(['new-day', 'config-raised', 'config-removed']) }),
  z.object({
    day: z.string(),
    why: z.literal('person'),
    by: z.string(),
    toUsd: z.number().positive(),
    /** The figure that was reached when it was raised; absent on a raise written before it existed. */
    fromUsd: z.number().positive().optional(),
  }),
])

/**
 * Stop, once the pass in flight has finished.
 *
 * A command and not a signal, and that is the whole of
 * [0030](../../../doc/decisions-archive/0030-shutting-down-safely.md): Ctrl+C reaches
 * the foreground *group*, so the signal that begins the shutdown kills the
 * agent at the same instant, and `kill <pid>` reaches the daemon alone and
 * orphans it. Neither can mean *finish what you are holding*. An append can,
 * and it lands the way a pause does — at the daemon's next opportunity, with no
 * restart, and waiting in the stream when the daemon is down.
 *
 * `timeoutMs` is null by default and that is a decision rather than an
 * omission (0030 §6): a drain that gives up after some minutes recreates the
 * orphan it exists to prevent, silently, at the moment it matters most. When
 * somebody sets one, what it does when it trips is stop taking work, leave the
 * agent running and exit — deliberately creating the orphan the next
 * conductor's reconcile kills.
 *
 * `ConductorResumed` lifts it, as it lifts a pause: a request nothing can
 * withdraw would be one that stopped every daemon started after it, for ever.
 *
 * @summary A person asked the conductor to stop once the pass in flight finishes.
 */
export const ConductorShutdownRequested = z.object({
  by: z.string(),
  reason: z.string(),
  timeoutMs: z.number().int().positive().nullable(),
  /**
   * Stop without letting the ticket in flight finish (`#159`).
   *
   * **Safe is the default, and the flag is the loud one.** A drain is what
   * anybody wants nine times in ten — the pass, not the agent, so the gates and
   * the merge lane run too — and a command whose ordinary form throws away work
   * in progress is a command people learn to fear. `--force` is for the tenth:
   * a pass that is going nowhere, a machine that has to stop now.
   *
   * What it does is exactly what `--timeout` already did when it tripped, and
   * what a second Ctrl+C does: stop taking work, leave the agent running, exit.
   * The orphan is deliberate and is already somebody's job — the next
   * conductor's `reconcile` kills it and releases the claim, guarded on the host
   * and the process's own argv. So this adds a way to ask for that state, not
   * the state itself.
   *
   * Defaulted rather than required, so every request written before this reads
   * as the drain it was.
   */
  force: z.boolean().default(false),
})

/**
 * A conductor started, from this commit, at this person's hand.
 *
 * **Stopping was an event and starting was state**, and the asymmetry cost an
 * answer. A daemon was restarted at 23:06 on 2026-09-09 and nobody can say by
 * whom: a start left a beacon, and a beacon says *a daemon is running now* — not
 * that one started, from what code, or who asked for it.
 *
 * `sha` is the whole reason this is worth remembering later, and it is the field
 * `daemon_status` could never carry honestly. That evening's daemon started from
 * `582a0f8`, a commit that had not been pushed; a `git pull --rebase` twenty
 * minutes later rewrote it to `2926f2d` and `582a0f8` stopped existing anywhere
 * but in that process's memory. The beacon is one mutable row, so the next start
 * overwrote what the last one was running; a row in the log cannot be
 * overwritten, and [0042](../../../doc/decisions-archive/0042-the-restart-is-a-command.md)
 * is what keeps the commit it names pushed.
 *
 * It does **not** withdraw a standing `ConductorShutdownRequested`. Starting and
 * being told to stop are independent facts. Only the start ends a drain (0126),
 * and `recordStart` refuses a request that landed during the start.
 *
 * @summary A conductor started, and recorded who started it, why, and from which commit.
 */
export const ConductorStarted = z.object({
  /**
   * `human:<user>` only where a person's hand is actually on it: `lingtai
   * restart`, or `lingtai daemon` typed at a terminal. A daemon whose stdin is
   * not a terminal — launchd's `KeepAlive`, a script, `nohup` — is recorded as
   * `daemon`, because the log saying a person started what launchd started by
   * itself is the unattributable 23:06 again, only confidently wrong.
   */
  by: z.string(),
  /** Why, when whoever started it said. `lingtai restart` carries its reason. */
  reason: z.string().nullable().default(null),
  /**
   * The commit `HEAD` pointed at, frozen for the life of the process.
   *
   * Null only where there was no checkout to read — an installed copy or a
   * tarball. 0010's *the source runs unbuilt* removes the build and not the
   * restart, so this is the deployed version of Lingtai, recorded at the one
   * moment it is decided.
   */
  sha: z.string().nullable(),
  dirty: z.boolean(),
  /**
   * `host:pid`, spelled the way `TicketClaimed.worker` spells it.
   *
   * One string, so a claim and the start of the process that made it join
   * without anybody translating between two conventions.
   */
  worker: z.string(),
  /**
   * Never written since #167, and kept so the starts already on the log parse.
   *
   * It named the withdrawal a supervisor's start answered,
   * when a `lingtai restart` handed its start to launchd or systemd (0042 §8).
   * Since #159 a daemon reduces only what was appended after it started, so the
   * daemon the supervisor started never read the handoff it was to answer, and
   * recorded itself as `daemon` with null here. [0048](../../../doc/decisions-archive/0048-a-signal-is-aimed-at-one-daemon.md)
   * deleted the handoff; the restart now compares this event's `sha` with the
   * commit it checked instead.
   */
  handoff: z.number().int().positive().nullable().default(null),
})

/**
 * One shutdown request lifted — the one named, and nothing else.
 *
 * Nothing writes this any more: a drain is never withdrawn, it ends at the next
 * `ConductorStarted` (0126), and `ConductorResumed` does not touch it. A
 * withdrawal already in the log still lifts the request it names, so the reducer
 * keeps reading it.
 *
 * `version` is that request's position on `ctl-conductor`. The reducer lifts the
 * standing request only when it is at that version, so a withdrawal that lost a
 * race to a newer request is a no-op in the log rather than an overruling of it.
 *
 * @summary No longer written: a request to shut the conductor down was withdrawn.
 */
export const ConductorShutdownWithdrawn = z.object({
  by: z.string(),
  version: z.number().int().positive(),
  reason: z.string(),
  /**
   * Never written since #167, and kept so the withdrawals already on the log
   * parse. It carried the commit a supervised restart checked, for the daemon
   * the supervisor started — which, since #159, never read it (0048).
   */
  handoff: z.object({ sha: z.string().nullable(), dirty: z.boolean() }).nullable().default(null),
})

/**
 * Run this one now, ahead of the queue.
 *
 * The same mechanism rather than a second channel: a person asking for a
 * specific ticket is a decision, and it belongs beside the pause that came
 * before it.
 */
/**
 * GitHub said something about the queue changed.
 *
 * The queue is not in the log (0012), so a webhook cannot append the change
 * itself — what it can do is say that one happened, which is enough to wake the
 * daemon into asking GitHub. That keeps one mechanism instead of two: the loop
 * already wakes on appends, and this is an append.
 *
 * `delivery` is GitHub's own id for the delivery. It makes a retry — which
 * GitHub does, several times, on any non-2xx — cheap to recognise and drop.
 */
/**
 * **Retired** ([0022](../../../doc/decisions-archive/0022-the-seams.md)). Readable for
 * ever, appended never: `RETIRED` below, refused by `store.append`.
 *
 * It recorded a delivery the outbox worker made. There is no outbox — three
 * calls to GitHub did not need a table, a projection, a worker, a backoff and a
 * dead-letter, and the failure all of that retried was never once observed.
 * `IssueUpdated` records the same fact without the queue.
 *
 * The rows stay because [0019](../../../doc/decisions-archive/0019-a-second-reset.md)
 * says they must. Deleting a type the log still holds makes every stream
 * carrying it unreadable from its first row — that is what took
 * `projection rebuild` out and forced the second reset — and skipping rows on
 * read is not an option at any price: `conduct.ts` computes `expectedVersion` as
 * `(await store.read(id)).length`, so a read that drops rows makes every later
 * append fail a concurrency check.
 *
 * @summary No longer written: a queued action, such as posting a GitHub comment, was carried out.
 */
export const OutboxDelivered = z.object({
  /** `<seq>:<kind>` — stable across replay, because seq is. */
  ref: z.string(),
  kind: z.string(),
  target: z.string(),
  /** Whatever identifies the thing that was created, when there is one. */
  detail: z.string(),
})

/**
 * **Retired** with `OutboxDelivered` above, and for the same reasons.
 *
 * @summary No longer written: a queued action, such as posting a GitHub comment, failed.
 */
export const OutboxFailed = z.object({
  ref: z.string(),
  kind: z.string(),
  target: z.string(),
  error: z.string(),
  permanent: z.boolean(),
})

/**
 * Lingtai told GitHub something about an issue, and it landed.
 *
 * The noun is the issue rather than the outbox that used to carry it: a queue
 * is an implementation detail and an event name must not spend the log's
 * vocabulary on one ([0022](../../../doc/decisions-archive/0022-the-seams.md)) — which
 * this pair outlived by two commits, as intended. The kind is a field rather
 * than an event type each, which would have been ten once the failures are
 * counted.
 *
 * **`refs` is the fifth and the only one that is not a write to the issue**
 * (`#240`): it deletes the `agent/<n>-attempt-<k>` refs a landed ticket left
 * behind. It is recorded here rather than under a noun of its own because it
 * is one of `end`'s effects and `tell.ts` is what carries those out — a second
 * carrier is a path that forgets one, which is the failure `end-step.ts`'s own
 * header is about. `detail` is the refs that went, so *nothing was there* and
 * *thirteen were deleted* are different rows.
 *
 * `body` is the fourth, and it is
 * [0032](../../../doc/decisions-archive/0032-the-page-is-organised-by-attempt.md) §6:
 * an instruction meant to outlive one attempt is edited into the issue body,
 * where it versions as `ticket@NNNN`, everybody can see it, and every
 * subsequent attempt reads it. **Additive to the enum**, so no stored event is
 * rewritten and no version is bumped — the same widening `RUN_FAILURE_KINDS`
 * made for `never-started`.
 *
 * `conductor` decides *which* labels, from the work item's state; `github`
 * takes the union with whatever labels somebody else put on the issue, because
 * that needs GitHub's current state and a decision must not.
 *
 * Appended by `conductor`'s `tell.ts`, at the moment it tells GitHub. It was
 * added one commit ahead of that so the commit which deleted the outbox was
 * only about the deletion.
 *
 * @summary Lingtai changed a GitHub issue, such as a comment, its labels, or closing it, and GitHub accepted the change.
 */
export const IssueUpdated = z.object({
  project: z.string(),
  issue: z.string(),
  change: z.enum(['comment', 'labels', 'labels-added', 'closed', 'body', 'refs', 'comment-edited']),
  /** Whatever identifies what happened: a comment id, the labels that were set, the refs deleted. */
  detail: z.string(),
  /**
   * The wait a `comment` announces, or whose comment a `comment-edited` rewrote (#750).
   * Absent on every comment posted before it existed, which is why those are never edited.
   */
  waitId: z.string().optional(),
  /** The first line of the question a waiting `comment` asked — what the edit quotes. */
  question: z.string().optional(),
})

/**
 * The same attempt, refused.
 *
 * There is no retry behind this, and that is the point. The old loop called
 * `gh` inline and a failed call left nothing at all, so afterwards nobody could
 * tell *we never commented* from *we commented and it did not help*. This keeps
 * the record without keeping the machine: what did not land, `reconcile`
 * converges by comparing what the log says an issue should look like against
 * what GitHub says it does.
 *
 * @summary Lingtai tried to change a GitHub issue and the change was refused or failed.
 */
export const IssueUpdateFailed = z.object({
  project: z.string(),
  issue: z.string(),
  change: z.enum(['comment', 'labels', 'labels-added', 'closed', 'body', 'refs', 'comment-edited']),
  error: z.string(),
  /** Set on a failed `comment-edited` (#750): the wait whose comment was not rewritten. */
  waitId: z.string().optional(),
})

/**
 * The attempt's acceptance mode, decided at `admit` (0132 §8, #1657): `spec` or `brief`.
 *
 * `by: 'label'` is a label already on the issue — a person's, or one an earlier attempt added and nobody
 * removed, which GitHub cannot tell apart. `by: 'rule'` is the fixed rule, and then `write` says whether the
 * additive label write landed. `by: 'unread'` is an issue `admit` could not read: no mode, nothing written.
 * Absent where the recipe has no `verify:` block.
 *
 * @summary An attempt decided whether its ticket's acceptance is a contract (spec) or a best effort (brief).
 */
export const AcceptanceModeDecided = z.object({
  /** Null where the issue could not be read (`by: 'unread'`): nothing was decided. */
  mode: z.enum(['spec', 'brief']).nullable(),
  by: z.enum(['label', 'rule', 'unread']),
  /** The mode labels the issue carried, `[]` when none. */
  found: z.array(z.enum(['spec', 'brief'])),
  /** For the rule: why. Null when a label decided. */
  reason: z.enum(['bug', 'no-use-cases', 'use-cases']).nullable(),
  /**
   * For the rule: `added` (written and recorded), `failed` (GitHub refused), `unrecorded` (the label is on
   * the issue, its `IssueUpdated` append did not land). Null when a label decided or nothing was read.
   */
  write: z.enum(['added', 'failed', 'unrecorded']).nullable(),
  /** What went wrong: the read that failed, the write GitHub refused, or the append that did not land. */
  error: z.string().optional(),
  /**
   * **The attempt's own acceptance configuration, recorded before `design` uses it** (#1722): the cases file,
   * `<ticket folder>/cases.md` with `{{issue}}` unexpanded, and the seeds directory, from the recipe this pass
   * resolved. `StepsResolved` is appended when `implement` starts, after `design` has written the cases, so an
   * attempt that stopped in between has no other record. Absent on an event written before, and where the recipe
   * had no `verify:` block.
   */
  verify: z.object({ cases: z.string(), seeds: z.string() }).optional(),
})

/**
 * What one `look:` in an acceptance cases saw (0132 §9, #1649): an observation, never a gate. One per `look:` the
 * run reached, appended by the `verify` action after the cases ran. `action`, `round` and `attempt` find the run,
 * and with `line` the one observation: the §17 rerun and every fix round run the cases again on the same stream.
 *
 * @summary A look step in acceptance cases recorded what the model saw on the page.
 */
export const AcceptanceLooked = z.object({
  /** The cases as placed in the worktree, which will not last: the question is on the event (rule 2).
   * Absent on a row written before #1715, which called it `script`. */
  cases: z.string().optional(),
  useCase: z.string(),
  /** The line of the `look:` in the cases. */
  line: z.number().int().nonnegative(),
  /** The line as written, e.g. `look: the title is "Merged"`. Not a pass step, as `SpentFor`'s `step` is. */
  step: z.string(),
  verdict: z.enum(['YES', 'NO', 'INVALID']),
  reason: z.string(),
  /** Where the screenshot was written, deleted after thirty days; null when none was taken. */
  screenshot: z.string().nullable(),
  /** The model asked; null when no call was made. */
  model: z.string().nullable(),
  /** Observation first (0132 §9): a later gate adds a member and does not change the event. */
  mode: z.enum(['observe']),
  /** The `verify:` action that ran the cases. */
  action: z.string(),
  round: z.number().int().nonnegative(),
  /** 1, or 2 for the red-then-green rerun. */
  attempt: z.union([z.literal(1), z.literal(2)]),
})

/** @summary GitHub reported a change to a project's issues, so the queue needs another look. */
export const QueueChanged = z.object({
  project: z.string(),
  /** `issues.opened`, `issues.labeled`, and so on. */
  reason: z.string(),
  delivery: z.string(),
})

/** @summary A person asked for a ticket to be run now. */
export const RunRequested = z.object({
  project: z.string(),
  issue: z.string(),
  by: z.string(),
})

/**
 * An `Approve` was granted, and the run it approved is owed a continuation
 * (#465, 0118 §11, 0120 §6).
 *
 * On the control stream beside `RunRequested`, for the same reason and by the
 * same precedent: `RunRequested` is already taken ahead of the queue
 * (`conductWork`), and `WaitResolved` is already in `WAIT_EVENTS`, which
 * `@lingtai/daemon`'s `COMPLETION_EVENTS` already wakes the work loop on — so
 * appending this is what tells the *next* pass which issue to look at, not
 * what wakes it.
 *
 * **Carries `runId`, though the ticket's own `approved` lifecycle already
 * names one.** `conductWork` re-reads the ticket stream before acting on
 * this and checks the two agree — a second approval cycle between the append
 * and the pass that would otherwise act on a request that now names a run
 * nobody is waiting on.
 *
 * No `consumed` event, for `RunRequested`'s own reason: a request is
 * satisfied when the item stops being `approved`, which taking the
 * continuation's claim does.
 *
 * @summary A person approved a held run, so the conductor owes it a continuation.
 */
export const ContinueRequested = z.object({
  project: z.string(),
  issue: z.string(),
  runId: z.string(),
  by: z.string(),
})

/**
 * Somebody asked a question about one work item.
 *
 * On the control stream, beside `pause` and `now`, because it is the same kind
 * of thing: the UI controls and the daemon holds
 * ([0013](../../../doc/decisions-archive/0013-daemon-hosts-the-work.md),
 * [0033](../../../doc/decisions-archive/0033-the-third-kind-of-agent.md) §3). It spends
 * money, and everything that spends money in this system starts in one place.
 *
 * **No `consumed` event, for the reason `RunRequested` has none.** A request is
 * satisfied when `chat-<id>` carries an answer for it, so the count of asks
 * against the count of answers is the whole state machine — and a daemon that
 * was down when the question was asked finds it waiting rather than losing it.
 *
 * `chatId` is supplied by whoever asks, so a follow-up turn is another
 * `DiscussionRequested` carrying the same one. The conversation is a stream and
 * not a session; nothing has to still be running between two questions.
 *
 * @summary A person asked a question about a ticket.
 */
export const DiscussionRequested = z.object({
  /** `chat-<uuid>`, which is also the stream the exchange lands on. */
  chatId: z.string(),
  ticketId: z.string(),
  /** The attempt being asked about, 1-based, or null for the item as a whole. */
  attempt: z.number().int().nullable(),
  question: z.string(),
  by: z.string(),
})

// ------------------------------------------------------------ discussion ----

/**
 * A question put to the discussion assistant, and what it was given to answer
 * with.
 *
 * On `chat-<id>`, which holds the whole exchange (0033 §6). Self-contained like
 * everything else here: `ticketId` is on every ask, so the stream is readable
 * without joining against the control stream that asked for it.
 *
 * **`reading` is Lingtai's sentence, not the assistant's**, and that is the
 * point of the field. `worktree.ts` resets an attempt's branch with `-B` on
 * every run, so an attempt that committed nothing never had one — `#89`'s
 * second attempt is exactly that case, and reading `main` silently instead is
 * what killed the repair. Recorded before the assistant speaks, so the blind
 * spot cannot be hidden by an answer that does not mention it.
 *
 * @summary A question went to the discussion assistant, along with a note of what it could read to answer.
 */
export const DiscussionAsked = z.object({
  ticketId: z.string(),
  attempt: z.number().int().nullable(),
  by: z.string(),
  question: z.string(),
  /** What was actually readable, in words — including the branch that was not there. */
  reading: z.array(z.string()),
})

/**
 * What the assistant said, what it read to say it, and what it cost.
 *
 * **Every ending appends one**, `failure` included — the rule `RunFailed`
 * exists for, one agent along. 0033 §4 gives this agent a meter rather than a
 * limit, and a meter that can miss a spend is not one: a run that cost money
 * and then failed has to leave the money on the log.
 *
 * `proposal` is the artefact the assistant is proposing, and null when it is
 * only answering. It is *not* the artefact being adopted — a person clicks for
 * that, and the click is what appends `PromptEdited` or writes the ticket
 * (0033 §2). The two kinds are the two that already exist; there is no third.
 *
 * `cannot` is §5, made a field so it survives skimming: what the assistant
 * could not establish, in its own words. Reading the shipped bundle reaches
 * *"`error_max_turns` is among the subtypes"* and no further, and an assistant
 * that laundered that into *the binary accepts the flag* would repeat exactly
 * what cost `#89` two attempts.
 */
/**
 * `costUsd` and `usage` are gone (#502, 0110 §9): spend has one source, `RunSpent`.
 *
 * @summary The discussion assistant answered a question, saying what it read and what it could not establish.
 */
export const DiscussionAnswered = z.object({
  text: z.string(),
  /** `main:packages/agent/src/claude-code.ts` — every file served, in order. */
  read: z.array(z.string()),
  /** What it said it could not establish without a command it does not have. */
  cannot: z.array(z.string()),
  /** What it proposes writing down, and where. Null when it only answered. */
  proposal: z.object({ kind: z.enum(['prompt', 'ticket']), text: z.string() }).nullable(),
  turns: z.number().int(),
  durationMs: z.number().int(),
  /** Set when the assistant did not finish. Null on an ordinary answer. */
  failure: z.string().nullable(),
})

/**
 * One line on the work item for a whole conversation.
 *
 * The pointer 0033 §6 decides on. A forty-turn exploration appended to the work
 * item would drown the history the detail page exists to show, and the log is
 * append-only, so it would drown it permanently. Discarding the conversation
 * instead would leave *"why does this prompt say that?"* unanswerable and — the
 * meter being the only bound — money spent with no record.
 *
 * `outcome` names which of the two artefacts it produced, and `none` is an
 * ordinary answer: a question that was answered and needed nothing written down
 * is the commonest discussion there is.
 */
/**
 * `costUsd` and `usage` are gone (#502, 0110 §9): spend has one source, `RunSpent`.
 *
 * @summary A discussion was filed away, having produced a prompt edit, a ticket, or nothing.
 */
export const DiscussionHeld = z.object({
  chatId: z.string(),
  outcome: z.enum(['prompt', 'ticket', 'none']),
  by: z.string(),
})

/**
 * A sentence added to the next run's prompt, and to that one only.
 *
 * [0032](../../../doc/decisions-archive/0032-the-page-is-organised-by-attempt.md) §5.
 * On the **work item** stream and not on an approval: `approve()` binds to
 * `onSha` and a force-push voids it by arithmetic, while an edit is about *what
 * to do* and not about which diff to merge.
 *
 * It applies to the next run only, whoever starts it — `reduceTicket` holds
 * it as `pendingPrompt` and the next `TicketClaimed` consumes it. Something
 * meant to last belongs in the GitHub ticket, where everybody can see it and it
 * versions as `ticket@NNNN`; a durable override living only inside Lingtai
 * would be a shadow ticket body (§6).
 *
 * `#104` owns the editable prompt box on the board. This is the carrier it and
 * the discussion assistant share, and it is here because `#105`'s first output
 * is exactly this event.
 *
 * **schemaVer 2 — `hash` and `basedOn`.** `#104` asks this event to carry *the
 * text, the hash, who wrote it and what it was based on*, and the two that were
 * missing are the two that make it auditable. Without `hash` the number in the
 * next run's `promptVersion` is recomputed by a reader and believed; without
 * `basedOn` an edit is a sentence with no statement of what it was a change to,
 * which for a *yes, but* is most of the meaning.
 *
 * @summary A person added a sentence to the next run's prompt, or took the sentence away.
 */
export const PromptEdited = z.object({
  /**
   * The text the next run's prompt carries, whole.
   *
   * **Empty is the removal.** `reduceTicket` clears `pendingPrompt` on a blank
   * one, so *Remove the edit* is an append like every other decision here and
   * who withdrew it is on the log rather than only its absence being.
   */
  text: z.string(),
  /**
   * The digest of `text` — the `human@…` half of the next run's `promptVersion`.
   *
   * Recorded and not merely derivable: the version is what the log uses to say
   * two runs were told different things, and a number the event carries can be
   * checked against the one the run recorded. Null on a removal, which has no
   * text to hash, and on a schemaVer 1 event, which recorded neither.
   */
  hash: z.string().nullable(),
  by: z.string(),
  /**
   * The composed version this was written against — `ticket@1924+failure@1c5708ba`.
   *
   * What the person was looking at when they typed. Null when there was no
   * composed prompt in front of them, which is every edit a discussion
   * concludes with: the assistant proposes a sentence, not a change to a
   * document.
   */
  basedOn: z.string().nullable(),
  /** The discussion it came out of, when one did. */
  chatId: z.string().nullable(),
})

// --------------------------------------------------------------- project ----

/**
 * A repository is on its way in: recorded, visible, and not yet conducted.
 *
 * **The stream's first event, and the only thing pending is** (`#163`). There
 * is no projects table and no `pending` column: a project is the reducer of
 * `prj-{project}`, and `isRegistered` is `project !== null && configHash !==
 * null`. `configHash` arrives with `ProjectConfigured`, which is appended only
 * after a recipe has been read — so *this repository has a recipe* was already
 * the line between registered and not, and pending is the other side of a line
 * that has been there all along ([0022](../../../doc/decisions-archive/0022-the-seams.md)).
 *
 * The wizard ends on this machine: it writes `~/.lingtai/<project>/recipe.yml`
 * and nothing to the repository, so there is no pull request and nothing to
 * merge (0046 §3, #182). Pending waits for `Recheck` on the board's card, which
 * is what finishes it: the board is a render and the daemon does not know
 * repositories it has not onboarded, so nothing finishes it automatically.
 *
 * `slug` is `owner/repo` as it was given, because the owner is what a later
 * `lingtai add` has to be told and the repository name alone cannot be reached.
 * `base` is the wizard's reading of the default branch, and only a hint to
 * `add`: `Recheck` passes it unnamed (`resumeOnboarding`), so a recipe that
 * declares another branch is adopted. **Neither `Recheck` nor anything else
 * reads the repository's `base` for a recipe** — the recipe is the machine's.
 *
 * `by` is `human:<id>`, as every decision here is recorded
 * ([0007](../../../doc/decisions-archive/0007-dual-runtime.md)). It is an OS username today and
 * a verified identity later — recorded now so the line becomes trustworthy
 * without being rewritten.
 *
 * @summary No longer written: a person began adding a repository, which was recorded but not yet worked.
 */
export const ProjectOnboardingStarted = z.object({
  /** `owner/repo`, as the wizard was given it. */
  slug: z.string(),
  /** The default branch the wizard saw — a hint to `add`, never where a recipe is read from. */
  base: z.string(),
  /** Who asked for it — `human:<id>`. */
  by: z.string(),
})

/**
 * A project's registration: its owner, its base branch, and the hash of the configuration the conductor resolved.
 * That `configHash` is a resolved hash, not the Project's recipe — the declared recipe is `ProjectRecipeChanged`.
 *
 * Two fields were added after the fact, and both for the same reason: what was
 * recorded turned out not to be enough to find the recipe again.
 *
 * `owner` is **schemaVer 2**. Version 1 recorded only the repository name, so
 * `lingtai status` could not reach GitHub for a project it had itself registered.
 *
 * `base` is **schemaVer 3**. Without it a run had to fall back to the
 * repository's *default* branch to find the recipe — which is only the same
 * branch by convention. `nextloom-ai-admin`'s default was a feature branch, so a
 * run would have read its rules from one branch and merged into another. The
 * base a project is governed from is a decision made once, at onboarding, and it
 * belongs in the log rather than in whatever GitHub happens to point HEAD at.
 *
 * Both are nullable because events written before the field existed genuinely
 * did not record it, and inventing a value for them would be worse than saying
 * so.
 *
 * @summary A project was registered with its owner, its base branch and the hash of the configuration resolved for it.
 */
export const ProjectConfigured = z.object({
  project: z.string(),
  owner: z.string().nullable(),
  base: z.string().nullable(),
  configHash: z.string(),
  fromSha: z.string(),
})

/**
 * The project's declared recipe changed: the text a person wrote, or what the file on
 * this machine held when it was first read.
 *
 * `source` is the file's text with every line ending made `\n` and nothing else
 * touched, comments included — never a re-serialisation. `sourceHash` is its sha256, hex;
 * the hash function is `@lingtai/recipe`'s, and this package only carries the value.
 * `by` is `human:<id>` for a person, or `file` when the file was read and found different.
 *
 * Appended on the transition, never the state: `recipeChange` says nothing when the hash on
 * record is the one seen.
 *
 * @summary A project's declared recipe changed, recorded as the text a person wrote and its hash.
 */
export const ProjectRecipeChanged = z.object({
  sourceHash: z.string(),
  source: z.string(),
  by: z.union([z.literal('file'), z.string().regex(/^human:[\w.@-]+$/)]),
})

/**
 * A run met a sandbox state different from the one on record for its project.
 *
 * `runId` is the attempt whose run met it. Appended on the transition, never the state:
 * `sandboxObservation` says nothing when the kind on record is the one seen.
 *
 * @summary A run met a sandbox state different from the last one recorded for its project.
 */
export const ProjectSandboxObserved = z.object({
  kind: z.enum(['sandboxed', 'degraded', 'off by choice']),
  runId: z.string(),
})

/**
 * A conductor's pass could not look at this project, and said why — **on the
 * transition, never while it lasts**.
 *
 * `#148`. A daemon started at `cc6e856` read a recipe from `main` that `be9fd26`
 * had just given `env.refuseHosts`, and its frozen schema refused the key on
 * every sweep for hours. The pass kept the other projects going, which is right,
 * and wrote one console line per sweep, which was the whole of the record.
 * `DispatchRefused` looks as if it covers this and does not: it is about tiers,
 * and it is appended after a claim that a pass unable to read its recipe never
 * reaches.
 *
 * It is `TurnOutcome.refused` on the log — the catch in `conduct.ts`, and
 * nothing else — for a throw before the pass had looked at the project. A throw
 * after, from a project whose recipe resolved and whose queue was being worked,
 * stays in the outcome and is not this. A run that `runOnce` stops before its
 * claim is not this either.
 *
 * **`ref` and `codeSha` are what make it worth having.** The same message means
 * *this repository's recipe is broken* when the process is current, and *this
 * process is too old for a recipe that is fine* when it is not. Without the
 * commit beside it the event records a symptom nobody can act on.
 *
 * Appended only when it differs from the refusal already on record — see
 * `turnTransition` — so a sweep on a loop does not write the same row every few
 * seconds into a log that keeps it for ever.
 *
 * @summary The conductor could not look at a project and said why, once, when it began.
 */
export const ProjectRefused = z.object({
  project: z.string(),
  /** The error, as the pass caught it. */
  detail: z.string(),
  /** The branch the recipe was read from. Null when the pass failed before it knew. */
  ref: z.string().nullable(),
  /** The commit the refusing process was loaded from. Null when it recorded none. */
  codeSha: z.string().nullable(),
})

/**
 * A pass looked at a project it had refused, and did not refuse it.
 *
 * The other half of `ProjectRefused`, and the reason neither needs a clock
 * (0027): *it is refusing* is a refusal with no recovery after it, and *it was
 * refusing and stopped* is one with. Without it a reader would have to guess from
 * the age of the last refusal — the lease, back again.
 *
 * @summary The conductor looked at a project it had refused and no longer refused it.
 */
export const ProjectRecovered = z.object({
  project: z.string(),
  ref: z.string().nullable(),
  codeSha: z.string().nullable(),
})

/**
 * A person paused one project: it starts no new work until it is resumed.
 *
 * Carries no reason and no expiry — a person's pause holds until they lift it.
 * An attempt already in flight is untouched (0126 §6).
 *
 * @summary A person paused one project: it starts no new work until resumed.
 */
export const ProjectPaused = z.object({ project: z.string().min(1), by: z.string() })

/**
 * A project was removed by hand (ADR 0128 §9): it is on no project list, and its name is never added again.
 *
 * `archive` is the folder the project's files were moved into, relative to the home (`removed/<name>`). Nothing on
 * the log is cut: the stream stays whole and a reader that wants the old life reads it.
 *
 * @summary A project was removed: it leaves every list and its name is refused for good.
 */
export const ProjectRemoved = z.object({
  project: z.string().min(1),
  by: z.string(),
  archive: z.string().min(1),
})

/**
 * A person asked for their personal branch to be submitted as a PR (0130 §5): the first event of `pr-{project}-{n}`.
 *
 * Carries nothing but who: the daemon serves it, and decides everything else from the log and the mirror, so a
 * request made on a stale page is answered with today's state.
 *
 * @summary A person asked to submit the personal branch as a PR: the first event of a PR's stream.
 */
export const PrSubmitRequested = z.object({ by: z.string() })

/**
 * A ticket joined the PR's draft (ADR 0131 §2): `from` is the PR that handed the ticket back, or null for a landing.
 * Adding a ticket twice is adding it once, and the later merge commit stands.
 *
 * @summary A ticket joined a PR's draft: its merge commit, and the PR that handed it back (null for a landing).
 */
export const PrDraftTicketAdded = z.object({
  ticket: z.string(),
  mergeCommit: z.string(),
  from: z.number().int().nullable(),
})

/** Why a submit was refused; a closed set a reader can switch on. */
const PrRefusalReason = z.enum(['solo', 'open-pr', 'nothing-landed', 'personal-missing', 'main-missing', 'git'])

/**
 * A submit was refused while it was served: the PR's number is spent and the stream ends here.
 * `detail` is a sentence for a person.
 *
 * @summary A submit request was refused while it was served; that PR number is spent.
 */
export const PrSubmitRefused = z.object({ reason: PrRefusalReason, detail: z.string() })

/**
 * The freeze: `branch.personal` was read at one commit and the tickets that commit holds were recorded (0130 §5).
 *
 * `because` says what took the PR here; it is an enum so the tickets that take a PR through In progress again (a
 * `pr-fix` landing, a retry) add their own values. `prBranch` is `<branch.personal>-pr-<sha7>`, `sha7` being the first seven characters of the frozen commit (a clash takes `-2`, `-3`); a PR frozen before 2026-11-30 keeps `<branch.personal>-pr-<n>`, and a reader takes the name from this field and never rebuilds it.
 *
 * @summary A PR's branch was frozen at one commit with the tickets it holds, and it is In progress.
 */
export const PrInProgress = z.object({
  because: z.enum(['submit', 'restart', 'retry', 'pr-fix', 'main-conflict']),
  branch: z.string(),
  main: z.string(),
  frozenSha: z.string(),
  prBranch: z.string(),
  tickets: z.array(z.object({ ticket: z.string(), mergeCommit: z.string(), title: z.string() })),
})

/**
 * A `lingtai:pr-fix` ticket landed on the PR's branch (#1341): `mergeCommit` is the PR branch's new head, which becomes
 * what In progress means to push, and the PR is owed In progress again from its first step.
 *
 * @summary A pr-fix ticket landed on a PR's branch, so the PR is owed In progress again.
 */
export const PrFixLanded = z.object({
  ticket: z.string().min(1),
  mergeCommit: z.string().min(1),
  /** The ticket's title, for the PR's list of what it holds; absent where it was not known. */
  title: z.string().optional(),
})

/**
 * An open PR's head conflicts with `main` (#1768): found by local git at step 8 or on a sweep of an In review PR, and
 * recorded once per `mainCommit`. The PR is owed In progress again from its sync, which hands the conflict to the agent.
 *
 * @summary An open PR conflicts with `main`, so the PR is owed a sync again.
 */
export const PrMainConflicted = z.object({
  /** The `main` commit the head was merged against. */
  mainCommit: z.string().min(1),
  /** The PR branch's head as the host had it when the conflict was found. */
  head: z.string().min(1),
  paths: z.array(z.string()),
})

/**
 * One of In progress's steps finished. **`headSha` is required**: evidence always names the commit it proves, so a
 * `done` without one does not decode.
 *
 * @summary One of a PR's In progress steps finished, on the head commit it ran on.
 */
export const PrStepDone = z.object({
  step: z.string().min(1),
  headSha: z.string().min(1),
  /** The `main` commit a clean sync merged (#1373); absent on every other step and on events written before it. */
  main: z.string().min(1).optional(),
})

/** Why a PR waits on a person; each step's ticket extends the set with its own. */
const PrWaitReason = z.enum([
  'denied',
  'branch-moved',
  'several-open',
  'draft-unsupported',
  'ci-red',
  'ci-none-started',
  'ci-timeout',
  'sync-conflict',
  'sync-red',
  'sync-unknown',
  'sync-rewritten',
  'sync-locked',
  'outside-conflict',
  'outside-red',
])

/**
 * What a conflict the agent did not resolve came to, for the person who must (#1313): what was merged, where it
 * conflicted, what each side meant, how many rounds were spent and what refused the last. #1314 reads this and never git.
 */
export const ConflictEnd = z.object({
  merging: z.enum(['main', 'back', 'outside']),
  commit: z.string().min(1),
  paths: z.array(z.string()),
  ours: z.array(z.object({ number: z.string(), title: z.string(), mergeCommit: z.string() })),
  theirs: z.array(z.object({ sha: z.string(), author: z.string(), subject: z.string() })),
  /**
   * Which side could not be read, and why. **An empty `ours` or `theirs` with this set is unknown, not none**: a failed read
   * of the tickets or the commits is never recorded as there being nothing.
   */
  unread: z.object({ ours: z.string().nullable(), theirs: z.string().nullable() }).nullable().optional(),
  /** How far `main` moved: every commit in the range, not only those touching a conflicted path. Null: could not be counted. */
  mainAhead: z.number().int().nonnegative().nullable().optional(),
  roundsUsed: z.number().int().nonnegative(),
  last: z.object({ step: z.enum(['build', 'review', 'answer']), said: z.string() }).nullable(),
})
export type ConflictEnd = z.infer<typeof ConflictEnd>

/**
 * A step could not go on without a person: the PR is Waiting on you, at `step`, on `headSha`.
 *
 * @summary A PR's step needs a person before it can go on: the PR is Waiting on you.
 */
export const PrWaiting = z.object({
  step: z.string().min(1),
  reason: PrWaitReason,
  detail: z.string(),
  headSha: z.string().min(1),
  /** Set when the wait is a conflict the agent did not resolve (#1313); absent on every other wait. */
  conflict: ConflictEnd.nullable().optional(),
})

/**
 * The PR branch `<branch.personal>-pr-<n>` is on the remote at `headSha` (0130 §5). `found` says whether the look took
 * the place of the push: `existing` is a branch already there at that commit (a push whose record was lost).
 *
 * @summary A PR's branch is on the remote at one commit, pushed now or found already there.
 */
export const PrPushed = z.object({ headSha: z.string().min(1), found: z.enum(['pushed', 'existing']) })

/**
 * The PR is open on GitHub as a draft (0130 §5). `found` says whether the look took the place of the `POST`:
 * `existing` is a pull request already open from the branch.
 *
 * @summary A PR is open on GitHub as a draft pull request, opened now or found already there.
 */
export const PrDraftOpened = z.object({
  number: z.number().int(),
  nodeId: z.string(),
  url: z.string(),
  found: z.enum(['opened', 'existing']),
})

/**
 * The project has no CI to read on this PR (`pr.ci.provider: none`, or `detect` found no workflow on pull requests), so
 * the `ci` step is passed over and the PR page says so (0130 §5).
 *
 * @summary A PR has no CI step: the project's CI was declared none or no workflow runs on pull requests.
 */
export const PrCiSkipped = z.object({ headSha: z.string().min(1), why: z.string() })

/**
 * The head the `ci` step is following. A PR's branch is shared, so its head moves (a suggestion, *Update branch*, a push):
 * CI is read on the head the pull request has now, and a head that moved takes the PR back to `ci` on the new one.
 *
 * @summary A PR's CI now follows this head commit: the pull request's head moved, or CI began reading it.
 */
export const PrCiFollowing = z.object({ headSha: z.string().min(1) })

/**
 * The `ci` step re-ran the failing checks of a red head once, through the provider, and keeps following it (0131 §6).
 * Recorded **once per head**, before the step answers: with `refused` when the provider would not (the reason), so a
 * later sweep neither re-runs nor retries a re-run the host refused. A green `PrChecked` on a head with one is a flaky check.
 *
 * @summary A PR's CI re-ran the failing checks of a red head once: green on the re-run is flaky, refused names why.
 */
export const PrCiRerun = z.object({
  headSha: z.string().min(1),
  checks: z.array(z.string()),
  refused: z.string().optional(),
})

/**
 * The `ci` step read why each failing check of a red head failed, through the provider, once per head (0131 §6 item 2).
 * Recorded **before the red `PrChecked`**. A check is either read (`failure`: the job, its failed step and command, the
 * annotations and an excerpt of the log) or unread, with the reason as a value (`unread`): never an absent row and never
 * an empty `failure`, so a later pr-fix opens only when every failing check was read.
 *
 * @summary A red PR head's failing checks were read once: each one's failure, or the reason it could not be read.
 */
export const PrCiFailureRead = z.object({
  headSha: z.string().min(1),
  checks: z.array(
    z.union([
      z.object({
        name: z.string(),
        url: z.string(),
        failure: z.object({
          job: z.string(),
          step: z.string().nullable(),
          command: z.string().nullable(),
          annotations: z.array(z.object({ path: z.string(), line: z.number(), message: z.string() })),
          excerpt: z.string().min(1),
        }),
      }),
      z.object({ name: z.string(), url: z.string(), unread: z.string().min(1) }),
    ]),
  ),
})

/**
 * The `ci` step is about to open a `lingtai:pr-fix` ticket for a red head whose failing checks were all read (0131 §6
 * item 3). **The intent**, appended before anything is created: `marker` is the HTML comment the issue's body ends with,
 * so a restart looks for it among the issues opened since and never creates a second.
 *
 * @summary A PR's red head is about to get a pr-fix ticket opened for it, carrying the failure that was read.
 */
export const PrFixOpening = z.object({ headSha: z.string().min(1), marker: z.string().min(1) })

/**
 * The pr-fix ticket for a red head exists (0131 §6 item 3): `issue` is its number, whether Lingtai created it or found it
 * by its marker. **One per head**, so a sweep that finds this appends nothing.
 *
 * @summary A PR's red head has its pr-fix ticket: this issue number, created or found by its marker.
 */
export const PrFixOpened = z.object({ headSha: z.string().min(1), issue: z.number().int().positive() })

/**
 * The project's CI finished on the PR's head: `green` (the `ci` step is done) or `red` (the PR then waits on a person).
 * `checks` are the ones read, by name, state and link; a check's `artifacts` are links to what it left on the CI platform.
 *
 * @summary A PR's checks on its head finished: green moves the PR on, red names the failing checks.
 */
export const PrChecked = z.object({
  headSha: z.string().min(1),
  verdict: z.enum(['green', 'red']),
  checks: z.array(
    z.object({
      name: z.string(),
      state: z.enum([
        'queued',
        'running',
        'success',
        'failure',
        'neutral',
        'skipped',
        'cancelled',
        'timed-out',
        'unknown',
      ]),
      url: z.string(),
      /** On a red verdict: this check is one the verdict counted and found failing (an observed-only check is not). */
      failing: z.boolean().optional(),
      artifacts: z
        .array(z.object({ kind: z.enum(['log', 'screenshot', 'video', 'other']), name: z.string(), url: z.string() }))
        .optional(),
    }),
  ),
})

/**
 * The PR is In review. `host` is `github` where it has a pull request and `none` on a remote Lingtai does not follow,
 * where `number` and `url` are null and the person opens it by hand.
 *
 * @summary A PR is In review: on GitHub with a pull request, or on another remote, unfollowed.
 */
export const PrOpened = z.object({
  host: z.enum(['github', 'none']),
  number: z.number().int().nullable(),
  url: z.string().nullable(),
})

/**
 * `origin/<branch.main>` is in the PR's commit (0130 §6): `already` when it was an ancestor of `head` (the PR's start
 * commit, nothing merged), `clean` when it was merged into a throwaway worktree and **the merge passed the recipe's
 * `build`**, `resolved` when the conflict agent resolved it (#1313). `head` becomes the PR's `target`; nothing here
 * pushes it — the `push` step does, in the lane's turn.
 *
 * @summary Main is in a PR's commit: it already was, or it was merged and built clean; the merge is the PR's target.
 */
export const BranchSynced = z.object({
  mainCommit: z.string().min(1),
  head: z.string().min(1),
  how: z.enum(['already', 'clean', 'resolved']),
})

/**
 * Commits others pushed to the PR branch on top of what Lingtai last pushed were merged in, and the merge built (0131 §4,
 * #1353): `clean` when the merge built green, `resolved` when the conflict agent resolved a conflict or a red build.
 * `remoteHead` is the branch as fetched, `head` the merge — it becomes the PR's `target`; nothing here pushes it.
 * `commits` is the range `lastPushed..remoteHead`, capped, and `omitted` counts those past the cap.
 *
 * @summary Commits others pushed to a PR branch were merged into the PR's commit and built; the merge is the PR's target.
 */
export const PrOutsideMerged = z.object({
  remoteHead: z.string().min(1),
  commits: z.array(z.object({ sha: z.string().min(1), author: z.string(), subject: z.string() })),
  omitted: z.number().int().nonnegative(),
  head: z.string().min(1),
  how: z.enum(['clean', 'resolved']),
})

/**
 * The PR branch at `prHead` was merged into `branch.personal`, built, and pushed as `mergeCommit` (0130 §6), so the
 * person's next tickets are cut from a branch that holds `main` and every `lingtai:pr-fix` change.
 *
 * @summary A PR's branch was merged back into the personal branch, built and pushed.
 */
export const PrMergedBack = z.object({
  prHead: z.string().min(1),
  mergeCommit: z.string().min(1),
  how: z.enum(['clean', 'resolved']),
})

/**
 * The merge of a PR's branch back into `branch.personal` did not complete; with `unknown` it is not known whether the push landed, and the head stays owed. **The PR's own state
 * does not change**: it is in review either way, and what conflicts is met at the next submit's sync. `environment` is an `unknown`
 * that stayed owed for an hour (#1583, 0108 §24): a wait on a person, tried again only once the PR has a new head.
 *
 * @summary Merging a PR's branch back into the personal branch did not complete; with why unknown, whether the push landed is not known.
 */
export const PrMergeBackFailed = z.object({
  prHead: z.string().min(1),
  why: z.enum(['conflict', 'red', 'unknown', 'lost-push', 'locked', 'environment']),
  detail: z.string(),
  /** Set when the merge back conflicted and the agent did not resolve it (#1313). */
  conflict: ConflictEnd.nullable().optional(),
})

/**
 * After a PR merged, the tip of `branch.main` was merged into `branch.personal`, built and pushed, once (#1371, the catch-up).
 * `mergeCommit` is null when `mainSha` was already in the personal branch and nothing was pushed.
 *
 * @summary After a PR merged, the tip of main was brought into the personal branch once, or was already there.
 */
export const PrCaughtUp = z.object({
  mainSha: z.string().min(1),
  mergeCommit: z.string().min(1).nullable(),
})

/**
 * The catch-up of the personal branch with `main` did not complete; `unknown` and `locked` stay owed and are tried again, any
 * other waits on a person's grant or retry. The same `why` set as `PrMergeBackFailed`; `environment` is an `unknown` that stayed owed
 * for an hour (#1583), and a person's retry releases it.
 *
 * @summary Catching the personal branch up with main did not complete.
 */
export const PrCatchUpFailed = z.object({
  mainSha: z.string().min(1),
  why: z.enum(['conflict', 'red', 'unknown', 'lost-push', 'locked', 'environment']),
  detail: z.string(),
  conflict: ConflictEnd.nullable().optional(),
})

/**
 * One round of the conflict agent on a PR (#1313, 0130 §6): `commit` is being merged into `start` — a `main` commit
 * into the PR branch (`main`), or the PR's head into `branch.personal` (`back`). **Appended before the agent is
 * dispatched, and never refunded**: 0108 §8 resets no counter on a restart, so the rounds used for a commit are the
 * count of these events for it.
 *
 * @summary A round of the conflict agent started on a PR: one commit merged into another, round n, for a conflict or a red build of a clean merge.
 */
export const SyncRoundStarted = z.object({
  merging: z.enum(['main', 'back', 'outside']),
  commit: z.string().min(1),
  start: z.string().min(1),
  round: z.number().int().positive(),
  /** Why the round was bought (#1352): absent is a `conflict`, as every round was before a red build could buy one. */
  why: z.enum(['conflict', 'red']).optional(),
  /**
   * The round is the catch-up's (#1371), not the merge back's: both are `back`, and the PR's own state is what tells them
   * apart when a `PrMerged` lands between a read and this append. Absent is the merge back, as every round was before.
   */
  catchUp: z.boolean().optional(),
})

/**
 * A round of the conflict agent was refused (#1313): by its answer, its build or its review. **Appended when the round ends**,
 * so the refusal that bought the next round — and the last one, when the rounds are spent — is on the log beside the
 * count, and a restarted conductor reads it from there and never from memory.
 *
 * @summary A round of the conflict agent was refused, and what refused it.
 */
export const SyncRoundRefused = z.object({
  merging: z.enum(['main', 'back', 'outside']),
  commit: z.string().min(1),
  round: z.number().int().positive(),
  step: z.enum(['build', 'review', 'answer']),
  said: z.string(),
})

/**
 * The PR was merged: `how` says whether git found its head on `branch.main` or the code host said so (a squash or
 * rebase merge leaves nothing reachable). `mergeSha` is the host's merge commit, null when git answered. Terminal.
 *
 * @summary A PR was merged, found by git reachability or reported by the code host.
 */
export const PrMerged = z.object({
  how: z.enum(['host', 'git']),
  headSha: z.string().min(1),
  mergeSha: z.string().nullable(),
})

/**
 * The PR was closed on the code host without being merged. Its tickets are back in the draft. Terminal.
 *
 * @summary A PR was closed on the code host without merging; its tickets return to Draft.
 */
export const PrClosed = z.object({ headSha: z.string().min(1) })

/**
 * A person gave the conflict agent three more rounds for one commit (#1314, 0130 §6). **A grant belongs to the commit it
 * names**: the next `main` commit starts at the recipe's bound again.
 *
 * @summary A person gave the conflict agent three more rounds for one commit of main.
 */
export const PrRoundsGranted = z.object({
  by: z.string(),
  merging: z.enum(['main', 'back', 'outside']),
  commit: z.string().min(1),
  rounds: z.literal(3),
})

/**
 * A person asked for a waiting PR to be checked again (#1314): the conductor takes the PR branch's head as pushed, if it
 * still holds the frozen commit, and walks In progress again.
 *
 * @summary A person asked for a waiting PR to be checked again, after resolving it by hand or re-running a workflow.
 */
export const PrRetryRequested = z.object({ by: z.string() })

/**
 * The PR branch's head was pushed by a person, held the frozen commit, and became the PR's own (#1314): the one exception
 * to *the branch must be what Lingtai last pushed*.
 *
 * @summary A head a person pushed to the PR branch was adopted as the PR's last pushed commit.
 */
export const PrHeadAdopted = z.object({ head: z.string().min(1), by: z.string() })

/**
 * A person asked for the PR to be taken back to Draft (#1314): the draft is closed on the code host and the tickets return.
 *
 * @summary A person asked to take a PR back: close the draft and return its tickets to Draft.
 */
export const PrBackRequested = z.object({ by: z.string() })

/**
 * The `pr:` agent wrote a PR's title and summary (#1318, 0131 §2, §5): at submit, or topped up for a `lingtai:pr-fix` that
 * landed since. `by` is `agent`; `basedOn` is the version of the PR's stream the run began at, so an edit that landed
 * while it ran is known to be later. `summary` is null for an answer of one line, never an empty string.
 *
 * @summary The summary agent wrote a PR's title and summary, at submit or topped up after a pr-fix.
 */
export const PrSummaryWritten = z.object({
  by: z.literal('agent'),
  at: z.enum(['submit', 'pr-fix']),
  title: z.string().min(1),
  summary: z.string().min(1).nullable(),
  basedOn: z.number().int().nonnegative(),
})

/**
 * No summary was written (#1318): the project was locked, the run failed or answered nothing, or a person edited the
 * summary while it ran and the agent's text was set aside. The PR goes on with the summary it has.
 *
 * @summary No PR summary was written this time, and why: a lock, a failed run, or a person's edit that won.
 */
export const PrSummaryNotWritten = z.object({
  at: z.enum(['submit', 'pr-fix']),
  why: z.string().min(1),
  /** The version of the PR's stream the attempt read its input at: the pr-fixes after it are not covered by it. */
  basedOn: z.number().int().nonnegative(),
})

/**
 * A person replaced the PR's summary (#1318). Only the summary is theirs: the ticket lines and `Closes #…` are regenerated
 * every time. Served by the daemon, which pushes the description to the code host.
 *
 * @summary A person replaced a PR's summary; the daemon pushes the regenerated description to the code host.
 */
export const PrSummaryEdited = z.object({ by: z.string(), summary: z.string().min(1) })

/**
 * The PR's title and body were put on the code host (#1318), or found already there. `bodyHash` names the description
 * pushed, so one that has not changed is not pushed again.
 *
 * @summary A PR's regenerated title and body are on the code host.
 */
export const PrDescriptionPushed = z.object({
  bodyHash: z.string().min(1),
  /** The version of the PR's stream the description was rendered at: a summary change after it is still owed a push. */
  basedOn: z.number().int().nonnegative(),
})

/**
 * An account (a runtime's, or `github`) met its limit. `until` is when the runtime said it
 * resets, or the configured backoff when it said nothing readable; `untilFrom`
 * says which, in the order `standDown` tries them. Only an attempt meeting the
 * wall, or the conductor's GitHub call that met the limit, appends it, and only when no limit
 * stands (0126 §3).
 *
 * @summary An account (a runtime's, or github) reached its limit; no project that uses it starts new work until it is lifted.
 */
export const AccountLimitReached = z.object({
  account: Account,
  /** ISO instant. */
  until: z.string().datetime({ offset: true }),
  untilFrom: z.enum([
    'message',
    'message-latest',
    'backoff',
    'backoff-unreadable',
    'retry-after',
    'ratelimit-reset',
    'doubling',
  ]),
  /** The platform's own words, whitespace-collapsed, at most 200 characters. */
  said: z.string().max(200),
  /**
   * Which limit it was and when it resets, read once when the wall was met (#1214). `resetsAt` is
   * null when the platform named no reset that was read. Absent on events written before this.
   */
  limit: z
    .object({
      kind: z.enum(['5-hour', 'weekly', 'monthly-spend', 'rate', 'usage']),
      resetsAt: z.string().datetime({ offset: true }).nullable(),
    })
    .optional(),
})

/**
 * An account's limit ended: the guard saw `until` pass (no `by`), or a
 * person said it is over (`by`).
 *
 * @summary An account's limit was lifted: its time passed, or a person said it is over.
 */
export const AccountLimitLifted = z.union([
  // `by` first: a union takes the first member that parses, and the bare shape would strip it.
  z.object({ account: Account, by: z.string() }),
  z.object({ account: Account }),
])

/**
 * A person resumed one project the log had as paused.
 *
 * @summary A person resumed one project.
 */
export const ProjectResumed = z.object({ project: z.string().min(1), by: z.string() })

/**
 * A write reached `pr-{project}-{n}` with `n` above the highest the project recorded (ADR 0131 §1).
 *
 * @summary The project's highest PR number.
 */
export const ProjectPrNumbered = z.object({ n: z.number().int().positive() })

/**
 * PR `n` opened on the code host as host number `number`; appended in the same batch as `PrDraftOpened` (ADR 0131 §10).
 * A second record for the same host number replaces the first.
 *
 * @summary Which PR a code-host number names.
 */
export const ProjectPrHosted = z.object({ n: z.number().int().positive(), number: z.number().int().positive() })

/**
 * What a restarted daemon found that the log did not predict, and what it did.
 *
 * **Recorded, not quietly repaired.** A system that silently tidies up after
 * itself cannot tell you it has been crashing: the disk gets cleaner, the
 * symptom disappears, and you find out six weeks later. The old harness's
 * integrate step had six silent `return 1` paths and this is the same failure
 * wearing a different hat.
 *
 * A batch rather than one event per finding, because "what did the restart at
 * 04:12 find" is the question people actually ask — a startup that found
 * nothing appends nothing at all.
 *
 * @summary A restarted conductor found state the log did not predict, and recorded what it did about it.
 */
export const Reconciled = z.object({
  findings: z.array(
    z.object({
      stream: z.string(),
      expected: z.string(),
      actual: z.string(),
      /**
       * What was done about it: `removed`, or `reported` when nothing was.
       *
       * Added in v2. Without it the event says a divergence existed and leaves
       * you to guess whether it still does, which is most of what you wanted
       * to know.
       */
      action: z.string(),
    }),
  ),
})

// ------------------------------------------------------------ github app ----

/**
 * The team's GitHub App was minted from a manifest (`#169`).
 *
 * **Two fields, and the rest of that response is the reason this schema is
 * this short.** GitHub's conversion hands back six values in one message, and
 * three of them are secrets: the private key, the webhook secret, and an OAuth
 * client secret Lingtai has no flow for. The log is append-only and permanent,
 * and `lingtai projection rebuild` replays it faithfully — so a secret written
 * here cannot be taken back out, and would be read aloud by every rebuild
 * for ever. The key goes to a `0600` file, the webhook secret to the env file,
 * the OAuth pair is dropped at the seam (`@lingtai/github`'s `CreatedApp`), and
 * what is recorded is **the id and the slug and nothing else**.
 *
 * Both of the two earn their place. `appId` is what
 * `LINGTAI_GITHUB_APP_ID` was set to, so *which App is this installation's* is
 * a question the log answers rather than a file on one machine. `slug` builds
 * the install link — `https://github.com/apps/<slug>/installations/new` — which
 * is creation's only handover to installing it (`#168`).
 *
 * **It says an App was minted, and never that one is configured.** It is
 * appended the moment the conversion returns — before the key file and the env
 * file — so that a write which fails still leaves a record of the App it failed
 * for. Reduced into *configured*, it would report exactly those failures as
 * finished Apps. What is configured is what the environment and the env files
 * say, and `hasGitHubApp()` reads those files per call, so nothing needs a
 * restart to see a written App. This event names an App of ours on GitHub whose
 * key may never have landed; the setup page names it and **keeps offering
 * creation beside it**, and only a form posted before it was minted is refused.
 *
 * @summary A person created the team's GitHub App from Lingtai's setup page.
 */
export const GitHubAppCreated = z.object({
  /** The App ID, as `LINGTAI_GITHUB_APP_ID` now carries it. */
  appId: z.string(),
  /** `lingtai-…` — what the person named it, as GitHub slugged it. */
  slug: z.string(),
})

// ---------------------------------------------------------------- triage ----

/**
 * Who answered a triage attempt, on both `TriageStarted` and `WaitTriaged`
 * (0118 §3). Named `Triage…` rather than a bare `Agent`/`Mechanical`:
 * `index.ts` re-exports `events.ts` and `triage.ts` side by side with
 * `export *`, and `'Mechanical'` is already a hunk `_tag` in `triage.ts`.
 */
export const TriageAgent = z.strictObject({
  _tag: z.literal('Agent'),
  runtime: z.string(),
  model: z.string(),
})
export type TriageAgent = z.infer<typeof TriageAgent>

/** Lingtai answered without an agent (#414); no `RunSpent` follows. */
export const TriageMechanical = z.strictObject({ _tag: z.literal('Mechanical') })
export type TriageMechanical = z.infer<typeof TriageMechanical>

export const TriageBy = z.discriminatedUnion('_tag', [TriageAgent, TriageMechanical])
export type TriageBy = z.infer<typeof TriageBy>

/** Who was dispatched for a `TriageStarted`. Strict, like `TriageAgent`. */
export const TriageStartedAgent = z.strictObject({ _tag: z.literal('Agent'), runtime: z.string(), model: z.string() })
export type TriageStartedAgent = z.infer<typeof TriageStartedAgent>

export const TriageStartedBy = z.discriminatedUnion('_tag', [TriageStartedAgent, TriageMechanical])
export type TriageStartedBy = z.infer<typeof TriageStartedBy>

/**
 * Appended before the agent is dispatched. `waitId` names the `WaitStarted`
 * this triage is about (#502 — it named `blocked`, the position of a
 * `WorkItemBlocked`, before the switch). `attempt` is 1 for the first
 * attempt on that wait, then one more than the last `TriageStarted` for it.
 * The triage key is the ticket and the wait; the head and the recipe are
 * not part of it (0118 §3).
 *
 * @summary The conductor began triaging a waiting ticket, using an agent or its own rules.
 */
export const TriageStarted = z.strictObject({
  waitId: WaitId,
  attempt: z.number().int().positive(),
  by: TriageStartedBy,
})

/**
 * Triage's advice, or its failure, on the ticket's stream (0118 §3,
 * principle 5). `attempt` matches the `TriageStarted` it finishes; a reader
 * takes only the latest attempt's result. `headSha` is the head triage read.
 *
 * @summary The conductor finished triaging a waiting ticket, with advice or a failure.
 */
export const WaitTriaged = z.strictObject({
  waitId: WaitId,
  attempt: z.number().int().positive(),
  headSha: z.string(),
  result: TriageResult,
  by: TriageBy,
})

// ------------------------------------------------------------- extension ----

/**
 * An event subscriber was handed an event and did not come back from it.
 *
 * [0015](../../../doc/decisions-archive/0015-five-gates-and-two-extensions.md) gave a
 * subscriber's failure one outcome — *logged and dropped* — and dropping is
 * what makes the one failure a subscriber must not have invisible: a notifier
 * that has silently stopped notifying looks exactly like a quiet week. This is
 * the same argument 0016 §4 makes for `StepsResolved`, that a thing you cannot
 * see is a thing you forget you never had.
 *
 * **It is a record and not a retry.** 0015's other rule stands: a subscriber is
 * for effects that are worthless late, so nothing here is tried again. What the
 * event buys is that `lingtai doctor` can say a subscriber is failing, which is
 * the whole of the difference between a broken notifier and a silent one.
 *
 * `project` is null for the events that belong to no repository — everything on
 * the control stream, which is where a pause, a shutdown and a question live.
 *
 * @summary An event subscriber was given an event and did not finish handling it.
 */
export const PluginFailed = z.object({
  /**
   * Which subscriber: the `name:` of a recipe's `subscribers:` entry — this
   * repository's is `desktop` — or `discuss`, the one the daemon still names
   * for itself. Rows appended before #123 say `notify`, which was the daemon's
   * name for the notifier it built by hand.
   */
  name: z.string(),
  /** The type it was given. Not the payload: a failure is not a place to copy one. */
  eventType: z.string(),
  project: z.string().nullable(),
  /**
   * What it did instead of returning — the message, or that it never returned.
   *
   * A hang reads as `did not return within …`, because from the boundary's side
   * a subscriber that never settles and one that rejects are the same failure:
   * whatever it was going to do, nobody was told.
   */
  reason: z.string(),
})

// -------------------------------------------------------------- registry ----

export const EVENTS = {
  TicketDiscovered,
  TicketClaimed,
  TicketContinued,
  TicketReleased,
  WaitStarted,
  WaitResolved,
  TicketSplit,
  SplitStarted,
  SplitChildWritten,
  SplitLinkWritten,
  SplitFailed,
  TicketLinked,
  TicketLanded,
  TicketSatisfied,
  FindingsVoided,
  TicketClosed,
  DispatchRefused,
  RunStarted,
  RunPrompted,
  RunTouchedFile,
  RunContextExhausted,
  RunAwaitingInput,
  RunProducedDiff,
  RunRefsPublished,
  RunKeptUncommitted,
  RunAppliedKeptWork,
  RunProposedCompletion,
  RunFinished,
  SandboxBoundaryRecorded,
  SandboxConnectionsRefused,
  RunFailed,
  RunSpent,
  StepsResolved,
  RecipeRecorded,
  EndActionsResolved,
  StepStarted,
  StepEnded,
  FindingAccepted,
  FindingProposed,
  FindingDeclined,
  MergeLaneWaited,
  IntegrationAttempted,
  IntegrationRefused,
  IntegrationSucceeded,
  BaseChecked,
  BaseFixProposed,
  PassRouted,
  ProposalRouted,
  StepRerunInPlace,
  StepRedone,
  ConductorPaused,
  ConductorResumed,
  DayCeilingReached,
  DayCeilingLifted,
  ConductorShutdownRequested,
  ConductorStarted,
  ConductorShutdownWithdrawn,
  OutboxDelivered,
  OutboxFailed,
  IssueUpdated,
  AcceptanceModeDecided,
  AcceptanceLooked,
  IssueUpdateFailed,
  QueueChanged,
  RunRequested,
  ContinueRequested,
  DiscussionRequested,
  DiscussionAsked,
  DiscussionAnswered,
  DiscussionHeld,
  PromptEdited,
  ProjectOnboardingStarted,
  ProjectConfigured,
  ProjectRecipeChanged,
  ProjectSandboxObserved,
  ProjectRefused,
  ProjectRecovered,
  ProjectPaused,
  ProjectRemoved,
  ProjectResumed,
  ProjectPrNumbered,
  ProjectPrHosted,
  PrDraftTicketAdded,
  PrSubmitRequested,
  PrSubmitRefused,
  PrInProgress,
  PrFixLanded,
  PrMainConflicted,
  PrStepDone,
  PrWaiting,
  PrPushed,
  PrDraftOpened,
  PrCiSkipped,
  PrCiFollowing,
  PrChecked,
  PrCiRerun,
  PrCiFailureRead,
  PrFixOpening,
  PrFixOpened,
  PrOpened,
  BranchSynced,
  PrOutsideMerged,
  PrMergedBack,
  PrMergeBackFailed,
  PrCaughtUp,
  PrCatchUpFailed,
  SyncRoundStarted,
  SyncRoundRefused,
  PrMerged,
  PrClosed,
  PrRoundsGranted,
  PrRetryRequested,
  PrHeadAdopted,
  PrBackRequested,
  PrSummaryWritten,
  PrSummaryNotWritten,
  PrSummaryEdited,
  PrDescriptionPushed,
  AccountLimitReached,
  AccountLimitLifted,
  Reconciled,
  GitHubAppCreated,
  TriageStarted,
  WaitTriaged,
  PluginFailed,
} as const

export type EventType = keyof typeof EVENTS
export type PayloadOf<T extends EventType> = z.infer<(typeof EVENTS)[T]>

/**
 * Where an event is written: one of the ten steps of a pass, or `outside` —
 * the control stream, a project, the queue, triage, a discussion, the GitHub
 * app or an extension, none of which is a step of anything.
 */
export type At = Step | 'outside'

const AGENT_STEPS = ['design', 'implement', 'review'] as const

/**
 * **The steps each event is appended at** (#628) — declared here, beside the
 * registry, so a page can draw "what a step writes" without keeping a list by
 * hand. `satisfies` over `EventType` makes `tsc` refuse a type with no entry
 * and an entry for a type that is not one.
 *
 * Declaration first: a type may be listed at a step no fixture reaches
 * (`RunContextExhausted`), and a type written both in a pass and outside one
 * lists the steps *and* `outside`. `conductor/unit/what-an-event-is-written-at.test.ts`
 * holds this to real passes — *appended ⊆ declared*, never equality. `RETIRED`
 * types declare `[]`.
 */
export const EVENT_AT = {
  TicketDiscovered: ['outside'],
  TicketClaimed: ['claim'],
  TicketContinued: ['claim'], // continueTicket appends it (#683)
  TicketReleased: ['claim', 'end', 'outside'],
  WaitStarted: ['end', 'outside'],
  WaitResolved: ['outside'],
  TicketSplit: ['outside'],
  SplitStarted: ['outside'],
  SplitChildWritten: ['outside'],
  SplitLinkWritten: ['outside'],
  SplitFailed: ['outside'],
  TicketLinked: [],
  TicketLanded: ['merge', 'end'],
  TicketSatisfied: ['review', 'end'],
  FindingsVoided: ['outside'],
  TicketClosed: ['outside'],
  DispatchRefused: ['claim'],
  RunStarted: [...AGENT_STEPS],
  // Beside `RunSpent` since #923: a prompt carries the `for` its cost does.
  RunPrompted: ['prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge', 'outside'],
  RunTouchedFile: [...AGENT_STEPS],
  RunContextExhausted: [...AGENT_STEPS],
  RunAwaitingInput: [...AGENT_STEPS],
  RunProducedDiff: ['implement', 'end'],
  RunRefsPublished: ['implement', 'end'],
  RunKeptUncommitted: ['implement', 'end'],
  RunAppliedKeptWork: [],
  RunProposedCompletion: ['implement', 'end'],
  RunFinished: [...AGENT_STEPS, 'end'],
  SandboxBoundaryRecorded: ['prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge'],
  SandboxConnectionsRefused: ['prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge'],
  RunFailed: [...AGENT_STEPS, 'end'],
  RunSpent: ['prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge', 'outside'],
  StepsResolved: ['claim', 'admit', 'implement'],
  RecipeRecorded: [],
  EndActionsResolved: ['end'],
  StepStarted: ['admit', 'prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge'],
  StepEnded: ['admit', 'prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge', 'end'],
  FindingAccepted: ['end', 'outside'],
  FindingProposed: ['end', 'outside'],
  FindingDeclined: ['end', 'outside'],
  MergeLaneWaited: ['merge'],
  IntegrationAttempted: ['merge'],
  IntegrationRefused: ['merge'],
  IntegrationSucceeded: ['merge'],
  BaseChecked: ['proposed', 'end'],
  BaseFixProposed: ['end'],
  PassRouted: [],
  ProposalRouted: ['review', 'proposed', 'end'],
  StepRerunInPlace: [],
  StepRedone: ['prepared', ...AGENT_STEPS, 'proposed', 'merge'],
  ConductorPaused: ['claim', ...AGENT_STEPS, 'end', 'outside'],
  ConductorResumed: ['outside'],
  DayCeilingReached: ['outside'],
  DayCeilingLifted: ['outside'],
  ConductorShutdownRequested: ['outside'],
  ConductorStarted: ['outside'],
  ConductorShutdownWithdrawn: [],
  OutboxDelivered: [],
  OutboxFailed: [],
  AcceptanceModeDecided: ['admit'],
  AcceptanceLooked: ['build'],
  IssueUpdated: ['claim', 'admit', 'end', 'outside'],
  IssueUpdateFailed: ['claim', 'admit', 'end', 'outside'],
  QueueChanged: ['outside'],
  RunRequested: ['outside'],
  ContinueRequested: ['outside'],
  DiscussionRequested: ['outside'],
  DiscussionAsked: ['outside'],
  DiscussionAnswered: ['outside'],
  DiscussionHeld: ['outside'],
  PromptEdited: ['outside'],
  ProjectOnboardingStarted: [],
  ProjectConfigured: ['outside'],
  ProjectRecipeChanged: ['claim', 'end', 'outside'],
  ProjectSandboxObserved: ['prepared', ...AGENT_STEPS, 'build', 'proposed', 'merge', 'end'],
  ProjectRefused: ['outside'],
  ProjectRecovered: ['outside'],
  ProjectPaused: ['outside'],
  ProjectRemoved: ['outside'],
  ProjectResumed: ['outside'],
  ProjectPrNumbered: ['outside'],
  ProjectPrHosted: ['outside'],
  PrDraftTicketAdded: ['outside'],
  PrSubmitRequested: ['outside'],
  PrSubmitRefused: ['outside'],
  PrInProgress: ['outside'],
  PrFixLanded: ['outside'],
  PrMainConflicted: ['outside'],
  PrStepDone: ['outside'],
  PrWaiting: ['outside'],
  PrPushed: ['outside'],
  PrDraftOpened: ['outside'],
  PrCiSkipped: ['outside'],
  PrCiFollowing: ['outside'],
  PrChecked: ['outside'],
  PrCiRerun: ['outside'],
  PrCiFailureRead: ['outside'],
  PrFixOpening: ['outside'],
  PrFixOpened: ['outside'],
  PrOpened: ['outside'],
  BranchSynced: ['outside'],
  PrOutsideMerged: ['outside'],
  PrMergedBack: ['outside'],
  PrMergeBackFailed: ['outside'],
  PrCaughtUp: ['outside'],
  PrCatchUpFailed: ['outside'],
  SyncRoundStarted: ['outside'],
  SyncRoundRefused: ['outside'],
  PrMerged: ['outside'],
  PrClosed: ['outside'],
  PrRoundsGranted: ['outside'],
  PrRetryRequested: ['outside'],
  PrHeadAdopted: ['outside'],
  PrBackRequested: ['outside'],
  PrSummaryWritten: ['outside'],
  PrSummaryNotWritten: ['outside'],
  PrSummaryEdited: ['outside'],
  PrDescriptionPushed: ['outside'],
  AccountLimitReached: ['claim', ...AGENT_STEPS, 'end', 'outside'],
  AccountLimitLifted: ['outside'],
  Reconciled: ['outside'],
  GitHubAppCreated: ['outside'],
  TriageStarted: ['outside'],
  WaitTriaged: ['outside'],
  PluginFailed: ['outside'],
} as const satisfies { readonly [T in EventType]: readonly At[] }

/**
 * Current payload shape per type. Everything starts at 1; a type that has moved
 * on is listed here, and the same commit adds its upcaster in `upcast.ts`.
 */
const BUMPED: Partial<Record<EventType, number>> = {
  // 2: added `owner`. 3: added `base`. See ProjectConfigured above.
  ProjectConfigured: 3,
  // 2: added `title` and `kind`, because the queue left the log. 3: dropped
  // `leaseUntilMs` — the lease is deleted (0027). The field is still in every
  // historical row and the upcaster drops it on read; no event is rewritten.
  TicketClaimed: 3,
  // 2: added `invocation` — the command, the tier and the limits as applied,
  // where there had only been the runtime's name (#88).
  RunStarted: 2,
  // 2: carries the prompt text and not only its length (#88). See above.
  RunPrompted: 2,
  // 2: added `hash` and `basedOn`, so an edit says which number it contributed
  // to the next run's `promptVersion` and what it was a change to (#104).
  PromptEdited: 2,
  // 2: each finding gained `action`. See Reconciled above.
  Reconciled: 2,
  // 2: a retired advice is rewritten on read (#591). See the upcaster.
  WaitTriaged: 2,
  // 2: `runtime` became `account`, which names a platform (0126 §2, #1212).
  AccountLimitReached: 2,
  AccountLimitLifted: 2,
  // 2: `cause: Restart{restart}` became `NewAttempt{newAttempt}` (0108, #1241). See the upcaster.
  TicketReleased: 2,
  // 2: a route's `FixRound`/`MergeBase`/`Restart` and a ceiling's name are the bound's own (0108, #1241). See the upcaster.
  // 3: an `InputNeeded` carries `questions` in triage's shape, and a question written as a string is `said` (#1253).
  ProposalRouted: 3,
  PassRouted: 3,
  // 2: a `ProposedEscalated` reason's excluded ceiling is named for its bound (0108, #1241).
  // 3: an `AgentQuestion`, or an `InputNeeded`, carries `questions`; the old string is `said` (#1253). See the upcaster.
  WaitStarted: 3,
  // 2: `arm` became `ref`, which names `agent/<n>` for a new row (0108 §20, #1243). See the upcaster.
  RunKeptUncommitted: 2,
  // 2: a resolution's four tags are named for the moves they ask for: `FixRefusal`, `RedoStep`, `StartNewAttempt` and
  // `EditBodyAndStartNewAttempt` (0108, #1267). See the upcaster.
  WaitResolved: 2,
}

export const SCHEMA_VER: Record<EventType, number> = Object.fromEntries(
  (Object.keys(EVENTS) as EventType[]).map((k) => [k, BUMPED[k] ?? 1]),
) as Record<EventType, number>

/**
 * Types the log holds and nothing appends again.
 *
 * The refusal is on the write side because the read side has no honest way to
 * decline a row — see the note on `OutboxDelivered`. Retiring is therefore two
 * things and only the second can be enforced: stop writing them, and keep
 * reading them for ever.
 */
export const RETIRED: ReadonlySet<EventType> = new Set<EventType>([
  'OutboxDelivered',
  'OutboxFailed',
  'TicketLinked',
  'PassRouted',
  'StepRerunInPlace',
  'ConductorShutdownWithdrawn',
  'ProjectOnboardingStarted',
  'RecipeRecorded',
  'RunAppliedKeptWork',
])

export function isRetiredEventType(t: string): boolean {
  return isEventType(t) && RETIRED.has(t)
}

export function isEventType(t: string): t is EventType {
  return Object.hasOwn(EVENTS, t)
}

/** Parse a stored payload, or throw. The store never hands out unvalidated data. */
export function parsePayload<T extends EventType>(type: T, data: unknown): PayloadOf<T> {
  return EVENTS[type].parse(data) as PayloadOf<T>
}
