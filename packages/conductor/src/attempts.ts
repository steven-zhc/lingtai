import { createHash } from 'node:crypto'

/**
 * What the earlier attempts at a work item did, as a block for the next one's
 * prompt.
 *
 * `#82`: a second attempt ran the same template filled from the same ticket and
 * knew nothing of the first. `RunPrompted` on the second attempt at `#59`
 * recorded `promptVersion: "ticket@1911"` — byte-identical to the first — while
 * the log beside it already held that run's `prepared:install` verdict and the
 * `TicketReleased.reason` that ended it. So `attempts: 2` on a card meant *we
 * paid twice*, not *we learned once*, and the loop's `exhausted` stop exists
 * precisely because a blind retry is expensive. The cheaper fix is to stop the
 * retry being blind.
 *
 * **No new events.** Everything read here is already on the work item's stream
 * and the previous run's, which is why this is a module of pure functions
 * beside `attribution.ts` rather than more code inside `conduct.ts`: it is a
 * decision about what an attempt is told, and a decision about that belongs
 * somewhere it can be tested without a database.
 *
 * It used to share the `{{failure}}` slot with `repairBrief`, which printed the
 * one ending that had bought the next run. Nothing buys one since `#143`, so
 * this is the whole of what an attempt is told about the ones before it.
 *
 * **Both bounds are structural**, which is the ticket's last criterion: one
 * earlier run's evidence is quoted and it is truncated (`budget.evidence`), and
 * the rest of the history is one table row each, of which only the last
 * `budget.attempts` are printed. A work item on its fifth attempt cannot paste
 * four gate logs into a prompt, because there is no path here that reads four.
 *
 * **The numbers themselves are the recipe's** (`runtime.budget`,
 * [0029](../../../doc/decisions-archive/0029-the-prompt-budget-is-the-recipes.md)).
 * They were three constants here, and being well commented where they lived was
 * not the same as being a policy anybody could find: nothing in `doc/` named
 * them. They are passed in rather than defaulted here so that the value has
 * exactly one home — the schema — and this file states the shape of the bound
 * without also deciding it.
 */
import type { AnswerRecord, AttemptEnding, Envelope, Finding, AttemptState } from '@lingtai/domain'
import {
  headOf,
  pendingRedoOf,
  reviewSummaryOf,
  reduceAttempt,
  rerunHeadOf,
  reduceTicket,
  routesOf,
  stepOutcomesOf,
  type TicketState,
  waitBranchOfStream,
  waitWords,
} from '@lingtai/domain'

import type { ArmsOnOrigin } from './arms.ts'
import { armBranch } from './branches.ts'

/**
 * How much an attempt is told about the ones before it.
 *
 * `Recipe["runtime"]["budget"]` minus `diff`, which belongs to the review agent
 * and never reaches here. Declared as its own shape rather than imported so
 * that this module keeps costing nothing but `@lingtai/domain` — the reason it
 * is a module of pure functions in the first place.
 */
export interface PromptBudget {
  /** Characters of one earlier failure's output quoted verbatim. */
  evidence: number
  /** Rows the table names before it says "and N earlier". */
  attempts: number
  /** Findings of a review gate that are listed. */
  findings: number
}

/**
 * What the previous run's own stream says it did.
 *
 * Read from the run and not from the work item because that is where it is: the
 * work item stream knows an attempt happened and how it ended, and nothing
 * else. Both halves matter to the next attempt and they answer different
 * questions — `produced` is *is there anything to build on*, `evidence` is
 * *what exactly refused*.
 */
export interface AttemptOutcome {
  /** From `RunProducedDiff`. Null when the run committed nothing. */
  produced: {
    branch: string
    headSha: string
    files: number
    insertions: number
    deletions: number
  } | null
  /**
   * From `RunKeptUncommitted` (`#468`): a stopped agent's dirty tree, kept as
   * its own commit on the arm alone. Null on every attempt that never stopped
   * mid-run with uncommitted edits, which is every attempt before this
   * existed and most since.
   *
   * **Never offered as something to build on the way `produced` is** —
   * `arm` is never `agent/<n>`, and the brief tells the next attempt to take
   * its *contents*, not reset onto it (see `attemptBrief`).
   */
  kept: {
    /** `agent/<n>`, or the arm on a row written before #1243. */
    ref: string
    sha: string
    /**
     * What `sha` is a WIP on top of — the agent's own last commit, or the
     * base. The brief reads it so the next attempt can take the WIP's own
     * diff (`git diff parentSha sha`) rather than `git checkout sha -- .`,
     * which would overwrite every path the WIP's tree holds, including
     * whatever the worktree's base has gained since (#468).
     */
    parentSha: string
    stoppedBy: string
    files: number
    insertions: number
    deletions: number
  } | null
  /**
   * What refused, and what it said.
   *
   * `what` names the gate point and action (`proposed:build`) or the run's own
   * ending (`the run itself (timeout)`); `text` is that output verbatim, and
   * the brief quotes its two ends up to `budget.evidence`. Null for a run with no recorded refusal at all.
   */
  evidence: { what: string; text: string } | null
  /**
   * From `RunFinished`. Null for a run that never got that far. No dollar
   * figure (#502, 0110 §9): spend is `RunSpent`'s alone, and a per-attempt
   * total re-derived from it would be a second pricing site — the rule
   * `0303ca2f` already set for a review's and a design's own evidence.
   */
  receipt: { turns: number } | null
}

/**
 * One earlier attempt, as the work item's stream records it.
 *
 * `outcome` is null until a caller fills it from that run's stream. That is the
 * shape the bound takes: the history of *every* attempt costs one stream read
 * because it is already in hand, and reading a run costs one more each — so
 * `conduct.ts` fills exactly the last.
 */
export interface PriorAttempt {
  /** 1 for the first attempt at this item. The table's left column. */
  n: number
  runId: string
  /**
   * How it ended, in the log's own words: `TicketReleased.reason`, or the
   * question it was blocked with. Null while a run still holds the item — which
   * a caller reading before its own claim will never see for itself.
   */
  ended: string | null
  outcome: AttemptOutcome | null
}

/**
 * Every attempt this item has already had, oldest first — `reduceTicket`'s
 * `claims`, numbered and worded (D13).
 *
 * A claim is an attempt: `TicketClaimed` ×N is what "attempts: N" on a card
 * counts, so it is what this counts. Called **before** the claim this run is
 * about to make, so the run asking does not appear in its own history.
 *
 * The ending is whichever of a release and a question came later, so a person's
 * requeue of an asked attempt (which appends a release in the same append) reads
 * as the release. `closed` absorbs: nothing ends a claim on a closed ticket, and
 * the conductor never asks about one (`claim.ts` refuses anything not `backlog`),
 * so `armFor`'s numbering cannot move.
 */
export function priorAttempts(itemEvents: readonly Envelope[]): PriorAttempt[] {
  // `waitWords` needs the branch the card's own `question` was composed with —
  // the default `pass` would open every `ProposedEscalated`/`AnswerUnreadable`
  // sentence on no subject. It reads the stream id, which is one per ticket.
  return priorAttemptsFromState(reduceTicket(itemEvents), itemEvents[0]?.streamId ?? null)
}

/** `priorAttempts` over a state already reduced; `streamId` is the ticket's, `null` for a stream with no events. */
export function priorAttemptsFromState(state: TicketState, streamId: string | null): PriorAttempt[] {
  const branch = streamId === null ? '' : waitBranchOfStream(streamId)
  return state.claims.map((c, i) => ({
    n: i + 1,
    runId: c.runId,
    ended: endedWords(c.ended, branch),
    outcome: null,
  }))
}

function endedWords(ended: AttemptEnding | null, branch: string): string | null {
  if (ended === null) return null
  if (ended.kind === 'released') return ended.reason
  return `blocked, asking: ${waitWords(ended.reason, { branch, base: '', findings: [] }).line}`
}

/**
 * Which arm a claim publishes its commits to (#465).
 *
 * **The held run's own, for a continuation — never `nextAttempt`'s.** A
 * continuation's `TicketClaimed` is already on `before`; `priorAttempts`
 * numbers it there, and that number is the attempt whose arm the held run's
 * dispatch already pushed to and the one the next prompt names
 * (`priorAttempts(...).at(-1)`'s own `n`, read by whichever attempt comes
 * after this one). `nextAttempt` is a different number for exactly this
 * case — one higher, because the continuation's re-claim is on the stream
 * too — so pushing there would force-push over the commits this call is
 * meant to keep, and the next genuine attempt would force-push over them a
 * second time computing that same number for itself.
 *
 * `continuingRunId` is `null` for an ordinary claim, which always uses
 * `nextAttempt`. A continuation names a run `priorAttempts(before)` cannot
 * find only when `continueTicket`'s own preconditions were not checked
 * against this same `before` — a caller's bug, not a state this function
 * should paper over.
 */
export function armFor(
  before: readonly Envelope[],
  branch: string,
  continuingRunId: string | null,
  nextAttempt: number,
): string {
  if (continuingRunId === null) return armBranch(branch, nextAttempt)
  return armForState(reduceTicket(before), before[0]?.streamId ?? null, branch, continuingRunId, nextAttempt)
}

/** `armFor` over a state already reduced. */
export function armForState(
  state: TicketState,
  streamId: string | null,
  branch: string,
  continuingRunId: string | null,
  nextAttempt: number,
): string {
  if (continuingRunId === null) return armBranch(branch, nextAttempt)
  const held = priorAttemptsFromState(state, streamId).find((a) => a.runId === continuingRunId)
  if (held === undefined) {
    throw new Error(`armFor: ${continuingRunId} is continuing but has no claim on ${branch}'s own item stream`)
  }
  return armBranch(branch, held.n)
}

/**
 * The base a continuation's "what changed" reads have to diff against —
 * never `RunStarted.baseSha` alone (#465).
 *
 * `RunStarted.baseSha` is written in exactly one place, inside
 * `firstDispatch` (`conduct.ts`), which runs only when `implement`'s own
 * list holds a dispatching work action. A recipe whose `implement:` is a
 * bare `run:` action — a script that commits directly, with no agent
 * dispatch at all — never reaches `firstDispatch`, so `RunStarted` is never
 * appended and `reduceAttempt(runEvents).baseSha` stays `null` for the whole of
 * the run, including once it reaches a wait that offers `Approve`.
 *
 * `admit`'s own `StepEnded` carries the same value under a different name:
 * `headOf` on a `worktree`-kind action's `Completed` result is the cut's own
 * head, the same sha `firstDispatch` would have copied into `RunStarted`
 * (both come from the one `provisionWorktree` call `admit` makes). `admit`
 * always runs, and always succeeds, before any step downstream of it can
 * reach a wait that offers `Approve` — so this is never missing where a
 * caller has already confirmed `continuationOf` says this wait offers one.
 * `null` only where `admit` itself is missing from `runEvents`, which a
 * caller should not reach.
 */
export function diffBaseShaOf(runEvents: readonly Envelope[]): string | null {
  const admitOutcome = stepOutcomesOf(runEvents).find((o) => o.step === 'admit')
  return admitOutcome === undefined ? null : headOf(admitOutcome)
}

/**
 * What a held run's last `base-moved` merge brought in, **while no review has
 * seen it yet** (#594) — `null` once a review has run after it, or when the
 * refusal was never merged (a person was reached instead of `merge-base`).
 *
 * A continuation is a fresh `runAttempt`, so the in-memory record of the merge is
 * gone; the log keeps both halves: the lane's `BaseMoved` outcome (paths and
 * fork point) and the `MergeBase` route that merged `toSha`.
 */
export function landedOnBaseOf(
  runEvents: readonly Envelope[],
): { paths: string[]; fromSha: string; toSha: string } | null {
  const outcomes = stepOutcomesOf(runEvents)
  const at = outcomes.findLastIndex((o) => o.step === 'merge' && movedIn(o) !== null)
  if (at < 0) return null
  // A review visit that read nothing (a clipped diff, an interrupted or unreadable reviewer) has not seen the merge.
  if (outcomes.slice(at + 1).some((o) => o.step === 'review' && reviewerRanIn(o))) return null
  const moved = movedIn(outcomes[at]!)!
  // A disjoint move has no landed section: its review was carried, not shown one (#1210).
  if (moved.paths.length === 0) return null
  const route = routesOf(runEvents).findLast((r) => r.next._tag === 'MergeBaseBranch')
  if (route === undefined || route.next._tag !== 'MergeBaseBranch' || route.next.toSha !== moved.toSha) return null
  return moved
}

/**
 * **A conflict round's merge that no review has seen yet** (#1120): the base the lane found
 * conflicting and the marked paths, while a conflict is followed by an implement and not
 * by a review. A continuation that resumes the review (after a clipped diff, say) is
 * owed the base-change block and the lost-changes question; the fork point and the
 * overlap are read again from the worktree (`conflictEvidence`), since no event holds them.
 */
export function conflictResolvedOf(runEvents: readonly Envelope[]): { baseSha: string; paths: string[] } | null {
  const outcomes = stepOutcomesOf(runEvents)
  const at = outcomes.findLastIndex((o) => o.step === 'merge' && conflictedIn(o) !== null)
  if (at < 0) return null
  const after = outcomes.slice(at + 1)
  // A review visit is not a review: a clipped diff (`DiffTooLarge`) or a reviewer that never
  // started recorded the step and showed nobody the merge (#1120).
  if (after.some((o) => o.step === 'review' && reviewerRanIn(o))) return null
  if (!after.some((o) => o.step === 'implement')) return null
  return conflictedIn(outcomes[at]!)
}

/**
 * **Whether the only `implement` since `at` is a conflict round** (#1279): the last conflicting merge is at or after
 * `at`, no `implement` came between `at` and it, and no reviewer has read the resolution yet. A person's approval
 * survives that round, as it does not survive a fix.
 */
export function onlyAConflictRoundSince(outcomes: ReturnType<typeof stepOutcomesOf>, at: number): boolean {
  const merged = outcomes.findLastIndex((o) => o.step === 'merge' && conflictedIn(o) !== null)
  if (merged < at) return false
  if (outcomes.slice(at + 1, merged).some((o) => o.step === 'implement')) return false
  return !outcomes.slice(merged + 1).some((o) => o.step === 'review' && reviewerRanIn(o))
}

/**
 * **A check of declared evidence still standing** (#1251): read off the `implement` step's own recorded outcome,
 * `AlreadyDone` with the base and body version `conduct.ts` stored on it, while nothing but a `review` has run
 * since. The `CheckDone` route is not the source: its append is best-effort, and a continuation that lost it
 * would resume the review as an ordinary one and pass an empty diff unread. A fix round after a refused check is
 * an `implement` visit, which ends the standing check.
 */
export function alreadyDoneOf(runEvents: readonly Envelope[]): {
  baseSha: string
  bodyVersion: number
  items: { item: string; evidence: string }[]
} | null {
  const outcomes = stepOutcomesOf(runEvents)
  const at = outcomes.findLastIndex((o) => o.step === 'implement')
  if (at < 0) return null
  // A continuation's own `admit` and `prepared` are setup, not progress: only a later `implement` ends the check.
  if (outcomes.slice(at + 1).some((o) => o.step !== 'review' && o.step !== 'admit' && o.step !== 'prepared'))
    return null
  for (const action of outcomes[at]!.actions) {
    if (action.yields !== 'commit' || action.result._tag !== 'Completed') continue
    const declared = action.result.outcome
    if (declared?._tag !== 'AlreadyDone') continue
    if (declared.baseSha === undefined || declared.bodyVersion === undefined) return null
    return {
      baseSha: declared.baseSha,
      bodyVersion: declared.bodyVersion,
      items: declared.items.map((i) => ({ ...i })),
    }
  }
  return null
}

/** A reviewer that read the head and answered: not a clipped diff, a reviewer never started or reached, one cut off mid-run, or an answer nobody could read. */
function reviewerRanIn(outcome: ReturnType<typeof stepOutcomesOf>[number]) {
  return outcome.actions.some(
    (a) =>
      a.yields === 'verdict' &&
      a.result._tag !== 'DiffTooLarge' &&
      a.result._tag !== 'NeverStarted' &&
      a.result._tag !== 'NotReached' &&
      a.result._tag !== 'Interrupted' &&
      a.result._tag !== 'AnswerUnreadable',
  )
}

function conflictedIn(outcome: ReturnType<typeof stepOutcomesOf>[number]) {
  for (const action of outcome.actions) {
    if (action.yields !== 'merge' || action.result._tag !== 'Completed') continue
    const { integration } = action.result
    if (integration._tag === 'Conflicted' && integration.baseSha !== null) {
      return { baseSha: integration.baseSha, paths: integration.paths ?? [] }
    }
  }
  return null
}

function movedIn(outcome: ReturnType<typeof stepOutcomesOf>[number]) {
  for (const action of outcome.actions) {
    if (action.yields !== 'merge' || action.result._tag !== 'Completed') continue
    const { integration } = action.result
    if (
      integration._tag === 'BaseMoved' &&
      integration.paths !== null &&
      integration.fromSha !== null &&
      integration.toSha !== null
    )
      return { paths: integration.paths, fromSha: integration.fromSha, toSha: integration.toSha }
  }
  return null
}

/**
 * What one earlier run produced and what refused it, read off its `AttemptState`:
 * `refusal`, `failure` and `step` are kept there for this. Precedence: the last
 * refusal, then the run's own failure, then the step it died inside.
 */
export function attemptOutcome(state: AttemptState, budget: PromptBudget): AttemptOutcome {
  const { refusal, failure, step } = state
  const evidence: AttemptOutcome['evidence'] =
    refusal !== null
      ? { what: refusal.key, text: findingsAppended(refusal.evidence, refusal.findings, budget.findings) }
      : failure !== null
        ? { what: `the run itself (${failure.kind})`, text: failure.detail }
        : step !== null
          ? { what: step.step, text: 'it started and never returned a verdict.' }
          : null
  return {
    produced: state.produced,
    kept: state.kept.at(-1) ?? null,
    evidence,
    receipt: state.receipt === null ? null : { turns: state.receipt.turns },
  }
}

/** A review gate's findings, under its output. Bounded by `budget.findings`. */
function findingsAppended(output: string, findings: readonly Finding[], max: number): string {
  if (findings.length === 0) return output
  const shown = findings.slice(0, max).map((f) => {
    const at = f.line === null ? f.file : `${f.file}:${f.line}`
    return `- [${f.severity}] ${at} — ${f.claim} (${f.failureScenario})`
  })
  const more = findings.length > max ? [`- …and ${findings.length - max} more`] : []
  return [output.trimEnd(), '', ...shown, ...more].join('\n')
}

/**
 * The history, as the block a prompt carries.
 *
 * Empty for a first attempt, and that is the criterion "attempt 1 is
 * unchanged": there is no history to say nothing about, so nothing is said. A
 * `{{failure}}` slot filled with an empty string is a template that renders
 * byte-identically to the one this feature never touched.
 *
 * The last attempt is the one quoted, because it is the one whose state the
 * worktree is next to. The earlier ones are a row each — how many there were and
 * what ended them is the fact that matters, and their output is not worth what
 * it costs.
 */
export function attemptBrief(
  attempts: readonly PriorAttempt[],
  budget: PromptBudget,
  arms: ArmsOnOrigin | null = null,
): string {
  if (attempts.length === 0) return ''

  const last = attempts[attempts.length - 1]!
  const n = attempts.length
  const shown = attempts.slice(-budget.attempts)
  const hidden = attempts.length - shown.length

  const lines = [
    `## This ticket has been attempted ${n === 1 ? 'once' : `${n} times`} already`,
    '',
    `This is attempt ${n + 1}. The ${n === 1 ? 'one before it' : 'ones before it'} ran this same prompt, filled from`,
    'this same ticket, and produced what follows. Read it before you plan anything:',
    'repeating the previous attempt costs what it cost and ends where it ended.',
    '',
    '| # | run | how it ended | its commits |',
    '| --- | --- | --- | --- |',
    ...(hidden > 0 ? [`| … | | ${hidden} earlier attempt(s), omitted | |`] : []),
    ...shown.map((a) => {
      const ref = armOf(a, arms)
      return `| ${a.n} | \`${a.runId}\` | ${cell(a.ended ?? 'no ending recorded')} | ${ref === null ? '' : `\`${ref}\``} |`
    }),
  ]

  // An offer and not an instruction (0072 §5): the ref sits beside how that
  // attempt ended because some were refused for good reasons, and a sentence
  // telling the agent to continue from one would be the accretion 0072 refused.
  // `unit/attempts.test.ts` reads this wording for the verbs it must not use.
  if (shown.some((a) => armOf(a, arms) !== null)) {
    lines.push(
      '',
      "Where a row names a ref, that attempt's commits are on it and readable from this",
      'worktree — `git show <ref>:<path>`, `git diff HEAD <ref>`. Read them against how',
      'that attempt ended; whether any of it is worth anything here is yours to judge.',
    )
  }

  // Only when the run's own stream was read. A caller that did not read it does
  // not know the attempt produced nothing — it knows nothing — and saying the
  // first would be an invention in a prompt.
  const produced = last.outcome === null ? undefined : last.outcome.produced
  const kept = last.outcome?.kept ?? null
  if (produced !== undefined) {
    lines.push('', `### What attempt ${last.n} produced`, '')
  }
  if (produced === null) {
    if (kept === null) {
      lines.push(
        'Nothing. It committed no change, so there is no branch to build on and this',
        'attempt starts where the first one did.',
      )
    } else {
      // **#468, #1170.** No commit of its own, but it stopped mid-run with edits
      // still in the worktree, and those were kept rather than lost with it.
      lines.push(
        `Nothing of its own, but it stopped (${kept.stoppedBy}) with ${kept.files} file(s) of`,
        `uncommitted edits, +${kept.insertions} −${kept.deletions}, kept as \`${kept.sha.slice(0, 7)}\` on`,
        `\`${kept.ref}\`. **That commit is the conductor's own safety net** — made when the`,
        'agent stopped, not a verdict about the code.',
        '',
        'Your worktree is cut fresh from the base, so those edits are not in it.',
      )
    }
  } else if (produced !== undefined) {
    lines.push(
      `${produced.files} file(s), +${produced.insertions} −${produced.deletions}, committed on \`${produced.branch}\` at \`${produced.headSha.slice(0, 7)}\`.`,
      '',
      '**Your worktree is cut fresh from the base branch, so those commits are not in it.**',
      `If building on them beats starting over, \`git fetch origin ${produced.branch}\` and take`,
      `what is worth keeping from \`${produced.headSha.slice(0, 7)}\`; if it does not, ignore them. Either way`,
      'what you push replaces that branch.',
    )
    if (kept !== null) {
      lines.push(
        '',
        `It then stopped (${kept.stoppedBy}) with ${kept.files} more file(s) of uncommitted edits, kept`,
        `as \`${kept.sha.slice(0, 7)}\` on \`${kept.ref}\` — the conductor's own safety net, made when it stopped.`,
        '',
        'Your worktree is cut fresh from the base, so those edits are not in it.',
      )
    }
  }

  const receipt = last.outcome?.receipt ?? null
  if (receipt) {
    lines.push('', `It spent ${receipt.turns} turn(s) getting there.`)
  }

  const evidence = last.outcome?.evidence ?? null
  if (evidence) {
    lines.push(
      '',
      `### What refused attempt ${last.n}`,
      '',
      `\`${evidence.what}\`:`,
      '',
      '```',
      clamp(evidence.text, budget.evidence),
      '```',
      '',
      'That output is the thing to answer. If it names what an earlier attempt has',
      'already named, the obvious fix is the one that did not work — say so plainly in',
      'your final message rather than spending a third attempt on it.',
    )
  }

  return lines.join('\n')
}

/**
 * The arm an attempt pushed, **only when `origin` was asked and has it** (#315).
 *
 * Derived, never stored: `a.n` is the ordinal `conduct.ts` pushed the arm under.
 * Null for an attempt that pushed nothing and for a caller that did not ask,
 * because a ref that does not resolve costs the agent turns and a missing one
 * costs nothing.
 */
function armOf(a: PriorAttempt, arms: ArmsOnOrigin | null): string | null {
  if (arms === null) return null
  const name = armBranch(arms.branch, a.n)
  return arms.onOrigin.has(name) ? name : null
}

/**
 * Verbatim, up to the bound, and **both ends of it** (#171). Truncation says so,
 * and says how much, rather than trailing off.
 *
 * The head alone is right for `tsc`, which prints its errors first, and exactly
 * wrong for `vitest`, which prints every passing file and *then* the failure: a
 * fix round on #169 was handed 2000 characters of `✓` and spent 28 turns
 * committing nothing, which is the correct response to a build shown passing.
 * The tail alone trades one runner for the other. Keeping both is right for
 * either, and for whatever else a recipe puts in a gate.
 *
 * The count is in the text because the text is all anyone gets — the prompt,
 * and the page that shows the prompt `RunPrompted` recorded — and *two ends of
 * a 40000-character failure* must not read as *a 2000-character failure*.
 */
export function clamp(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  const head = Math.ceil(max / 2)
  const tail = max - head
  const elided = trimmed.length - max
  return [
    trimmed.slice(0, head),
    `…elided ${elided} of ${trimmed.length} characters here; the start and the end are shown…`,
    tail > 0 ? trimmed.slice(-tail) : '',
  ].join('\n')
}

/** One line, so a reason with a newline in it cannot break the table. */
function cell(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim().slice(0, 200)
}

/**
 * The version a prompt carrying this block was rendered at.
 *
 * Two attempts whose failure context differs must be distinguishable on the log
 * rather than both reading `ticket@1911` — which is `#82`'s fourth criterion,
 * and the thing that made the defect invisible in the first place. The base is
 * the template's own version and is returned unchanged when there is no block,
 * so a first attempt's `RunStarted` and `RunPrompted` read exactly as they did.
 *
 * A hash and not a length: two different failures can be the same size, and the
 * question this answers is *was this attempt told something different*.
 *
 * `human` is the same argument one carrier along
 * ([0032](../../../doc/decisions-archive/0032-the-page-is-organised-by-attempt.md) §5):
 * a `PromptEdited` changes what an attempt was told, so an attempt that carried
 * one and an attempt that did not must not read as the same version. Without
 * it two runs share a `promptVersion` and did not share a prompt, **and the log
 * is lying about what produced a result.** Empty for every run nobody edited,
 * which is every run so far.
 */
export function promptVersionFor(base: string, failure: string, human = ''): string {
  const parts = [base]
  if (failure !== '') parts.push(`failure@${digest(failure)}`)
  if (human !== '') parts.push(`human@${editHash(human)}`)
  return parts.join('+')
}

/**
 * The `human@…` in a `promptVersion`, and the `hash` a `PromptEdited` carries.
 *
 * One function for both so the event and the version can never name different
 * numbers for one edit — which is the only way `PromptEdited.hash` is worth
 * recording at all. See that field for why it is recorded rather than left to
 * be recomputed.
 */
export function editHash(text: string): string {
  return digest(text)
}

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}

/**
 * The block a `PromptEdited` puts in front of the next attempt.
 *
 * Its own block rather than reduced into the failure history, because it is a
 * different kind of thing: the history is what earlier attempts *did*, and this
 * is what a person is asking *this one* to do. Naming who asked is what makes
 * it an instruction rather than a stray paragraph.
 */
export function humanBrief(edit: { text: string; by: string } | null): string {
  if (edit === null || edit.text.trim() === '') return ''
  return `## Added for this attempt by ${edit.by}

${edit.text.trim()}

It applies to this attempt only. Anything meant to last belongs in the ticket.`
}

/**
 * The decisions a person made about this ticket before any run, as a block
 * every attempt carries (#147).
 *
 * The answer to a `lingtai ask` question used to have one channel to an agent:
 * somebody editing the GitHub issue body, because the body is the prompt. That
 * put the decision outside `events`, where a replay could not say it. This is
 * the splice `attemptBrief` already makes for an earlier attempt's evidence
 * (0040 §3), one block over — log content into the prompt, with nothing edited
 * anywhere else.
 *
 * **Only answers to questions asked before a run**, which is `runId === null`.
 * A requeue's note answers a block one attempt ended on, and it is already in
 * the history table as how that attempt ended; carrying it here as well would
 * turn *the base had moved* into a standing instruction.
 *
 * The filter cannot tell `answer()` from `requeue()` by the block — both end
 * one with no run — so what keeps a requeue's note out of this block is
 * `requeue()` writing it `withdrawn` (`approve.ts`), which the reducer keeps no
 * answer for. Drop that flag and a requeue's why becomes a decision here.
 *
 * **Durable, unlike `humanBrief`.** An edit is for one attempt; a decision about
 * the ticket is owed to every attempt at it, so no claim consumes these.
 */
export function answersBrief(answers: readonly AnswerRecord[]): string {
  const asked = answers.filter((a) => a.runId === null && a.question !== null)
  if (asked.length === 0) return ''
  const lines = [
    `## Decided before any run`,
    '',
    'A person was asked, before this ticket was worked, and answered on the record.',
    'These are decisions, not suggestions: build what was chosen. If the code makes a',
    'choice impossible, say so plainly in your final message rather than choosing again.',
  ]
  for (const a of asked) {
    lines.push('', `**Asked:** ${a.question!.trim()}`, '', `**Answered by ${a.by}:** ${a.answer.trim()}`)
  }
  return lines.join('\n')
}

/**
 * Where a released attempt is re-cut (#1205, #1244): `at` is the commit, `atRef` the ref that must still carry it
 * (`null`: none does, it is the attempt's base). Nothing is carried onto the cut. `cannot` says why the head is not
 * one to continue. #1211 adds the `BaseRed` cause to this, on the same rows.
 */
export type ReleasedHead = { readonly at: string; readonly atRef: string | null } | { readonly cannot: string }

export function releasedHeadOf(runEvents: readonly Envelope[]): ReleasedHead {
  const head = rerunHeadOf(reduceAttempt(runEvents))
  if (!('atBase' in head)) return head
  const base = diffBaseShaOf(runEvents)
  return base === null ? { cannot: 'the attempt recorded no base commit' } : { at: base, atRef: null }
}

/**
 * **The redo a stop interrupted, where the next claim can continue it** (#1398): `pendingRedoOf`, and only while the run
 * recorded a head to re-cut. A redo's head is saved before its `StepRedone` is written; where that save did not land
 * the run has none, `releasedHeadOf` says so, and a release naming the redo would be one nothing can continue.
 */
export function continuableRedoOf(runEvents: readonly Envelope[]): ReturnType<typeof pendingRedoOf> {
  const pending = pendingRedoOf(runEvents)
  return pending !== null && !('cannot' in releasedHeadOf(runEvents)) ? pending : null
}

/**
 * **The head the last whole review read** (#1274, #1534): what a continuation needs to measure its first review
 * from, rather than review the whole head again, with whether that review refused (a refused head is no head a
 * disjoint base move may carry past `review`, #1210).
 *
 * - **A base merge followed the review** (#1274): the head the last review read before a merge no review has read
 *   since, with the merge's base to measure from. `null` where the walk cannot say — no review read it whole, the
 *   read was clipped, or a merge just before it left no recorded head. Merges between that review and the last one
 *   do not matter.
 * - **No merge followed it** (#1534): the last review that counts, as `run-attempt.ts` counts one for `reviewedSha`.
 *   A clipped read (#892) and a check of declared evidence (#1251) do not; the walk skips back over them, and stops
 *   at a merge, which clears `reviewedSha` in a pass. `null` with only those.
 *
 * The head is the one the review's own `verdict` action recorded.
 */
export function reviewedHeadOf(
  runEvents: readonly Envelope[],
): { head: string; refused: boolean; findings?: readonly Finding[] } | null {
  const outcomes = stepOutcomesOf(runEvents)
  const isMerge = (o: (typeof outcomes)[number]) =>
    o.step === 'merge' && (conflictedIn(o) !== null || movedIn(o) !== null)
  const headOf = (at: number): { head: string; refused: boolean; findings?: readonly Finding[] } | null => {
    const o = outcomes[at]!
    // The head the review read is the one its own action recorded; a clean merge before it records no head.
    let head: string | null = null
    for (const action of o.actions) {
      if (action.yields === 'verdict' && action.result._tag === 'Completed' && action.onSha !== '') {
        head = action.onSha
        break
      }
    }
    if (head === null) return null
    // A refused review's findings are the recheck the next review is held to (#671): restored with the head.
    const findings = o.actions.flatMap((a) =>
      a.yields === 'verdict' && a.result._tag === 'Completed' && a.result.assessment.verdict === 'refused'
        ? a.result.assessment.findings
        : [],
    )
    const refused = o.actions.some(
      (a) => a.yields === 'verdict' && a.result._tag === 'Completed' && a.result.assessment.verdict === 'refused',
    )
    return refused ? { head, refused, findings } : { head, refused }
  }
  const last = outcomes.findLastIndex((o) => o.step === 'review' && reviewerRanIn(o))
  if (last < 0) return null
  const merged = outcomes.findLastIndex(isMerge)
  if (merged > last) {
    if (reviewSummaryOf(outcomes[last]!)?.clipped !== undefined) return null
    return headOf(last)
  }
  // No merge since: skip back over a review that read no whole diff, until a merge, which ends what a review read.
  for (let i = outcomes.length - 1; i >= 0; i--) {
    const o = outcomes[i]!
    if (isMerge(o)) return null
    if (o.step !== 'review' || !reviewerRanIn(o)) continue
    if (reviewSummaryOf(o)?.clipped !== undefined) continue
    if (wasACheck(outcomes, i)) continue
    return headOf(i)
  }
  return null
}

/** A review whose nearest earlier `implement` declared the evidence already standing (#1251): it read no diff. */
function wasACheck(outcomes: ReturnType<typeof stepOutcomesOf>, review: number): boolean {
  const at = outcomes.slice(0, review).findLastIndex((o) => o.step === 'implement')
  if (at < 0) return false
  return outcomes[at]!.actions.some(
    (a) => a.yields === 'commit' && a.result._tag === 'Completed' && a.result.outcome?._tag === 'AlreadyDone',
  )
}
