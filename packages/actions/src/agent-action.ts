/**
 * The agent action: a second agent, cold.
 *
 * This is the action experiment 001 was run to justify, and it earned its place.
 * Issue #58 in `nextloom-ai-admin` passed agent self-review, `verify.sh`, CI, a
 * full human read, and merged — and hours later the same agent filed three bugs
 * against its own merged code. A reviewer given only the issue and the diff
 * found all four known defects in a single finding, plus two nobody had found,
 * both still on `develop` and neither covered by any of ~300 issues.
 *
 * The claim being tested was that self-review after ~89 turns of committed
 * reasoning is not a second opinion. It is not.
 *
 * **Cold is the whole mechanism, and it is fragile.** The reviewer gets the
 * issue text, the diff and the worktree. It does not get the implementer's
 * plan, transcript, or session — and note that `sessionIdFor` is a *function of
 * the run id*, so handing this the run's own id would resume the implementer's
 * session and quietly destroy the only property that matters. It runs under its
 * own id for exactly that reason.
 *
 * Three things are fixed here rather than left to the recipe, because
 * experiment 001 measured each of them going wrong:
 *
 * **The severity rubric.** The reviewer rated silent data corruption — with two
 * actions returning success and an audit row that lies — as `major`. That is a
 * blocker. Left to judgement it will be under-rated again.
 *
 * **A finding needs a failure scenario.** An observation without one is an
 * opinion, and opinions are what made the old review queue unworkable.
 *
 * **Concurrency and check-then-write are named.** All four known defects were
 * that one shape. The experiment is explicit that this tests *the action as
 * designed* rather than a generic reviewer, so the checklist is part of the
 * action, not part of the configuration.
 *
 * A recipe's `prompt` is appended, never substituted. It can add what this
 * project cares about; it cannot remove the rubric — the same rule the recipe
 * follows everywhere else.
 *
 * **Adversarial verification is deliberately not here.** It was designed to
 * filter false positives, and the measured false-positive rate is zero: all
 * three findings in 001 were real. A filter with nothing to filter still costs
 * an agent call. Add it when false positives actually appear.
 *
 * **And the same action is what checks a fix**
 * ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md)).
 * A refusal buys an agent that is handed the findings, and then this runs again
 * on the head that agent produced — with `ActionContext.recheck` carrying the
 * findings it was given. Not a second kind of action: the rubric, the checklist
 * and the contract are the same, and the only addition is the question a fix
 * makes possible to ask wrongly — *does that sequence still produce that
 * outcome*, rather than *is that sentence still in my output*. See
 * `recheckBlock`.
 */
import { runtimeVersionOfEffect, type RunOutcome, type RunSandbox, type Runtime } from '@lingtai/agent'
import type { RunTrace } from '@lingtai/agent/run-log'
import {
  AskedQuestions,
  askedText,
  portFailureOf,
  type PortFailure,
  type RuntimeId,
  type Step,
  type TriageQuestion,
} from '@lingtai/domain'
import {
  composePrompt,
  REFUSED_ABOUT,
  REVIEW_ANSWER_JSON_SCHEMA,
  SEVERITIES,
  type PromptPart,
  type RefusedAbout,
  type Severity,
} from '@lingtai/domain'
import { Cause, Effect, Exit } from 'effect'

import {
  NEEDS_INPUT,
  liftPromise,
  recordedOr,
  redoParagraph,
  rerunId,
  type ActionPort,
  type ActionContext,
  type ActionFinding,
  type ActionResult,
  type ActionSpent,
} from './action.ts'
import { boundedEvidence } from './command.ts'
import { demoteOutsideDiff, demoteOutsideFix, hunksOf, type DiffHunks } from './diff-hunks.ts'

/**
 * **What a dispatch billed, attached once after every branch** (#494). The
 * runtime is the dispatched one and not a pass-wide default — `from-recipe.ts`'s
 * `dispatchDeps` swaps in the action's own runtime, so a `review:` or `design:`
 * declared with its own `agent:` bills under its own id.
 *
 * `usage: outcome.usage ?? []` because `RunSpent.usage` is required where
 * `RunOutcome.usage` is optional: a runtime that reported no tokens writes
 * `[]`, and `costUsd` is copied through as reported, `null` included, and
 * never defaulted to zero.
 */
export function spentOf(outcome: RunOutcome, runtime: Runtime): ActionSpent {
  return {
    runtime: runtime.capabilities.id,
    turns: outcome.turns,
    durationMs: outcome.durationMs,
    costUsd: outcome.costUsd,
    usage: outcome.usage ?? [],
  }
}

export interface AgentActionSpec {
  name: string
  /** The step this action is declared at, for the sandbox boundary recorded under it (#1164). Absent, `review` or `design`. */
  step?: Step
  /** Appended to the fixed brief. Adds concerns; cannot remove them. */
  prompt: string
  /**
   * The recipe's `model:`, handed to the runtime as-is — and **absent means the
   * runtime's own default**, so it is passed through absent rather than
   * resolved to a name here (`#245`, 0063 §2).
   *
   * Lingtai keeps no table of what each runtime defaults to: the runtime knows,
   * and a copy at this seam would be a second place for it to be wrong. Which
   * is also why it is not validated — the legal model names are the runtime's
   * to know, and a stale allowlist here would refuse a model that works.
   */
  model?: string
}

/**
 * What the caller found in the worktree after a review, and did about it
 * (`#587`): nothing, or it put the tree back and says what it found, or it
 * could not. Plain text, for the run log and `evidence`.
 */
export type RestoreAnswer =
  | { readonly untouched: true }
  | { readonly restored: string }
  | { readonly failed: string; readonly failure?: PortFailure }

/**
 * A diff and the two commits it was run between (#927). `from` and `to` are full
 * shas, resolved once **before** the diff ran, so the text and a reference to it
 * describe the same pair even if `HEAD` moves; null where either end could not be
 * resolved, and the diff is then written out rather than referenced.
 */
export interface DiffRead {
  readonly text: string
  readonly from: string | null
  readonly to: string | null
  /** The path the read left out (#1712): the attempt's acceptance cases, which are not the reviewer's. */
  readonly excluded?: string | readonly string[]
}

const readOf = (got: string | DiffRead): DiffRead =>
  typeof got === 'string' ? { text: got, from: null, to: null } : got

/**
 * The seeds directory an attempt began under and the directories in it that `design` named as the ticket's to
 * change (#1828, 0132 §7). `named` is empty where the design named none; the whole value is `null` where the
 * attempt has no verify block.
 */
export type DesignedSeeds =
  | { readonly dir: string; readonly named: readonly string[] }
  /** The attempt's verify block or stream could not be read: the list is unknown, which is not an empty one. */
  | { readonly unreadable: true }

export interface AgentActionDeps {
  runtime: Runtime
  /** The ticket, exactly as the implementer received it. Fetched lazily so a
   *  recipe without an agent action costs no API call. */
  issue: () => Promise<ReviewIssue>
  /** The diff under review, `base...head`. Supplied by the caller: the actions
   *  package does not know about git, and should not learn. */
  diff: (from?: string) => Promise<string | DiffRead>
  /**
   * What the head under review changed against the merge the base would have
   * made of `reviewed` alone (`git merge-tree --write-tree reviewed base`, #1274):
   * the resolution and later edits, without the base's commits. Empty text is an
   * empty delta — a clean merge nobody edited — not an unreadable one.
   */
  diffSinceMerge?: (reviewed: string, base: string) => Promise<string | DiffRead>
  /** What `fromSha..toSha` changed on each of `paths`, one entry per path (#594).
   *  Asked only of a review that follows a `base-moved` merge. A diff that could
   *  not be read is that path's `diff`, as text — it must not kill the review. */
  landed?: (moved: {
    paths: readonly string[]
    fromSha: string
    toSha: string
    conflicted?: readonly string[]
    branchSha?: string
  }) => Promise<LandedPath[]>
  /** The seeds the design named (#1828): the design prompt asks for the list and the review prompt names it. */
  designedSeeds?: () => Promise<DesignedSeeds | null>
  /**
   * Puts the development worktree back at `onSha`, clean, if the reviewer left
   * it otherwise (`#587`). Supplied by the caller for `diff`'s reason: git is
   * not this package's. **Required**, because an optional one that a path
   * leaves out restores nothing, silently. `createAgentAction` calls it after
   * every review; `createDraftAction` does not.
   */
  restore: (onSha: string) => Promise<RestoreAnswer>
  /** Rendered outside the worktree, like the implementer's. */
  settingsPath: string
  /**
   * The `sandbox` a run of this action is handed, or nothing for an unwrapped run (#1150). Asked with the run's own
   * id and cwd, when the run starts: the decision was made where `settingsPath` was written, and the two agree.
   */
  sandboxFor?: (
    runId: string,
    cwd: string,
    /** Which step and action this run is, for the boundary the conductor records under them (#1164). */
    keys: { readonly step: Step; readonly action: string; readonly runtime: string },
  ) => Effect.Effect<{ sandbox: RunSandbox } | Record<string, never>>
  /**
   * What the reviewer may spend, and what it is given.
   *
   * `diffBytes` is the recipe's `runtime.budget.diff`
   * ([0029](../../../doc/decisions-archive/0029-the-prompt-budget-is-the-recipes.md)),
   * and it was a constant here. Above it the diff is truncated rather than sent
   * whole: [experiment 001](../../../doc/experiments/001-cold-review-issue-58.md)'s
   * diff was 1391 lines across 6 files and fitted comfortably, and a diff far
   * past that is a work item that was scoped too large — which the compaction
   * counter already reports. Sending a megabyte to a reviewer produces a worse
   * review, not a better one.
   *
   * Required rather than defaulted, so the number has one home. How large a
   * diff is normal is a fact about a repository, not about reviewing.
   */
  limits: { turns?: number; wallMs: number; diffBytes: number; usd?: number }
}

/**
 * `AgentActionDeps` with `issue`, `diff`, `landed` and `restore` as Effects whose
 * error channel is `never` (#1043): a rejection is a defect. `runtime` stays a
 * promise. `settingsPath` and `limits` are read when the action runs.
 */
export interface AgentPortDeps {
  runtime: Runtime
  issue(): Effect.Effect<ReviewIssue>
  diff(from?: string): Effect.Effect<string | DiffRead>
  diffSinceMerge?(reviewed: string, base: string): Effect.Effect<string | DiffRead>
  landed?(moved: {
    paths: readonly string[]
    fromSha: string
    toSha: string
    conflicted?: readonly string[]
    branchSha?: string
  }): Effect.Effect<LandedPath[]>
  designedSeeds?(): Effect.Effect<DesignedSeeds | null>
  restore(onSha: string): Effect.Effect<RestoreAnswer>
  settingsPath: string
  sandboxFor?: AgentActionDeps['sandboxFor'] | undefined
  limits: AgentActionDeps['limits']
}

/**
 * Lifts the promise deps. Every key is written out, and `settingsPath` and
 * `limits` are getters delegating to `deps` — a spread would read them at build
 * time, before `admit` has written the settings (#370). An absent `landed` stays
 * absent.
 */
export const agentPortDepsFrom = (deps: AgentActionDeps): AgentPortDeps => {
  const lifted: { [K in keyof Required<AgentActionDeps>]: AgentPortDeps[K] } = {
    runtime: deps.runtime,
    issue: () => liftPromise(() => deps.issue()),
    diff: (from) => liftPromise(() => deps.diff(from)),
    diffSinceMerge:
      deps.diffSinceMerge === undefined
        ? undefined
        : (reviewed, base) =>
            liftPromise(() => (deps.diffSinceMerge as NonNullable<AgentActionDeps['diffSinceMerge']>)(reviewed, base)),
    landed:
      deps.landed === undefined
        ? undefined
        : (moved) => liftPromise(() => (deps.landed as NonNullable<AgentActionDeps['landed']>)(moved)),
    designedSeeds:
      deps.designedSeeds === undefined
        ? undefined
        : () => liftPromise(() => (deps.designedSeeds as NonNullable<AgentActionDeps['designedSeeds']>)()),
    restore: (onSha) => liftPromise(() => deps.restore(onSha)),
    get settingsPath() {
      return deps.settingsPath
    },
    get sandboxFor() {
      return deps.sandboxFor
    },
    get limits() {
      return deps.limits
    },
  }
  return lifted
}

const RUBRIC = `
Severity is not a judgement call. Use this rubric exactly.

- blocker — data is silently wrong, or lost, or a caller is told something
  succeeded when it did not. Silent corruption is a blocker even when it is
  rare, and *especially* when the system reports success and writes an audit
  record that disagrees with what happened. A race that can corrupt data is a
  blocker, not a major.
- major — a defect a user will hit in normal use, that is visible when it
  happens.
- minor — a real defect that is cosmetic, or so narrow it needs contrivance.

If you are between two levels, take the higher one.

A finding on a line this diff does not touch is recorded as a pre-existing
minor and buys no fix round, unless you fill \`reachableBecause\` with how this
diff makes that code reachable. Otherwise leave it null.`

const CHECKLIST = `
Look at these first. They are where the defects have actually been.

1. **Concurrency and check-then-write.** A SELECT that decides something and an
   UPDATE that acts on it, with nothing constraining the row in between. Ask
   whether the thing that was read is asserted in the write. Ask what a second
   writer does between the two. Ask whether the table is written by anything
   else.
2. **Failure paths that report success.** Two statements where the second can
   fail after the first has committed. What is the caller told? What does the
   audit trail say?
3. **Error states rendered as empty states.** A load that fails, sets null, and
   renders the same branch as "there is nothing here". What is the operator
   told, and what do they do next?
4. **Tests that assert less than they appear to.** A test whose name claims a
   behaviour and whose assertions would pass with that behaviour broken.`

/**
 * **The last thing the reviewer reads, not the middle of the prompt** (`#368`).
 * A cold reviewer answered in prose instead of the schema's shape twice before
 * this moved — once on a first review (`pass-77a96d6a`, `#368` attempt 1) and
 * once on a re-review (`#318` round 1) — and on both occasions this contract sat
 * above the recheck block and the diff rather than after them. The ticket's own
 * record is that the ordering is, at most, a contributing factor alongside
 * `outputSchema` (`#369`, sent as `outputSchema` at `:489`) and is not claimed as
 * the fix on its own. `buildReviewPrompt` appends it after the diff anyway,
 * because the model's last turn is the cheapest place to put a rule it must not
 * forget; do not move it back above the recheck block or the diff.
 */
const CONTRACT = `
Do not read other issues, run \`gh\`, or look at anything outside this worktree
and the diff above. Your value is that you do not know what anyone concluded.

Rules:
- **No failure scenario, no finding.** If you cannot write the concrete sequence
  that produces a wrong outcome, you do not have a finding, you have an opinion.
  Leave it out.
- **Say what your findings are about.** \`"lines"\` where this is the right
  change and part of it is wrong; \`"approach"\` where no edit to these lines
  would fix it, because the shape is wrong and it should be written again.
  \`approach\` restarts the ticket from the base; \`lines\` buys one round of
  fix-and-recheck on this diff — so answer \`approach\` only where that is
  true, never as a hedge. Answer \`null\` whenever you cannot say which of the
  two it is, and **always** where your findings list is empty: nothing is
  stopping the change, so there is nothing for the answer to be about.
- **Name the class where the same mistake could occur elsewhere.** Put a few
  words in \`class\` (for example \`a failed read treated as empty\`) and list in
  \`claim\` every place in **this diff** where it occurs. Answer \`null\` where
  the mistake is particular to the one line.
- Report findings only. Do not propose the fix — a remedy that differs from the
  one eventually taken is not a miss, and prescribing costs you attention you
  should spend finding.
- An empty findings list is a real answer.
- **Write a \`summary\` of the change** (markdown, inline code and emphasis only;
  \`null\` if you cannot). The first sentence is one clause, at most about
  twelve words or eighty characters, and does not open with a code name; then
  what changed where, and why. It describes the whole diff as it stands, not
  only a fix round's delta. It never affects your findings.`

/**
 * **What a reviewer asked to check evidence, not a diff, is told** (#1251, 0108 §21): each `## Done when`
 * item of the ticket as written, what the implementer says on the base satisfies it, and the base's sha to judge
 * them at. No ticket body, no diff and no head: the head can carry commits that will never land, so evidence that
 * holds only because of them is not "already on the base".
 */
export function alreadyDonePromptParts(
  spec: AgentActionSpec,
  check: { readonly baseSha: string; readonly items: readonly { readonly item: string; readonly evidence: string }[] },
): PromptPart[] {
  const items = check.items
    .map((i, n) => `### Item ${n + 1}\n\n**Done when:** ${i.item}\n\n**The implementer's evidence:** ${i.evidence}`)
    .join('\n\n')
  return [
    `You are checking a claim you did not make. An engineer says the work this ticket asks for is **already on the
base branch**, so nothing needs changing. For each \`## Done when\` item below they gave the evidence that satisfies
it. You have those items and that evidence, deliberately nothing else — no plan, no transcript, no diff.

## Where to look

Judge every item **at commit \`${check.baseSha}\`**, not at the checked-out head — the head can carry commits that
will never land. Read it with \`git show ${check.baseSha}:<path>\` and \`git grep <pattern> ${check.baseSha}\`, and
run nothing that changes the tree.

## The items

${items}

## What counts

An item is **met** only if what is on \`${check.baseSha}\` makes it true as written. Evidence that is missing, does not
exist at that commit, or satisfies the item only partly leaves it **unmet**. Do not take the evidence on trust: open
it.

Each unmet item is one finding at severity \`major\`. Put the Done-when item **word for word** in its
\`failureScenario\`, and say in \`claim\` what is missing at that commit. Met items are not findings.

## Your reading

Here \`summary\` is not a description of a change: it is **required**, and holds your reading of every item, one line
per item in order — the item, whether it is met at \`${check.baseSha}\`, and what you opened to know. A person who is
asked to confirm reads it, and nothing else of yours.

${spec.prompt ? `## Also for this project\n\n${spec.prompt}\n` : ''}## How to report
${CONTRACT}
`,
  ]
}

export interface ReviewIssue {
  ref: string
  title: string
  body: string
  /**
   * Where the claim recorded `body` (#927): the ticket stream and the version of
   * the `TicketClaimed` / `TicketContinued` that carries it. Present only when
   * that event holds exactly this string, which is what lets the prompt record a
   * reference instead of a copy.
   */
  bodyAt?: { stream: string; version: number }
}

/**
 * The block that makes a re-review a re-review
 * ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md) §2).
 *
 * **The reviewer and the fixer are both agents, and a fix that silences a
 * finding is not a fix.** Deleting the line, renaming the symbol or adding a
 * suppression all make a finding's text go away with the defect intact —
 * Goodhart, with a model at each end of the measure. So the question asked here
 * is deliberately not *is this finding still reported*: it is **does this
 * sequence still produce this outcome**, against a scenario quoted verbatim and
 * written before anybody knew what the fix would be.
 *
 * That last property is the whole guard, and it is why the scenario is quoted
 * rather than paraphrased: a criterion the fixer could have authored is not a
 * criterion. The three clauses about removal are there because removal is the
 * cheap way to pass — a capability deleted along with its defect is a scenario
 * that no longer *runs*, not one that no longer produces the outcome.
 */
function recheckBlock(findings: readonly ActionFinding[], deltaShown = false): string {
  const items = findings.map((f, i) => {
    const at = f.line === null ? f.file : `${f.file}:${f.line}`
    return [
      `${i + 1}. **${f.severity}** · ${at} — ${f.claim}`,
      '',
      '   Failure scenario, verbatim:',
      '',
      ...f.failureScenario.split('\n').map((line) => `   > ${line}`),
    ].join('\n')
  })

  return `## Scenarios that must no longer happen

An earlier version of this diff was refused for the findings below, and an agent
has since changed the code with the intention of addressing them. It was given
these scenarios and nothing else about the review.

${items.join('\n\n')}

For each one, walk the code as it now stands and answer the only question that
matters: **does that sequence still produce that outcome?**

- A scenario that is still reachable by *any* path is still a finding. Report it
  again, at the same severity or higher, with \`failureScenario\` the same quote
  as above — never narrowed to only the path that still survives, because a path
  dropped from it here is a path no later round is ever asked about again. Say
  what is still wrong, and through which path, in \`claim\`.
- **Code that was deleted, renamed, moved or suppressed is not, on its own, a
  fix.** If the behaviour the scenario describes can still be produced — through
  the new name, the new location, the remaining caller — the finding stands. If
  the capability was removed along with the defect, so that the sequence can no
  longer be performed at all, say so in a new finding: the caller has lost
  something it had.
- A scenario that genuinely can no longer produce its outcome is simply not
  reported. Do not say so, and do not argue with the finding that made it. Where
  every scenario above is closed and nothing else is wrong, the answer is an
  empty findings list — \`{"findings":[]}\` is as real an answer here as on a
  first review.${
    deltaShown
      ? ''
      : `

Then review the diff as it now stands for anything else, exactly as you would
have without this section. The fix is part of the diff and is not above review.`
  }`
}

/** What a fix round changed since the head the last review read (#671). */
export interface ReviewDelta {
  readonly fromSha: string
  readonly toSha: string
  readonly text: string
  /** The two shas are the ones the text was run between, so it may be referenced (#927). */
  readonly exact?: boolean
  /** What the delta is measured from: the fix round's change (default), or a base merge's resolution (#1274). */
  readonly since?: 'fix' | 'merge'
  /** For `since: 'merge'`: the paths both sides changed, which stay open for new findings. */
  readonly overlap?: readonly string[]
  /** The path the delta's read left out (#1712). */
  readonly excluded?: string | readonly string[]
}

const excludeOf = (excluded: string | readonly string[] | undefined) =>
  excluded === undefined ? {} : { exclude: typeof excluded === 'string' ? excluded : [...excluded] }

function deltaParts(delta: ReviewDelta, limitBytes: number): PromptPart[] {
  const clip = delta.text.length > limitBytes
  const clipped = clip ? `${delta.text.slice(0, limitBytes)}\n\n[diff truncated at ${limitBytes} bytes]` : delta.text
  const head =
    delta.since === 'merge'
      ? `## What the merge resolution changed

The base was merged into this branch after the last review read it. This section
is what the head changed against that merge as the base would have made it on
its own — the conflict resolution and later edits${delta.text.trim() === '' ? '; it is empty, so the merge needed no hand' : ''}.
The rest of the diff above was already reviewed. Look for **new** problems only
in what this section changed${
          (delta.overlap ?? []).length === 0
            ? ''
            : ` and in the files both sides changed:\n${(delta.overlap ?? []).map((p) => `- \`${p}\``).join('\n')}\n`
        }; a new finding anywhere else is demoted to a minor note.

\`\`\`diff
`
      : `## What the fix changed

\`${delta.fromSha.slice(0, 7)}..${delta.toSha.slice(0, 7)}\` is what changed since the last review read this diff. The
rest of the diff above was already reviewed. Look for **new** problems only in
what this section changed; the rest is context for that and for any scenario
above. A new finding outside these lines is demoted to a minor note.

\`\`\`diff
`
  const tail = `
\`\`\``
  const insert: PromptPart =
    delta.exact === true && !clip
      ? { text: clipped, ref: { _tag: 'Diff', from: delta.fromSha, to: delta.toSha, ...excludeOf(delta.excluded) } }
      : clipped
  return [head, insert, tail]
}

/** How many lines of what landed on the base the review is shown (#594). */
export const LANDED_DIFF_LINES = 400

/** What a landed ticket's title read gave: known, absent from this log, or a read that failed (#1121). */
export type LandedTitle = { readonly known: string } | { readonly none: true } | { readonly failed: string }

/** One first-parent commit that touched a conflicted path; `ticket` is set when its subject is a landing. */
export interface LandedCommit {
  readonly sha: string
  readonly subject: string
  readonly ticket?: { readonly n: number; readonly title: LandedTitle }
}

/** The commits read for a path, or the failure to read them, which is shown as text. */
export type LandedCommits = { readonly lines: readonly LandedCommit[] } | { readonly failed: string }

/** One path of the block: the base's diff, and for a conflicted path the commits and the branch's diff (#1121). */
export interface LandedPath {
  readonly path: string
  readonly diff: string
  readonly commits?: LandedCommits
  readonly branchDiff?: string
}

/** What the base moved over, as the block states it. */
export interface LandedMoved {
  readonly paths: readonly string[]
  readonly fromSha: string
  readonly toSha: string
  readonly conflicted?: readonly string[]
  readonly branchSha?: string
}

const commitLine = (c: LandedCommit): string => {
  const sha = `\`${c.sha.slice(0, 7)}\``
  if (c.ticket === undefined) return c.sha === '' ? `- ${c.subject}` : `- ${sha} ${c.subject}`
  const { n, title } = c.ticket
  if ('known' in title) return `- ${sha} #${n} — ${title.known}`
  if ('none' in title) return `- ${sha} #${n} (no title for #${n} in this log)`
  return `- ${sha} #${n} (title not read: ${title.failed})`
}

const NOT_SHOWN = '(not shown: past the cap)'

/**
 * The per-path sections of the block, under one budget (#594, #1121): for a block
 * with commits or branch sides, `capLines` bounds the whole rendered text, every
 * heading, label, fence, separator, commit line and diff line, notes included; a
 * #594 block (diffs only) counts diff lines alone, as it did. The
 * caller orders `per` (conflicted paths first); this does not sort. The path the
 * cap lands in is marked cut — with the section, for a path that has commits —
 * and every later section of it prints `(not shown: past the cap)`; every later
 * path is named as left out. A path without `commits` renders as #594 did.
 */
export function landedPathsSection(moved: LandedMoved, per: readonly LandedPath[], capLines: number): string {
  const range = (to: string | undefined) => `\`${moved.fromSha.slice(0, 7)}..${(to ?? '').slice(0, 7)}\``
  // A block of #594's kind (no commits, no branch side) keeps its old count: diff lines only.
  const counted = per.some((e) => e.commits !== undefined || e.branchDiff !== undefined)
  const cut: string[] = []
  const omitted: string[] = []
  const shown: string[] = []
  if (!counted) {
    let left = capLines
    for (const { path, diff } of per) {
      if (left <= 0) {
        omitted.push(path)
        continue
      }
      const lines = diff.replace(/\n$/, '').split('\n')
      const take = lines.slice(0, left)
      left -= take.length
      if (take.length < lines.length) cut.push(path)
      shown.push(`### ${path}\n\n\`\`\`diff\n${take.join('\n')}\n\`\`\``)
    }
  } else {
    // Every rendered line is charged: headings, labels, fences, blank separators and commit lines
    // (a multi-line detail is several). What is held back is the two note lines and a two-line
    // placeholder for each of the three sections a cut path can still owe.
    let left = capLines - 8
    const ENTRY_MIN = 6
    for (const entry of per) {
      if (left < ENTRY_MIN) {
        omitted.push(entry.path)
        continue
      }
      let cutIn: string | null = null
      const out: string[] = [`### ${entry.path}`]
      left -= out.length + (shown.length > 0 ? 1 : 0)
      const section = (label: string, head: string | null, body: readonly string[], fence: boolean) => {
        const overhead = 1 + (head === null ? 0 : 2) + (fence ? 2 : 0)
        if (cutIn !== null || left < overhead + 1) {
          cutIn ??= label
          out.push('', NOT_SHOWN)
          return
        }
        const take = body.slice(0, left - overhead)
        left -= overhead + take.length
        if (take.length < body.length) cutIn ??= label
        out.push('')
        if (head !== null) out.push(head, '')
        if (fence) out.push('```diff', ...take, '```')
        else out.push(...take)
      }
      const split = (text: string) => text.replace(/\n$/, '').split('\n')
      if (entry.commits !== undefined) {
        const c = entry.commits
        const lines =
          'failed' in c
            ? split(`[could not read the commits: ${c.failed}]`)
            : c.lines.length === 0
              ? [`(no first-parent commit in ${range(moved.toSha)} touched this path)`]
              : c.lines.flatMap((l) => split(commitLine(l)))
        section('commits', 'What landed here:', lines, false)
      }
      section('base diff', null, split(entry.diff), true)
      if (entry.branchDiff !== undefined) {
        const head = `What this branch did to it, ${range(moved.branchSha)}:`
        if (entry.branchDiff.trim() === '')
          section('branch diff', head, ['(this branch did not change this path)'], false)
        else section('branch diff', head, split(entry.branchDiff), true)
      }
      if (cutIn !== null) cut.push(entry.commits === undefined ? entry.path : `${entry.path} (cut in: ${cutIn})`)
      shown.push(out.join('\n'))
    }
  }
  const notes = [
    cut.length > 0 ? `Cut at ${capLines} lines: ${cut.join(', ')}.` : '',
    omitted.length > 0 ? `Left out, past the ${capLines}-line cap: ${omitted.join(', ')}.` : '',
  ].filter(Boolean)
  return `${shown.join('\n\n')}${notes.length > 0 ? `\n\n${notes.join(' ')}` : ''}`
}

/**
 * The section a review after a `base-moved` merge is shown (#594): every
 * overlapping path up front, then their diffs up to `capLines` lines, the path
 * the cap landed in marked cut and every path after it named as left out.
 */
export function landedOnBaseBlock(
  moved: LandedMoved,
  per: readonly LandedPath[],
  capLines: number = LANDED_DIFF_LINES,
): string {
  const section = landedPathsSection(moved, per, capLines)
  if (moved.conflicted !== undefined) {
    const marked = moved.conflicted
    return `## What landed on the base

The base moved and conflicted with this change, and a fix round merged it in by
resolving that conflict. The conflict was on: ${marked.join(', ')}. These paths were
changed on both sides: ${moved.paths.map((p) => (marked.includes(p) ? `${p} (conflicted)` : p)).join(', ')}.

What the base did to them, \`${moved.fromSha.slice(0, 7)}..${moved.toSha.slice(0, 7)}\` (the diff above is this
change against the base it was merged with, so none of this is in it):

${section}

Did the resolution drop or undo any of these base changes? Name each one that is not in the merged result, with the line on each side. Report what you find through the findings below.`
  }
  return `## What landed on the base

While this change was being built the base moved, and it has been merged in. These
paths were changed on both sides: ${moved.paths.join(', ')}.

What the base did to them, \`${moved.fromSha.slice(0, 7)}..${moved.toSha.slice(0, 7)}\` (the diff above is this
change against the base it was merged with, so none of this is in it):

${section}

Does what landed on the base change the behaviour this change relies on or alters? Name the line on each side. Report what you find through the findings below.`
}

/**
 * Whether `buildReviewPrompt` would cut this diff. One expression for the clip
 * and for the stop that precedes it (0108 §14), so the two cannot drift: the
 * limit is compared with `diff.length`, UTF-16 code units though the field says
 * bytes, and a diff of exactly `limit` is read whole.
 */
export function clippedAt(diff: string, limit: number): boolean {
  return diff.length > limit
}

export function buildReviewPrompt(
  spec: AgentActionSpec,
  issue: ReviewIssue,
  diff: string,
  limitBytes: number,
  recheck: readonly ActionFinding[] = [],
  landed = '',
  delta?: ReviewDelta,
  excluded?: string | readonly string[],
  seeds?: DesignedSeeds | null,
): string {
  return composePrompt(
    reviewPromptParts(
      spec,
      issue,
      { text: diff, ...(excluded === undefined ? {} : { excluded }) },
      limitBytes,
      recheck,
      landed,
      delta,
      seeds,
    ),
  ).handed
}

/**
 * What the reviewer is told about the seeds (#1828): the directories under `verify.seeds` that the design named as
 * this ticket's to change, and that any other change there is blocking. Nothing where the attempt has no seeds.
 */
function seedsReviewBlock(seeds: DesignedSeeds | null | undefined): string {
  if (seeds === null || seeds === undefined) return ''
  if ('unreadable' in seeds) {
    return `
The seeds the design named could not be read just now, so which seed changes the ticket calls for is unknown. Do not report a seed change as blocking on that ground alone; say in your answer that the list could not be read.
`
  }
  const where = `\`${seeds.dir}\``
  return seeds.named.length === 0
    ? `
The design named no seed under ${where} as this ticket's to change. A change under ${where} is one the ticket does not call for, and it is a blocking finding.
`
    : `
The design named these seeds under ${where} as this ticket's to change: ${seeds.named.map((n) => `\`${n}\``).join(', ')}. A change under ${where} that the ticket does not call for is a blocking finding.
`
}

/**
 * `buildReviewPrompt` as parts (#927): each verbatim insert of the ticket body
 * and of a diff is its own part, with the reference it may be recorded as, so the
 * record knows where each stood without ever searching the finished string. A
 * clipped diff is not verbatim and is a plain part. Concatenated, the parts are
 * byte-identical to what the string-returning form always returned.
 */
export function reviewPromptParts(
  spec: AgentActionSpec,
  issue: ReviewIssue,
  diff: {
    readonly text: string
    readonly from?: string | null
    readonly to?: string | null
    readonly excluded?: string | readonly string[]
  },
  limitBytes: number,
  recheck: readonly ActionFinding[] = [],
  landed = '',
  delta?: ReviewDelta,
  seeds?: DesignedSeeds | null,
): PromptPart[] {
  const clip = clippedAt(diff.text, limitBytes)
  const clipped = clip ? `${diff.text.slice(0, limitBytes)}\n\n[diff truncated at ${limitBytes} bytes]` : diff.text
  const body: PromptPart =
    issue.bodyAt === undefined
      ? issue.body
      : { text: issue.body, ref: { _tag: 'TicketBody', stream: issue.bodyAt.stream, version: issue.bodyAt.version } }
  const diffPart: PromptPart =
    !clip && diff.from != null && diff.to != null
      ? { text: clipped, ref: { _tag: 'Diff', from: diff.from, to: diff.to, ...excludeOf(diff.excluded) } }
      : clipped

  return [
    `You are reviewing a change you did not write. You have the ticket and the
diff, and deliberately nothing else — no plan, no transcript, no reasoning from
whoever wrote it. That is deliberate: this exists because self-review after a
long implementation is not a second opinion.

## The ticket

#${issue.ref} — ${issue.title}

`,
    body,
    `

## The checklist
${CHECKLIST}

## Severity
${RUBRIC}

${spec.prompt ? `## Also for this project\n\n${spec.prompt}\n` : ''}
${recheck.length > 0 ? `${recheckBlock(recheck, delta !== undefined)}\n\n` : ''}## The diff
${
  diff.excluded === undefined
    ? ''
    : `
The acceptance cases for this ticket, ${[diff.excluded]
        .flat()
        .map((p) => `\`${p}\``)
        .join(
          ' and ',
        )}, were written separately from the ticket. They are not in the diff below and they are not yours to review.
`
}${seedsReviewBlock(seeds)}
\`\`\`diff
`,
    diffPart,
    `
\`\`\`

`,
    ...(delta ? [...deltaParts(delta, limitBytes), '\n\n'] : []),
    `${landed ? `${landed}\n\n` : ''}## How to report
${CONTRACT}
`,
  ]
}

/** What either reading of an answer produces. Shared so both enforce one rule. */
interface ReadAnswer {
  findings: ActionFinding[]
  parsed: boolean
  /**
   * **What the reviewer said its refusal was about**, where it said one of the
   * two words, and absent otherwise (`#293`).
   *
   * Spread rather than set, so *it did not say* is an absent key here and stays
   * one all the way to `StepFailed`: the whole value of the field is the count
   * it makes possible, and a missing answer filled in with a default would be
   * counted as the default.
   */
  about?: RefusedAbout
  /** The reviewer's summary of the change, where it gave a non-empty string (0103 §3, #890). */
  summary?: string
}

/** How much of a summary is kept; the head, because the first sentence is the headline. */
const SUMMARY_LIMIT = 4000

/**
 * One answer's `findings` and `about`, off a JS value that is already an
 * object — `outcome.structured`, or a candidate `parseFindings` below has
 * already run `JSON.parse` on. Shared so a schema-constrained answer and one
 * recovered from prose enforce exactly the same rule: **a schema guarantees
 * the keys are present, not that `failureScenario` is non-empty**, so a
 * finding without one is dropped here regardless of which path produced the
 * object (`#369`).
 */
function normaliseAnswer(value: unknown): ReadAnswer {
  const list = (value as { findings?: unknown })?.findings
  if (!Array.isArray(list)) return { findings: [], parsed: false }

  const findings: ActionFinding[] = []
  for (const raw of list) {
    const f = raw as Partial<ActionFinding>
    // The rule from the prompt, enforced.
    if (!f?.claim || !f?.failureScenario) continue
    findings.push({
      file: String(f.file ?? '(unknown)'),
      line: typeof f.line === 'number' ? f.line : null,
      claim: String(f.claim),
      failureScenario: String(f.failureScenario),
      severity: isSeverity(f.severity)
        ? f.severity
        : // Unrecognised means the rubric was not followed, and the rubric
          // exists because severity ran *low*. Take the higher one — and
          // `SEVERITIES` is worst first, so the highest is its own head
          // rather than a name spelled again here.
          SEVERITIES[0],
      ...(typeof f.reachableBecause === 'string' && f.reachableBecause.trim() !== ''
        ? { reachableBecause: f.reachableBecause }
        : {}),
      ...(typeof f.class === 'string' && f.class.trim() !== '' ? { class: f.class.trim() } : {}),
    })
  }
  // The reviewer's own classification, taken only where it is one of the two
  // words and never repaired into one: a `severity` off the ladder is raised to
  // the worst because the rubric is a thing the reviewer was told, and there is
  // no equivalent safe direction here — `lines` and `approach` are opposite
  // answers, and inventing either would put a classification at this seam that
  // no reviewer made (0031 §1, `#223`'s own rule).
  const about = (value as { about?: unknown })?.about
  const rawSummary = (value as { summary?: unknown })?.summary
  const trimmed = typeof rawSummary === 'string' ? rawSummary.trim() : ''
  const summary = trimmed.length > SUMMARY_LIMIT ? `${trimmed.slice(0, SUMMARY_LIMIT).trimEnd()}…` : trimmed
  return {
    findings,
    parsed: true,
    ...(isRefusedAbout(about) ? { about } : {}),
    ...(summary === '' ? {} : { summary }),
  }
}

/**
 * The findings, from whatever the reviewer actually said in prose.
 *
 * **The fallback since `#369`, not the primary path.** The cold reviewer now
 * sends `REVIEW_ANSWER_JSON_SCHEMA` on every run, and a runtime that honours
 * the flag hands `createAgentAction` a parsed `outcome.structured`, read with
 * `normaliseAnswer` directly — no text, no search. This stays for a runtime
 * with no schema flag, and for Codex's own case: under a schema the model's
 * final message *is* the constrained JSON, but the adapter's own parse of it
 * can still fail, and the fallback is what reads `outcome.text` then.
 *
 * Defensive in the same way `parseResult` is, and for the same reason: a model
 * asked for JSON usually gives JSON, and the run where it does not must not
 * become a crash with no verdict.
 *
 * **Where the answer starts is not the first brace in it** (`#272`). It used to
 * be `indexOf("{")`, which is the *prose's* brace whenever the reviewer quoted
 * the code — and the more precisely it quoted, the likelier that was. `#262`'s
 * reviewer verified every citation in the diff, wrote
 * `` `StepPassed` = `{ending:"passed"}` `` on the way, answered `{"findings":[]}`
 * and had a clean review read as unreadable; a person waived it. So every brace
 * is a candidate, tried last first, because the object is what the answer *ends*
 * in. A truncated answer still parses at no position and is still refused: that
 * difference is the only thing the refusal below is for.
 */
export function parseFindings(text: string | null): ReadAnswer {
  if (!text) return { findings: [], parsed: false }

  const candidates: string[] = []
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/g) ?? []
  for (const block of fenced) candidates.push(block.replace(/```(?:json)?/g, '').replace(/```/g, ''))
  // Last brace first: the outer object's own `{` is reached after the braces
  // nested inside it, so `{"findings":[{…}]}` is not read as its last finding.
  for (let i = text.length - 1; i >= 0; i--) if (text[i] === '{') candidates.push(text.slice(i))
  candidates.push(text)

  for (const candidate of candidates) {
    let value: unknown
    try {
      value = JSON.parse(candidate.trim())
    } catch {
      continue
    }
    const result = normaliseAnswer(value)
    if (result.parsed) return result
  }

  return { findings: [], parsed: false }
}

/**
 * Blocker or major refuses. A minor is worth knowing and not worth stopping for.
 *
 * **This is one half of the bar, and a reducer is the other** (`#237`). What
 * refuses here is exactly what `backlogProjection`
 * (`packages/projector/src/backlog.ts`) does *not* file, and the two spell the
 * same `minor` in two packages that cannot see each other. `decideBacklog` in
 * `packages/conductor/src/backlog.ts` is that one comparison as a function, and
 * when a step reads the `backlog:` plugin **both** of these have to be handed
 * the recipe's value: wire the reducer alone and a `major` still fails the action
 * here, `StepFailed` is still emitted, the reducer never sees it, and a recipe
 * that said a major costs nothing has bought a fix round.
 *
 * The ladder is `SEVERITIES` and the bar is a position in it, so a severity
 * added to the enum lands on one side of this by arithmetic rather than by
 * being listed.
 */
const BAR: Severity = 'minor'
export function verdictFor(findings: readonly ActionFinding[]): 'passed' | 'failed' {
  const bar = SEVERITIES.indexOf(BAR)
  return findings.some((f) => SEVERITIES.indexOf(f.severity) < bar) ? 'failed' : 'passed'
}

/** Whether the reviewer's word is on the ladder at all. `SEVERITIES` is the ladder. */
function isSeverity(value: unknown): value is Severity {
  return (SEVERITIES as readonly unknown[]).includes(value)
}

/** Whether the reviewer said one of the two words. `REFUSED_ABOUT` is the pair. */
function isRefusedAbout(value: unknown): value is RefusedAbout {
  return (REFUSED_ABOUT as readonly unknown[]).includes(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function summarise(findings: readonly ActionFinding[]): string {
  if (findings.length === 0) return 'no findings'
  return findings.map((f) => `${f.severity} ${f.file}${f.line === null ? '' : `:${f.line}`} — ${f.claim}`).join('\n')
}

export function makeAgentAction(spec: AgentActionSpec, deps: AgentPortDeps): ActionPort {
  return {
    name: spec.name,
    kind: 'agent',
    yields: 'verdict',

    run: (context: ActionContext): Effect.Effect<ActionResult> =>
      Effect.gen(function* () {
        const moved = context.landedOnBase
        // **A check reads no diff** (#1251): `implement` declared the work already on the base, so the head
        // is the base and the diff is empty by definition — and an empty diff is passed unread just below.
        // The branch is taken before the diff is asked for, so evidence is never accepted for want of one.
        const check = context.alreadyDone
        // The seeds the design named (#1828), asked each time so a `design` continued since is the one read.
        const seeds = deps.designedSeeds === undefined ? null : yield* deps.designedSeeds()
        // No start: the port answers the merge-base with the base, wherever
        // anybody's base merge has put it (#937).
        const read = check === undefined ? readOf(yield* deps.diff()) : readOf('')
        const diff = read.text
        if (check === undefined && !diff.trim()) {
          // Nothing to review is not the same as nothing wrong, and saying so is
          // cheaper than an agent call that reads an empty diff.
          return { verdict: 'passed', evidence: 'the diff is empty; nothing to review', findings: [] }
        }

        // 0108 §14: a diff the reviewer would read only part of ends the review
        // before anything is paid — no ticket read, no dispatch, no spend. The
        // string measured is the one `buildReviewPrompt` clips below.
        //
        // Unless a person approved reading it clipped, for this head (#892): the
        // review then runs once on what `buildReviewPrompt` keeps, and says so.
        const overLimit = clippedAt(diff, deps.limits.diffBytes)
        const approvedClipped = overLimit && context.readClippedAt === context.onSha
        if (overLimit && !approvedClipped) {
          const size = diff.length
          const limit = deps.limits.diffBytes
          return {
            verdict: 'failed',
            evidence: `the diff is ${size} characters and the reviewer reads ${limit}; no reviewer was run`,
            findings: [],
            diffTooLarge: { size, limit },
          }
        }

        const issue: ReviewIssue = check === undefined ? yield* deps.issue() : { ref: '', title: '', body: '' }
        const recheck = check === undefined ? (context.recheck ?? []) : []
        // **Not** `context.runId`. The session id is derived from it, so reusing
        // it would resume the implementer's session and make this a warm review
        // wearing a cold review's name.
        //
        // A re-review gets an id of its own for the same reason *again*: a
        // second review that resumed the first one would be a reviewer asked
        // whether it still agrees with itself, which is the warm-review failure
        // experiment 001 measured, one level up (0038 §2).
        //
        // **So the commit is in it on every path, and not only when findings
        // travelled** (`#195`). This read `${context.runId}:review:${spec.name}`
        // whenever `recheck` was empty — which is every fix round bought by a
        // refusal that carried no findings, a red build or an unreadable answer.
        // Round 2 then handed Claude Code round 1's session id, and the binary
        // refuses one it has already been given: `Session ID ... is already in
        // use`, one second, no receipt, the round spent, the diff never read
        // (`pass-9e510ffc`, `ticket-lingtai-192`). **The crash was the lucky
        // outcome** — a runtime that resumed instead would have produced the
        // warm review the paragraph above exists to prevent, silently.
        //
        // A function of what the log already records — the run and the commit —
        // so a transcript is still findable from a verdict, which is
        // `sessionIdFor`'s whole reason. The head moves every round a fix is
        // bought for (`conduct.ts` only continues the loop when the fixer
        // committed), so the commit is what makes each round's review a
        // different reviewer.
        const reviewId = rerunId(
          check === undefined
            ? `${context.runId}:review:${spec.name}:${context.onSha.slice(0, 7)}`
            : // Its own id (#1251): the check is not the review of any head, and a later review must not resume it.
              `${context.runId}:check:${spec.name}:${check.baseSha.slice(0, 7)}`,
          context,
        )
        const landedBlock =
          check !== undefined || moved === undefined || deps.landed === undefined
            ? ''
            : landedOnBaseBlock(moved, yield* deps.landed(moved))
        // The fix's own delta (#671): only when a review of this pass has read an
        // earlier head. Anything unreadable falls back to a full review.
        let delta: ReviewDelta | undefined
        let deltaHunks: DiffHunks | undefined
        const merged = check === undefined ? context.mergedSinceReview : undefined
        if (merged !== undefined && context.reviewedSha === undefined) {
          // After a base merge (#1274): the delta is against the merge the base would have made alone.
          const baseline = deps.diffSinceMerge
          const deltaRead = yield* Effect.exit(
            Effect.gen(function* () {
              if (baseline === undefined) {
                context.log?.note('review', 'the merge baseline could not be built (no reader); this is a full review')
                return
              }
              const got = readOf(yield* baseline(merged.reviewed, merged.base))
              // Empty is an empty delta here — a clean merge nobody edited — not an unreadable one.
              const hunks = hunksOf(got.text)
              if (hunks === null) {
                context.log?.note('review', 'the merge baseline could not be built (unreadable); this is a full review')
                return
              }
              delta = {
                fromSha: got.from ?? merged.reviewed,
                toSha: got.to ?? context.onSha,
                text: got.text,
                since: 'merge',
                overlap: merged.overlap,
                ...(got.excluded === undefined ? {} : { excluded: got.excluded }),
              }
              deltaHunks = hunks
            }),
          )
          if (Exit.isFailure(deltaRead)) {
            context.log?.note(
              'review',
              `the merge baseline could not be built (${errorMessage(Cause.squash(deltaRead.cause))}); this is a full review`,
            )
          }
        } else if (check === undefined && context.reviewedSha !== undefined && context.reviewedSha !== context.onSha) {
          const reviewedSha = context.reviewedSha
          // Soft, as it was under a `try`: a rejected read is a defect now, so it is an `Exit` to read.
          const deltaRead = yield* Effect.exit(
            Effect.gen(function* () {
              const got = readOf(yield* deps.diff(reviewedSha))
              const text = got.text
              const hunks = text.trim() === '' ? null : hunksOf(text)
              if (hunks === null) {
                context.log?.note('review', 'the fix delta was empty or unreadable; this is a full review')
              } else {
                // The shas the diff was run between when it says them, so a reference and
                // the text name the same pair; otherwise the context's, written out.
                const exact = got.from !== null && got.to !== null
                delta = {
                  fromSha: got.from ?? reviewedSha,
                  toSha: got.to ?? context.onSha,
                  text,
                  exact,
                  ...(got.excluded === undefined ? {} : { excluded: got.excluded }),
                }
                deltaHunks = hunks
              }
            }),
          )
          if (Exit.isFailure(deltaRead)) {
            context.log?.note(
              'review',
              `the fix delta could not be read (${errorMessage(Cause.squash(deltaRead.cause))}); this is a full review`,
            )
          }
        }
        context.log?.note(
          'review',
          `${reviewId} · ${diff.length} bytes of diff` +
            (delta === undefined ? '' : ` · fix delta ${delta.text.length} bytes since ${delta.fromSha.slice(0, 7)}`) +
            (recheck.length > 0 ? ` · rechecking ${recheck.length} finding${recheck.length === 1 ? '' : 's'}` : '') +
            (moved === undefined ? '' : ` · base moved on ${moved.paths.length} paths`),
        )
        // The dispatch alone is interruptible. An interruption is read as an `Exit` here and
        // the restore below still runs, uninterruptibly, before it continues (#587).
        return yield* Effect.uninterruptibleMask((mask) =>
          Effect.gen(function* () {
            const dispatched = yield* Effect.exit(
              mask(
                Effect.gen(function* () {
                  const composed = recordedOr(
                    context,
                    spec.name,
                    composePrompt(
                      check === undefined
                        ? reviewPromptParts(
                            spec,
                            issue,
                            read,
                            deps.limits.diffBytes,
                            recheck,
                            landedBlock,
                            delta,
                            seeds,
                          )
                        : alreadyDonePromptParts(spec, check),
                    ),
                  )
                  const prompt = composed.handed
                  // Before the dispatch, so a reviewer that crashes still has its prompt on the log (#923).
                  if (context.prompted !== undefined) {
                    const version = yield* runtimeVersionOfEffect(deps.runtime, context.env, context.cwd)
                    yield* liftPromise(() => context.prompted?.(`review@${prompt.length}`, composed, version))
                  }
                  return yield* deps.runtime.run({
                    ...(context.signal === undefined ? {} : { signal: context.signal }),
                    runId: reviewId,
                    cwd: context.cwd,
                    prompt,
                    // The cold reviewer's own flag (`#369`): the only action that sends one.
                    // Each adapter turns it into the runtime's own way of forcing the shape
                    // — `claude-code.ts`'s `--json-schema`, `codex.ts`'s `--output-schema`.
                    // A schema sent to a runtime is held by `ANSWER_SCHEMAS` (domain `answer-schemas.ts`); add new ones there.
                    outputSchema: REVIEW_ANSWER_JSON_SCHEMA,
                    // The recipe's, or the key is not sent at all — `RunRequest.model` is
                    // optional and the adapter omits `--model` without it, which is what
                    // "the runtime's own default" means in the one place it has to be true.
                    ...(spec.model === undefined ? {} : { model: spec.model }),
                    settingsPath: deps.settingsPath,
                    ...(deps.sandboxFor === undefined
                      ? {}
                      : yield* deps.sandboxFor(reviewId, context.cwd, {
                          step: spec.step ?? 'review',
                          action: spec.name,
                          runtime: deps.runtime.capabilities.id,
                        })),
                    // Already tagged `<step>:<action>` by the pipeline (#153). The reviewer
                    // runs without the hook, so its tool calls are the stream's to write.
                    log: context.log,
                    traceTools: true,
                    env: context.env,
                    limits: deps.limits,
                  })
                }),
              ),
            )
            const outcome: RunOutcome | undefined = Exit.isSuccess(dispatched) ? dispatched.value : undefined
            const thrown: { error: unknown } | undefined = Exit.isFailure(dispatched)
              ? { error: Cause.squash(dispatched.cause) }
              : undefined

            // **Whatever the outcome — passed, refused, or thrown — the worktree goes
            // back** (`#587`). "Do not change it" is a sentence in the prompt; a
            // reviewer that edited a file or moved `HEAD` would hand the next fix
            // round a tree it did not leave, and the fixer's `git add -A` would
            // commit the leftovers as its own. Steps run one after another, so this
            // cannot overlap another step's use of the worktree.
            // The answer is read first (#1599): a restore that fails must not take the
            // verdict and the bill with it.
            const answered =
              thrown === undefined && outcome !== undefined
                ? {
                    ...reviewAnswer(
                      outcome,
                      deps.runtime.capabilities.id,
                      diff,
                      context.log,
                      deltaHunks,
                      recheck,
                      approvedClipped ? { read: deps.limits.diffBytes, of: diff.length } : undefined,
                      merged !== undefined && context.reviewedSha === undefined ? new Set(merged.overlap) : undefined,
                      check !== undefined,
                    ),
                    spent: spentOf(outcome, deps.runtime),
                  }
                : undefined
            // A restore that gives no answer is a failed restore, never a bare throw: a throw carries no
            // `restoreFailed`, so the conductor would redo the review from a head it never put right (#1585).
            // `Effect.suspend` puts the call itself under the handler: a native port whose `restore` throws
            // synchronously would otherwise throw before `catchCause` is attached.
            const restored: RestoreAnswer = yield* Effect.suspend(() => deps.restore(context.onSha)).pipe(
              Effect.catchCause((cause) => {
                // An interrupt carries no fields, so it never classifies.
                const classified = portFailureOf(Cause.squash(cause))
                return Effect.succeed<RestoreAnswer>({
                  failed: `the restore threw: ${errorMessage(Cause.squash(cause))}`,
                  ...(classified === null ? {} : { failure: classified }),
                })
              }),
            )
            let restoredNote: string | undefined
            if ('restored' in restored) {
              restoredNote = restored.restored
              context.log?.note('review', restoredNote)
            } else if ('failed' in restored) {
              const failure = `the worktree could not be restored to ${context.onSha.slice(0, 7)} after the review: ${restored.failed}`
              context.log?.note('review', failure)
              // A verdict exists: keep it, say the failure, and let the conductor reset
              // the tree before whatever runs next (#587, #1599).
              if (answered !== undefined)
                return {
                  ...answered,
                  evidence: boundedEvidence(`${answered.evidence}\n${failure}`),
                  restoreFailed: failure,
                  ...(restored.failure === undefined ? {} : { restoreFailure: restored.failure }),
                }
              // An interruption is not a crash, but it must not drop `restoreFailed` either: it is answered as
              // an abort that still carries it, so the conductor resets the tree before anything reads it.
              const interruptedOnly =
                thrown !== undefined && Exit.isFailure(dispatched) && Cause.hasInterruptsOnly(dispatched.cause)
              // No verdict, so the review did not finish (#1585): a crash that still carries `restoreFailed`, so the
              // conductor resets the tree (and refuses a redo it cannot put right) before another reviewer reads it.
              return {
                verdict: 'did-not-finish' as const,
                interrupted: interruptedOnly ? ('aborted' as const) : ('crash' as const),
                evidence: boundedEvidence(
                  `the ${spec.name} action ${interruptedOnly ? 'was interrupted' : 'threw'}: ${
                    thrown === undefined
                      ? failure
                      : `${failure} (the review had also thrown: ${errorMessage(thrown.error)})`
                  }`,
                ),
                findings: [],
                restoreFailed: failure,
                ...(restored.failure === undefined ? {} : { restoreFailure: restored.failure }),
              }
            }
            if (thrown !== undefined) {
              // An interruption goes on once the tree is back; there is no error to ride on.
              if (Exit.isFailure(dispatched) && Cause.hasInterruptsOnly(dispatched.cause))
                return yield* Effect.failCause(dispatched.cause)
              // The error is all a throwing review leaves on the log, so the
              // restoration rides on it; the original stays as the cause.
              if (restoredNote === undefined) throw thrown.error
              throw new Error(`${errorMessage(thrown.error)} (${restoredNote})`, { cause: thrown.error })
            }
            if (outcome === undefined) throw new Error('the review returned no outcome')

            const result = answered
            if (result === undefined) throw new Error('the review returned no outcome')
            // Appended after `reviewAnswer`, so `evidence`'s own shape is unchanged
            // and `verdict`, `findings` and `because` are not touched: a reviewer
            // that edited the tree has not refused the diff.
            return restoredNote === undefined
              ? result
              : { ...result, evidence: boundedEvidence(`${result.evidence}\n${restoredNote}`) }
          }),
        )
      }),
  }
}

/**
 * **Every branch `createAgentAction` can return, pulled out so `spent` can be
 * attached once after every one of them rather than copied into each**
 * (`#494`). Moved unchanged: the branches below are byte-for-byte what `run`
 * used to return directly, so `evidence`'s `(N turns · $X)` suffixes stay
 * exactly as they were.
 */
function reviewAnswer(
  outcome: RunOutcome,
  runtime: RuntimeId,
  diff: string,
  log: RunTrace | undefined,
  deltaHunks?: DiffHunks,
  recheck: readonly ActionFinding[] = [],
  clipped?: { readonly read: number; readonly of: number },
  keepPaths?: ReadonlySet<string>,
  /** A check of declared evidence (#1251): there is no diff, so no finding is demoted for lying outside one. */
  onEvidence = false,
): ActionResult {
  if (outcome.failure) {
    /**
     * A reviewer that never started has not reviewed anything, and saying
     * so is not the same as refusing the diff.
     *
     * [0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md) §1
     * was written for runs, because when it landed the only agent in a pass
     * was the implementer — the `agent` action existed and had never once run
     * (`d4fbd1a`). The second agent in a pass became reachable and met a
     * quota wall in its first afternoon, and the action turned it into a
     * failed verdict: a sentence about this diff, produced by a condition
     * that has nothing to do with any diff (`#133`).
     *
     * **The classification is the adapter's, not read again here.** `kind`
     * is `neverStarted`'s three checkable facts — at most the one turn the
     * runtime's own refusal counts as, zero cost, an error — and 0031 §1's whole point is that no reading of the
     * message may decide this. Re-deriving it from `outcome.turns` and
     * `outcome.costUsd` at this seam would give the classification a second
     * home, and the second home is where the two would drift: a receipt
     * that would not parse leaves turns at zero out of ignorance, which is
     * a crash and must stay one.
     */
    if (outcome.failure.kind === 'never-started') {
      return {
        verdict: 'never-ran',
        runtime,
        // The runtime's own words, whole. `conduct.ts` reads a reset time
        // out of them (0031 §4) and the board shows them as what they are:
        // evidence about the account, never about the diff.
        evidence: boundedEvidence(outcome.failure.detail),
        findings: [],
      }
    }
    /**
     * **The runtime forced the schema and could not make an answer fit it
     * after retrying** — `error_max_structured_output_retries`, Claude
     * Code's own silence under `--json-schema` (`#369`). The agent answered
     * something; the runtime is what dropped it, which is `unreadable` in
     * the same sense a reviewer whose prose would not parse is (`#279`),
     * answered the same way: `failed`, and it buys no round (0038 §2) —
     * never `did-not-finish`, which would reach `proposed` with the wrong
     * sentence and no `unreadable` for the log to count.
     */
    if (outcome.failure.kind === 'no-structured-answer') {
      return {
        verdict: 'failed',
        evidence: boundedEvidence(
          `the reviewer's runtime could not fit its answer to the schema: ${outcome.failure.detail}`,
        ),
        findings: [],
        unreadable: true,
      }
    }
    /**
     * **And a reviewer that *started* and did not finish has not reviewed
     * anything either** — [0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md) §1.
     *
     * The sentence below has said `the reviewer did not finish` since this
     * branch was written, and the verdict beside it said `failed` — which
     * is the verdict a reviewer that read the diff and refused it returns.
     * So the conductor bought a fix round, and on `pass-9e510ffc` an agent
     * was paid fourteen seconds to write *I'm not fixing anything this
     * round … the review never looked at the change* (`#196`). The
     * difference was real and lived only in this string, and a string is
     * not something `decideFix` or the board reads.
     *
     * **The whole branch, and not a second reading of `kind`.** Every
     * failure that is not `never-started` reaches here without a receipt:
     * a crash, a timeout, a turn budget spent without an answer, an abort.
     * None of them judged the diff, so none of them may buy an agent to
     * answer a judgement. Splitting `crash` out from its neighbours would
     * put a second classification at this seam, which is exactly what
     * 0031 §1 forbids — the adapter's `kind` is the answer, and what the
     * answer *costs* is the pipeline's (0057 §4).
     *
     * The runtime's own words stay in it, whole and prefixed, because the
     * prefix is what says they are about the machinery.
     */
    const cause = outcome.failure.kind
    return {
      verdict: 'did-not-finish',
      evidence: boundedEvidence(`the reviewer did not finish (${outcome.failure.kind}): ${outcome.failure.detail}`),
      findings: [],
      // Every kind that reaches here is one of the five `#466` added a
      // token for, except `no-commits` — a word this action never has
      // reason to report, since a reviewer commits nothing either way.
      ...(cause === 'no-commits' ? {} : { interrupted: cause }),
    }
  }

  // The runtime's own parse first, where it sent one — `outcome.structured`
  // is never missing a `findings` key, only ever absent, so there is no
  // second reading of it to fall back to on the way to `unreadable`
  // (`#369`). `parseFindings` runs only where the runtime answered in
  // prose instead.
  const { findings, parsed, about, summary } =
    outcome.structured !== undefined ? normaliseAnswer(outcome.structured) : parseFindings(outcome.text)
  if (!parsed) {
    /**
     * A reviewer whose answer cannot be read has not reviewed anything. The
     * alternative is a green action for a diff nobody assessed.
     *
     * **`unreadable` is the same fact in a word rather than in the sentence**
     * (`#279`). Both of the ways this returns `findings: []` — this branch and
     * a review that read the diff and had nothing to say — reached `proposed`
     * as the same shape, and `carriesACriterion` answered the only thing it
     * could: *nothing an agent could be held to*. `#269`'s third review said
     * four things, one of them a `major` with a failure scenario, and stopped
     * one closing brace short of valid JSON; the pass parked as though the
     * reviewer had held an opinion, and 61 turns and $8.97 went with it.
     *
     * It is still a `failed`, and it still buys nothing: an answer nobody can
     * read is not a criterion (0038 §2). What the flag changes is which
     * sentence a person is handed and what the log can be asked.
     */
    return {
      verdict: 'failed',
      evidence: boundedEvidence(`the reviewer's answer was not readable as findings:\n${outcome.text ?? ''}`),
      findings: [],
      unreadable: true,
    }
  }

  const hunks = onEvidence ? null : hunksOf(diff)
  if (hunks === null && !onEvidence) log?.note('review', 'the diff could not be read as hunks; no finding was demoted')
  // A finding that quotes a recheck scenario verbatim is a recheck, never demoted (#671).
  const scenarios = new Set(recheck.map((f) => f.failureScenario))
  const isRecheck = (f: ActionFinding): boolean => scenarios.has(f.failureScenario)
  const fresh = findings.filter((f) => !isRecheck(f))
  // With a delta the delta alone decides (#1283): a file a resolution reverted to the base is in the
  // delta and outside the whole diff, and the whole-diff check would demote it before this one saw it.
  const afterFix =
    deltaHunks !== undefined
      ? demoteOutsideFix(fresh, deltaHunks, keepPaths)
      : hunks === null
        ? fresh
        : demoteOutsideDiff(fresh, hunks, keepPaths)
  let at = 0
  const kept = findings.map((f) => (isRecheck(f) ? f : afterFix[at++]!))
  const verdict = verdictFor(kept)
  return {
    verdict,
    evidence: boundedEvidence(`${summarise(kept)}\n\n(${outcome.turns} turns)`),
    findings: kept,
    // On either verdict: a change that landed is one that passed (#890).
    ...(summary === undefined ? {} : { summary }),
    // Only a reading that was cut (#892): the first `read` characters of `of`.
    ...(clipped === undefined ? {} : { clipped }),
    /**
     * **The reviewer's own classification of its refusal, and only of a
     * refusal** (`#293`).
     *
     * On the `failed` verdict because that is the only thing there is to
     * classify: a review that passed refused nothing, so an `about` it
     * volunteered anyway is about a change that is going ahead, and
     * an accepted `Assessment` has no field for it. `#223`'s question is *of the reviews
     * that stopped a change, how many said the approach was wrong*, and a
     * denominator with passes in it does not answer it.
     *
     * Spread, so *the reviewer did not say* stays an absent key — the rule
     * this whole field is under.
     */
    ...(verdict === 'failed' && about !== undefined ? { about } : {}),
  }
}

/**
 * What a `design:` agent is told, and **the whole of it is the three things it
 * may answer** (0058 §3 and §3c, `#265`, `#294`).
 *
 * The reviewer's three fixed blocks are absent because none of them is about a
 * change that has not been written: there is no severity to rate, no finding to
 * hold to a failure scenario, and no diff to read. What is fixed here instead is
 * the one rule an empty answer depends on — *a design nobody needed is a design
 * you do not write* — because a model handed a ticket and asked for a document
 * will produce one for a typo fix, and that document is then in `implement`'s
 * prompt being worked from.
 *
 * **It is asked not to commit, and the asking is not what makes that safe.** This
 * runs in the worktree `implement` will run in, unhooked and writable, so there is
 * nothing here that *stops* a commit — and a prompt is not a guard, because the
 * agent that ignores it is the one a guard is for. What makes a design commit
 * harmless is one line in `firstDispatch` (`packages/conductor/src/conduct.ts`):
 * the receipt 0057 §2 asks for is measured against `startedAt`, the head *this*
 * agent found, rather than against `tree.baseSha`. Measured from the base, a
 * document committed here would have stood in for the implementer's receipt, and a
 * pass that wrote no code would have gone to `build` and `review` with
 * `RunProposedCompletion` naming the drafting agent's commit.
 *
 * So the paragraph in the prompt is there for the money rather than for the
 * correctness: a design agent that edits the tree is one whose turns went
 * somewhere the next agent will not read.
 *
 * **The three states, and the third is the one `#294` added.** Absent, empty and
 * a question: a document, *this change needs no design*, and *I cannot design
 * this until somebody answers X* — up to five of them in one fence since `#649`,
 * which is still one string and one wait. The first two were here from the day the step
 * was, and the block that teaches the third is written so it cannot eat the
 * second — a question is announced by a fence and by nothing else, because *the
 * common answer is silence* and a parse that read silence as a question would
 * stop every trivial ticket for a person.
 *
 * **And the bar between a question and a preference is in the prompt rather than
 * in the parse**, because no parse can tell them apart: *I would probably put it
 * in `x.ts`* and *the ticket asks for two incompatible things and does not say
 * which wins* are the same shape to a regular expression and opposite answers to
 * a reader. So the prompt states the test — *what would you have to be told* —
 * and `createDraftAction` takes the agent at its word, which is `parseFindings`'s
 * own rule about severity read the other way round (0031 §1).
 */
export function buildDesignPrompt(spec: AgentActionSpec, issue: ReviewIssue, seeds?: DesignedSeeds | null): string {
  return composePrompt(designPromptParts(spec, issue, seeds)).handed
}

const BODY_SLOT = '\u0000body\u0000'

/**
 * `buildDesignPrompt` as parts (#928), the way `reviewPromptParts` is: the ticket
 * body is a `TicketBody` part when the claim it was read from is known, so the
 * record points at it instead of copying it. Concatenated, the parts are the
 * string `buildDesignPrompt` returns. A body is never searched for: the template
 * is written once with a slot where the body goes and split at it, and a prompt
 * that cannot be split that way (a NUL in the recipe's own words) is one plain part.
 */
export function designPromptParts(
  spec: AgentActionSpec,
  issue: ReviewIssue,
  seeds?: DesignedSeeds | null,
): PromptPart[] {
  const pieces = designText(spec, { ...issue, body: BODY_SLOT }, seeds).split(BODY_SLOT)
  if (pieces.length !== 2) return [designText(spec, issue, seeds)]
  const body: PromptPart =
    issue.bodyAt === undefined
      ? issue.body
      : { text: issue.body, ref: { _tag: 'TicketBody', stream: issue.bodyAt.stream, version: issue.bodyAt.version } }
  return [pieces[0]!, body, pieces[1]!]
}

/**
 * The seeds paragraph of the design prompt (#1828). It also says the frontmatter alone is a complete answer, since
 * *reply with nothing* would otherwise drop the list from a ticket whose shape is obvious. Nothing where the
 * attempt has no seeds directory.
 */
function seedsDesignBlock(seeds: DesignedSeeds | null | undefined): string {
  if (seeds === null || seeds === undefined) return ''
  if ('unreadable' in seeds) {
    return `
**Seeds.** The acceptance seeds directory could not be read just now, and the agent that does the work may not
change the seeds. If this ticket changes or adds a seed directory, the note opens with a frontmatter block
\`seeds: [<dir>, …]\` naming each one by its bare directory name, and such a note is never empty.
`
  }
  const where = `\`${seeds.dir}\``
  return `
**Seeds.** The directories under ${where} are the acceptance seeds, and the agent that does the work may not
change them. If this ticket changes or adds a directory under ${where}, the note opens with a frontmatter block
naming each one by its bare directory name, so the agent is allowed exactly those:

\`\`\`
---
seeds: [pr-history, ticket]
---
\`\`\`

Such a note is never empty: the frontmatter alone is a complete answer, and it is the exception to replying with
nothing. A ticket that changes no seed has no such block.
`
}

function designText(spec: AgentActionSpec, issue: ReviewIssue, seeds?: DesignedSeeds | null): string {
  return `You are writing the design note for a change nobody has written yet. You
have the ticket and the worktree it will be made in, and nothing has been
committed. What you write is handed to the agent that does the work, beside the
ticket, and is the only thing it gets from you.

## The ticket

#${issue.ref} — ${issue.title}

${issue.body}

## What to write

The shape of the change: where it goes, what it touches, and the decision that
is not obvious from the ticket. Not the diff, and not a restatement of the
ticket — the agent reading this has the ticket too.

**Answering with nothing is a real answer, and it is the common one.** A change
whose shape is obvious from the ticket does not need a design, and a document
written anyway is a paragraph the implementing agent will work from instead of
from the issue. If this is one of those, reply with nothing at all.
${seedsDesignBlock(seeds)}
${ASKING_BLOCK}

Read whatever you need to in this worktree. **Do not change it**: do not edit a
file, do not run a command that writes one, and do not commit. The agent that
does the work runs in this same worktree after you and starts from what you
return, not from what you left behind — so anything you write here is turns
nobody reads.

Reply with the document and nothing else, or with the \`question\` block and
nothing else: no preamble, no summary of what you read, no offer to continue.
${spec.prompt ? `\n## Also for this project\n\n${spec.prompt}\n` : ''}`
}

/** The edges a ticket may leave undecided, and the same nine whether the brief asks or assumes. */
const EDGE_CHECKLIST = `- a read that fails;
- a process that restarts or dies halfway;
- two runs at once;
- a pause or a shutdown;
- a stale or disconnected page;
- a retry;
- a null or unknown value;
- when an action in a step is redone or skipped, what happens to the other actions in that step;
- the cost to every later change.`

/**
 * The form of *When the ticket cannot be designed as it stands* that may open the
 * fence (`#649`): up to five questions in one fence, which is still one string and
 * one `AgentQuestion` wait.
 */
const ASKING_BLOCK = `## When the ticket leaves an edge undecided

Before you write anything, check the ticket's edges against this list:

${EDGE_CHECKLIST}

A ticket with no \`## Edges\` section is not a question in itself: apply the list
to whatever the ticket says. Anything the body answers, or lists under
\`## Out of scope\`, is decided and is never asked.

**Ask only where two reasonable readings of the ticket would build different code
and the body does not say which.** Everything else is a design decision: make it,
and write it down in the document. A ticket whose edges are all decided passes
with no question, and answering with nothing stays the common answer. Asking
**stops the pass** and waits on a person, so a question asked too readily turns
every ticket into a wait.

To ask, reply with exactly this and nothing else — at most five questions, in one
fence, as a JSON array. Each question is one sentence (\`text\`) with two to four
\`answers\`, each saying what choosing it means for the code, and \`recommended\`
names the \`id\` of the answer you would choose. Every \`id\` is short and unique:

\`\`\`question
[
  {
    "id": "q1",
    "text": "the one thing somebody has to tell you, in a sentence",
    "answers": [
      { "id": "a", "text": "the reading you recommend — what building it means" },
      { "id": "b", "text": "the other reading — what building that means" }
    ],
    "recommended": "a"
  }
]
\`\`\`

**A question is not a doubt, and the bar is high.** *I would probably put it in
\`x.ts\`* is a design decision. *The ticket asks for two incompatible things and
does not say which wins* is a question. The test: if you cannot say what you would
have to be **told** before you could write the document, you do not have a
question — you have a preference, and the document is where preferences go. It
stops the pass: a person answers it, or decides the ticket, and you are never asked to decide in their place.`

/**
 * **What a design agent answered — and there are three of those, not two**
 * (`#294`).
 *
 * `parseFindings`'s opposite number and deliberately nothing like it in size: a
 * reviewer answers a list of structured things and this answers one of three
 * states, so the contract is a fence rather than a schema. **A question is
 * announced and a document is not**, which is the only arrangement that keeps the
 * state the step already had: *answering with nothing is a real answer, and it is
 * the common one* (`buildDesignPrompt`), so silence has to stay a document — an
 * announced document would make every unannounced empty answer ambiguous, and
 * `""` is the answer a typo fix gives.
 *
 * So the three are told apart by what the answer **is**:
 *
 * ```
 * ""                       the change needs no design          → a document, empty
 * anything else            the design                          → a document
 * a ```question fence      what somebody has to answer first   → a question, and
 *                          whatever stood before it            → its `draft`
 * ```
 *
 * **And the third state keeps what stood before the fence** (`#294`, the fix
 * round). The parse is lenient about *where* the fence is, so what precedes it is
 * whatever the agent wrote before it asked — one sentence where it could not
 * start, and **a finished design note where a model that had both a shape and a
 * doubt emitted both**, which is what the prompt teaching the fence makes likely.
 * Nothing about an answer tells those two apart and nothing needs to: both are
 * `draft`, and the one outcome that must not happen is the document an agent was
 * paid to write reaching no result, no event and nothing but a run log that is
 * deleted when the ticket lands (0034).
 *
 * **And `unreadable` is not a fourth state, it is the absence of one** (`#279`).
 * An answer that opened the fence and never closed it, or closed it around
 * nothing, has announced a question and not asked one — and the branch that does
 * not exist is the one where that silently becomes a document: a design note
 * reading ```` ```question ```` followed by the agent's real difficulty, handed to
 * `implement` as the shape of the change. That is `#279`'s failure in this step's
 * spelling, so it is refused in its own word rather than passed as an empty one.
 */
export type Drafted =
  | { readonly kind: 'document'; readonly document: string }
  | { readonly kind: 'question'; readonly questions: TriageQuestion[]; readonly draft: string }
  | { readonly kind: 'unreadable'; readonly answer: string }

/** The fence that announces a question, on its own line, and nothing else does. */
const OPENS_A_QUESTION = /^[ \t]*```question[ \t]*$/m
/** The fence that closes it. Any closing fence, because the block holds prose. */
const CLOSES_THE_FENCE = /^[ \t]*```[ \t]*$/m

/**
 * Which of the three a design agent's answer is. `Drafted` is the argument.
 *
 * Lenient about where the fence appears, for the reason `parseFindings` is
 * lenient about where the JSON is: a model that says *I cannot design this until*
 * and then opens the fence has asked a question, and refusing it over a preamble
 * would spend the turns and throw the answer away. **And the leniency costs
 * nothing, because what it skipped over comes back** — everything before the
 * fence is `draft`, whether that is one sentence of apology or the design note
 * itself, so no reading of *where the fence was* can lose text the agent wrote.
 * Strict about the fence itself, because that is the whole signal — an unclosed
 * one is `unreadable` rather than a document that begins with a code fence.
 */
export function parseDraft(text: string | null): Drafted {
  const answer = (text ?? '').trim()
  // Before the fence is looked for, because silence is a document and the common
  // one: a question is something the agent did, and it did nothing.
  if (answer === '') return { kind: 'document', document: '' }

  const opened = OPENS_A_QUESTION.exec(answer)
  if (opened === null) return { kind: 'document', document: answer }

  const inside = answer.slice(opened.index + opened[0].length)
  const closed = CLOSES_THE_FENCE.exec(inside)
  if (closed === null) return { kind: 'unreadable', answer }
  const body = inside.slice(0, closed.index).trim()
  if (body === '') return { kind: 'unreadable', answer }
  // A JSON array of `TriageQuestion` (#1253). What `JSON.parse` refuses, or what
  // is not one to five questions of two to four answers each, is never guessed at.
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return { kind: 'unreadable', answer }
  }
  const parsed = AskedQuestions.safeParse(json)
  if (!parsed.success) return { kind: 'unreadable', answer }
  // Everything before the fence, and it is not thrown away at any width: a
  // preamble and a whole design note are the same slice.
  return { kind: 'question', questions: parsed.data, draft: answer.slice(0, opened.index).trim() }
}

/**
 * **The `agent:` at `design`, and it drafts rather than judges** (0065 §4, `#265`).
 *
 * The same plugin key as the reviewer above and a different action, because the
 * two share nothing but a runtime: `createAgentAction` opens by asking for the
 * diff and returns `passed` when there is none, which at `design` is *every*
 * pass — nothing has been committed there — so a `design:` block built out of it
 * would resolve, be printed by `lingtai add`, be drawn on the board and never
 * dispatch anything. That is `#61` with a new spelling, and it is the case
 * [0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md) §5 says this
 * decision removes rather than one it may add. `actionsFromRecipe` is where the
 * step picks between them.
 *
 * **Five answers** (`attempt-steps.ts` before `#265`). A document — including the
 * empty one, which is `passed` and not a skip. A runtime that never started,
 * which is about the account and stands the conductor down (0031 §3). One that
 * started and left no receipt, which buys no round and stands the pass down
 * (0057 §2).
 *
 * **The fourth is `needs-input`, and until `#294` no runtime could reach it.**
 * 0058 §3c names `design` as one of the three steps that may end asking,
 * `nextOf` answers `Propose` for a refusal at `design`,
 * and `the-attempt.py` draws the fan — and this function had no branch that produced
 * the token, so a design agent that found the ticket unanswerable had one move:
 * write its doubts into the document and hand them to the implementer, which is
 * the shape the step exists to avoid. That is `#61`'s shape — decided, drawn,
 * routed for, and unreachable.
 *
 * **It arrives in the answer, same as `implement`'s does.** An implementer's
 * `asked` is its own answer too — `work-action.ts` turns `{asked}` into this
 * same token — and nothing about that path runs through the hook: the socket's
 * `RunAwaitingInput` is a note on the card, and the run carries on under it. What
 * still tells the two steps apart is `unhookedSettings` — the call the cold
 * reviewer gets — which a design agent runs and an implementer does not, because
 * a design agent is one question and one answer and hooking it would change what
 * the step *is* as well as what it can say. Its shape is `review`'s: an answer
 * the action parses (`parseDraft`).
 *
 * **The fifth is `unreadable`, and it is the one that must not be quiet**
 * (`#279`). An answer that announced a question and did not carry one is not an
 * empty document, and the difference is what reaches `implement`.
 *
 * There is no sixth: a design is not a judgement about a diff, there being no
 * diff, so `design` is not one of `REFUSING_STEPS` — which is why the `failed`
 * this returns for an unreadable answer arrives at the step as a `did-not-finish`
 * (`endingOf` in `run-attempt.ts`) and buys nothing, exactly as `#279` wants.
 */
export function makeDraftAction(spec: AgentActionSpec, deps: AgentPortDeps): ActionPort {
  return {
    name: spec.name,
    kind: 'agent',
    yields: 'design',

    run: (context: ActionContext): Effect.Effect<ActionResult> =>
      Effect.gen(function* () {
        const issue = yield* deps.issue()
        const seeds = deps.designedSeeds === undefined ? null : yield* deps.designedSeeds()
        // **Not** `context.runId`, for the reviewer's reason one function up: the
        // session id is derived from it, so reusing it would resume the
        // implementer's session — and here it would resume a session that has not
        // happened yet, which is the same mistake read backwards.
        const draftId = rerunId(`${context.runId}:design:${spec.name}`, context)
        context.log?.note('design', `${draftId} · drafting for #${issue.ref}`)
        // `context.again` is the pass's own reduce over its visits (`sentBackTo`),
        // and it is null on every way through — which is every pass but one a
        // judge sent back here.
        const composed = recordedOr(
          context,
          spec.name,
          composePrompt([
            // First, ahead of the brief's long parts (#1404); `withRedoParagraph` puts a recorded one there too.
            ...(context.redo === undefined ? [] : [`${redoParagraph(context.redo)}\n\n`]),
            ...designPromptParts(spec, issue, seeds),
          ]),
          context.redo === undefined ? undefined : redoParagraph(context.redo),
        )
        const prompt = composed.handed
        // The body is a reference where the claim it came from is known (#928).
        if (context.prompted !== undefined) {
          const version = yield* runtimeVersionOfEffect(deps.runtime, context.env, context.cwd)
          yield* liftPromise(() => context.prompted?.(`design@${prompt.length}`, composed, version))
        }
        const outcome = yield* deps.runtime.run({
          ...(context.signal === undefined ? {} : { signal: context.signal }),
          runId: draftId,
          cwd: context.cwd,
          prompt,
          ...(spec.model === undefined ? {} : { model: spec.model }),
          settingsPath: deps.settingsPath,
          ...(deps.sandboxFor === undefined
            ? {}
            : yield* deps.sandboxFor(draftId, context.cwd, {
                step: spec.step ?? 'design',
                action: spec.name,
                runtime: deps.runtime.capabilities.id,
              })),
          log: context.log,
          traceTools: true,
          env: context.env,
          limits: deps.limits,
        })

        return { ...draftAnswer(outcome, deps.runtime.capabilities.id), spent: spentOf(outcome, deps.runtime) }
      }),
  }
}

/**
 * **Every branch `createDraftAction` can return, pulled out for `spent`'s
 * sake** (`#494`) — `reviewAnswer`'s reason, one function up. Moved
 * unchanged.
 */
export function draftAnswer(outcome: RunOutcome, runtime: RuntimeId): ActionResult {
  if (outcome.failure) {
    // The adapter's classification and never a second reading of it
    // (0031 §1), exactly as the reviewer above: at most one turn, no cost
    // and an error is `never-started`, and everything else started.
    if (outcome.failure.kind === 'never-started') {
      return { verdict: 'never-ran', runtime, evidence: boundedEvidence(outcome.failure.detail), findings: [] }
    }
    const cause = outcome.failure.kind
    return {
      verdict: 'did-not-finish',
      evidence: boundedEvidence(`the design agent did not finish (${outcome.failure.kind}): ${outcome.failure.detail}`),
      findings: [],
      // The reviewer above carries the same two exclusions: a drafting
      // agent commits nothing, so `no-commits` never names what happened
      // here, and it carries no `outputSchema`, so neither does
      // `no-structured-answer`.
      ...(cause === 'no-commits' || cause === 'no-structured-answer' ? {} : { interrupted: cause }),
    }
  }

  const drafted = parseDraft(outcome.text)

  if (drafted.kind === 'question') {
    /**
     * **0058 §3c, reachable** (`#294`). `did-not-finish` and not `failed`: the
     * agent judged nothing, so no round is charged for the asking, and
     * `because` is what `nextOf` reads to send it to `proposed` —
     * where `BUILT_IN_FOR["needs-input"]` is null, so a person holds it with
     * the question unless a recipe declared a judge for the direction.
     *
     * **The question first on `evidence`, with no turn count spliced in.**
     * This string is three things at once: the sentence a person reads off the
     * card, the evidence a judge weighs, and — where the judge sends the pass
     * back here — `SentBack.asked`, which is quoted verbatim into the next
     * design prompt. A cost appended to it would be read back to an agent as
     * part of its own question. `createWorkAction` carries `asked` the same
     * bare way, and what the turns cost is on the run log.
     *
     * **And the draft rides with it, under a rule, where the agent wrote one**
     * (`#294`, the fix round). `WroteTheDesign` in `run-attempt.ts` is *only on a
     * pass* and `StepDidNotFinish` carries one field, so `evidence` is the one
     * channel a question's draft can reach both a person and the log through —
     * and a design note that reached neither would be in nothing but the run
     * log, which 0034 deletes when the ticket lands. The question leads because
     * the question is what has to be answered; the draft follows because an
     * agent that wrote one and asked anyway has told its reader, its judge and
     * the round it may buy something all three of them want. Absent, and not
     * an empty rule, where it asked and wrote nothing.
     */
    // The text is what a person, a judge and `SentBack.asked` read; `questions` is
    // the same asking in the shape a page can draw (#1253).
    const asked = askedText({ questions: drafted.questions })
    return {
      verdict: 'did-not-finish',
      because: NEEDS_INPUT,
      evidence: boundedEvidence(
        drafted.draft === '' ? asked : `${asked}\n\n---\n\nWhat it had written before it asked:\n\n${drafted.draft}`,
      ),
      findings: [],
      questions: drafted.questions,
    }
  }

  if (drafted.kind === 'unreadable') {
    /**
     * The reviewer's branch one function up, in this step's spelling
     * (`#279`): an announced question that was never asked is neither of the
     * two answers, and the branch that does not exist is the one where it
     * becomes a silently empty document — or worse, a document whose first
     * line is a fence and whose body is the difficulty the agent could not
     * state.
     *
     * `failed` and `unreadable: true` rather than a bare `did-not-finish`,
     * because the flag is what a log can be asked and a sentence is not. It
     * costs nothing extra: `design` does not refuse (`REFUSING_STEPS`), so
     * `endingOf` reports the step `did-not-finish` with no route to the
     * router, and the pass rests for a person carrying the answer.
     */
    return {
      verdict: 'failed',
      evidence: boundedEvidence(
        'the design agent announced a question and did not ask one — the `question` block was ' +
          `empty or never closed, so the answer is neither a design nor a question:\n${drafted.answer}`,
      ),
      findings: [],
      unreadable: true,
    }
  }

  const document = drafted.document
  return {
    verdict: 'passed',
    // The distinction the board wants and `implement` does not: an empty
    // document and a document are one brief to the agent — it works from
    // the issue either way — and two different things to a person reading
    // what this pass spent its turns on.
    evidence: boundedEvidence(
      (document === '' ? 'no design: this change needs none' : document) + `\n\n(${outcome.turns} turns)`,
    ),
    findings: [],
    document,
  }
}
