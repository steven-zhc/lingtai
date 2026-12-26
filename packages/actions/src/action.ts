/**
 * The action: one primitive, four kinds.
 *
 * Verification, code review and human approval look like three features. They
 * are one — **a named check that produces a verdict about a specific diff** —
 * and collapsing them is what makes "configure it for another project" a YAML
 * file rather than a patch. Adding a CI check, a second reviewer or a security
 * scan is a configuration line.
 *
 * **`onSha` is load-bearing.** A verdict is about a diff, not about a ticket.
 * Bind it to the commit and a force-push invalidates the approval by
 * arithmetic — `stepsOn()` in `@lingtai/domain` simply stops returning it. In
 * the old system approval was a label, and a label survives any amount of
 * rewriting.
 *
 * Six kinds of action produce a verdict — `run`, `agent`, `watch`, `human`,
 * `worktree`, `merge` — and all six are implemented. `run` and `human` need
 * nothing from the caller; `agent` needs a reviewer, `watch` needs the diff's
 * file list, `worktree` needs the cut and `merge` needs the lane, and
 * `conduct.ts` supplies all four. A kind whose dependency is missing is refused
 * by name rather than skipped — see `from-recipe.ts`. The pipeline, the events
 * and `onSha` are the same for all six.
 *
 * **`worktree` is the one that makes rather than judges**, and it is why
 * `ActionResult` carries a `head`: `admit` is where the tree is cut, so it is
 * where `onSha` gets a value at all
 * ([0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md) §2, `#268`).
 *
 * **`merge` is the one whose *no* is not the pipeline's**, and it is why
 * `ActionResult` carries a `because`: the lane's `conflict` and `verify-failed`
 * are directions a judge routes on, and every other refusal is *something the
 * recipe declared said no* (0065 §2, `#270`).
 *
 * `close` and `labels` are the other two kinds. They are effects rather than
 * verdicts, they only run at `end`, and they never reach this interface.
 */
import { taggedTrace, type RunTrace } from '@lingtai/agent/run-log'
import type {
  Action as DomainAction,
  Finding,
  Interrupted,
  Step,
  PayloadOf,
  RefusedAbout,
  SpentFor,
  ComposedPrompt,
  WaitId,
} from '@lingtai/domain'
import { disputedText, needsAPerson, portFailureOf } from '@lingtai/domain'
import type {
  AcceptanceNotPassed,
  BlockedLine,
  PortFailure,
  ImplementOutcome,
  ReviewedCases,
  TranslatedStep,
  RuntimeId,
  TriageQuestion,
} from '@lingtai/domain'
import { context as otelContext } from '@opentelemetry/api'
import { Cause, Deferred, Effect, Fiber } from 'effect'

import { inSpanEffect } from './spans.ts'

/**
 * `needs-approval` is a third outcome, not a flavour of failure.
 *
 * A `watch` action that sees a migration in the diff, and a `human` one, both end
 * the same way: nothing is wrong, and nothing may proceed until a person says
 * so. Reducing that into `failed` would put "the build is broken" on a card
 * whose build is fine, and reducing it into `passed` would merge it.
 *
 * **`never-ran` is a fourth outcome, and it is not a verdict at all.**
 *
 * An `agent` action whose agent never started — a quota, a signed-out runtime —
 * has judged nothing ([0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md)
 * §1, one layer up). It cannot pass, because a green action for a diff nobody
 * assessed is the thing `agent-action.ts` already refuses to emit; and it must
 * not fail, because a failure is a sentence about *this diff* produced by a
 * condition that has nothing to do with any diff (`#133`).
 *
 * What it means for the run is `conduct.ts`'s: the conductor stands down and
 * the item goes back to the queue, exactly as 0031 §3 decided for a run.
 *
 * **`did-not-finish` is a fifth, and it is the neighbour `never-ran` does not
 * cover** ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md)).
 *
 * An `agent` action that *started* and ended with no receipt — a crash, a
 * timeout, a turn budget spent without an answer — judged nothing either, and
 * for months it said so only inside the `evidence` string while returning
 * `failed`. So the conductor bought a fix round for it and an agent was paid to
 * answer a question nobody asked (`#196`). It is not `never-ran`, because that
 * stands the whole conductor down on the grounds that the wall is account-wide
 * (0031 §3) and a crash is local.
 *
 * What it costs is 0057 §2, and it is the pipeline's below: no fix round, and
 * the pass stops. **§4's retry is gone** (`#234`) — it reused the crashed
 * attempt's session id, so `claude` refused every one of them in zero seconds
 * having run nothing, and the log then said the action did not finish *twice*
 * when it had been tried once. 0057 §1–3 is what is kept, and it is the half
 * that works: this is not a refusal, it buys no round, and it stands the pass
 * down rather than the conductor.
 */
export type ActionVerdict = 'passed' | 'failed' | 'needs-approval' | 'never-ran' | 'did-not-finish' | 'waived'

/**
 * One finding, exactly as a reviewer reported it — `@lingtai/domain`'s own
 * `Finding`, and not a second interface. `ReviewAnswer` in that package is
 * built from the same type, so the schema a runtime is handed and the shape
 * this file reads cannot diverge (`#369`).
 */
export type ActionFinding = Finding

/**
 * The five causes an agent action may be cut off by — `Interrupted['cause']`
 * off `@lingtai/domain`'s own type, imported rather than mirrored: `@lingtai/domain`
 * is already a declared dependency of this package (`package.json`, and
 * `DomainAction` above is imported from it too), so there is no dependency
 * this file is avoiding by hand-copying the union. The five words stay 0120
 * §1's to redefine, and this alias is the only place that says so.
 */
export type InterruptedCause = Interrupted['cause']

/**
 * **What a dispatch billed, for the pipeline to turn into a `RunSpent`** —
 * `PayloadOf<'RunSpent'>` with `for` left off, because the action knows
 * neither its step nor its round and the pipeline knows both (#494).
 */
export type ActionSpent = Omit<PayloadOf<'RunSpent'>, 'for'>

interface ActionResultFields {
  /**
   * What the board shows. For a process action this is the log tail — enough to
   * act on without leaving the card, which is the whole point of the board.
   */
  evidence: string
  findings: ActionFinding[]
  /**
   * Beside `because: NEEDS_INPUT` from a `design` agent: what it asked, in triage's shape (#1253).
   * `evidence` carries the same questions as text (`askedText`), for every reader that wants a sentence.
   */
  questions?: TriageQuestion[]
  /**
   * Set by a `run:` whose sandbox would not wrap it (#1152): the command never started, so the failure is the
   * machine's and not a judgement about the diff. A kept run at `implement` must not turn it into a pass.
   */
  notWrapped?: true
  /**
   * Set beside `notWrapped` where the host lost the sandbox (`SandboxUnavailable`) or the run's decision was
   * `refused`: srt's sentence, or the decision's `why`. The conductor reads it into the step's outcome (#1157).
   */
  sandboxUnavailable?: string
  /** The restore after a review failed, with the sentence (#1599). */
  restoreFailed?: string
  /**
   * The restore's own failure, where the port classified it (#1690): read only where a step stopped on a tree
   * that could not be put back, and never to replace the verdict.
   */
  restoreFailure?: PortFailure
  /**
   * Set beside `verdict: 'failed'` where **the environment did not work** (#1648, 0108 §18): the `verify:`
   * action's cases would not run, or the pipeline's catch met a port failure that is `lasting`, or `unknown`
   * after its retry (#1689, 0108 §24). `said` is the sentence a person reads; `detail`, `retries` and `repair`
   * are the port failure's own words, retries and repair command. It judged nothing about the change, so it is
   * not a refusal that buys a round — the conductor reads it into `EnvironmentFailed` and a person is asked.
   */
  environment?: {
    said: string
    detail?: string
    retries?: number
    repair?: string | null
    /** A person's answer was refused (#1812): the person is told, and triage asks nothing of it. */
    answerRefused?: true
  }
  /**
   * Set beside `verdict: 'never-ran'` where what stopped the action is **this project's** (a person's pause, the
   * day's ceiling) and not the runtime's account (#1648): the item goes back to the queue, and no account is
   * locked, because every other project on that runtime is free to run.
   */
  projectLocked?: true
  /** The cold reviewer's summary of the change, where it wrote one (0103 §3, #890). */
  summary?: string
  /** Set when the reviewer read only the first `read` of `of` characters of an oversized diff, approved to (#892). */
  clipped?: { read: number; of: number }
  /** Set by `verify` on a pass that was not green (#1658): a `brief` ticket red after its rounds, or with no cases. */
  acceptance?: AcceptanceNotPassed
  /**
   * **Where this action left the worktree**, and absent on every kind that only
   * judged one (0065 §2, `#268`).
   *
   * Three actions produce it, each at a step with nothing before it to
   * disagree: the `worktree` kind, at `admit` (`#268`); the `agent:` at
   * `implement`, which is `createWorkAction`'s own commit (`#266`); and since
   * `#390` a `run:` written after it at the same step, `createKeptRunAction`'s.
   * It is on the result rather than inferred by the caller because the caller
   * runs no git: `LeftTheTreeAt` in `packages/conductor/src/run-attempt.ts` is the same
   * field one layer up, and the step that moved the tree is the only thing that
   * knows. `headFrom` there is what picks among more than one — *the last
   * result that has one wins* — so a `run:` after the agent commits over the
   * agent's own head, and one before it that found nothing to commit loses to
   * the agent's.
   *
   * It is not the head a verdict is *about* — that is `ActionContext.onSha`, and
   * for the `worktree` kind it is the base the pass arrived carrying.
   */
  head?: string
  /**
   * **Why this action said no, in its own machine-readable word** — and absent on
   * every kind whose *no* means nothing more than *no* (0065 §2, `#270`).
   *
   * The `merge` kind produces it at `merge`, and it is on the result rather than
   * derived by the caller because the caller runs no git: `conflict` and
   * `verify-failed` are the lane's own words, they are already on the log as
   * `RefusalReason`, and `directionOf` in `packages/conductor/src/run-attempt.ts` routes
   * on them. The pipeline knows only that *something the recipe declared refused*
   * and `endingOf` spells that `action-refused`, which is right for the other five
   * kinds and would lose the direction for this one.
   *
   * **And `NEEDS_INPUT`, on a `did-not-finish`, from the two `agent` actions that
   * can be asked a question** — `createWorkAction` when its agent stopped
   * mid-flight through the hook, and `createDraftAction` when its answer was a
   * question rather than a document (`#294`). Same rule, one ending along: *an
   * agent started and left no receipt* and *an agent asked something* are one
   * verdict, they cost different money, and the caller reads a field rather than
   * a sentence (0031 §1).
   *
   * **And that token goes no further than this file** (`#296`). It is what an
   * action says, and `runActionPipeline` is where it is read: a `did-not-finish`
   * carrying it leaves as `askedAt` and a `StepAsked`, so no caller above the
   * pipeline compares `because` to anything to learn where the pass goes.
   *
   * Never a substitute for `evidence`. That is the words a person reads (0043);
   * this is the token a judge reads, and 0058 §3c asks for both.
   */
  because?: string
  /**
   * **This action's answer could not be read at all** — absent on every kind that
   * has no answer to read, and on an `agent` whose answer parsed (`#279`).
   *
   * One kind produces it, the `agent` kind, and it is that kind's own parse
   * arriving where the decision is made — `parseFindings`'s `parsed` flag where a
   * reviewer answered, and `parseDraft`'s `unreadable` where a design agent
   * announced a question and asked none (`#294`). *Could not read it* and
   * *read it, it was empty* both left this interface as `findings: []`, so
   * `carriesACriterion` one layer up said *nothing an agent could be held to*
   * about an answer that had four findings in it and was one closing brace short
   * of valid JSON (`#269` attempt 3, $8.97). The sentence was true of what it was
   * handed and false about what happened, which is why it read as ordinary.
   *
   * Like `because`, it is a token rather than the prose: `evidence` has said *the
   * reviewer's answer was not readable as findings* since the branch was written,
   * and a sentence is not something a router reads.
   *
   * **It buys nothing.** An unreadable answer is not a criterion (0038 §2), so
   * what this changes is which sentence a person is shown and what the log says —
   * never whether a round is spent.
   */
  unreadable?: true
  /**
   * The diff was longer than the reviewer would read whole, so none was
   * dispatched (0108 §14). `size` is `diff.length` and `limit` the
   * `runtime.budget.diff` it was compared with, in the clip's own unit. The
   * result is `failed` with no findings, which is what `ReviewEmpty` is — this
   * field is how the conductor tells the two apart.
   */
  diffTooLarge?: { size: number; limit: number }
  /**
   * **Which of the two kinds of refusal this is, in the action's own word** —
   * `lines` or `approach` (`REFUSED_ABOUT`), and absent on every result that did
   * not classify one (`#293`, and `#223` is what it is for).
   *
   * One kind produces it, the `agent` kind, on a refusal: the reviewer answers
   * `about` beside its findings, `parseFindings` takes it only when it is one of
   * the two words, and this is where it arrives. It is a sibling of `unreadable`
   * in every way that matters — the adapter's own classification of its refusal,
   * a token rather than the prose, never re-derived by a caller from `evidence`
   * or from the findings' text (0031 §1).
   *
   * **It buys nothing and routes nothing, on purpose.** `#223` wants `lines` to
   * buy a fix round and `approach` to buy a restart, and the number that decides
   * whether that branch is worth having does not exist: five review refusals on
   * 2026-09-27/28 all looked like `lines` by eye. So the classification is
   * recorded and no pass reads it, and the branch is designed against a rate
   * rather than against a guess.
   *
   * **Absent is a third state and must stay one.** A reviewer that has not been
   * updated says nothing, and a seam that read that as `lines` would make the
   * count this field exists for a count of its own default.
   */
  about?: RefusedAbout
  /**
   * **The document a `design:` agent wrote** — absent on every kind that judged
   * something rather than producing one (0065 §2, `#265`).
   *
   * One action produces it — the `agent` kind at `design` — and it is on the
   * result rather than parsed back out of `evidence` because `evidence` is what
   * the board shows (0043), and a caller reading a document out of a display
   * string is the second reader of a sentence 0031 §1 exists to prevent. It is
   * the same shape `head` has at `admit`: the one action that *makes* the thing
   * the next step needs is the only thing that knows it, so it says so, and
   * `designFrom` in `packages/conductor/src/run-attempt.ts` carries it onto the step's
   * ending for `implement`'s brief to read.
   *
   * **`""` is a document and not an absence.** *The agent answered that this
   * change needs no design* and *nothing here drafts* are the same brief to
   * `implement` — it works from the issue either way (0058 §3) — so the empty
   * string is set rather than the key omitted, and the distinction that is worth
   * keeping is on `evidence`, where a person reads it.
   */
  document?: string
  /**
   * **The acceptance agent's reason for writing no cases** (#1676) — a `brief` ticket's only. A field and not a
   * result tag, so every switch over a `design` result is unchanged.
   */
  declined?: { reason: string }
  /**
   * **What the cases agent answered in a fix round bought by a red `verify:`** (#1714): the cases stand, or the
   * lines it changed and the sentence of the ticket behind each. Set only by the review mode of `acceptance:`.
   */
  reviewed?: ReviewedCases
  /** **The translation committed beside the cases**, sentence by step, as `cases.steps.json` holds it (0132 §2). */
  translated?: readonly TranslatedStep[]
  /**
   * **Where it kept that document** — absent where it kept it nowhere, which is
   * every action today (`#297`, 0066 §3).
   *
   * `document`'s other half and never its replacement: an action that makes
   * something large returns the thing, for whatever in the pass needs it, and a
   * string saying where the thing went, for the log. Nothing produces one yet —
   * the `agent:` at `design` writes no file — so this is the shape the first
   * destination plugin returns rather than a field with a reader.
   *
   * **Read only off the same result the document came from** (`designFrom` in
   * `packages/conductor/src/run-attempt.ts`). An action that reports a locator and no
   * document reports nothing: a location for a document nobody has is not a
   * fact about this pass, and pairing them across two results would be the
   * pipeline deciding which document a locator belongs to.
   *
   * Opaque here and everywhere above here — see `TheDesign.locator`.
   */
  locator?: string
  /**
   * **An agent action cut off mid-run, in the runtime's own word** — absent on
   * every result that is not a `did-not-finish` carrying one, which is every
   * result today that is not an agent's crash, timeout, abort or ceiling
   * (`#466`, 0120 §1's `Interrupted`).
   *
   * One of the four agent-dispatching actions sets it — the reviewer
   * (`createAgentAction`), the drafter (`createDraftAction`) and the work
   * action (`createWorkAction`, threaded through `WorkedAnswer.stopped`) —
   * each read off the runtime's own `failure.kind` once it has excluded
   * `never-started` (its own verdict) and, for the reviewer alone,
   * `no-structured-answer` (`failed`, not `did-not-finish`). A `did-not-finish`
   * with this absent is a crash the caller did not classify — `@lingtai/conductor`'s
   * `adapters.ts` reads that as `Interrupted{cause: 'crash'}` rather than
   * refusing, since every agent action it is asked about today sets this
   * field and the fallback is for a test literal that does not.
   */
  interrupted?: InterruptedCause
  /**
   * **What the agent declared** (0108 §21, #1250), carried on the work action's result: `Implemented`
   * on its `passed` with a `head`, and `AgentFailed`, `Disputed` or `Unclear` on a `did-not-finish`
   * (an `Unclear` may carry the `head` it left). The stored outcome is built from it, so a work-action
   * adapter must set it. Absent on every other action, including a kept `run:`'s own "nothing to commit".
   */
  declared?: ImplementOutcome
  /**
   * **The merge lane's own commit on the base branch** — absent on every
   * result but the lane's `passed` (`#466`). `evidence` has carried it since
   * `merge-action.ts` was written (`merged as ${sha.slice(0, 7)}`); this is the
   * same sha where a program needs it rather than a person, for
   * `Integration.Integrated.mergeSha`. Never `head`: that field is `headFrom`'s
   * own seam for `onSha` at `end`, and a merge commit is not where the
   * worktree the pass is still holding stands.
   */
  merged?: string
  /**
   * **The three fields a real conflict carries, on the result rather than
   * only on the log** (`#466`). Absent on every result but the merge lane's
   * own `conflict` refusal — `createMergeAction` sets it from
   * `LandAnswer.notMerged.conflict`, itself `IntegrateResult.conflict` off
   * `refuse`'s own call at `packages/repo/src/integrate.ts`.
   */
  conflict?: { paths: string[]; baseSha: string; headSha: string }
  /**
   * **What a `base-moved` refusal carries** (#593), threaded the way `conflict` is:
   * absent on every result but the lane's own `base-moved` refusal.
   */
  baseMoved?: { paths: string[]; fromSha: string; toSha: string }
  /**
   * **What this dispatch billed, on every branch a runtime returned a
   * `RunOutcome` for** (#494, 0110 §2). Absent means no process ran — the
   * empty-diff review and a `run`/`watch`/`human`/`worktree`/`merge`/`queue`
   * action all leave it unset, and so does a dispatch whose promise rejected:
   * the pipeline's own `catch` makes up a `failed` with nothing to bill.
   *
   * The reviewer and the designer set it beside every verdict they return,
   * never only the parsed one: a crash, a timeout, an unreadable answer and a
   * question all come from a call that still cost money, and `evidence`'s
   * prose has been the only record of that since the branch was written.
   */
  spent?: ActionSpent
}

/**
 * A `never-ran` result names the runtime that was dispatched and met the wall:
 * the account's lock (0126 §2) is that runtime's, and a result without one is a
 * type error rather than a default (#1011).
 */
export type ActionResult =
  | (ActionResultFields & { verdict: Exclude<ActionVerdict, 'never-ran'> })
  | (ActionResultFields & { verdict: 'never-ran'; runtime: RuntimeId })

/**
 * **What `design` made, as the step after it sees it** (`#297`, deciding what
 * [0066](../../../doc/decisions-archive/0066-a-large-answer-is-a-locator-on-the-log.md)
 * §3 and §9 left open).
 *
 * The answer is **both**. The document travels because 0066 §2's whole thesis
 * is that a smaller `implement` job can be done by a cheaper model, and it is
 * the document that makes the job smaller. The locator travels beside it
 * because §3 buys one and a fact the pass drops one step before the only step
 * that could use it is a fact worth nothing.
 *
 * ## The document is the source of truth; the locator is a pointer to a copy
 *
 * They can disagree — a plugin may have reformatted what it kept, a page may be
 * edited between the two steps — and the rule is that the one the pass made
 * wins. `implement`'s prompt renders `document` and fetches nothing
 * (`renderPrompt` in `packages/conductor/src/prompt.ts`), so the disagreement
 * costs nothing unless a plugin goes looking for it. That is the price of
 * carrying both, and it is written down rather than designed against: **there
 * is no machinery here that notices when the two differ.**
 *
 * ## A locator nothing at `implement` can read is not a failure
 *
 * `locator` is a string and only the plugin that wrote it reads it (0066 §4).
 * Nothing in `@lingtai/actions` or `@lingtai/conductor` parses it, matches on
 * it, or checks it against the plugin declared at the next step — so a
 * `confluence:` design with a file-reading `implement` is a legal recipe that
 * runs. A plugin that does not read locators does not recognise the string,
 * ignores it, and works from `document`, which is there either way; that is the
 * built-in dispatch, and it was every plugin at `implement` until `#301`.
 *
 * **So there is no pairing rule, and nothing for the recipe to refuse at
 * resolve time.** The two halves are independent by construction rather than by
 * a table somebody keeps current.
 *
 * **A plugin declared *to* read one is the other case, and it owns it** (0069
 * §4). `file-brief:` at `implement` reads what a `ticket:` kept, so a locator it
 * does not understand is an entry in the recipe that would otherwise buy
 * nothing and say so nowhere — `createFileBriefAction` reports it as a
 * `did-not-finish` naming the destination it expected. That is still not this
 * type learning a kind of locator: the recognising is inside the plugin, and
 * the recipe that pairs the wrong two resolves exactly as before.
 *
 * ## What the other reading would have cost
 *
 * The alternative is *only the locator travels*: every `implement` plugin,
 * including the default, reads the document back from wherever it went. One
 * source of truth for the text, and three costs. It makes a locator the plugin
 * cannot read a pass with **no design at all**, at run time, after the money —
 * which then needs the resolve-time pairing rule this one does not, and that
 * rule is the core learning which kinds of locator exist, which is the thing
 * §4 is written to prevent. It puts a network call inside a step that needs
 * none today. And it makes `design` unable to hand anything to `implement`
 * without a destination, so 0065 §4's *`design`'s default is nothing* stops
 * being free. This interface takes the duplication instead.
 *
 * ## Three facts, and they stay three
 *
 * Absent — `WroteTheDesign.design` unset — is *nothing at this step drafted*:
 * the nine other steps, and every recipe with no `design:`. `{ document: "" }`
 * is *the agent answered that this change needs none*. A `locator` beside a
 * document is *and here is where it was kept*. The key carries the first
 * distinction and the value carries the second, which is the rule
 * `ActionResult.document` already had; this widens it rather than changing it.
 */
export interface TheDesign {
  /**
   * The document itself, and `""` where the step answered that none was needed.
   * `implement` is briefed identically either way (0058 §3) and a person reading
   * the card is not.
   */
  readonly document: string
  /**
   * **Where the document was kept, in the words of whatever kept it** — absent
   * where nothing kept it, which is every pass today.
   *
   * A repository path from a `ticket:` plugin, a page URL from a `confluence:`
   * one, whatever the destination after that can read back. Not a union, not a
   * tagged shape, not a path type (0066 §4): the moment anything above the
   * plugin understands three kinds of locator, the fourth destination is a
   * change to the core rather than a plugin, and the extension point has
   * quietly closed.
   */
  readonly locator?: string
}

/**
 * **No design, and it is a document rather than an absence** — what `implement`
 * is handed where `design` drafted nothing or was never declared.
 *
 * One value for both, because they are one brief: a step that did not run and a
 * step that answered *this change needs none* both leave `implement` working
 * from the issue (0058 §3). The distinction between them is kept where it is
 * read — the absent key on `WroteTheDesign.design`, and `evidence`, where a
 * person sees it.
 */
export const NO_DESIGN: TheDesign = { document: '' }

/**
 * **The step asked a question, and a judge is what answers it** (0058 §3c).
 *
 * `ActionResult.because` spelled this on a `did-not-finish`, which is the one
 * ending that may reach the router: *an agent started and left no receipt* and
 * *an agent stopped to ask* are the same verdict and cost different money, and a
 * caller reading a field rather than a sentence is 0031 §1 again.
 *
 * It lives here rather than in `run-attempt.ts` because the action produces it and the
 * pass reads it, and a second definition of one token is the drift
 * `worktree-action.ts` names. `run-attempt.ts` re-exports this name.
 */
export const NEEDS_INPUT = 'needs-input'

/**
 * **Why a step is being run a second time** — or `null`, which is every visit on
 * the way through.
 *
 * The whole of what makes a re-run different from the first run when the round
 * was bought on a question or on what a step printed. An action that writes code
 * hands it to its agent beside the ticket — *you asked this, and the judge said
 * that*, or *`build` printed this* — and one that ignores it dispatches the brief
 * that produced the failure.
 *
 * It is computed from the visit list rather than remembered, in `run-attempt.ts`, and
 * arrives here because the agent buying the round is a plugin since `#266`.
 */
export interface SentBack {
  /** The judge's own words for why it sent the pass back here. */
  readonly why: string
  /** What this step asked the first time, where it asked anything. */
  readonly asked: string | null
  /** What the refusing step printed, where the round was not bought on a question. */
  readonly printed: { readonly step: Step; readonly detail: string; readonly because?: string } | null
  /**
   * The implementer's last message, where the round is bought on an `implement`
   * that committed nothing (#1198) — the only account the round's agent gets of
   * where the work stopped. `null` on every other route.
   */
  readonly said?: string | null
  /**
   * The fixer's message, where the round is bought on a later round the fixer
   * declined (#1199) and a judge overruled it. Exclusive with `said`.
   */
  readonly objection?: string | null
  /**
   * The round was bought by a red `verify:` (#1714): the cases agent reviews the cases after the fixer, in the same
   * round. A fact read off the arriving `build` visit, never the printed text.
   */
  readonly verifyRed?: true
}

/** What a step redone whole tells its agent (0108 §12, #1245): rendered by `redoParagraph`. */
export interface RedoNote {
  /** Why the step was interrupted, in a sentence. */
  readonly why: string
  /** The sha the step first started at in this attempt. */
  readonly startedAt: string
  /** `HEAD` after the reset: everything committed, WIP included. */
  readonly head: string
  /** The key of the body section that holds the answers to what this step asked (#1254): the step continues, it was not interrupted. */
  readonly answered?: string
  /** The answers all change the cases (#1812): the agent that gets this did not ask, and applies them alone. */
  readonly answeredCases?: true
  /** The cases agent has applied the answers that were its own (#1812); this run is the implementer's, alone. */
  readonly answeredAfterCases?: true
  /** The last 300 characters of a final message no outcome could be read from (#1398): quoted back with the block to end with. */
  readonly unread?: string
  /** Where a block was found in that message and refused (#1965): what it got wrong. The brief names it instead of asking for an `Implemented`. */
  readonly refused?: string
}

export interface ActionContext {
  runId: string
  /**
   * **A fix round a judge split by line** (#1825, 0108 §25): whose visit this is — the implementer's for the code's lines or
   * the cases agent's for the cases' — and the brief it was sent back with, which lists only that owner's lines. A round
   * with this set is never read off the visit list: the implementer's visit after the cases agent's has no routing visit
   * before it.
   */
  lineRound?: {
    readonly role: 'code' | 'cases'
    readonly again: SentBack
    /**
     * The judge's whole answer (#1827), every owner's lines: a `Disputed` in the implementer's visit may name only those whose
     * `cause` is `code`, by their acceptance-file `line`.
     */
    readonly lines?: readonly { readonly line: number; readonly cause: 'code' | 'cases' | 'tooling' | 'flaky' }[]
  }
  /**
   * **The run a judge asked for as a flake** (#1825, 0108 §25): the acceptance runs once in a fresh environment and its
   * answer is the verdict. A red is not run again, and a green is a pass: a judge is asked about one more run, and
   * another would be one nobody asked for. **Set for every build that is that run** — the redo a `rerun-cases` route makes
   * and the build a split round with a `flaky` line makes after its fix — so no route buys a pair where one was owed.
   */
  acceptanceOnce?: true
  /**
   * **The failed lines of this attempt's acceptance a judge read as the tooling's and a ticket was filed for** (#1826,
   * 0108 §25): a red use case whose every failing step is one of these sentences is not a red, and `verify` passes with an
   * `acceptance` record that names each. Matched by environment, use case, the case's own words and the sentence — never by line number: a cases round moves lines, and a same-titled case can slide onto a line a blocked one left.
   */
  blocked?: readonly BlockedLine[]
  /**
   * The head a person approved reviewing **clipped** (#892). The review action
   * skips its size stop only when this equals `onSha`, so a fix round's new head
   * is measured again. A fact about this run of the pipeline, as `recheck` is.
   */
  readClippedAt?: string
  /**
   * Records the prompt an agent action is about to hand `runtime.run` (#923),
   * before it does. The pipeline fills it in with the `for` its `RunSpent` will
   * carry, which the action does not know; absent where nothing records.
   */
  prompted?: (promptVersion: string, prompt: string | ComposedPrompt, runtimeVersion: string | null) => Promise<void>
  /**
   * **One model call inside a `verify:` cases run, appended the moment it is made** (#1648). The pipeline fills it
   * in beside `prompted`, from the same step, name and round, and the effect it returns has appended one
   * `RunSpent{for: Acceptance}` to the log when it completes — **not when the action ends**: a daemon killed
   * during a later call runs no finalizer, and a receipt held in memory until then is money spent and never
   * recorded. Absent where nothing bills. It never fails: a refused append is the pass's own and is re-raised once
   * the action's run is over.
   */
  spentAt?: (at: { useCase: string; line: number }, spent: ActionSpent) => Effect.Effect<void>
  /**
   * Appends one `AcceptanceLooked` for a `look:` the cases run reached (#1649). The pipeline fills it in beside
   * `spentAt`, from the same step, name and round. **Its refusal is the opposite of `spentAt`'s:** an observation
   * lost is not a red, so a refused append is returned as the sentence that says so (`null` when it landed) and
   * never raised as the pass's own. Absent where nothing records.
   */
  looked?: (look: AcceptanceLookedAt) => Effect.Effect<string | null>
  /** The commit this verdict is about, and the only thing that makes it stale. */
  onSha: string
  /**
   * **This visit is the Nth rerun in place of one a transient API error cut off** (0108 §12, #1201);
   * absent on any other. Every agent dispatch id carries it (`rerunId`), because Claude Code's session
   * id is derived from the dispatch id and a reused one is refused.
   */
  rerun?: number
  /**
   * **The prompt the cut-off run of `name` was handed, to be handed again** (0108 §11, #1205): a run an account
   * limit cut off is run again with its recorded brief, never one built afresh. Keyed by the action's name, so
   * an action before it in the step's list is not handed another's brief; stripped with `rerun`. `prompt` is null
   * where the recorded brief could not be put back: the action's identity as the rerun's target stands, and its
   * brief is built afresh.
   */
  recorded?: { readonly name: string; readonly prompt: string | null }
  /**
   * **This step is being run again whole, from the attempt's head** (0108 §12, #1245): why, the sha the step
   * first started at, and the head the worktree was reset to. An agent's brief ends with one paragraph from
   * it (`redoParagraph`); a `review` is handed none. Stripped once the first `agent` action of the step has
   * been handed it, so a later agent in the same step is briefed as on any visit.
   */
  redo?: RedoNote
  /**
   * Handed to the `acceptance` action when it runs beside the others at `implement` (#1752): resolves once they
   * have ended, `true` when every one passed. The cases are committed only on `true`, so their commit lands after
   * the implementer's last.
   */
  keepAfterOthers?: Effect.Effect<boolean>
  /**
   * What the fixer declared when it ended `Disputed` in a round bought by a red `verify:` (#1714), handed to the cases
   * agent that runs after it. Set by the pipeline on that one action's context.
   */
  disputed?: string
  /** The worktree. Actions run where the agent worked, never anywhere else. */
  cwd: string
  /**
   * The **agent's** environment, filtered exactly as the agent's was — and an
   * `agent` action is now the only kind that reads it.
   *
   * A `run:` action does not, since
   * [0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §1: it is
   * the extension point, its code is not trusted, and it gets the names the
   * recipe declared beside it and nothing else. Its environment therefore
   * belongs to the action rather than to the step, and lives on
   * `ProcessActionSpec`. This stays here because a cold reviewer is the core's own
   * agent runtime, not an extension.
   */
  env: Record<string, string>
  /**
   * Findings a **previous** version of this diff was refused for, and that an
   * agent has since been asked to make stop happening
   * ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md) §2).
   *
   * On the context rather than on a spec, because it is a fact about *this run
   * of the pipeline* exactly as `onSha` is: the same recipe, the same actions, a
   * head that moved and a question that has been asked once already. Absent on
   * the first pass, which is every pass before a fix.
   *
   * Only the `agent` kind reads it, and it is the acceptance contract rather
   * than context: each finding's `failureScenario` was written before anybody
   * knew what the fix would be, which is what makes it a criterion the fixer
   * could not author. A process action re-runs unchanged — a build does not need
   * to be told what the reviewer said.
   */
  recheck?: readonly ActionFinding[]
  /**
   * What landed on the base while this branch was being built, for the review
   * that follows a `base-moved` merge (#594): the paths both sides changed, the
   * fork point the refusal named, and the commit that was merged. Absent on every
   * pass that has not been through that route, and again after the next fix
   * round — a finding about the interaction travels on `recheck` from then on.
   * On the context for the same reason `recheck` is: a fact about this run.
   */
  landedOnBase?: {
    readonly paths: readonly string[]
    readonly fromSha: string
    readonly toSha: string
    /** Set when the base was merged in by resolving a conflict (#1120): the marked paths, within `paths`. */
    readonly conflicted?: readonly string[]
    /** The attempt's `HEAD` just before that merge (#1121): the branch side of the block. Absent when it is not known. */
    readonly branchSha?: string
  }
  /**
   * **The review runs on evidence, not on a diff** (#1251, 0108 §18, §21): `implement` declared the
   * work already on the base. The agent action reads no diff and is handed each `## Done when` item
   * the body carries, the evidence the implementer gave for it, and the base's sha to judge them at.
   * Absent on every review but the one an `already-done` route buys. A fact about this run.
   */
  alreadyDone?: {
    readonly baseSha: string
    readonly items: readonly { readonly item: string; readonly evidence: string }[]
  }
  /**
   * The merge the conductor started in the worktree before a conflict round's
   * agent began (#1120): `MERGE_HEAD` and the markers are standing. Replaced or
   * cleared by the next fix round or base merge. A fact about this run.
   */
  conflictMerge?: {
    readonly baseSha: string
    readonly fromSha: string
    readonly paths: readonly string[]
    /** The attempt's `HEAD` just before the merge (#1121). */
    readonly branchSha?: string
  }
  /**
   * The commit a `base-moved` merge brought in (#594). Unlike `landedOnBase` it
   * is not dropped by a fix round: the original cut stays an ancestor of `HEAD`,
   * so every later review's own diff is `mergedOnto...HEAD` or it would show the
   * base's changes as the branch's. Replaced by a later merge.
   */
  mergedOnto?: string
  /**
   * The head the last review in this pass read (#671). A review with this set
   * and different from `onSha` reviews what changed since, and rechecks the rest.
   */
  reviewedSha?: string
  /**
   * A review read `reviewed`, then the base was merged in (`base`) and no review has
   * read the merged head whole (#1274). Exclusive with `reviewedSha`. The review looks
   * for new problems in what the head changed against `merge-tree reviewed base`, and in
   * `overlap` — the files both sides changed.
   */
  mergedSinceReview?: { readonly reviewed: string; readonly base: string; readonly overlap: readonly string[] }
  /**
   * Which fix round this pipeline is judging — 0 before any fix was bought.
   * Only said on the run log, so a slow re-review reads as *round 2*.
   */
  round?: number
  /**
   * How many fix rounds are still on offer, counted by the same rule `offerFor` uses (#1658). Absent means some are
   * left: an unknown value is never a pass.
   */
  fixRoundsLeft?: number
  /**
   * Set on a `build` told to land (#1859): a `brief` ticket's red lands as *acceptance not passed* though fix rounds are left, as
   * it does once none is. The string is the dispute and the ruling the PR says under the red heading, `''` where there are none.
   * Never a pass on its own: `verify` still lands only a ticket it knows to be `brief`.
   */
  landing?: string
  /**
   * Which conflict resolution this pipeline is on — 0 before any was bought.
   * Counted apart from `round`, the way the recipe bounds them apart (0108 §8).
   */
  conflictRound?: number
  /**
   * The run's log ([0034](../../../doc/decisions-archive/0034-the-run-log.md), #153).
   *
   * `runActionPipeline` writes each action's start and end here under
   * `<step>:<action>`, and hands the action this same log **already tagged**,
   * so an `agent` action passes it to its runtime and every line its agent
   * writes is filed under the action it belongs to. A `run` or `watch` action has
   * no agent and writes nothing further. Absent, nothing is written.
   */
  /**
   * **What `design` drafted, and where it was kept** (`#266`, `#297`).
   *
   * On the context rather than on a spec for `recheck`'s reason: it is a fact
   * about *this run of the pipeline* and not about the action the recipe wrote.
   * `designOn` in `packages/conductor/src/run-attempt.ts` is what puts it here, off
   * the `design` step's own visit — so the one action that writes code reads what
   * the one action that writes a document produced, without either knowing the
   * other exists.
   *
   * **A type rather than a convention, since `#297`.** It was a bare `string`
   * and the three facts it carries lived in this docblock; they are
   * `TheDesign`'s now, which is what a plugin at `implement` reads them off —
   * and it is the same object `design`'s own plugin returned, so a second
   * destination joins without this line changing. `NO_DESIGN` is the empty one.
   *
   * **And advanced within a step by `runActionPipeline`, since `#300`.**
   * `designOn` answers off the last `design` *visit*, which is the right answer
   * at `implement` and is nothing at `design` itself — where the step is still
   * producing one. So the pipeline replaces it as each entry returns a document,
   * and that is what a destination plugin reads: a `ticket:` written after the
   * drafter keeps what the drafter made. The value is the one `designFrom` will
   * end the step with, because both read the last entry that carried a document.
   *
   * Absent is *no pipeline filled it in*, which is a context somebody built by
   * hand: `runStep` sets it on every verdicts pipeline it runs.
   */
  design?: TheDesign
  /**
   * **Why this step is being run a second time**, or `null` on the way through.
   *
   * `recheck`'s neighbour and not its duplicate: `recheck` is the findings a
   * round was bought on, and this is what the judge said and what the step asked
   * — the two shapes a round can be bought in that no finding carries.
   */
  again?: SentBack | null
  log?: RunTrace
  signal?: AbortSignal
}

export interface Action {
  readonly name: string
  /**
   * Which action shape produced it: `run`, `agent`, `watch`, `human`, `worktree`,
   * `queue`, `merge`, `file` or `file-brief`.
   */
  readonly kind:
    | 'run'
    | 'agent'
    | 'watch'
    | 'human'
    | 'worktree'
    | 'queue'
    | 'merge'
    | 'ticket'
    | 'file-brief'
    | 'verify'
    | 'acceptance'
  /**
   * **What this action yields to its step** (`#466`, 0120 §1) — the domain's
   * own seven, so a factory and `packages/conductor/src/adapters.ts`'s
   * `actionOf` cannot name two different words for one action. Set once, by
   * the factory, because the shape an action's result takes does not change
   * between runs.
   */
  readonly yields: DomainAction['yields']
  run(context: ActionContext): Promise<ActionResult>
}

/**
 * Emitted for every action, in order. **Since #502 (0120 phase 2) this is
 * `RunSpent` alone.** `StepStarted`/`StepEnded` belong to `run-attempt.ts`'s
 * `runStep`, not to the pipeline — it writes `StepStarted` once before the
 * pipeline runs and `StepEnded{outcome}` once after, from the `StepOutcome`
 * it already builds — so the five per-action terminal events this type used
 * to carry (`StepPassed`, `StepFailed`, `StepNeverRan`, `StepDidNotFinish`,
 * `StepAsked`) and the per-action `StepRequested`/`StepStarted` pair are
 * gone. `ApprovalRequested` is gone with them: a `signoff` action's live
 * `requested` rides on the `StepEnded` outcome itself now.
 */
/** What the `verify` action hands `looked`: the observation, before the pipeline adds the action, round and mode. */
export type AcceptanceLookedAt = Omit<PayloadOf<'AcceptanceLooked'>, 'mode' | 'action' | 'round'>

export type ActionEvent =
  /** What a `look:` in an acceptance cases saw (#1649). Appended by the `verify` action, an observation only. */
  | { type: 'AcceptanceLooked'; data: PayloadOf<'AcceptanceLooked'> }
  /** What a dispatch billed, on every branch that ran a process (#494). Never
   *  a step event's field: spend is `RunSpent` and nothing else (0110 §2). */
  | { type: 'RunSpent'; data: PayloadOf<'RunSpent'> }

export interface PipelineResult {
  /** True when every action passed. Never true when one is waiting on a person. */
  ok: boolean
  /** The action that failed, when one did. */
  failedAt: string | null
  /** The action waiting on a person, when one is. */
  heldAt: string | null
  /**
   * The action whose agent never started, when one did not — with the runtime's
   * own words, because they are the only evidence there is and 0031 §4 reads a
   * reset time back out of them.
   *
   * Null on every ordinary pipeline, including a failing one: this is the
   * ending that is about the account rather than about the diff, and the caller
   * has to be able to tell them apart without reading a sentence.
   */
  neverRanAt: { action: string; detail: string; runtime: RuntimeId; projectLocked?: true } | null
  /**
   * The action whose agent started and did not finish
   * ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md) §1).
   *
   * Its own field for the same reason `neverRanAt` is one: this ending buys no
   * fix round (§2) and does not stand the conductor down (§3), and a caller
   * that had to read `evidence` to tell it from a refusal would be the second
   * reader of a sentence that 0031 §1 exists to prevent.
   */
  didNotFinishAt: {
    action: string
    detail: string
    because?: string
    environment?: NonNullable<ActionResult['environment']>
  } | null
  /**
   * The action whose agent **stopped and asked something** (0058 §3c) — and
   * `didNotFinishAt`'s sibling rather than a flavour of it, since `#296`.
   *
   * One verdict produces both (`did-not-finish`) and the two cost the same
   * nothing, so 0057 grouped them; what separates them is where the pass goes,
   * and until this field that fact was `didNotFinishAt.because === NEEDS_INPUT`
   * — a control-flow decision read out of a string any of four call sites could
   * misspell without the compiler noticing. The comparison is made here, once,
   * in the file that owns the token, and every reader above this one reads a
   * field.
   *
   * No `because`: *it asked* is the whole reason, where `didNotFinishAt` carries
   * a word for each of the several unlike things that end that way.
   */
  askedAt: { action: string; detail: string; questions?: TriageQuestion[] } | null
  /**
   * Every verdict, with the findings behind it.
   *
   * `findings` is carried here rather than left on the `StepFailed` event
   * because the caller acts on it: a refusal with findings buys a fixing agent
   * (0038 §1), and reading the log back to discover what the action it just ran
   * said would be a second source of truth for the same sentence.
   */
  results: {
    action: string
    verdict: ActionVerdict
    evidence: string
    findings: ActionFinding[]
    /** `ActionResult.questions`. */
    questions?: TriageQuestion[]
    /** The reviewer's summary of the change, where it wrote one. `ActionResult.summary`. */
    summary?: string
    /** That the host lost the sandbox, with the sentence (#1157). `ActionResult.sandboxUnavailable`. */
    sandboxUnavailable?: string
    restoreFailed?: string
    restoreFailure?: PortFailure
    /** That the environment did not work, with the sentence and a port failure's fields. `ActionResult.environment`. */
    environment?: NonNullable<ActionResult['environment']>
    /** `ActionResult.projectLocked`. */
    projectLocked?: true
    /** `ActionResult.clipped`. */
    clipped?: { read: number; of: number }
    /** `ActionResult.acceptance`. */
    acceptance?: AcceptanceNotPassed
    /** Where the action left the worktree, where it moved it. `ActionResult.head`. */
    head?: string
    /** Its own word for why it said no, where it has one. `ActionResult.because`. */
    because?: string
    /** That its answer could not be read, where it had one. `ActionResult.unreadable`. */
    unreadable?: true
    /** That no reviewer was dispatched because the diff was too large. `ActionResult.diffTooLarge`. */
    diffTooLarge?: { size: number; limit: number }
    /** Which kind of refusal it said this was, where it said. `ActionResult.about`. */
    about?: RefusedAbout
    /** The document it wrote, where it wrote one. `ActionResult.document`. */
    document?: string
    /** Why no acceptance cases were written. `ActionResult.declined`. */
    declined?: { reason: string }
    /** What the cases agent answered in a verify round. `ActionResult.reviewed`. */
    reviewed?: ReviewedCases
    /** The translation it committed beside the cases. `ActionResult.translated`. */
    translated?: readonly TranslatedStep[]
    /** Where it kept that document, where it kept it. `ActionResult.locator`. */
    locator?: string
    /** How an agent action was cut off, where one was. `ActionResult.interrupted`. */
    interrupted?: InterruptedCause
    /** What the agent declared, `Implemented` included. `ActionResult.declared`. */
    declared?: ImplementOutcome
    /** The three fields a real conflict carries, where the lane refused with one. `ActionResult.conflict`. */
    conflict?: { paths: string[]; baseSha: string; headSha: string }
    /** The files and shas of a base that moved on the branch's own, where the lane refused with that. `ActionResult.baseMoved`. */
    baseMoved?: { paths: string[]; fromSha: string; toSha: string }
    /** The merge lane's own commit, where it landed one. `ActionResult.merged`. */
    merged?: string
    /** Set only on `verdict: 'waived'` — the wait an approval waived this action in (#465, 0120 §6). */
    waitId?: WaitId
  }[]
  /** Actions never reached because an earlier one failed or is waiting. */
  skipped: string[]
  /**
   * What an action that ran beside the others said when the others did not pass and its answer was set aside (#1752).
   * Not in `results`, because it must not be the step's deciding action; named so that the outcome says what the
   * action said instead of recording it as never reached with nothing.
   */
  setAside?: PipelineResult['results']
}

export interface PipelineOptions {
  /** Which of the ten steps this pipeline is. Stamped on every verdict. */
  step: Step
  actions: readonly Action[]
  context: ActionContext
  /**
   * Called for every event, in order, before the next action starts.
   *
   * The pipeline does not touch the store itself: an action that ran but whose
   * verdict was never recorded is the failure this design exists to remove, and
   * keeping the append in one place makes that impossible to forget.
   */
  emit: (event: ActionEvent) => Promise<void> | void
  /**
   * Records the prompt an agent action handed `runtime.run` (#923), tagged with
   * the `for` that action's `RunSpent` carries. **Apart from `emit` on purpose**:
   * `emit` is the pass's own append, whose refusal re-raises the pass, and a
   * prompt that could not be recorded must not stop the dispatch. Must not reject.
   */
  recordPrompt?: (call: {
    for: SpentFor
    /** The calling action's `kind`: the attempt reducer must not read another action's prompt as the implementer's (#1752). */
    actionKind: string
    promptVersion: string
    runtimeVersion: string | null
    prompt: string | ComposedPrompt
  }) => Promise<void>
  /**
   * Every approval that has waived one of this step's declared actions, by
   * name (#465, 0120 §6) — **the first action with each name, and that one
   * alone**: a second entry declared under the same name still runs, and a
   * name this list does not carry runs too.
   *
   * **A list, not one entry, since this file's own blocker finding**: a step
   * whose actions each stop the pass on their own cannot be got past one
   * approval at a time — the first approval waives one and the second
   * action stops the pass again, and the continuation that answers *that*
   * wait remembers only the second, so the first runs again unwaived and
   * refuses again. `AttemptOptions.from`'s own caller (`run-attempt.ts`) is what
   * accumulates every waiver this item's approvals have ever granted at this
   * step, not only the latest.
   *
   * Each waived action is never called. Its result is `Waived{waitId}`,
   * which `cleared()` (`@lingtai/domain`) counts as passing for every
   * `yields`, and every action after it in the step's list runs as it would
   * have.
   */
  waived?: readonly { readonly name: string; readonly waitId: WaitId }[]
  /**
   * Actions that already completed on this head and are **kept rather than run
   * again** (#892): a clipped review that passed, when a later approval on the
   * same head (a human signoff) resumes the step. Re-dispatching it would reuse
   * its deterministic session id, which the runtime refuses. The first action
   * with each name consumes the entry, as `waived` does.
   */
  kept?: readonly {
    readonly name: string
    readonly summary?: string
    readonly findings: readonly ActionFinding[]
    readonly evidence: string
    readonly clipped: { readonly read: number; readonly of: number }
  }[]
  /**
   * `run:` checks that already passed on this very head in the visit being redone, **carried rather than run
   * again** (#1919): a `build` rerun an acceptance judge's `flaky` or `tooling` ruling bought runs the `verify:`
   * action, not the checks ahead of it. The first action with each name consumes the entry, as `kept` does, and
   * its result sits at the action's own index. Not `kept`: that carries a required `clipped`, which would read
   * as a clipped review.
   */
  carried?: readonly {
    readonly name: string
    readonly evidence: string
    readonly fromSha: string
  }[]
}

/**
 * An `Action` whose `run` is an Effect (#1041, #790 row 6): the one
 * implementation, which `actionOver` wraps for the holders that still await.
 *
 * **Its error channel is `never`.** An action's answer is a verdict, as an agent
 * run's is a `RunOutcome`; a dep that rejects is a defect, and the pipeline turns
 * a defect inside an action into its `failed` verdict.
 */
export interface ActionPort {
  readonly name: string
  readonly kind: Action['kind']
  readonly yields: Action['yields']
  run(context: ActionContext): Effect.Effect<ActionResult>
}

/** The port a factory-built `Action` wraps, so the pipeline runs it in its own fiber. */
const portsOf = new WeakMap<Action, ActionPort>()

/**
 * Runs a promise-shaped thunk as an Effect whose rejection — or synchronous
 * throw — is a defect that is the thrown value itself. `Effect.promise` and not
 * `Effect.tryPromise`, which would wrap it in `UnknownError`.
 */
export const liftPromise = <A>(thunk: () => PromiseLike<A> | A): Effect.Effect<A> =>
  Effect.promise(() => new Promise<A>((resolve) => resolve(thunk())))

/**
 * An `Action` over a port, its `run` given by the caller. The port is
 * remembered so `fromPromiseAction` hands the pipeline the port itself and the
 * pipeline runs it in its own fiber; the promise `run` is for whoever awaits.
 */
export function actionOver(port: ActionPort, run: Action['run']): Action {
  const action: Action = { name: port.name, kind: port.kind, yields: port.yields, run }
  portsOf.set(action, port)
  return action
}

/**
 * The port behind an action: the one `actionOver` wrapped, when there is
 * one, and otherwise a lift of a hand-written `run` (a test fake).
 */
export function fromPromiseAction(action: Action): ActionPort {
  const known = portsOf.get(action)
  if (known !== undefined) return known
  return {
    name: action.name,
    kind: action.kind,
    yields: action.yields,
    run: (context) => liftPromise(() => action.run(context)),
  }
}

/** `PipelineOptions` over ports. `emit` and `recordPrompt` stay promises: they are the pass's own. */
export type PortPipelineOptions = Omit<PipelineOptions, 'actions'> & {
  actions: readonly ActionPort[]
  /**
   * Puts the worktree back after a review whose own restore failed (#1599): answers null when it is back, or the
   * sentence of what is wrong. Without it a passed review that left the reviewer's tree stops the pipeline.
   */
  putBack?: () => Effect.Effect<string | null>
}

/**
 * Runs the actions in recipe order and stops at the first failure.
 *
 * Stopping is deliberate. Running the remaining actions after one has already
 * refused costs money and produces verdicts about a diff that is not going
 * anywhere; worse, a board showing three green badges and one red invites the
 * reading that it is three-quarters fine.
 */
export function runActionPipelineEffect(options: PortPipelineOptions): Effect.Effect<PipelineResult> {
  // Read here, synchronously, when the pipeline is built and never inside the
  // fiber: the scheduler flushes from one `setImmediate`, so the context active
  // there is whatever scheduled the flush, and the sink that keeps two passes
  // apart (0122) rides this one.
  const captured = otelContext.active()
  return Effect.gen(function* () {
    const { actions, step, emit } = options
    const results: PipelineResult['results'] = []
    /**
     * **The context, advanced as the step's own list produces a design** (`#300`).
     *
     * Every other field is the same object at every entry — `onSha` is the commit
     * the whole pipeline is about, `recheck` is what the round was bought on — and
     * this one is not, because a destination plugin keeps what an earlier entry
     * *made*. `runStep` fills `design` in from the last `design` **visit**
     * (`designOn`); within one visit the step is producing it, and an action that
     * could not see what the entry before it wrote would make the whole of 0066 §5
     * unbuildable: `ticket:` would have no document to write.
     *
     * **The same rule `designFrom` reads the results by** — the last entry that
     * carried a document wins, and the locator comes off that same entry (0069 §5)
     * — so the value a later action is handed is the value the step will end with.
     * Not a mutation of the caller's object: `runStep` holds `reaching.context` and
     * a pipeline that edited it would leave `design` behind for the next step to
     * read instead of `designOn`'s answer.
     */
    let context = options.context
    // Each name is consumed by at most the first action it matches — a later
    // entry declared under the same name is not the one an approval waived
    // (`PipelineOptions.waived`'s own doc).
    const waiversSpent = new Set<string>()
    const keptSpent = new Set<string>()
    const carriedSpent = new Set<string>()

    type ResultEntry = PipelineResult['results'][number]

    /** The entry an action already has — kept on this head or waived by a person — or null when it must run. */
    const answeredAlready = (action: ActionPort): ResultEntry | null => {
      const kept = options.kept?.find((k) => k.name === action.name && !keptSpent.has(k.name))
      if (kept !== undefined && !options.waived?.some((w) => w.name === action.name)) {
        keptSpent.add(kept.name)
        context.log?.note(`${step}:${action.name}`, 'kept — it already passed on this head, reading it clipped')
        return {
          action: action.name,
          verdict: 'passed',
          evidence: kept.evidence,
          findings: [...kept.findings],
          ...(kept.summary === undefined ? {} : { summary: kept.summary }),
          clipped: kept.clipped,
        }
      }
      const carried = options.carried?.find((c) => c.name === action.name && !carriedSpent.has(c.name))
      if (carried !== undefined && !options.waived?.some((w) => w.name === action.name)) {
        carriedSpent.add(carried.name)
        context.log?.note(`${step}:${action.name}`, `carried — it passed on ${carried.fromSha}`)
        return {
          action: action.name,
          verdict: 'passed',
          // A check carried twice (a blocked rerun after a flaky one) keeps its first sentence rather than nesting.
          evidence: carried.evidence.startsWith('carried from ')
            ? carried.evidence
            : `carried from ${carried.fromSha} — it passed on this head before the judge's rerun: ${carried.evidence}`,
          findings: [],
        }
      }
      const waiver = options.waived?.find((w) => w.name === action.name && !waiversSpent.has(w.name))
      if (waiver !== undefined) {
        waiversSpent.add(waiver.name)
        context.log?.note(`${step}:${action.name}`, 'waived — a person approved past it')
        return { action: action.name, verdict: 'waived', evidence: '', findings: [], waitId: waiver.waitId }
      }
      return null
    }

    /**
     * What the context says after this action has been handed it: a rerun after an account limit names the action it
     * re-runs (`recorded`), and it is not spent on an action before that one, whose own dispatch id must not be the
     * cut-off one's. Applied in declaration order, to the context the *next* action is handed.
     */
    const afterHanding = (ctx: ActionContext, action: ActionPort): ActionContext => {
      // The redo paragraph waits for the recorded action: an agent before it must not consume it (#1246).
      const awaitsRecorded = ctx.recorded !== undefined && ctx.recorded.name !== action.name
      let next = ctx
      if (ctx.recorded !== undefined && ctx.recorded.name === action.name) {
        // A step redone whole keeps `rerun` for the actions after the recorded one: each ran before, under the
        // original id, and a later redo's earlier action must not hand them that id again (#1246).
        const { recorded: _recorded, ...rest } = ctx
        if (ctx.rerun !== undefined && ctx.redo === undefined) {
          const { rerun: _rerun, ...bare } = rest
          next = bare
        } else {
          next = rest
        }
      }
      // **A step redone whole keeps `rerun` on every action** (#1245): every agent in it ran before, so every
      // one needs the suffix its dispatch id is built from. Only the paragraph is handed once.
      if (next.redo !== undefined && action.kind === 'agent' && !awaitsRecorded) {
        const { redo: _redo, ...rest } = next
        next = rest
      }
      return next
    }

    /**
     * And the same pair onto the context the *next* action is handed, so a destination written after the drafter
     * keeps what the drafter made. Read the way `designFrom` reads it: off the result the document came from, and
     * never pairing a locator with somebody else's document (0069 §5).
     */
    const withDesign = (ctx: ActionContext, result: ActionResult): ActionContext =>
      result.document === undefined
        ? ctx
        : {
            ...ctx,
            design: {
              document: result.document,
              ...(result.locator === undefined ? {} : { locator: result.locator }),
            },
          }

    /** One action's run, from its `started` line to its entry; `ctx` is what it is handed. */
    const runOne = (
      action: ActionPort,
      index: number,
      ctx: ActionContext,
    ): Effect.Effect<{ readonly result: ActionResult; readonly entry: ResultEntry }> =>
      Effect.gen(function* () {
        /**
         * The start and the end on the run's log, for every kind (#153).
         *
         * A review is eighteen minutes and a build four and a half, and the file a
         * person was following said nothing for either. The line's own time is
         * *since when*; the round is which question this is. An `agent` action is
         * handed the log tagged as this action, so what its agent does lands between
         * these two lines; any other kind has no agent and writes nothing between.
         */
        const tag = `${step}:${action.name}`
        const round = ctx.round ? ` · round ${ctx.round}` : ''

        /**
         * **One run of the action, and no retry** (`#234`) — for an `agent:` action.
         * A `run:` at `build`, `proposed` or `merge` is the one exception: it reruns once
         * when it exits non-zero, inside `makeProcessAction`, and never here (#1222).
         *
         * [0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md) §4 put
         * one here and it never once ran. The session id is a hash of
         * `<runId>:review:<action>:<sha>` (`agent-action.ts:356`, `sessionIdFor` at
         * `claude-code.ts:93`) and a second attempt moves none of the four, so the
         * retry computed the id attempt 1 had already opened a session with and
         * `claude` refused it in zero seconds: two retries on this machine's run
         * logs, both `Session ID … is already in use`, neither reaching a reviewer.
         * A retry could only help where attempt 1 died *before* opening a session,
         * and 0057's own subject is an agent that started — which opened one.
         *
         * So this loop never retries. What a `did-not-finish` costs is 0057 §1–3: no
         * round (§2), no stand-down (§3), and the pass reports it. Whether another
         * agent is spent on it is decided above this loop, not by a constant in it: a
         * crash a transient API error caused is run again automatically, in place and
         * under a dispatch id of its own, within the attempt's `stepRedos`
         * (0108 §12, #1201); any other is a person's, or
         * [0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md)
         * §3c's judge.
         */
        const started = Date.now()
        ctx.log?.note(tag, `started · ${action.kind} on ${ctx.onSha.slice(0, 7)}${round}`)

        // Built once: the prompt the action records and the `RunSpent` it bills are
        // the same call's, so they carry the same `for` (#923).
        const spentFor: SpentFor = { _tag: 'Action', step, name: action.name, round: ctx.round ?? 0 }
        const recordPrompt = options.recordPrompt
        const handedBase: ActionContext =
          recordPrompt === undefined
            ? ctx
            : {
                ...ctx,
                prompted: (promptVersion, prompt, runtimeVersion) =>
                  recordPrompt({ for: spentFor, actionKind: action.kind, promptVersion, runtimeVersion, prompt }),
              }
        // Each model call a `verify:` makes is appended as it is made (#1648), so a daemon killed in a later call has
        // already recorded the ones that finished. `emit` is the pass's own append and a refusal from it re-raises the
        // pass rather than being read as the action failing: it is kept here, the receipts after it are still tried,
        // and it is raised once the action's run is over.
        let appendRefused: { readonly error: unknown } | null = null
        // Receipts not yet in the log, oldest first: a refused append leaves its receipt here, and every later append
        // and the end of the action ask again before anything newer is written, so none is lost to a transient refusal.
        const unwritten: Array<Parameters<typeof emit>[0]> = []
        const writeUnwritten: Effect.Effect<boolean> = Effect.gen(function* () {
          while (unwritten.length > 0) {
            const next = unwritten[0]!
            const wrote = yield* Effect.tryPromise({
              try: () => new Promise<void>((resolve) => resolve(emit(next))),
              catch: (e) => e,
            }).pipe(Effect.result)
            if (wrote._tag === 'Failure') {
              appendRefused ??= { error: wrote.failure }
              return false
            }
            unwritten.shift()
          }
          return true
        })
        const lostLooks: string[] = []
        const handed: ActionContext = {
          ...handedBase,
          // An observation is not a receipt (#1649): the pass's `emit` does not keep its refusal as the pass's defect,
          // so a refused append is returned as the sentence that says so, and the verdict stands. It is written on its
          // own, apart from the receipts, so a refusal here neither holds a receipt back nor is raised as theirs.
          looked: (look) =>
            Effect.uninterruptible(
              Effect.gen(function* () {
                const wrote = yield* Effect.tryPromise({
                  try: () =>
                    new Promise<void>((resolve) =>
                      resolve(
                        emit({
                          type: 'AcceptanceLooked',
                          data: { ...look, mode: 'observe', action: action.name, round: ctx.round ?? 0 },
                        } as Parameters<typeof emit>[0]),
                      ),
                    ),
                  catch: (e) => e,
                }).pipe(Effect.result)
                if (wrote._tag === 'Success') return null
                const said = `AcceptanceLooked not recorded: ${(wrote.failure as Error | undefined)?.message ?? String(wrote.failure)}`
                lostLooks.push(said)
                return said
              }),
            ),
          spentAt: (at, spent) =>
            Effect.uninterruptible(
              Effect.gen(function* () {
                unwritten.push({
                  type: 'RunSpent',
                  data: {
                    for: {
                      _tag: 'Acceptance',
                      step,
                      name: action.name,
                      round: ctx.round ?? 0,
                      useCase: at.useCase,
                      line: at.line,
                    },
                    ...spent,
                  },
                } as Parameters<typeof emit>[0])
                // A refused append stops the spending: the run dies here, so no later call is paid for on top of a
                // receipt that is not recorded, and the pipeline asks again for what is left once the run is over.
                if (!(yield* writeUnwritten))
                  return yield* Effect.die((appendRefused as { error: unknown } | null)?.error)
              }),
            ),
        }

        // Named by kind, never by `action.name` (#791): a recipe author writes the
        // name and it can be the command itself.
        const exit = yield* Effect.exit(
          inSpanEffect(
            captured,
            `action ${action.kind}`,
            { 'lingtai.index': index },
            Effect.suspend(() => action.run(handed.log ? { ...handed, log: taggedTrace(handed.log, tag) } : handed)),
            // 0120 §1's reading of the *domain* result, not the raw verdict: what
            // `commitResultOf` / `worktreeResultOf` make of it. `asked` — a
            // `NEEDS_INPUT` question, or a `needs-approval` from a `verdict` or
            // `signoff` action — is not an error; a `commit` that passed with no
            // head is `Completed{head:null}` and a `worktree` that passed with none
            // is `NotDone`, and both read `did-not-finish`.
            (r) =>
              r.verdict === 'failed' ||
              r.verdict === 'never-ran' ||
              (r.verdict === 'did-not-finish' && r.because !== NEEDS_INPUT) ||
              (r.verdict === 'passed' &&
                (action.yields === 'commit' || action.yields === 'worktree') &&
                r.head === undefined) ||
              (r.verdict === 'needs-approval' && action.yields !== 'verdict' && action.yields !== 'signoff'),
          ).pipe(
            // The caller's own abort never reaches the check below: the pipeline fiber is cut here, and a refused
            // observation would go with it (#1649). The refusal is raised from the finalizer, so the cause carries
            // it beside the interruption and it is not the generic one.
            Effect.onInterrupt(() =>
              lostLooks.length > 0 ? Effect.die(new Error(lostLooks.join('\n'))) : Effect.void,
            ),
          ),
        )
        // A receipt the pass refused to append: asked again, so that what the action paid for is recorded if the log
        // will take it now; the refusal is the pass's, and not the action's, so it is raised and not judged.
        if (unwritten.length > 0) yield* writeUnwritten
        const refused = appendRefused as { readonly error: unknown } | null
        if (refused !== null) return yield* Effect.die(refused.error)
        let result: ActionResult
        if (exit._tag === 'Success') {
          result = exit.value
        } else if (Cause.hasInterrupts(exit.cause)) {
          // An interruption is not a defect and is never a verdict: the pipeline
          // ends here, with no further action run and no `RunSpent` for this one.
          // An interrupted run has no evidence to say a refused observation in, and that refusal must not vanish
          // with it (#1649): it is raised as the pass's own, as a refused receipt is.
          if (lostLooks.length > 0) return yield* Effect.die(new Error(lostLooks.join('\n')))
          return yield* Effect.failCause(exit.cause)
        } else {
          // An action that throws did not finish: it gave no verdict, so it is a
          // crash and never a refusal (#1585). A step that did not finish is redone
          // within `stepRedos` (0108 §12), or reaches a person. The alternative is an
          // exception escaping the pipeline and a run ending with no verdict at all.
          // (Every port's error channel is `never`, so what is left is a defect.)
          const thrown = Cause.squash(exit.cause)
          const message = (thrown as Error).message
          const evidence = `the ${action.name} action threw: ${message}`
          // A port failure that will not mend is a person's, with the words and the repair (0108 §24, #1689): a
          // `lasting` one, or an `unknown` one that failed again after its retry. A `transient` one stays a crash
          // and is redone, and so does an error that carries no fields.
          const failure = portFailureOf(thrown)
          result =
            failure !== null && needsAPerson(failure)
              ? {
                  verdict: 'failed',
                  evidence,
                  findings: [],
                  environment: {
                    said: `the ${action.name} action could not go on: ${failure.row ?? message}`,
                    detail: message,
                    retries: failure.retries,
                    repair: failure.repair,
                  },
                }
              : { verdict: 'did-not-finish', interrupted: 'crash', evidence, findings: [] }
        }
        ctx.log?.note(tag, `${result.verdict} · after ${elapsed(Date.now() - started)}${round}`)

        // Before any verdict branch, so none of the five can skip it (#494): a
        // dispatch that crashed, timed out or came back unreadable still billed,
        // and for months that cost was readable only inside `evidence`.
        if (result.spent !== undefined) {
          // Outside the catch above: `emit` is the pass's own append, and a
          // rejection from it is the pass's, not an action's.
          const event: ActionEvent = { type: 'RunSpent', data: { for: spentFor, ...result.spent } }
          // Uninterruptible: a sibling stopped by a failure must not cut off the append of what this call billed.
          yield* Effect.uninterruptible(Effect.promise(() => new Promise<void>((resolve) => resolve(emit(event)))))
        }

        const entry: ResultEntry = {
          action: action.name,
          verdict: result.verdict,
          evidence: result.evidence,
          findings: result.findings,
          // Spread rather than assigned, so *the tree did not move* reaches the
          // caller as an absent key and not as an explicit `undefined`: `endingOf`
          // reads it with `!== undefined` and `LeftTheTreeAt` is optional for the
          // same reason.
          ...(result.head === undefined ? {} : { head: result.head }),
          ...(result.questions === undefined ? {} : { questions: result.questions }),
          // Spread for `head`'s reason: no summary is an absent key (#890).
          ...(result.summary === undefined ? {} : { summary: result.summary }),
          ...(result.clipped === undefined ? {} : { clipped: result.clipped }),
          ...(result.acceptance === undefined ? {} : { acceptance: result.acceptance }),
          ...(result.sandboxUnavailable === undefined ? {} : { sandboxUnavailable: result.sandboxUnavailable }),
          ...(result.restoreFailed === undefined ? {} : { restoreFailed: result.restoreFailed }),
          ...(result.restoreFailure === undefined ? {} : { restoreFailure: result.restoreFailure }),
          ...(result.environment === undefined ? {} : { environment: result.environment }),
          ...(result.projectLocked === undefined ? {} : { projectLocked: result.projectLocked }),
          // Spread for `head`'s reason, read by `becauseFrom` in `run-attempt.ts` with the
          // same `?? "action-refused"` fallback: an explicit `undefined` would be a
          // kind claiming to have a word for its refusal and then not having one.
          ...(result.because === undefined ? {} : { because: result.because }),
          // Spread for `head`'s reason again, and the event below carries it the same
          // way: *absent* is what says an action had no answer to read, and an
          // explicit `undefined` would read the same to a program and differently to
          // a person (`#279`).
          ...(result.unreadable === undefined ? {} : { unreadable: result.unreadable }),
          ...(result.declined === undefined ? {} : { declined: result.declined }),
          ...(result.reviewed === undefined ? {} : { reviewed: result.reviewed }),
          ...(result.translated === undefined ? {} : { translated: result.translated }),
          ...(result.diffTooLarge === undefined ? {} : { diffTooLarge: result.diffTooLarge }),
          // Spread for `head`'s reason a third time, and here *absent* is the whole
          // value: a reviewer that did not classify its refusal and one that said
          // `lines` must never reduce into the same row, because the only thing this
          // field is for is being counted (`#293`).
          ...(result.about === undefined ? {} : { about: result.about }),
          // Spread for `head`'s reason once more, and here the absence is the one
          // that matters: *nothing at this step drafted* and *the draft was empty*
          // are different facts, and `designFrom` in `run-attempt.ts` distinguishes them by
          // the key rather than by the string (`#265`).
          ...(result.document === undefined ? {} : { document: result.document }),
          // Spread for `head`'s reason a fifth time, and *beside* the document
          // rather than instead of it (`#297`): 0066 §3's two things are two fields
          // on one result, and `designFrom` reads the pair off one result so that a
          // locator whose document did not survive is a locator nothing carries.
          ...(result.locator === undefined ? {} : { locator: result.locator }),
          // Spread for `head`'s reason a sixth time, since `#466`: an action that
          // did not say how it was cut off carries no opinion on the point, and
          // `adapters.ts`'s `actionOf` falls back to a crash rather than reading
          // the absence as a second classification.
          ...(result.interrupted === undefined ? {} : { interrupted: result.interrupted }),
          // Spread for `head`'s reason a seventh time: *the agent ran and left no
          // commit* and *nothing ran at all* are different facts and only the
          // work action's own result can tell them apart (`#466`).
          ...(result.declared === undefined ? {} : { declared: result.declared }),
          // Spread for `head`'s reason an eighth time: the merge lane's own commit,
          // carried the way `worktree:`'s `head` is (`#466`).
          ...(result.merged === undefined ? {} : { merged: result.merged }),
          // Spread for `head`'s reason a ninth time: the three fields a real
          // conflict carries, where the lane refused with one (`#466`).
          ...(result.conflict === undefined ? {} : { conflict: result.conflict }),
          // And a tenth time, for a base that moved on the branch's own files (#593).
          ...(result.baseMoved === undefined ? {} : { baseMoved: result.baseMoved }),
        }
        return { result, entry }
      })

    /** The pipeline's answer when an action's verdict is anything but a pass. */
    const stoppedAt = (
      action: ActionPort,
      result: ActionResult,
      ended: PipelineResult['results'],
      skipped: string[],
    ): PipelineResult => {
      if (result.verdict === 'never-ran') {
        // No verdict here, because there is no verdict: `outcomeOf` (`run-attempt.ts`)
        // reads this as a `NeverStarted` result, never a pass. The pipeline
        // stops for the reason a refusal stops it and one it does not have —
        // the actions after this one would ask the same account the same
        // question and meet the same wall, which is 0031 §3 with a queue's
        // worth of items replaced by a recipe's worth of actions.
        return {
          ok: false,
          failedAt: null,
          heldAt: null,
          neverRanAt: {
            action: action.name,
            detail: result.evidence,
            runtime: result.runtime,
            ...(result.projectLocked === undefined ? {} : { projectLocked: result.projectLocked }),
          },
          didNotFinishAt: null,
          askedAt: null,
          results: ended,
          skipped: skipped,
        }
      }

      if (result.verdict === 'did-not-finish') {
        /**
         * **The one place `NEEDS_INPUT` is compared to anything** (`#296`).
         *
         * One verdict arrives here carrying two unlike outcomes — *the agent
         * stopped and asked* and *the agent left no receipt* — and they go to
         * different places: the first reaches `proposed` and may end at a person,
         * the second stops the pass. That difference used to be re-derived from
         * `because` at four call sites above this one (`endingOf`,
         * `nextOf`, `onOffer`, `sentBackTo`), where a token spelled
         * `"needs input"` or a plugin that forgot to set one would have silently
         * lost the destination and every one of them would have compiled.
         *
         * So the string is read once, here, in the file that defines the token,
         * and what leaves this function is a field and an event type.
         */
        const asked = result.because === NEEDS_INPUT
        // No verdict here either, for the reason `never-ran` has none: the
        // agent judged nothing. Which of the two it was is carried by
        // `askedAt`/`didNotFinishAt` below — `run-attempt.ts`'s `endingOf` tells them
        // apart the same way `StepAsked`/`StepDidNotFinish` used to.
        return {
          ok: false,
          failedAt: null,
          heldAt: null,
          neverRanAt: null,
          // **The action's own word where it has one**, exactly as `failedAt` takes
          // one from the `merge` kind — and `NEEDS_INPUT` is no longer one of them,
          // because it is the field beside this rather than a value in it.
          didNotFinishAt: asked
            ? null
            : {
                action: action.name,
                detail: result.evidence,
                ...(result.because === undefined ? {} : { because: result.because }),
              },
          askedAt: asked
            ? {
                action: action.name,
                detail: result.evidence,
                ...(result.questions === undefined ? {} : { questions: result.questions }),
              }
            : null,
          results: ended,
          skipped: skipped,
        }
      }

      if (result.verdict === 'needs-approval') {
        // Stops for the same reason a failure does — the actions after this one are
        // about a diff that is not going anywhere yet — but it is not a failure:
        // a `signoff` action's own `Completed{requested}` on the `StepEnded`
        // outcome carries the question now, not an `ApprovalRequested` event.
        return {
          ok: false,
          failedAt: null,
          heldAt: action.name,
          neverRanAt: null,
          didNotFinishAt: null,
          askedAt: null,
          results: ended,
          skipped: skipped,
        }
      }

      return {
        ok: false,
        failedAt: action.name,
        heldAt: null,
        neverRanAt: null,
        didNotFinishAt: null,
        askedAt: null,
        results: ended,
        skipped: skipped,
      }
    }

    // **At `implement` the cases agent runs beside the others** (#1752): the `acceptance` action starts with the
    // first of them and is told, once they have all ended, whether to keep what it wrote. It is never interrupted
    // for the others' failure — an interrupted action records no `RunSpent`, and its answer is thrown away anyway.
    let beside: ActionPort | undefined
    if (step === 'implement') {
      for (const a of actions) if (a.kind === 'acceptance') beside = a
    }
    const rest = beside === undefined ? actions : actions.filter((a) => a !== beside)
    const decided = Deferred.makeUnsafe<boolean>()
    let ran: Fiber.Fiber<{ readonly result: ActionResult; readonly entry: ResultEntry }> | undefined
    let answeredBeside: ResultEntry | null = null
    if (beside !== undefined) answeredBeside = answeredAlready(beside)
    // **It starts with the first agent, not before the actions in front of it** (#1752): a `file-brief:` declared
    // ahead of the implementer hands on the design it read back, and the cases agent is shown that document, not the
    // one the step started with. With no agent in the step it starts first.
    const startAt = Math.max(
      0,
      rest.findIndex((a) => a.kind === 'agent'),
    )
    // **After a red `verify:` the cases agent runs after the fixer, not beside it** (#1714): it is handed the fixer's
    // `Disputed`, and its own commit must not be in the range the fixer's guard measures.
    const reviewing =
      beside !== undefined && (context.again?.verifyRed === true || context.redo?.answeredCases === true)
    let disputedBy: string | null = null
    let started = false
    const startBeside = (from: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        if (beside === undefined || started || answeredBeside !== null || reviewing) return
        started = true
        // The context the loop would have handed it, had it run after the others.
        let forContext: ActionContext = context
        for (const a of rest.slice(from)) forContext = afterHanding(forContext, a)
        ran = yield* Effect.forkChild(
          runOne(beside, actions.indexOf(beside), { ...forContext, keepAfterOthers: Deferred.await(decided) }),
        )
      })
    if (rest.length === 0) yield* startBeside(0)

    const others: PipelineResult = yield* Effect.gen(function* () {
      for (let index = 0; index < rest.length; index++) {
        const action = rest[index]!
        if (index === startAt) yield* startBeside(index)
        const answered = answeredAlready(action)
        if (answered !== null) {
          results.push(answered)
          continue
        }
        // What the action is handed is the context before it takes what it leaves for the ones after it.
        const handed = context
        context = afterHanding(context, action)
        const { result, entry } = yield* runOne(action, index, handed)
        results.push(entry)
        context = withDesign(context, result)
        if (reviewing && result.declared?._tag === 'Disputed') disputedBy = disputedText(result.declared.findings)

        if (result.verdict === 'passed') {
          // **A passed review whose restore failed leaves the reviewer's tree, and the next action must not read
          // it** (#587, #1599): a second reviewer would approve code the restore then removes. Put the tree back
          // and go on when that works; stop only when it does not, or when nothing here can put it back. The verdict
          // stays in `results` either way, and the conductor resets again before anything else runs.
          if (result.restoreFailed === undefined || index === rest.length - 1) continue
          const problem =
            options.putBack === undefined ? 'nothing here can reset the worktree' : yield* options.putBack()
          if (problem === null) continue
          // A restore that failed for a lasting reason is a person's, with the words and the repair (0108 §24, #1690).
          // Only here, where the step stopped on it: a tree that was put back reads nothing, and a verdict is never replaced.
          const why = result.restoreFailure
          const environment =
            why !== undefined && needsAPerson(why)
              ? {
                  said: `the ${action.name} step could not put the worktree back: ${why.row ?? result.restoreFailed}`,
                  detail: `${result.restoreFailed}; ${problem}`,
                  retries: why.retries,
                  repair: why.repair,
                }
              : undefined
          return {
            ok: false,
            failedAt: null,
            heldAt: null,
            neverRanAt: null,
            didNotFinishAt: {
              action: action.name,
              detail: `${result.restoreFailed}; ${problem}`,
              because: 'worktree-not-restored',
              ...(environment === undefined ? {} : { environment }),
            },
            askedAt: null,
            results,
            skipped: rest.slice(index + 1).map((a) => a.name),
          }
        }

        return stoppedAt(
          action,
          result,
          results,
          rest.slice(index + 1).map((a) => a.name),
        )
      }

      return {
        ok: true,
        failedAt: null,
        heldAt: null,
        neverRanAt: null,
        didNotFinishAt: null,
        askedAt: null,
        results,
        skipped: [],
      }
    }).pipe(
      Effect.tap((r) => Deferred.succeed(decided, r.ok)),
      Effect.onError(() => Deferred.succeed(decided, false)),
    )

    if (beside === undefined) return others
    if (reviewing) {
      // The fixer ended, committed or disputed: the cases agent answers. Anything else (a crash, the wall, no start)
      // already routes by its own rules, and the redo covers both agents.
      if (answeredBeside !== null)
        return others.ok ? { ...others, results: [...others.results, answeredBeside] } : others
      if (!others.ok && disputedBy === null) return { ...others, skipped: [...others.skipped, beside.name] }
      let forContext: ActionContext = context
      for (const a of rest) forContext = afterHanding(forContext, a)
      const ranAfter = yield* runOne(beside, actions.indexOf(beside), {
        ...forContext,
        ...(disputedBy === null ? {} : { disputed: disputedBy }),
      })
      const entryAfter = ranAfter.entry
      const resultAfter = ranAfter.result
      if (resultAfter.verdict === 'passed') return { ...others, results: [...others.results, entryAfter] }
      if (
        resultAfter.verdict === 'never-ran' ||
        (resultAfter.verdict === 'did-not-finish' && resultAfter.because === NEEDS_INPUT)
      ) {
        return stoppedAt(beside, resultAfter, [...others.results, entryAfter], [])
      }
      const environmentAfter = resultAfter.environment ?? {
        said: `the ${beside.name} action could not review the cases: ${resultAfter.evidence}`,
        detail: resultAfter.evidence,
      }
      return {
        ok: false,
        failedAt: null,
        heldAt: null,
        neverRanAt: null,
        didNotFinishAt: {
          action: beside.name,
          detail: resultAfter.evidence,
          ...(resultAfter.because === undefined ? {} : { because: resultAfter.because }),
          environment: environmentAfter,
        },
        askedAt: null,
        results: [...others.results, { ...entryAfter, environment: environmentAfter }],
        skipped: [],
      }
    }
    const cases = ran === undefined ? undefined : yield* Fiber.join(ran)
    const entry = cases?.entry ?? answeredBeside
    // **The others did not pass: their answer exactly as it was, and the cases agent's is set aside** — with no
    // entry in the results, so it cannot be the step's deciding action (the last one that ran), which a passing
    // cases entry after a failed implementer would otherwise make the step's answer. What it said is carried beside
    // them, so the outcome records the run that happened and not a bare *not reached*.
    if (!others.ok) {
      return {
        ...others,
        skipped: [...others.skipped, beside.name],
        // Not started at all, where an action in front of the implementer stopped the step first.
        ...(entry === null ? {} : { setAside: [entry] }),
      }
    }
    const result = cases?.result
    if (entry === null) return others
    if (result === undefined || result.verdict === 'passed') return { ...others, results: [...others.results, entry] }
    // The account's wall, or a question the ticket needs answered: what they are anywhere else.
    if (result.verdict === 'never-ran' || (result.verdict === 'did-not-finish' && result.because === NEEDS_INPUT)) {
      return stoppedAt(beside, result, [...others.results, entry], [])
    }
    // Anything else is the cases agent's and not the implementer's: a person is told as the environment, and no
    // round is bought. The words are on the entry too, which is where the step's outcome reads them from.
    const environment = result.environment ?? {
      said: `the ${beside.name} action could not write the cases: ${result.evidence}`,
      detail: result.evidence,
    }
    return {
      ok: false,
      failedAt: null,
      heldAt: null,
      neverRanAt: null,
      didNotFinishAt: {
        action: beside.name,
        detail: result.evidence,
        ...(result.because === undefined ? {} : { because: result.because }),
        environment,
      },
      askedAt: null,
      results: [...others.results, { ...entry, environment }],
      skipped: [],
    }
  })
}

/** `4m27s`, `12s` — how long an action took, as the run log says it. */
function elapsed(ms: number): string {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`
}

/** The prompt of a run an account limit cut off, in place of the one composed, when this is the action it was (#1205). */
export function recordedOr(
  context: Pick<ActionContext, 'recorded'>,
  name: string,
  composed: ComposedPrompt,
  /** What ends the recorded brief when a step is redone whole (#1246): the 0108 §12 paragraph, never a `review`'s. */
  tail?: string,
): ComposedPrompt {
  if (context.recorded?.name !== name || context.recorded.prompt === null) return composed
  const prompt = withRedoParagraph(context.recorded.prompt, tail)
  return { handed: prompt, recorded: prompt, refs: [], values: [] }
}

/**
 * What opens every brief that ends with an outcome block (#1404): two lines, the first saying the final message
 * ends with the block and where the section is, the second that something long follows. A brief an agent reads
 * only in part must still say how it ends, so the lines come before anything long. `prompts/ticket.md` and
 * `fixBriefParts` open with this mark, and a test holds the template to it.
 */
export const ENDING_MARK = '**Your final message ends with a fenced `outcome` block'

/** The opening lines of a brief, with the blank line after them, or `''` for a brief that does not open with the mark. */
export function openingLinesOf(text: string): string {
  if (!text.startsWith(ENDING_MARK)) return ''
  const end = text.indexOf('\n\n')
  return end === -1 ? '' : text.slice(0, end + 2)
}

/**
 * `parts` with `inserted` placed right after the opening lines (#1404), so what the code adds — the recipe's words,
 * the redo paragraph — stays ahead of whatever long text the template puts later. A template that does not open
 * with the mark gets them at the very start, for the same reason.
 */
export function afterOpeningLines<T extends string | { readonly text: string }>(
  parts: readonly T[],
  inserted: readonly string[],
): (T | string)[] {
  if (inserted.length === 0) return [...parts]
  const first = parts[0]
  const opening = typeof first === 'string' ? openingLinesOf(first) : ''
  if (typeof first !== 'string' || opening === '') return [...inserted, ...parts]
  return [opening, ...inserted, first.slice(opening.length), ...parts.slice(1)]
}

const REDO_PARAGRAPH =
  'This step was interrupted \\([^\\n]*\\); it began at [^\\n]* and is committed to [^\\n]*\\. Carry on, and do not redo what is committed\\.(?:\\n\\nYour last message ended:\\n\\n(?: {4}[^\\n]*\\n)*\\n(?:No outcome could be read from it\\.[^\\n]*\\n\\n {4}```outcome\\n {4}\\{"outcome": "Implemented"\\}\\n {4}```\\n\\nor another block as the brief (?:above|below) shows it\\.|An outcome block was found in it and refused: [^\\n]*\\nEnd your next message with the block exactly as the brief (?:above|below) shows it, and nothing after it\\.))?'

/**
 * `prompt` with its own redo paragraph (a cut-off call that was itself a redo) replaced by `paragraph`, if any.
 * The paragraph opens the brief, after the lines naming the ending (#1404); a brief recorded before that carries
 * it as its last paragraph, and is stripped of it all the same.
 */
export function withRedoParagraph(prompt: string, paragraph: string | null | undefined): string {
  if (paragraph === undefined || paragraph === null) return prompt
  // Only the generated paragraph itself, whole, on its own paragraph boundaries: quoted text that merely starts
  // alike, or is followed by anything it should not be, is the brief's own and stays (#1246). It is found
  // wherever the fresh builders put it: right after the opening lines, or behind a header, the recipe's words
  // or the split paragraph (#1404), or last, in a brief recorded before it moved.
  const found = new RegExp(`(^|\\n)${REDO_PARAGRAPH}(\\n\\n|$)`).exec(prompt)
  if (found !== null && found.index + found[0].length < prompt.length) {
    const lead = found[1]!
    const at = found.index + lead.length
    return `${prompt.slice(0, at)}${paragraph}${prompt.slice(found.index + found[0].length - 2)}`
  }
  const without = found === null ? prompt : prompt.slice(0, found.index).replace(/\n+$/, '')
  const opening = openingLinesOf(without)
  return `${opening}${paragraph}\n\n${without.slice(opening.length)}`
}

/**
 * **The one paragraph that opens the brief of an agent whose step is redone** (0108 §12, #1245): why it was
 * interrupted, where it began, what is committed now, and the WIP Lingtai saved for it (`kept`, the shas of
 * the commits made for the cut-off run). Never written into a `review`'s brief. One function, so the three
 * agents that are handed it cannot word it differently.
 */
export function redoParagraph(redo: RedoNote, kept: readonly string[] = [], forCases = false): string {
  // The cases agent never asked: it runs beside the implementer, or alone (#1812), and must not be told it did.
  if (redo.answered !== undefined && forCases)
    return `A person answered a question about this ticket: the answers are in the ticket body, between the \`<!-- lingtai:answer ${redo.answered} -->\` and \`<!-- /lingtai:answer -->\` markers. You did not ask it. Your work so far is committed to ${redo.head}; carry on from it, and do not redo what is committed.`
  if (redo.answered !== undefined)
    return `You stopped this step to ask a person, and they answered: the answers are in the ticket body, between the \`<!-- lingtai:answer ${redo.answered} -->\` and \`<!-- /lingtai:answer -->\` markers. Your work so far is committed to ${redo.head}; carry on from it with the answers, do not ask again what they settle, and do not redo what is committed.`
  const saved = kept.length === 0 ? '' : `, including any unfinished work Lingtai saved for you (${kept.join(', ')})`
  const began = redo.startedAt === redo.head ? `it began at ${redo.head}` : `it began at ${redo.startedAt}`
  const base = `This step was interrupted (${redo.why}); ${began} and is committed to ${redo.head}${saved}. Carry on, and do not redo what is committed.`
  if (redo.unread === undefined) return base
  // Indented, so a ``` in the quoted text cannot close or open a fence of the brief's own.
  const quoted = redo.unread
    .split(/\r?\n/)
    .map((l) => `    ${l}`)
    .join('\n')
  if (redo.refused !== undefined)
    return `${base}\n\nYour last message ended:\n\n${quoted}\n\nAn outcome block was found in it and refused: ${redo.refused}\nEnd your next message with the block exactly as the brief below shows it, and nothing after it.`
  return `${base}\n\nYour last message ended:\n\n${quoted}\n\nNo outcome could be read from it. End your next message with the block, and nothing after it:\n\n    \`\`\`outcome\n    {"outcome": "Implemented"}\n    \`\`\`\n\nor another block as the brief below shows it.`
}

/** `id`, with `:rerun:<n>` when this visit is a rerun in place (#1201): a session id is never reused. */
export function rerunId(id: string, context: Pick<ActionContext, 'rerun'>): string {
  return context.rerun === undefined ? id : `${id}:rerun:${context.rerun}`
}
