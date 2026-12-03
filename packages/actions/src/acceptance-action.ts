import { runtimeVersionOfEffect } from '@lingtai/agent'
import { composePrompt, type PromptPart } from '@lingtai/domain'
/**
 * The `acceptance:` action: **an agent writes the ticket's acceptance script from its body, and it is committed
 * alone** (0132 §7, #1646).
 *
 * It is modelled on `makeDraftAction`, and answers `yields: 'design'` for the reason that decides everything below:
 * `design` has the `Asked` and `AnswerUnreadable` branches (`designResultOf`), and `nothing` would turn a question
 * into `setupRefused`.
 *
 * - **It never returns a `document` or a `locator`.** `designFrom` takes the last result that carries one, so a
 *   document here would replace the design note `implement` is briefed with. Its commit is its `head`, which is
 *   where the step's head then is.
 * - **The agent answers text and the action writes the file.** The reply is the script; it is parsed (`parseScript`)
 *   before anything is on disk, and only a script that parses is committed. One that does not is sent back once
 *   with the parser's refusals quoted, in a session of its own (`makeDraftAction`'s reason for a distinct id); still
 *   unparsable, it is `AnswerUnreadable`, which at `design` buys no round (`design` is not a `REFUSING_STEPS`).
 * - **A person's script is the specification.** Who wrote the path last is read from git before an agent is paid
 *   for: this action's own subject means a rerun and the script is written again; anything else means a person,
 *   and the action passes running no agent. A history that cannot be read does not finish — never "absent", which
 *   would overwrite a person's script. The history is asked again after the agent answers, since the agent took
 *   minutes; **that narrows the window between the last check and the write and cannot close it**, which no process
 *   can without a lock the worktree has not got.
 * - **One `spent` covers both runs**, so the pipeline appends one `RunSpent`: turns and durations are summed, usage
 *   is concatenated, and a cost is `null` where either run's was, because a number that left a run out would
 *   understate it.
 */
import { thePathForThisTicket } from '@lingtai/recipe'
import { parseScript } from '@lingtai/verify'
import { Effect } from 'effect'

import {
  liftPromise,
  recordedOr,
  redoParagraph,
  rerunId,
  type ActionContext,
  type ActionPort,
  type ActionResult,
  type ActionSpent,
} from './action.ts'
import { draftAnswer, spentOf, type AgentPortDeps, type ReviewIssue } from './agent-action.ts'
import { boundedEvidence } from './command.ts'
import type { KeptAnswer } from './file-action.ts'

/** Whose script is at a path, by the history rather than by the file. */
export type WhoWrote =
  | { readonly _tag: 'nobody' }
  | { readonly _tag: 'ours' }
  | { readonly _tag: 'a-person' }
  | { readonly _tag: 'unreadable'; readonly detail: string }

export interface AcceptancePortDeps {
  /** Writes the script and commits it alone, under this action's own subject. */
  keep(spec: { readonly path: string; readonly document: string }): Effect.Effect<KeptAnswer>
  whoWrote(path: string): Effect.Effect<WhoWrote>
  /** The recipe's `verify.scripts`, with the placeholder unexpanded. */
  scripts: string
  /** The text of the recipe's `verify.example`, from the worktree; null where there is none. */
  example: () => Effect.Effect<string | null>
  /**
   * Whether the ticket is `brief` (0132 §8), and so may be answered *no script* (#1676). A getter: admit sets it
   * after the deps are built. Unknown (`null`) is `spec`.
   */
  readonly brief: boolean | null
  /** Each `verify.environments` entry's `seed` path. */
  seeds: readonly { readonly name: string; readonly seed: string | null }[]
}

/** `AcceptancePortDeps` with promises, as every other kind's deps are handed to `actionPortDepsFrom`. */
export interface AcceptanceActionDeps {
  keep(spec: { readonly path: string; readonly document: string }): Promise<KeptAnswer>
  whoWrote(path: string): Promise<WhoWrote>
  scripts: string
  example(): Promise<string | null>
  readonly brief: boolean | null
  seeds: AcceptancePortDeps['seeds']
}

/** Lifts promise deps; a rejection is a defect, as for every other kind. */
export const acceptancePortDepsFrom = (deps: AcceptanceActionDeps): AcceptancePortDeps => ({
  keep: (spec) => liftPromise(() => deps.keep(spec)),
  whoWrote: (path) => liftPromise(() => deps.whoWrote(path)),
  scripts: deps.scripts,
  example: () => liftPromise(() => deps.example()),
  get brief() {
    return deps.brief
  },
  seeds: deps.seeds,
})

export interface AcceptanceActionSpec {
  name: string
  /** The recipe's `model:` for the runtime, as `agent:` has it. */
  model?: string
}

const BODY_SLOT = '\u0000body\u0000'

function acceptanceText(
  issue: ReviewIssue,
  example: string | null,
  seeds: AcceptancePortDeps['seeds'],
  path: string,
  brief: boolean,
): string {
  const seedLines = seeds.filter((s) => s.seed !== null).map((s) => `- \`${s.seed}\` (the \`${s.name}\` environment)`)
  return `You are writing the acceptance script for a change nobody has written yet. A script is what a person
reads to decide whether the change does what the ticket says, and what a model then follows in a browser once the
change is built. You have the ticket and the worktree as it stands now, which is the base and not the change.

## The ticket

#${issue.ref} — ${issue.title}

${issue.body}

## The format

${
  example === null
    ? '_The recipe names no example script, or the file is not there. Use `## ` for a use case, and under it `given:`, `do:`, `check:` and `look:` lines, one step each._'
    : `This is the example the project keeps. Follow its format exactly:\n\n\`\`\`\n${example}\n\`\`\``
}

## What to write

One use case for each thing the ticket's "Use cases" section describes, or, where it has none, for each thing its
"Done when" says a person can see. The script is read at \`${path}\`.

${
  seedLines.length === 0
    ? 'The recipe declares no seed. Use no `given:` lines.'
    : `A \`given:\` line names a function the project's seed exports. Read these files for the names it has, and use only those:\n\n${seedLines.join('\n')}`
}

Read the application's routes from the repository for the \`do: open /path\` lines, and use only routes that exist.
**Derive each expected value from the ticket**, never from an implementation: nothing has been written, so there is
none to read, and a value copied from the code the author is about to write would only prove the code agrees with
itself.

Read whatever you need to in this worktree. **Do not change it**: do not edit a file, do not run a command that
writes one, do not commit, and do not start the application or a browser. The script is committed from your reply,
and what you leave behind is not read.

${QUESTION_NOTE}
${brief ? `\n${DECLINE_NOTE}\n` : ''}
Reply with the script and nothing else: no preamble, no summary, no code fence around it.
`
}

const DECLINE_NOTE = [
  'This ticket is `brief`, so it may get no script at all: where nothing in it can be checked by a person in a',
  'browser, reply with exactly this and nothing else, a fence whose body is the reason in a sentence or two. The',
  'reason is shown on the pull request.',
  '',
  '```no-script',
  'why no script is possible for this ticket',
  '```',
].join('\n')

/** A whole-answer `no-script` fence's body, or `null` where the answer is not one. */
export function declinedReasonOfAnswer(document: string): string | null {
  const m = /^```no-script[ \t]*\r?\n([\s\S]*?)\r?\n?```$/.exec(document.trim())
  return m !== null && !m[1]!.includes('```') ? m[1]!.trim() : null
}

const QUESTION_NOTE = [
  'If the ticket leaves something undecided that the script cannot be written without, ask it instead of writing',
  'one; the common answer is a script. To ask, reply with exactly this and nothing else: at most five questions in',
  'one fence, as a JSON array. Each question is one sentence (`text`) with two to four `answers`, each saying what',
  'choosing it means for the script, and `recommended` names the `id` of the answer you would choose. Every `id`',
  'is short and unique:',
  '',
  '```question',
  '[',
  '  {',
  '    "id": "q1",',
  '    "text": "the one thing somebody has to tell you, in a sentence",',
  '    "answers": [',
  '      { "id": "a", "text": "the reading you recommend — what the script then checks" },',
  '      { "id": "b", "text": "the other reading — what the script then checks" }',
  '    ],',
  '    "recommended": "a"',
  '  }',
  ']',
  '```',
].join('\n')

function partsOf(issue: ReviewIssue, text: (issue: ReviewIssue) => string): PromptPart[] {
  const pieces = text({ ...issue, body: BODY_SLOT }).split(BODY_SLOT)
  if (pieces.length !== 2) return [text(issue)]
  const body: PromptPart =
    issue.bodyAt === undefined
      ? issue.body
      : { text: issue.body, ref: { _tag: 'TicketBody', stream: issue.bodyAt.stream, version: issue.bodyAt.version } }
  return [pieces[0]!, body, pieces[1]!]
}

/** The answer as a script: a whole-answer code fence is taken off, as a model often fences. */
export function scriptTextOf(document: string): string {
  const fenced = /^```[A-Za-z]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(document.trim())
  return fenced !== null && !fenced[1]!.includes('\n```') ? fenced[1]! : document.trim()
}

/** Why a `no-script` answer was refused: said of the ticket's own mode, and a `brief` one is told what is missing. */
const noDecline = (brief: boolean): string =>
  brief
    ? 'a `no-script` answer needs a reason in its fence; give one, or write the script'
    : 'a `no-script` answer is allowed only where the ticket is `brief`; this ticket is not, so a script is required'

function refusalsText(refusals: readonly { line: number | null; text: string; reason: string }[]): string {
  return refusals
    .map(
      (r) =>
        `- ${r.line === null ? 'the script' : `line ${r.line}`}: ${r.reason}${r.text === '' ? '' : ` (\`${r.text}\`)`}`,
    )
    .join('\n')
}

/** Two runs' spend as one. */
function sumSpent(first: ActionSpent, second: ActionSpent | undefined): ActionSpent {
  if (second === undefined) return first
  return {
    runtime: first.runtime,
    turns: first.turns + second.turns,
    durationMs: first.durationMs + second.durationMs,
    costUsd: first.costUsd === null || second.costUsd === null ? null : first.costUsd + second.costUsd,
    usage: [...first.usage, ...second.usage],
  }
}

export function makeAcceptanceAction(
  spec: AcceptanceActionSpec,
  agent: AgentPortDeps,
  deps: AcceptancePortDeps,
): ActionPort {
  return {
    name: spec.name,
    kind: 'acceptance',
    yields: 'design',

    run: (context: ActionContext): Effect.Effect<ActionResult> =>
      Effect.gen(function* () {
        const issue = yield* agent.issue()
        const expanded = thePathForThisTicket(deps.scripts, issue.ref)
        if ('escapes' in expanded) {
          return {
            verdict: 'did-not-finish',
            evidence: `the script was not written: \`${deps.scripts}\` is not a path inside the worktree for #${issue.ref} — ${expanded.escapes}`,
            findings: [],
          }
        }
        const path = expanded.path

        const keptAsItIs = (): ActionResult => ({
          verdict: 'passed',
          evidence: `a script was already written at \`${path}\`, by a person — kept as it is, and no agent ran`,
          findings: [],
        })
        const before = yield* deps.whoWrote(path)
        if (before._tag === 'unreadable') {
          return {
            verdict: 'did-not-finish',
            evidence: `the history of \`${path}\` could not be read (${before.detail}), so whether a person wrote a script there is not known and nothing was written`,
            findings: [],
          }
        }
        if (before._tag === 'a-person') return keptAsItIs()

        const example = yield* deps.example()
        const brief = deps.brief === true
        const text = (i: ReviewIssue) => acceptanceText(i, example, deps.seeds, path, brief)
        const draftId = rerunId(`${context.runId}:design:${spec.name}`, context)
        context.log?.note('design', `${draftId} · writing the script for #${issue.ref}`)

        const runOnce = (id: string, composed: ReturnType<typeof composePrompt>, label: string) =>
          Effect.gen(function* () {
            if (context.prompted !== undefined) {
              const version = yield* runtimeVersionOfEffect(agent.runtime, context.env, context.cwd)
              yield* liftPromise(() => context.prompted?.(`${label}@${composed.handed.length}`, composed, version))
            }
            const outcome = yield* agent.runtime.run({
              ...(context.signal === undefined ? {} : { signal: context.signal }),
              runId: id,
              cwd: context.cwd,
              prompt: composed.handed,
              ...(spec.model === undefined ? {} : { model: spec.model }),
              settingsPath: agent.settingsPath,
              ...(agent.sandboxFor === undefined
                ? {}
                : yield* agent.sandboxFor(id, context.cwd, {
                    step: 'design',
                    action: spec.name,
                    runtime: agent.runtime.capabilities.id,
                  })),
              log: context.log,
              traceTools: true,
              env: context.env,
              limits: agent.limits,
            })
            return {
              answer: draftAnswer(outcome, agent.runtime.capabilities.id),
              spent: spentOf(outcome, agent.runtime),
            }
          })

        const first = composePrompt([
          ...(context.redo === undefined ? [] : [`${redoParagraph(context.redo)}\n\n`]),
          ...partsOf(issue, text),
        ])
        const composed = recordedOr(
          context,
          spec.name,
          first,
          context.redo === undefined ? undefined : redoParagraph(context.redo),
        )
        const one = yield* runOnce(draftId, composed, 'acceptance')
        // A question, a runtime that never started, or one that did not finish: the drafter's own answers.
        if (one.answer.verdict !== 'passed') return { ...one.answer, spent: one.spent }

        // A decline is read before the script parser, which would refuse the fence (#1676).
        const declinedFrom = (document: string | undefined) => {
          const reason = declinedReasonOfAnswer(document ?? '')
          return reason === null ? null : brief && reason !== '' ? reason : ('refused' as const)
        }
        const declinedResult = (reason: string, spent: ActionSpent): ActionResult => ({
          verdict: 'passed',
          evidence: `no acceptance script: ${reason}`,
          findings: [],
          declined: { reason },
          spent,
        })
        const first1 = declinedFrom(one.answer.document)
        if (first1 !== null && first1 !== 'refused') return declinedResult(first1, one.spent)

        let script = scriptTextOf(one.answer.document ?? '')
        let parsed =
          first1 === 'refused'
            ? ({ ok: false, refusals: [{ line: null, text: '', reason: noDecline(brief) }] } as const)
            : parseScript(script)
        let spent = one.spent
        if (!parsed.ok) {
          const again = composePrompt([
            ...partsOf(issue, text),
            `\n## Your last answer was refused\n\nYou answered:\n\n${
              script === ''
                ? '(nothing)'
                : script
                    .split('\n')
                    .map((l) => `    ${l}`)
                    .join('\n')
            }\n\nIt does not parse:\n\n${refusalsText(parsed.refusals)}\n\nReply with the whole script again, fixed, and nothing else.\n`,
          ])
          const two = yield* runOnce(
            rerunId(`${context.runId}:design:${spec.name}:again`, context),
            again,
            'acceptance',
          )
          spent = sumSpent(one.spent, two.spent)
          if (two.answer.verdict !== 'passed') return { ...two.answer, spent }
          const second = declinedFrom(two.answer.document)
          if (second !== null && second !== 'refused') return declinedResult(second, spent)
          script = scriptTextOf(two.answer.document ?? '')
          parsed =
            second === 'refused'
              ? ({ ok: false, refusals: [{ line: null, text: '', reason: noDecline(brief) }] } as const)
              : parseScript(script)
          if (!parsed.ok) {
            return {
              verdict: 'failed',
              evidence: boundedEvidence(
                `the acceptance agent twice wrote a script that does not parse, so none was committed:\n${refusalsText(parsed.refusals)}`,
              ),
              findings: [],
              unreadable: true,
              spent,
            }
          }
        }

        // The agent took minutes: a person may have committed a script meanwhile.
        const after = yield* deps.whoWrote(path)
        if (after._tag === 'unreadable') {
          return {
            verdict: 'did-not-finish',
            evidence: `the history of \`${path}\` could not be read (${after.detail}), so nothing was written`,
            findings: [],
            spent,
          }
        }
        if (after._tag === 'a-person') return { ...keptAsItIs(), spent }

        const kept = yield* deps.keep({ path, document: script })
        if ('notKept' in kept) {
          return {
            verdict: 'did-not-finish',
            evidence: `the script was not kept at \`${path}\`: ${kept.notKept}`,
            findings: [],
            spent,
          }
        }
        return {
          verdict: 'passed',
          evidence: `wrote the script for #${issue.ref} to \`${kept.at}\` (${parsed.useCases.length} use case${parsed.useCases.length === 1 ? '' : 's'}), committed to the branch`,
          findings: [],
          spent,
          ...(kept.head === undefined ? {} : { head: kept.head }),
        }
      }),
  }
}
