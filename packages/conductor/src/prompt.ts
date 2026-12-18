/**
 * The document the next attempt will be handed, composed in one place.
 *
 * The conductor built this inline, before `#256`: the failure block was an
 * array literal in
 * the middle of an `Effect.gen`, and the version came out of it two lines
 * later. That was fine while the conductor was the only thing that ever needed
 * to know what an attempt would be told. `#104` puts the prompt on the page
 * **before it is sent**, so there is now a second reader — and a page that
 * composes its own approximation of the prompt is worse than a page that shows
 * nothing, because it invites a person to approve a document that is not the
 * one that runs.
 *
 * So the composition lives here, and both the conductor and the board call it.
 * The one thing this file will not do is fetch: it takes the streams, the
 * template and the ticket and returns text, which is what keeps it testable
 * without a database and out of the board's server bundle's way.
 *
 * **Two calls and not one**, because the conductor cannot make one. It needs
 * the version *before* it claims — the claim is what consumes the edit — and
 * the ticket only *after*, from inside the scope that has a worktree. So `nextPrompt` settles everything the streams decide, and
 * `renderPrompt` fills the ticket in. The board makes both calls in a row; the
 * conductor makes them minutes apart. What matters is that neither of them
 * writes its own version of either.
 */
import { reduceAttempt, reduceTicket, type AttemptState, type Envelope, type TicketState } from '@lingtai/domain'
import type { StepAction } from '@lingtai/recipe'

import type { ArmsOnOrigin } from './arms.ts'
import {
  attemptBrief,
  answersBrief,
  attemptOutcome,
  humanBrief,
  priorAttempts,
  priorAttemptsFromState,
  promptVersionFor,
  type PromptBudget,
} from './attempts.ts'
import type { RecordPart } from './record-prompt.ts'

/**
 * Re-exported so that everything about *the document an attempt is handed* has
 * one door. The board writes `PromptEdited.hash` with it and never reaches past
 * this module into the reducer that quotes earlier attempts.
 */
export { editHash } from './attempts.ts'

/** A sentence a person added for one attempt. `TicketState.pendingPrompt`. */
export interface PromptEdit {
  text: string
  by: string
}

export interface NextPrompt {
  /** 1-based. This prompt is for attempt `n`, and the page says `attempt 3 only`. */
  attempt: number
  /**
   * `{{failure}}`, whole: the decisions answered before any run, the history of
   * the earlier attempts and the human's sentence. Empty on a first attempt with
   * no edit and no answered question (#147), and on nothing else — which is what
   * makes such an attempt 1 render byte-identically to the template. A ticket
   * someone answered carries `## Decided before any run` from attempt 1 on, and
   * its version is not bare `ticket@N`.
   *
   * There used to be a third block here, the refusal that bought a repair
   * (`repairBrief`). Nothing buys one since `#143`, so what an attempt is told
   * about an earlier failure is `attemptBrief`'s history and only that.
   */
  failure: string
  /** `ticket@1924+failure@1c5708ba+human@a91f2e`. */
  version: string
  /** The edit standing on the item, and null when nobody has made one. */
  edit: PromptEdit | null
  /**
   * The same two values with the human's sentence taken out — **what Lingtai
   * composed on its own**.
   *
   * Two uses, and both are `#104`'s. The page diffs the edited prompt against
   * this one, so an edit's effect is visible rather than asserted; and an edit
   * records this version as `PromptEdited.basedOn`, so the log says what the
   * person was looking at when they typed. Identical to the pair above when
   * nobody has edited, which is the ordinary case.
   */
  composed: { failure: string; version: string }
}

/**
 * Everything about the next attempt's prompt that the streams decide.
 *
 * Called with the work item's events read **before** the claim: the claim is
 * what consumes the edit, so a read taken afterwards finds none and the run is
 * silently told nothing.
 *
 * `lastRun` is the previous attempt's own stream, and `null` means *it was not
 * read*. That distinction is the one `PriorAttempt.outcome` already makes and
 * it is not cosmetic: an empty array says the attempt committed nothing, which
 * `attemptBrief` prints in as many words, and null says nobody looked. An
 * `AttemptState` is the same stream already reduced (read through a snapshot,
 * #878) and gives the same text.
 */
export function nextPrompt(input: {
  /** The template's own version, `ticket@1924`. */
  base: string
  budget: PromptBudget
  /** The work item's own events, before the claim this prompt is for. */
  item: readonly Envelope[] | { readonly state: TicketState; readonly streamId: string | null }
  /** The previous attempt's stream, or null when there is no previous attempt. */
  lastRun: readonly Envelope[] | AttemptState | null
  /**
   * The ticket's arms `origin` holds (`armsOnOrigin`), so a row can name where
   * that attempt's commits are (#315). Null is *nobody asked*, and names none.
   */
  arms?: ArmsOnOrigin | null
}): NextPrompt {
  const held = 'state' in input.item ? input.item : null
  const state = held !== null ? held.state : reduceTicket(input.item as readonly Envelope[])
  const attempts =
    held !== null ? priorAttemptsFromState(state, held.streamId) : priorAttempts(input.item as readonly Envelope[])
  const edit = state.pendingPrompt

  const previous = attempts[attempts.length - 1]
  if (previous && input.lastRun !== null) {
    previous.outcome = attemptOutcome(
      Array.isArray(input.lastRun)
        ? reduceAttempt(input.lastRun as readonly Envelope[])
        : (input.lastRun as AttemptState),
      input.budget,
    )
  }

  // Two blocks and not one. The history is what every second attempt has; the
  // human's is what a person is asking *this* attempt to do, which is a
  // different kind of thing from what the earlier ones did. Neither stands in
  // for the other, which is why they are joined rather than merged.
  //
  // **And the decisions, first** (#147): what a person answered before any run
  // is about the ticket rather than about an attempt, so it leads, and it is
  // Lingtai's own composition — read off the log like the history — rather than
  // the page's edit, which is why it sits inside `composed`.
  const history = join([answersBrief(state.answers), attemptBrief(attempts, input.budget, input.arms ?? null)])
  const failure = join([history, humanBrief(edit)])

  return {
    attempt: attempts.length + 1,
    failure,
    // `human` is named apart from `failure` even though both are inside the one
    // block: an attempt told a different sentence is a different attempt, and
    // the version has to say which of the two kinds moved (0032 §5).
    version: promptVersionFor(input.base, failure, edit?.text ?? ''),
    edit,
    composed: { failure: history, version: promptVersionFor(input.base, history) },
  }
}

/** The blocks that said something, in order, one blank line apart. */
function join(blocks: readonly string[]): string {
  return blocks.filter((block) => block !== '').join('\n\n')
}

/**
 * The placeholders, and where they do not work, are a table in
 * [`doc/reference.md`](../../../doc/reference.md) — *prompt placeholder*. It is
 * here rather than in `prompts/ticket.md` because that file is sent to the agent
 * as written: a comment in it would be part of every prompt.
 */
/**
 * Fills the ticket into the prompt.
 *
 * `{{issue}}` was the only placeholder, and a number is not a ticket. The
 * others are substituted whether or not the template uses them, so a project
 * that writes its own prompt can leave any of them out.
 *
 * `{{failure}}` is empty on a **first** attempt with no edit and no answered
 * question, and on nothing else. It carries the answers to questions asked
 * before any run (`answersBrief`, `#147`) — which reach attempt 1 too — what the
 * earlier attempts did (`attempts.ts`, `#82`) and the sentence a person added
 * for this attempt (`#104`). It is the only thing that
 * distinguishes a second attempt from the first one again, which is why it goes
 * through the same substitution as everything else rather than through a second
 * prompt: every attempt *is* a run, and giving one of them its own template
 * would be the beginning of the sixth gate point 0016 closed the set against.
 *
 * **A template with no slot gets it appended, rather than losing it.** That was
 * the one placeholder this is true of, and deliberately: a project writing its
 * own prompt can leave `{{title}}` out and mean it, but an attempt whose
 * history silently did not reach the agent is a run that costs the same and
 * knows nothing — a control the recipe claims and the code does not have, which
 * is `#58`'s shape and the thing this feature must not reintroduce.
 *
 * **`{{design}}` is the second, since `#265`, for exactly that reason.** `design`
 * is a step a recipe can declare an `agent:` at now, and what that agent returns
 * is the one thing `implement` gets from it (0058 §3). Dropped, it would be an
 * agent run bought by a line in the recipe whose answer nothing read — the same
 * silence as `#58`'s with the money spent before it. So it goes in the slot where
 * a template has one and is appended where it does not.
 *
 * **Empty is the ordinary case and adds nothing.** No recipe declares a `design:`
 * today and none has to — `defaultsAt` has no row for the step — so such a pass
 * renders byte-identically to what it rendered before this existed, which is the
 * property `prompt.test.ts` asserts about attempt 1 and is why the parameter
 * defaults to `""`.
 *
 * **The document and not `TheDesign`, since `#297`.** What crosses the step
 * boundary is the document *and* the locator; what reaches a prompt is the
 * document alone, because this function renders text it is handed and a locator
 * is a string only the plugin that wrote it can resolve (0066 §4). A prompt
 * carrying *your design is at `https://…`* would either be a URL the agent
 * cannot open or an instruction to go and fetch what it was already given — so
 * the caller reads `.document` and this signature does not widen.
 *
 * **Two callers pass nothing and are right to.** The board previews the *next*
 * attempt's prompt (`apps/board/src/lib/prompt.ts`), and the design does not exist
 * until that attempt runs `design` — a preview that invented one would be showing a
 * document nobody wrote. And `fixBrief` is a different prompt on purpose (0039 §2):
 * it opens *you are not given the implementer's reasoning*, and a design is another
 * agent's reasoning, so the round bought to answer a refusal is held to the
 * criterion and the code in front of it.
 *
 * **`checks` is the third substitution, and it is never blank** (`#319`).
 * `{{design}}` and `{{failure}}` render nothing when there is nothing to say,
 * and a template with no slot for either loses nothing because `join` drops the
 * blank. `checksBrief` has no blank form — even a project whose recipe declares
 * no command at `build:`, `proposed:` or `merge:` is told so, and every
 * project is told not to wait on a background task before it has committed,
 * because that is the sentence `#249` and `#308` were lost without and it has
 * to reach every run rather than only the ones a template remembered to ask
 * for.
 */
export function renderPrompt(
  template: string,
  ticket: { number: number; title: string; body: string },
  checks: readonly string[],
  failure = '',
  design = '',
): string {
  return renderPromptParts(template, ticket, checks, failure, design)
    .map((part) => (typeof part === 'string' ? part : part.text))
    .join('')
}

const SLOTS = /\{\{(issue|title|body|design|checks|failure)\}\}/g

/**
 * The same prompt as `renderPrompt`, built from parts (#928) so the conductor
 * can record the body and the design by reference and hand the agent exactly
 * the concatenation.
 *
 * **The template is split once and an insert is never scanned again.** The
 * `replaceAll` chain this replaced read `$&` and `$'` in a body as replacement
 * patterns and substituted a `{{design}}` found *inside* an earlier insert, so a
 * body that mentioned either was not handed verbatim. An unknown `{{x}}` stays
 * literal, as it did.
 *
 * `at.bodyAt` makes `{{body}}` a `TicketBody` part (the claim it was read from);
 * the design's document is a `StepPart`, which `recordPrompt` turns into a
 * `StepValue` reference only if it finds that exact text on the run's stream.
 */
export function renderPromptParts(
  template: string,
  ticket: { number: number; title: string; body: string },
  checks: readonly string[],
  failure = '',
  design = '',
  at: { bodyAt?: { stream: string; version: number }; asked?: string } = {},
): RecordPart[] {
  const drafted: RecordPart[] = design.trim() === '' ? [] : designBriefParts(design)
  const checked = checksBrief(checks, at.asked)
  const parts: RecordPart[] = []
  let from = 0
  for (const match of template.matchAll(SLOTS)) {
    parts.push(template.slice(from, match.index))
    from = match.index + match[0].length
    switch (match[1]) {
      case 'issue':
        parts.push(String(ticket.number))
        break
      case 'title':
        parts.push(ticket.title)
        break
      case 'body':
        parts.push(
          at.bodyAt === undefined ? ticket.body : { text: ticket.body, ref: { _tag: 'TicketBody', ...at.bodyAt } },
        )
        break
      case 'design':
        parts.push(...drafted)
        break
      case 'checks':
        parts.push(checked)
        break
      default:
        parts.push(failure)
    }
  }
  parts.push(template.slice(from))
  // The design first, the checks second and the history third: the design is
  // about the change, the checks are about the bar it is held to, and the
  // history is about the attempts at it. A block that said nothing is dropped,
  // so a template that carries a slot appends nothing for it — which keeps the
  // rule above one rule rather than two.
  const blocks: RecordPart[][] = [
    !template.includes('{{design}}') ? drafted : [],
    !template.includes('{{checks}}') ? [checked] : [],
    failure !== '' && !template.includes('{{failure}}') ? [failure] : [],
  ].filter((block) => block.some((part) => (typeof part === 'string' ? part : part.text) !== ''))
  if (blocks.length === 0) return parts
  parts.push('\n\n')
  blocks.forEach((block, index) => {
    if (index > 0) parts.push('\n\n')
    parts.push(...block)
  })
  parts.push('\n')
  return parts
}

/**
 * The commands this pass runs as commands, in declared order — `build:`,
 * `proposed:` and `merge:` together — what `checksBrief` names as the whole
 * of the bar.
 *
 * All three, and not `build:` alone, because `runPlugin.at` carries all three
 * legally (`recipe.ts:143-148`): a project whose recipe declares a `run:` at
 * `proposed` or `merge` has a command the pass runs and refuses on just as
 * much as one at `build`, and naming only `build:`'s would tell the agent a
 * command declared at either of the other two "is not this pass's to run"
 * when it plainly is (`#319`). `review` carries none — it returns findings and
 * judges nothing (0058 §3b) — and `prepared` runs before the implementer sees
 * the ticket, so there is nothing for either to add here.
 *
 * Only a `run:` action carries one. `file:`, `watch:` and everything else a
 * project may legally declare at these steps say nothing a fixer could run
 * again by hand, so they are passed over rather than stringified into
 * something that reads like a command and is not one.
 */
export function buildCommands(steps: {
  build: readonly StepAction[]
  proposed: readonly StepAction[]
  merge: readonly StepAction[]
}): string[] {
  const commandsAt = (actions: readonly StepAction[]) =>
    actions.filter((action): action is StepAction & { run: string } => 'run' in action).map((a) => a.run)
  return [...commandsAt(steps.build), ...commandsAt(steps.proposed), ...commandsAt(steps.merge)]
}

/**
 * **The two sentences `#319` exists to put in front of every agent**: what the
 * bar is, and that waiting for anything slower loses the work.
 *
 * `#249` ran the integration suite as part of doing a ticket and was killed at
 * its timeout with no commit at all. `#308` finished the work, verified it was
 * green, started a suite the gate does not run, scheduled a wakeup to check on
 * it, and was terminated under that wakeup — $13.17 and eight fixed findings,
 * gone with the worktree. Both are the same shape: a check this pass does not
 * owe, waited for anyway, and the one place `CLAUDE.md`'s rule did not reach is
 * the brief every agent is actually handed.
 *
 * **The bar is named from the recipe and not written in here.** `pnpm
 * typecheck && pnpm test` is this project's `build:` and not a fact about
 * every project `#319` is for — both briefs this renders into go to every
 * managed project, so the commands come from `buildCommands(recipe.steps)`
 * at the call site and this function only says what they mean.
 *
 * **Never empty**, unlike `designBrief` and the history: a project that
 * declares no command at `build:`, `proposed:` or `merge:` still has to be
 * told not to wait on a background task before it has committed, so the
 * second paragraph renders whatever the first says.
 *
 * **The commit-as-you-go paragraph is 0108 §20's**: a redo from the head costs
 * at most what the step had not yet committed, so the agent is asked to commit
 * each piece that works as it finishes it.
 */
export function checksBrief(commands: readonly string[], asked = ''): string {
  const bar =
    commands.length === 0
      ? "This project's recipe declares no command at `build:`, `proposed:` or `merge:`. " +
        'That names no single bar here — it is not license to skip verification, so run ' +
        'what the project ordinarily runs before you finish.'
      : [
          'Run this before you finish:',
          '',
          '```',
          commands.join('\n'),
          '```',
          '',
          'Those are every command this attempt runs against your change — at `build`, ' +
            '`proposed` and `merge` — and it is the whole of what this attempt asks you to ' +
            'run. A cold review and a judge check the result too, but neither is a ' +
            'command you run — anything slower or wider you might run yourself, another ' +
            'app\'s build, a suite this project calls "integration," anything that reaches a ' +
            "network, a database or another process, is not this attempt's to run, and its " +
            'result is not something this attempt owes.',
        ].join('\n')

  return [
    '## What this attempt checks, and what it does not',
    '',
    bar,
    '',
    '**Commit each piece that works as you finish it**, rather than holding the whole change ' +
      'until the end. An attempt that is cut off is redone from the head, so an interruption ' +
      'loses only the piece in progress and whatever you had not yet committed. The commands ' +
      'above are run against the final head, not against each commit, so a commit does not ' +
      'have to pass them — it has to be a piece that works.',
    '',
    '**Once you have changed anything, commit it before you verify something this turn ' +
      'cannot finish.** There is no later turn: the run ends with your final message, and ' +
      'nothing you start in the background or schedule wakes you up to see how it went. The ' +
      'worktree is released with whatever is uncommitted in it — a commit is cheap and can be ' +
      'amended, and an uncommitted change is gone with the worktree. Never wait on a ' +
      'background task before there is a commit.',
    // The commands this agent may ask Lingtai to run on the host (#1848), after the bar they are for.
    ...(asked === '' ? [] : ['', asked]),
  ].join('\n')
}

/**
 * **The document `design` produced, under a heading that says what it is not**
 * (`#265`).
 *
 * A heading rather than the bare text, because the agent reading this already has
 * the ticket and has to be told which is which: a design pasted unlabelled reads
 * as more ticket, and the two can disagree by construction — the ticket says what
 * is wanted and the design says how, so where they conflict the ticket is the one
 * that was asked for.
 *
 * Not in a fence. The document is prose written for this reader by another agent,
 * and a fence would say *this is data* about the one block that is an argument.
 */
function designBriefParts(design: string): RecordPart[] {
  return [
    [
      '## The design, written for this run before any code',
      '',
      'An agent was asked for the shape of this change before you started, and this is',
      'what it answered. It had the ticket and this worktree and nothing else — no more',
      'than you have — so it is where to start rather than an instruction: where it',
      'disagrees with the ticket, the ticket is what was asked for. Say so in your final',
      'message if you departed from it, and why.',
      '',
      '',
    ].join('\n'),
    { text: design.trim(), onStep: { field: 'document', trimmed: true } },
  ]
}

/** A split's child as the return brief names it; `title` null means this pass did not read it. */
export interface SplitReturnChild {
  number: number
  title: string | null
  stateReason: 'completed' | 'not_planned' | null
}

/**
 * The paragraph a split parent's return attempt is handed (#1263): the children's work is on the base, so
 * check each `## Done when` item against it. How a child closed is a hint, never the criterion.
 */
export function splitReturnParagraph(
  children: readonly SplitReturnChild[],
  doneWhen: readonly string[] | null,
): string {
  const lines = children.map((c) => {
    const how =
      c.title === null
        ? 'closed; title and reason not read on this pass'
        : c.stateReason === 'completed'
          ? 'closed as completed'
          : c.stateReason === 'not_planned'
            ? 'closed as not planned'
            : 'closed, reason not reported'
    return `- #${c.number}${c.title === null || c.title === '' ? '' : ` ${c.title}`} — ${how}`
  })
  const check =
    doneWhen === null
      ? 'This ticket has no `## Done when` section, so there is nothing to check items against and you may not declare `AlreadyDone`: implement what the ticket asks, or declare `Unclear`.'
      : 'Check each item under `## Done when` against the base. Implement only what is missing; if nothing is, declare `AlreadyDone` with each item and its evidence.'
  return (
    '\n\n## This ticket was split, and its children have closed\n\n' +
    'The children below are closed and their work is on the base branch. A child closed as not planned or as a duplicate did no work, so do not assume the ticket is done.\n\n' +
    `${lines.join('\n')}\n\n${check}\n`
  )
}
