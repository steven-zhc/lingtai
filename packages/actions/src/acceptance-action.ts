import { runtimeVersionOfEffect, type RunOutcome } from '@lingtai/agent'
import {
  ANSWER_SCHEMAS,
  composePrompt,
  useCasesOf,
  type CaseEdit,
  type PromptPart,
  type TranslatedStep,
  type UseCaseText,
} from '@lingtai/domain'
/**
 * The `acceptance:` action: **an agent writes the ticket's acceptance cases from its body, and it is committed
 * alone** (0132 §7, #1646).
 *
 * It is modelled on `makeDraftAction`, and answers `yields: 'design'` for the reason that decides everything below:
 * `design` has the `Asked` and `AnswerUnreadable` branches (`designResultOf`), and `nothing` would turn a question
 * into `setupRefused`.
 *
 * - **It never returns a `document` or a `locator`.** `designFrom` takes the last result that carries one, so a
 *   document here would replace the design note `implement` is briefed with. Its commit is its `head`, which is
 *   where the step's head then is.
 * - **The agent answers text and the action writes the file.** The reply is the cases; they are parsed (`parseSentences`)
 *   before anything is on disk, and only cases that parse are committed. Cases that do not are sent back once
 *   with the parser's refusals quoted, in a session of its own (`makeDraftAction`'s reason for a distinct id); still
 *   unparsable, it is `AnswerUnreadable`, which at `design` buys no round (`design` is not a `REFUSING_STEPS`).
 * - **A person's cases are the specification.** Who wrote the path last is read from git before an agent is paid
 *   for: this action's own subject means a rerun and the cases are written again; anything else means a person,
 *   and the action passes running no agent. A history that cannot be read does not finish — never "absent", which
 *   would overwrite a person's cases. The history is asked again after the agent answers, since the agent took
 *   minutes; **that narrows the window between the last check and the write and cannot close it**, which no process
 *   can without a lock the worktree has not got.
 * - **One `spent` covers both runs**, so the pipeline appends one `RunSpent`: turns and durations are summed, usage
 *   is concatenated, and a cost is `null` where either run's was, because a number that left a run out would
 *   understate it.
 */
import { thePathForThisTicket } from '@lingtai/recipe'
import {
  CASE_WRITING_RULES,
  currentEntries,
  resolve,
  unanchoredNegatives,
  mergeEntries,
  parseSentences,
  readSeeds,
  readSteps,
  entriesOf,
  readTranslation,
  stepsOf,
  SeedFiles,
  sentenceHash,
  stepsPathOf,
  translationPrompt,
  untranslatedOf,
  writeSteps,
  type Refusal,
  type SeedFilesError,
  type SentenceParse,
  type SentenceUseCase,
  type StepEntry,
} from '@lingtai/verify'
import { Cause, Effect } from 'effect'

import {
  liftPromise,
  recordedOr,
  redoParagraph,
  rerunId,
  type ActionContext,
  type ActionPort,
  type ActionResult,
  type ActionSpent,
  NEEDS_INPUT,
} from './action.ts'
import { draftAnswer, spentOf, type AgentPortDeps, type ReviewIssue } from './agent-action.ts'
import {
  answerSectionOf,
  applyEdits,
  casesAnsweredSubject,
  casesReviewOf,
  casesRoundSubject,
  quoteInBody,
  roundMessage,
  type Mistranslated,
} from './case-review.ts'
import { boundedEvidence } from './command.ts'
import type { KeptAnswer } from './file-action.ts'

/** One seed as the reader returns it (#1697): its frontmatter and the directory its `SEED.md` is in. */
export type ListedSeed = Effect.Success<ReturnType<typeof readSeeds>>['seeds'][number]

/** Where the seeds are listed and read from; `@lingtai/verify`'s `SeedFiles` service, handed in as a value. */
export interface SeedFilesPort {
  readonly list: (dir: string) => Effect.Effect<readonly string[] | null, SeedFilesError>
  readonly read: (file: string) => Effect.Effect<string | null, SeedFilesError>
}

/** Whose cases are at a path, by the history rather than by the file. */
export type WhoWrote =
  | { readonly _tag: 'nobody' }
  | { readonly _tag: 'ours' }
  | { readonly _tag: 'a-person' }
  | { readonly _tag: 'unreadable'; readonly detail: string }

export interface AcceptancePortDeps {
  /** Writes the cases and commits them alone, under this action's own subject. */
  keep(spec: {
    readonly path: string
    readonly document: string
    /** The commit's subject, where it is not the plain one: a fix round's (#1714). */
    readonly message?: string
    /** Files kept in the same commit: the translation beside the cases (0132 §2). */
    /**
     * The text the document was made over (`null`: no file). The keep writes only where the file still holds it,
     * read at the write itself, so a save or a commit made since is refused rather than written over (#1820).
     */
    readonly over?: string | null
    readonly also?: readonly {
      readonly path: string
      readonly document: string
      readonly over?: string | null
    }[]
  }): Effect.Effect<KeptAnswer>
  whoWrote(path: string): Effect.Effect<WhoWrote>
  /**
   * The change round `round` already committed at `path`, read off the commit (#1714): a process that stopped between
   * that commit and the step's `StepEnded` left it on the branch and nowhere in the log. Absent: nothing is read.
   */
  roundChange?(path: string, round: number, answered?: string): Effect.Effect<RoundChangeAnswer>
  /** The text of the cases file in the worktree as it stands, or `null` where it cannot be read (#1714). */
  read(path: string): Effect.Effect<string | null>
  /**
   * The cases path of the ticket folder the attempt's own recorded recipe names, placeholder unexpanded (#1722).
   * `null`: the attempt's record cannot be read, so which folder is its own is not known and nothing is written.
   */
  cases: () => Effect.Effect<string | null>
  /** The text of the recipe's `verify.example`, from the worktree; null where there is none. */
  example: () => Effect.Effect<string | null>
  /**
   * Lingtai's generic example (#1770), read only where `example` is `null`. A failure is an error and never a quiet
   * fall back: the install is broken, and the cases agent is not paid for until it is not.
   */
  template: () => Effect.Effect<string, Error>
  /**
   * Whether the ticket is `brief` (0132 §8), and so may be answered *no cases* (#1676). A getter: admit sets it
   * after the deps are built. Unknown (`null`) is `spec`.
   */
  readonly brief: boolean | null
  /** The recipe's `verify.seeds`: the directory whose subdirectories each hold a `SEED.md` (#1700). */
  seeds: string
  /** Reads `seeds` from the worktree; paths come back in the form `seeds` was given. */
  seedFiles: SeedFilesPort
  /** The recipe's `verify.checkModel`: the small model that checks the cases name only steps the runner can do (#1713). */
  checkModel: string
  /**
   * An empty directory of this action's own, where its agent and the cases check run (#1752). It runs beside the
   * implementer and never sees the worktree the implementer is writing in.
   */
  workdir: () => Effect.Effect<string>
}

/** What reading a round's already-committed change answers: it, none, or that it could not be read. */
export type RoundChangeAnswer =
  | { readonly edits: readonly CaseEdit[]; readonly note?: string }
  | { readonly unreadable: string }
  | null

/** `AcceptancePortDeps` with promises, as every other kind's deps are handed to `actionPortDepsFrom`. */
export interface AcceptanceActionDeps {
  keep(spec: {
    readonly path: string
    readonly document: string
    readonly message?: string
    /**
     * The text the document was made over (`null`: no file). The keep writes only where the file still holds it,
     * read at the write itself, so a save or a commit made since is refused rather than written over (#1820).
     */
    readonly over?: string | null
    readonly also?: readonly {
      readonly path: string
      readonly document: string
      readonly over?: string | null
    }[]
  }): Promise<KeptAnswer>
  whoWrote(path: string): Promise<WhoWrote>
  roundChange?(path: string, round: number, answered?: string): Promise<RoundChangeAnswer>
  read(path: string): Promise<string | null>
  cases: () => Promise<string | null>
  example(): Promise<string | null>
  template(): Promise<string>
  readonly brief: boolean | null
  seeds: string
  seedFiles: SeedFilesPort
  checkModel: string
  workdir: () => Promise<string>
}

/** Lifts promise deps; a rejection is a defect, as for every other kind. */
export const acceptancePortDepsFrom = (deps: AcceptanceActionDeps): AcceptancePortDeps => ({
  keep: (spec) => liftPromise(() => deps.keep(spec)),
  whoWrote: (path) => liftPromise(() => deps.whoWrote(path)),
  ...(deps.roundChange === undefined
    ? {}
    : {
        roundChange: (path: string, round: number, answered?: string) =>
          liftPromise(() => deps.roundChange!(path, round, answered)),
      }),
  read: (path) => liftPromise(() => deps.read(path)),
  cases: () => liftPromise(() => deps.cases()),
  example: () => liftPromise(() => deps.example()),
  template: () =>
    Effect.tryPromise({ try: () => deps.template(), catch: (e) => (e instanceof Error ? e : new Error(String(e))) }),
  get brief() {
    return deps.brief
  },
  seeds: deps.seeds,
  seedFiles: deps.seedFiles,
  checkModel: deps.checkModel,
  workdir: () => liftPromise(() => deps.workdir()),
})

export interface AcceptanceActionSpec {
  name: string
  /** The recipe's `model:` for the runtime, as `agent:` has it. */
  model?: string
}

/** The step this action runs at since #1752; its dispatch ids and sandbox rows carry it. */
const STEP = 'implement' as const

const BODY_SLOT = '\u0000body\u0000'

function seedsSection(seeds: readonly ListedSeed[]): string {
  if (seeds.length === 0) {
    return `The project has no seeds. Use no \`given:\` lines. A case that needs state that does not exist yet (a project, a user, a
record) cannot be written: that is a \`missing-seed\`.`
  }
  const list = seeds
    .map((s) => {
      const params = Object.entries(s.params)
      return [
        `- \`${s.name}\` — ${s.description.trim()}`,
        ...(params.length === 0 ? [] : [`  params: ${params.map(([k, v]) => `\`${k}\` — ${v}`).join('; ')}`]),
      ].join('\n')
    })
    .join('\n')
  return `A case that needs state to exist before it starts begins with a \`given:\` line that chooses one of these seeds
and says, in a sentence, what the case needs from it:

\`given: <seed> <sentence>\`

${list}

Name only a seed in this list: any other name is refused. A case that needs no prior state has no \`given:\`. Where no seed here makes the state a case needs,
that is a \`missing-seed\`.`
}

/** The directory a path is in, as the prompt names the design note beside the cases. */
const folderOf = (path: string): string => path.replace(/\/[^/]*$/, '')

function acceptanceText(
  issue: ReviewIssue,
  example: { readonly text: string; readonly own: boolean },
  seeds: readonly ListedSeed[],
  path: string,
  brief: boolean,
  design: string | null,
): string {
  return `You are writing the acceptance cases for a change nobody has written yet. The cases are what a person
reads to decide whether the change does what the ticket says, and what a model then follows in a browser once the
change is built. You have the ticket, the design note and nothing else: the change is being written at the same
time by somebody else, and you never see it.

## The ticket

#${issue.ref} — ${issue.title}

${issue.body}

## The design note

${
  design === null || design.trim() === ''
    ? `There is no design note for this ticket (\`${folderOf(path)}/design.md\` was not written).`
    : `This is \`${folderOf(path)}/design.md\`, the note the implementer is briefed with:\n\n${design}`
}

## The format

${
  example.own
    ? `This is the example the project keeps. Follow its format exactly:\n\n\`\`\`\n${example.text}\n\`\`\``
    : `The project keeps no example at its \`verify.example\`, so this is Lingtai's generic one. Follow its format exactly, and take the routes from the ticket and the design note, not from here:\n\n\`\`\`\n${example.text}\n\`\`\``
}

The example's own \`# \` title line is not part of the format: do not copy it. Your cases start at their first \`## \` use case.

## What to write

One use case for each thing the ticket's "Use cases" section describes, or, where it has none, for each thing its
"Done when" says a person can see. The cases are read at \`${path}\`.

${seedsSection(seeds)}

Write every step as one plain sentence in a \`- \` list item (only \`given:\` keeps its word): complete and unambiguous, the
way a person would say it, naming what the page shows or does not show. You do not choose how a step is run: Lingtai
translates each sentence into a runnable step, an action, a value compared by code or a question about the screen.
Take the routes for the pages you open from the ticket and the design note, and invent none they do not name.

${CASE_WRITING_RULES}

**Derive each expected value from the ticket**, never from an implementation: you have none to read, and a value
copied from the code the author is writing would only prove the code agrees with itself.

You have no worktree. Do not edit a file, do not run a command that writes one, do not commit, and do not start the
application or a browser. The cases are committed from your reply, and what you leave behind is not read.

${QUESTION_NOTE}

${MISSING_SEED_NOTE}
${brief ? `\n${DECLINE_NOTE}\n` : ''}
Reply with the cases and nothing else: no preamble, no summary, no code fence around it.
`
}

const DECLINE_NOTE = [
  'This ticket is `brief`, so it may get no cases at all: where nothing in it can be checked by a person in a',
  'browser, reply with exactly this and nothing else, a fence whose body is the reason in a sentence or two. The',
  'reason is shown on the pull request.',
  '',
  '```no-cases',
  'why no cases are possible for this ticket',
  '```',
].join('\n')

/** A whole-answer `no-cases` fence's body, or `null` where the answer is not one. */
export function declinedReasonOfAnswer(document: string): string | null {
  const m = /^```no-cases[ \t]*\r?\n([\s\S]*?)\r?\n?```$/.exec(document.trim())
  return m !== null && !m[1]!.includes('```') ? m[1]!.trim() : null
}

const MISSING_SEED_NOTE = [
  'If a case needs state that no seed above makes, do not invent a seed name and do not leave the case out: reply with',
  'exactly this and nothing else, a fence whose body says which state is missing, in a sentence.',
  '',
  '```missing-seed',
  'the state a case needs and no seed makes',
  '```',
].join('\n')

/** A whole-answer `missing-seed` fence's body, or `null` where the answer is not one. */
export function missingSeedOfAnswer(document: string): string | null {
  const m = /^```missing-seed[ \t]*\r?\n([\s\S]*?)\r?\n?```$/.exec(document.trim())
  return m !== null && !m[1]!.includes('```') ? m[1]!.trim() : null
}

/** What a `spec` ticket's stop says: add the seed and requeue, since answering is redone in a worktree without it. */
const missingTestData = (description: string, ref: string | number): string =>
  `missing test data: ${description}. Add a seed (\`lingtai seed write "…"\`, then \`lingtai seed merge <name>\`) and run \`lingtai requeue #${ref}\`.`

/**
 * \`parseSentences\`, and every \`given:\` held to the seeds the project has (#1700). A \`missing-seed\` fence anywhere in
 * the answer is refused too: the parser skips lines it does not know, so the cases would be committed with it.
 */
export function parseAgainst(cases: string, names: readonly string[]): SentenceParse {
  const parsed = parseSentences(cases)
  const refusals: Refusal[] = parsed.ok ? [] : [...parsed.refusals]
  cases.split('\n').forEach((l, i) => {
    if (/^\s*```missing-seed/.test(l)) {
      refusals.push({
        line: i + 1,
        text: '',
        reason: 'a `missing-seed` answer is the whole reply: write the cases or the fence, not both',
      })
    }
  })
  if (parsed.ok) {
    const known = new Set(names)
    for (const uc of parsed.useCases) {
      for (const step of uc.steps) {
        if (step.kind === 'given' && !known.has(step.seed)) {
          refusals.push({
            line: step.line,
            text: `given: ${step.seed} ${step.sentence}`,
            reason: `no seed is named "${step.seed}"; ${names.length === 0 ? 'there are no seeds' : `the seeds are: ${names.join(', ')}`}`,
          })
        }
      }
    }
  }
  return refusals.length === 0 && parsed.ok ? parsed : { ok: false, refusals }
}

const QUESTION_NOTE = [
  'If the ticket leaves something undecided that the cases cannot be written without, ask it instead of writing',
  'them; the common answer is the cases. To ask, reply with exactly this and nothing else: at most five questions in',
  'one fence, as a JSON array. Each question is one sentence (`text`) with two to four `answers`, each saying what',
  'choosing it means for the cases, and `recommended` names the `id` of the answer you would choose. Every `id`',
  'is short and unique:',
  '',
  '```question',
  '[',
  '  {',
  '    "id": "q1",',
  '    "text": "the one thing somebody has to tell you, in a sentence",',
  '    "answers": [',
  '      { "id": "a", "text": "the reading you recommend — what the cases then check" },',
  '      { "id": "b", "text": "the other reading — what the cases then check" }',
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

/** The answer as cases: a whole-answer code fence is taken off, as a model often fences. */
export function casesTextOf(document: string): string {
  const fenced = /^```[A-Za-z]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(document.trim())
  return fenced !== null && !fenced[1]!.includes('\n```') ? fenced[1]! : document.trim()
}

/**
 * The example's own `# ` title is not part of its format: an answer that copies it as line 1 has it dropped,
 * with the blank lines after it, before anything is parsed, so every line number is the committed one.
 */
export function withoutExampleTitle(cases: string, exampleText: string): string {
  const title = exampleText
    .split('\n')
    .find((l) => l.trim() !== '')
    ?.trim()
  if (title === undefined || !title.startsWith('# ')) return cases
  const lines = cases.split('\n')
  const at = lines.findIndex((l) => l.trim() !== '')
  if (at === -1 || lines[at]!.trim() !== title) return cases
  let next = at + 1
  while (next < lines.length && lines[next]!.trim() === '') next++
  return lines.slice(next).join('\n')
}

/** Why a `no-cases` answer was refused: said of the ticket's own mode, and a `brief` one is told what is missing. */
const noDecline = (brief: boolean): string =>
  brief
    ? 'a `no-cases` answer needs a reason in its fence; give one, or write the cases'
    : 'a `no-cases` answer is allowed only where the ticket is `brief`; this ticket is not, so the cases are required'

function refusalsText(refusals: readonly { line: number | null; text: string; reason: string }[]): string {
  return refusals
    .map(
      (r) =>
        `- ${r.line === null ? 'the cases' : `line ${r.line}`}: ${r.reason}${r.text === '' ? '' : ` (\`${r.text}\`)`}`,
    )
    .join('\n')
}

/** A claim of a ticket's use case that no step of the cases checks (#1885). */
export type Uncovered = { readonly title: string; readonly claim: string }

/** The coverage call's result: the claims no step checks, or why the call could not say. */
export type CoverResult =
  | { readonly ok: true; readonly uncovered: readonly Uncovered[]; readonly spent: ActionSpent | null }
  | { readonly ok: false; readonly why: string; readonly spent: ActionSpent | null }

const COVERAGE_REASON =
  "the use case says this and no step checks it: check it among the case's own rows, or ask it as a look:"

/** What the send-back quotes: the claim, with no line (it is about the file, not one line of it). */
export const coverageRefusals = (uncovered: readonly Uncovered[]): Refusal[] =>
  uncovered.map((u) => ({ line: null, text: u.claim, reason: COVERAGE_REASON }))

/** The prompt of the coverage call: which steps check each claim of each use case. */
export function coveragePrompt(useCases: readonly UseCaseText[], numberedCases: string): string {
  const entries = useCases.map((u) => `### ${u.title}\n${u.text}`).join('\n\n')
  return [
    "You check that a file of acceptance cases still checks everything a ticket's use cases say. You change nothing.",
    '',
    "The ticket's use cases:",
    '',
    entries,
    '',
    'The cases file, each line numbered:',
    '',
    numberedCases,
    '',
    'For each use case, list its claims: each thing its text says that a page could show or do, as a phrase copied',
    "word for word from that use case's text. For each claim list the numbers of the lines whose steps check it.",
    '',
    '- A `look:` line counts as checking a claim.',
    '- A `given:` line sets up state and checks nothing: never list it.',
    '- A claim no line checks has an empty `lines`.',
    '- Be lenient: a line that is about the claim, even loosely, checks it.',
    '',
    'Answer through the schema and nothing else.',
  ].join('\n')
}

/**
 * The claims of the answer that no step checks, or `null` where it cannot be read. **The code reads, not the model**: a
 * claim counts only if it is found in its own use case's text, and a line counts only if it is the line of a step that
 * is not a `given:`.
 */
export function readCoverage(
  structured: unknown,
  useCases: readonly UseCaseText[],
  checkingLines: ReadonlySet<number>,
): Uncovered[] | null {
  if (typeof structured !== 'object' || structured === null) return null
  const answered = (structured as { useCases?: unknown }).useCases
  if (!Array.isArray(answered)) return null
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
  const out: Uncovered[] = []
  const seen = new Set<string>()
  // **A use case the answer did not assess is not a use case that is covered**: it counts only once an entry of its own
  // lists a claim found in its text. An empty answer, or an omitted entry, is an answer the check cannot read.
  const assessed = new Set<UseCaseText>()
  for (const entry of answered as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return null
    const { title, claims } = entry as { title?: unknown; claims?: unknown }
    if (typeof title !== 'string' || !Array.isArray(claims)) return null
    const ticket = useCases.find((u) => norm(u.title) === norm(title))
    if (ticket === undefined) continue
    for (const c of claims as unknown[]) {
      if (typeof c !== 'object' || c === null) return null
      const { claim, lines } = c as { claim?: unknown; lines?: unknown }
      if (typeof claim !== 'string' || !Array.isArray(lines)) return null
      if (!quoteInBody(ticket.text, claim)) continue
      assessed.add(ticket)
      if ((lines as unknown[]).some((l) => typeof l === 'number' && checkingLines.has(l))) continue
      const key = `${ticket.title}\u0000${norm(claim)}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ title: ticket.title, claim: claim.replace(/\s+/g, ' ').trim() })
    }
  }
  if (useCases.some((u) => !assessed.has(u))) return null
  return out
}

/** What the action says of coverage: one line per unchecked claim, or that the check could not run, or nothing. */
export function coverageNote(result: CoverResult | null): string | null {
  if (result === null) return null
  if (!result.ok) return `the coverage check could not run: ${result.why}`
  if (result.uncovered.length === 0) return null
  return result.uncovered.map((u) => `use case "${u.title}": "${u.claim}" has no step`).join('\n')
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

/**
 * The form check's prompt (#1713, 0132 §2): it translates the requested sentences and refuses the ones that are not one
 * step, in the one call. `translationPrompt` is `@lingtai/verify`'s, so `lingtai verify run` asks the same.
 */
export const casesCheckPrompt = translationPrompt

/** The form check's answer, validated (`@lingtai/verify`'s reader, which `lingtai verify run` shares). */
export const translationOf = readTranslation

/**
 * What the cases agent is handed after a red `verify:` (#1714): the ticket, the cases as they stand, what `verify:`
 * printed (the failing steps, the model's reason, the screenshot's path) and the fixer's objection. Never the diff.
 */
export function casesReviewText(
  issue: ReviewIssue,
  current: string,
  printed: string,
  disputed: string | null,
  entries: readonly StepEntry[] = [],
): string {
  const byHash = new Map(entries.map((e) => [e.hash, e]))
  const translations = current
    .split('\n')
    .flatMap((l, i) => {
      const e = byHash.get(sentenceHash(l))
      return e === undefined ? [] : stepsOf(e).map((t) => `${i + 1}: ${t}`)
    })
    .join('\n')
  const numbered = current
    .split('\n')
    .map((l, i) => `${i + 1}: ${l}`)
    .join('\n')
  return `# #${issue.ref}: ${issue.title}

You wrote the acceptance cases for this ticket from its body below. A step of them just failed when the runner ran
the built change, and the fixer is changing the code. **Your question is only whether the cases are wrong.**

Answer \`{"answer": "stand", "why": "...", "edits": [], "mistranslated": []}\` when the cases are right and the code is what is wrong. This is
the usual answer. A failing step is a fault in the code until the ticket itself says otherwise.

Answer \`{"answer": "change", "why": "", "edits": [...], "mistranslated": []}\` when a step asks for something the ticket does not say, or
something the runner cannot do. Each edit is \`{"line": N, "now": "...", "quote": "..."}\`: line N of the cases as
numbered below, what it is now (empty removes it, but every claim of the use case keeps a step: an edit that removes the only step for a
claim replaces it, by a check over the case's own rows or a \`look:\`, quoting the same ticket sentence; several lines are
allowed), and **\`quote\`, a sentence of the ticket
body, copied word for word, which is why the line changes**. An edit whose quotation is not in the ticket is
refused, and one refused edit refuses them all. Never change a line to describe what was built: the ticket is the only
reason a case changes.

${CASE_WRITING_RULES}

Answer \`{"answer": "retranslate", "why": "...", "edits": [], "mistranslated": [...]}\` when a sentence is right and **the step
it was translated to is wrong** (below: the runner runs those steps, not the sentences). Each is \`{"line": N, "why": "...",
"quote": "..."}\`: the line, what is wrong with its step, and \`quote\`, the sentence of the ticket body, copied word for
word, that the step fails to carry. The sentence is left as it is and is translated again, told why.

## The ticket

${BODY_SLOT}

## The cases as they stand

${numbered}

## How each sentence was translated

${translations === '' ? '(none)' : translations}

## What \`verify:\` printed

${printed.trim() === '' ? '(nothing)' : printed}
${disputed === null ? '' : `\n## The fixer's objection\n\nThe fixer changed no code and disputed these steps:\n\n${disputed}\n`}`
}

/**
 * What the cases agent is handed when a person's answer changes the cases (#1812): the ticket, the cases as they stand
 * and the answer, quoted between its markers. No step failed and there is no fixer: the answer binds, and the cases change
 * to it. `stand` is not a reply here.
 */
export function casesAnsweredText(issue: ReviewIssue, current: string, section: string): string {
  const numbered = current
    .split('\n')
    .map((l, i) => `${i + 1}: ${l}`)
    .join('\n')
  return `# #${issue.ref}: ${issue.title}

A person answered a question about the acceptance cases for this ticket, and the answer changes them. **Change the cases
to the answer.** The answer binds: it is the person's decision, and it is not yours to weigh.

Answer \`{"answer": "change", "why": "", "edits": [...], "mistranslated": []}\`. Each edit is \`{"line": N, "now": "...", "quote": "..."}\`: line N
of the cases as numbered below, what it is now (empty removes it, but a claim of the use case is dropped only where the answer drops it: an edit that
removes the only step for any other claim replaces it, by a check over the case's own rows or a \`look:\`, quoting the
answer; several lines are allowed), and **\`quote\`, a
sentence of the person's answer below, copied word for word, which is why the line changes**. An edit whose quotation is
not in the answer is refused, even if it is in the ticket, and one refused edit refuses them all. \`stand\` is not an
answer here: the cases change to what was answered.

${CASE_WRITING_RULES}

## The person's answer

<!-- the answer, as the ticket body holds it -->
${section}

## The ticket

${BODY_SLOT}

## The cases as they stand

${numbered}
`
}

/** The committed translation as the log records it, for the PR body. */
const translatedOf = (entries: readonly StepEntry[]): TranslatedStep[] =>
  entries.flatMap((e) => stepsOf(e).map((step) => ({ sentence: e.sentence, step })))

const noRun = (why: string): RunOutcome => ({
  exitCode: null,
  turns: 0,
  durationMs: 0,
  costUsd: null,
  failure: { kind: 'crash', detail: why },
  text: null,
  sessionId: '',
})

const messageOfCause = (cause: Cause.Cause<unknown>): string => {
  const e = Cause.squash(cause)
  return e instanceof Error ? e.message : String(e)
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
        const casesAt = yield* deps.cases()
        if (casesAt === null) {
          return {
            verdict: 'did-not-finish',
            evidence:
              "the cases were not written: the attempt's own record of its ticket folder could not be read, so which folder is its own is not known",
            findings: [],
          }
        }
        const expanded = thePathForThisTicket(casesAt, issue.ref)
        if ('escapes' in expanded) {
          return {
            verdict: 'did-not-finish',
            evidence: `the cases were not written: \`${casesAt}\` is not a path inside the worktree for #${issue.ref} — ${expanded.escapes}`,
            findings: [],
          }
        }
        const path = expanded.path
        /** A person's answer that changes the cases is applied by this agent alone (#1812): the review's edit format, its own prompt. */
        const answeredCases = context.redo?.answeredCases === true

        /**
         * What the branch holds as the translation now, for a recovered commit to record. An empty translation is
         * recorded as empty (the round removed every sentence), and a file that cannot be read is not recorded as
         * anything: every commit writes the file, so a missing or unreadable one is a failed read, and the earlier
         * visit's translation must not stand for it.
         */
        const committedTranslation = Effect.gen(function* () {
          const text = yield* deps.read(stepsPathOf(path))
          if (text === null) return { unreadable: 'the file could not be read' } as const
          const read = readSteps(text)
          if (!read.ok) return { unreadable: read.reason } as const
          // Only the sentences the cases carry: an entry left in the file for one edited away is not what runs.
          const casesText = yield* deps.read(path)
          if (casesText === null) return { unreadable: 'the cases could not be read' } as const
          const current = currentEntries(casesText, text)
          if (current === null) return { unreadable: 'the cases could not be parsed' } as const
          return { translated: translatedOf(current) } as const
        })
        // **This round's change may already be on the branch**, committed by a run that stopped before its step ended
        // (#1714): it is recorded now, from the commit, whoever has committed cases since and whatever `whoWrote` says,
        // rather than reviewed again over the cases it changed or dropped from the PR.
        if (context.again?.verifyRed === true && deps.roundChange !== undefined) {
          const round = context.round ?? 0
          const already = yield* deps.roundChange(path, round)
          if (already !== null && 'unreadable' in already) {
            return {
              verdict: 'did-not-finish',
              evidence: `the change this round already committed at \`${path}\` could not be read, so the cases were not reviewed again: ${already.unreadable}`,
              findings: [],
            }
          }
          if (already !== null) {
            const kept = yield* committedTranslation
            if ('unreadable' in kept) {
              return {
                verdict: 'did-not-finish',
                evidence: `the translation this round already committed beside \`${path}\` could not be read, so it was not recorded: ${kept.unreadable}`,
                findings: [],
              }
            }
            return {
              verdict: 'passed',
              evidence: boundedEvidence(
                `changed ${already.edits.length} line${already.edits.length === 1 ? '' : 's'} of the cases for #${issue.ref} in round ${round}, each quoting the ticket, and committed them${already.note === undefined ? '' : `\n${already.note}`}`,
              ),
              findings: [],
              reviewed: { round, answer: { _tag: 'change', edits: [...already.edits] } },
              translated: kept.translated,
              // No `head`: the round's commit is history, and a fixer resumed after it has committed on top. The
              // step's head is the worktree's, which `headFrom` reads off the later actions.
            }
          }
        }
        // **The answer may already be on the branch** (#1812): a run that stopped between its commit and the step's end
        // left it there. It is recorded from that commit, and only from it: edits that leave the cases as they are are
        // not proof the answer was applied.
        if (answeredCases && deps.roundChange !== undefined) {
          const answerKey = context.redo?.answered ?? ''
          const already = yield* deps.roundChange(path, context.round ?? 0, answerKey)
          if (already !== null && 'unreadable' in already) {
            return {
              verdict: 'did-not-finish',
              evidence: `the change the answer ${answerKey} already committed at \`${path}\` could not be read: ${already.unreadable}`,
              findings: [],
            }
          }
          if (already !== null) {
            const kept = yield* committedTranslation
            if ('unreadable' in kept) {
              return {
                verdict: 'did-not-finish',
                evidence: `the translation the answer ${answerKey} already committed beside \`${path}\` could not be read, so it was not recorded: ${kept.unreadable}`,
                findings: [],
              }
            }
            return {
              verdict: 'passed',
              evidence: boundedEvidence(
                `changed ${already.edits.length} line${already.edits.length === 1 ? '' : 's'} of the cases for #${issue.ref} to the answer ${answerKey}, and committed them${already.note === undefined ? '' : `\n${already.note}`}`,
              ),
              findings: [],
              translated: kept.translated,
            }
          }
        }
        const keptAsItIs = (): ActionResult => ({
          verdict: 'passed',
          evidence: `cases were already written at \`${path}\`, by a person — kept as it is, and no agent ran`,
          findings: [],
        })
        const before = yield* deps.whoWrote(path)
        if (before._tag === 'unreadable') {
          return {
            verdict: 'did-not-finish',
            evidence: `the history of \`${path}\` could not be read (${before.detail}), so whether a person wrote cases there is not known and nothing was written`,
            findings: [],
          }
        }
        // A person's cases are the specification: after a red `verify:` they stand, and no agent is paid (#1714).
        if (before._tag === 'a-person' && context.again?.verifyRed === true) {
          const round = context.round ?? 0
          const why = 'a person wrote them, and they are the specification'
          return {
            verdict: 'passed',
            evidence: `the cases for #${issue.ref} stand in round ${round}: ${why}`,
            findings: [],
            reviewed: { round, answer: { _tag: 'stand', why } },
          }
        }
        // A person's answer cannot change a person's cases: they are the specification, and the person is told (#1812).
        if (before._tag === 'a-person' && answeredCases) {
          return {
            verdict: 'did-not-finish',
            evidence: `the answer was not applied to the cases for #${issue.ref}: a person wrote them, and they are the specification`,
            findings: [],
            environment: {
              said: `the answer was not applied to the cases for #${issue.ref}`,
              detail: 'a person wrote them, and they are the specification',
              answerRefused: true,
            },
          }
        }
        if (before._tag === 'a-person') return keptAsItIs()

        // The seeds are read once, before an agent is paid for: a list that cannot be read is not "no seeds".
        const read = yield* readSeeds(deps.seeds).pipe(
          Effect.provideService(SeedFiles, deps.seedFiles),
          Effect.map((r) => ({ ok: true as const, seeds: r.seeds })),
          Effect.catch((e) => Effect.succeed({ ok: false as const, said: e.message })),
        )
        if (!read.ok) {
          return {
            verdict: 'did-not-finish',
            evidence: `the seeds under \`${deps.seeds}\` could not be read (${read.said}), so no agent ran`,
            findings: [],
          }
        }
        const seeds = read.seeds
        const names = seeds.map((s) => s.name)
        const own = yield* deps.example()
        let example: { readonly text: string; readonly own: boolean }
        if (own !== null) example = { text: own, own: true }
        else {
          const template = yield* deps.template().pipe(
            Effect.map((text) => ({ ok: true as const, text })),
            Effect.catch((e) => Effect.succeed({ ok: false as const, said: e.message })),
          )
          if (!template.ok) {
            return {
              verdict: 'did-not-finish',
              evidence: `the example template could not be read (${template.said}), so no agent ran`,
              findings: [],
            }
          }
          example = { text: template.text, own: false }
        }
        const brief = deps.brief === true
        const design = context.design?.document ?? null
        const text = (i: ReviewIssue) => acceptanceText(i, example, seeds, path, brief, design)
        const cwd = yield* deps.workdir()
        const draftId = rerunId(`${context.runId}:${STEP}:${spec.name}`, context)
        context.log?.note(STEP, `${draftId} · writing the cases for #${issue.ref}`)

        const runOnce = (id: string, composed: ReturnType<typeof composePrompt>, label: string) =>
          Effect.gen(function* () {
            if (context.prompted !== undefined) {
              const version = yield* runtimeVersionOfEffect(agent.runtime, context.env, context.cwd)
              yield* liftPromise(() => context.prompted?.(`${label}@${composed.handed.length}`, composed, version))
            }
            const outcome = yield* agent.runtime.run({
              ...(context.signal === undefined ? {} : { signal: context.signal }),
              runId: id,
              cwd,
              prompt: composed.handed,
              ...(spec.model === undefined ? {} : { model: spec.model }),
              settingsPath: agent.settingsPath,
              ...(agent.sandboxFor === undefined
                ? {}
                : yield* agent.sandboxFor(id, cwd, {
                    step: STEP,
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

        // One small-model call (#1713, 0132 §2): it refuses the lines that are not one step and **translates** the
        // requested ones, and the translation is what is committed beside the cases. Interrupts propagate. **Any other
        // failure is `ok: false` and no longer a skip**: cases committed with no translation would fail every step at
        // `build`, a fix round that cannot fix anything.
        const checkCases = (
          id: string,
          text: string,
          useCases: readonly SentenceUseCase[],
          requested: readonly number[],
          notes: ReadonlyMap<number, string> = new Map(),
          // What the caller merges the answer into: the anchor rule runs over the whole merged file, not the asked lines.
          existing: readonly StepEntry[] = [],
        ) =>
          Effect.gen(function* () {
            const sentenceAt = new Map(
              useCases.flatMap((u) =>
                u.steps.flatMap((st) => (st.kind === 'sentence' ? [[st.line, st.sentence]] : [])),
              ),
            )
            const stepLines = new Set(sentenceAt.keys())
            if (requested.length === 0) {
              // Nothing to translate, but an edit that removed an anchor still leaves a negative with none.
              const bare = unanchoredNegatives(resolve(useCases, mergeEntries(useCases, existing, [], true))).map(
                (u): Refusal => ({
                  line: u.line,
                  text: (text.split(/\r?\n/)[u.line - 1] ?? '').trim(),
                  reason: u.why,
                }),
              )
              return {
                ok: true as const,
                refused: bare.length === 0 ? null : bare,
                added: [] as StepEntry[],
                spent: null,
              }
            }
            const numbered = text
              .split(/\r?\n/)
              .map((l, i) => `${i + 1}: ${l}`)
              .join('\n')
            const outcome = yield* agent.runtime
              .run({
                ...(context.signal === undefined ? {} : { signal: context.signal }),
                runId: id,
                cwd,
                prompt: casesCheckPrompt(numbered, requested, notes),
                model: deps.checkModel,
                settingsPath: agent.settingsPath,
                // The check keeps the runtime's tools, so it runs in the same containment the cases agent does.
                ...(agent.sandboxFor === undefined
                  ? {}
                  : yield* agent.sandboxFor(id, cwd, {
                      step: STEP,
                      action: spec.name,
                      runtime: agent.runtime.capabilities.id,
                    })),
                log: context.log,
                env: context.env,
                outputSchema: ANSWER_SCHEMAS.casesCheck(),
                // No `turns`: a schema answer is a forced tool call (see `apps/cli/src/verify.ts`).
                limits: { wallMs: 120_000, usd: 0.5 },
              })
              .pipe(
                Effect.catchCause((cause): Effect.Effect<RunOutcome> => {
                  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause as Cause.Cause<never>)
                  return Effect.succeed(noRun(messageOfCause(cause)))
                }),
              )
            const spentHere = spentOf(outcome, agent.runtime)
            if (outcome.failure !== null) {
              return {
                ok: false as const,
                why: `${outcome.failure.kind}: ${outcome.failure.detail}`,
                spent: spentHere,
              }
            }
            const read = readTranslation(outcome.structured, stepLines, requested, sentenceAt)
            const lines = text.split(/\r?\n/)
            if (read === null) {
              const asked = requested.map((n) => `line ${n}: ${(lines[n - 1] ?? '').trim()}`).join('; ')
              return {
                ok: false as const,
                why: `the answer was not one the check reads (lines asked: ${asked})`,
                spent: spentHere,
              }
            }
            const added = entriesOf(read, sentenceAt)
            const modelRefused = read.refused.map((r): Refusal => ({
              line: r.line,
              text: (lines[r.line - 1] ?? '').trim(),
              reason: r.why,
            }))
            // A negative with nothing positive before it is code's to refuse (0132 §2): the model only sees asked lines.
            const anchorRefused = unanchoredNegatives(
              resolve(useCases, mergeEntries(useCases, existing, added, true)),
            ).map((u): Refusal => ({ line: u.line, text: (lines[u.line - 1] ?? '').trim(), reason: u.why }))
            const refused = [
              ...modelRefused,
              ...anchorRefused.filter((a) => !modelRefused.some((m) => m.line === a.line)),
            ]
            return {
              ok: true as const,
              refused: refused.length === 0 ? null : refused,
              added,
              spent: spentHere as ActionSpent | null,
            }
          })
        /** The ticket's `## Use cases` as it is now (never `deps.brief`, which a label can set): none means no coverage call. */
        const ticketUseCases = useCasesOf(issue.body)
        // One small-model call beside the form check (#1885): which steps check each claim of the ticket's use cases.
        // It never fails the cases: an interrupt propagates as the form check's does, any other failure is `ok: false`
        // and is said in the evidence. `null` is no call, where the ticket has no use cases.
        // **A cancelled run commits nothing** (#1885): a runtime reports an abort as an outcome and not as an interrupt,
        // so where the caller's signal has fired the step is interrupted here, as a pause or a drain is.
        const stopIfAborted = Effect.suspend(() => (context.signal?.aborted === true ? Effect.interrupt : Effect.void))
        const coverCases = (id: string, text: string, useCases: readonly SentenceUseCase[]) =>
          Effect.gen(function* () {
            if (ticketUseCases === null) return null
            const numbered = text
              .split(/\r?\n/)
              .map((l, i) => `${i + 1}: ${l}`)
              .join('\n')
            const outcome = yield* agent.runtime
              .run({
                ...(context.signal === undefined ? {} : { signal: context.signal }),
                runId: id,
                cwd,
                prompt: coveragePrompt(ticketUseCases, numbered),
                model: deps.checkModel,
                settingsPath: agent.settingsPath,
                ...(agent.sandboxFor === undefined
                  ? {}
                  : yield* agent.sandboxFor(id, cwd, {
                      step: STEP,
                      action: spec.name,
                      runtime: agent.runtime.capabilities.id,
                    })),
                log: context.log,
                env: context.env,
                outputSchema: ANSWER_SCHEMAS.coverage(),
                limits: { wallMs: 120_000, usd: 0.5 },
              })
              .pipe(
                Effect.catchCause((cause): Effect.Effect<RunOutcome> => {
                  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause as Cause.Cause<never>)
                  return Effect.succeed(noRun(messageOfCause(cause)))
                }),
              )
            const spentHere = spentOf(outcome, agent.runtime)
            if (outcome.failure?.kind === 'aborted') return yield* Effect.interrupt
            yield* stopIfAborted
            if (outcome.failure !== null) {
              return {
                ok: false as const,
                why: `${outcome.failure.kind}: ${outcome.failure.detail}`,
                spent: spentHere as ActionSpent | null,
              }
            }
            const checking = new Set(
              useCases.flatMap((u) => u.steps.flatMap((st) => (st.kind === 'sentence' ? [st.line] : []))),
            )
            const uncovered = readCoverage(outcome.structured, ticketUseCases, checking)
            if (uncovered === null) {
              return {
                ok: false as const,
                why: 'the answer was not one the check reads, or did not assess every use case',
                spent: spentHere as ActionSpent | null,
              }
            }
            return { ok: true as const, uncovered, spent: spentHere as ActionSpent | null }
          })
        /** Every sentence line of the cases: what a first writing asks the check to translate. */
        const allSentenceLines = (useCases: readonly SentenceUseCase[]): number[] =>
          useCases.flatMap((u) => u.steps.flatMap((st) => (st.kind === 'sentence' ? [st.line] : [])))
        const stepsPath = stepsPathOf(path)
        /** The translation already committed beside the cases; absent or unreadable is none, and is translated again. */
        let stepsSeen: string | null = null
        let stepsRead = false
        // **Read once, before any decision is made over it**: every later call answers from that read. The baseline a keep
        // compares against must be what the entries were made over; a read taken after the review's answer would adopt a
        // person's intervening correction as that baseline and write over it (#1820).
        const existingSteps = Effect.gen(function* () {
          if (!stepsRead) {
            stepsSeen = yield* deps.read(stepsPath)
            stepsRead = true
          }
          const read = readSteps(stepsSeen)
          return read.ok ? read.entries : []
        })
        /**
         * Whether the translation file is no longer what the entries about to be written were made over. Every keep
         * writes that whole file, so a save made to it since (a person's correction, committed or not) is lost by
         * writing; ownership of the cases alone does not say so (#1820). This is the early refusal, before the keep is
         * asked; the keep itself compares again at its write (`over`), which is where the window is narrowest.
         */
        const stepsMoved = Effect.gen(function* () {
          return (yield* deps.read(stepsPath)) !== stepsSeen
        })
        const stepsMovedResult = (spentHere: ActionSpent): ActionResult => ({
          verdict: 'did-not-finish',
          evidence: `\`${stepsPath}\` was changed while the cases were being checked, so nothing was written over it; run again`,
          findings: [],
          spent: spentHere,
        })
        const addSpent = (a: ActionSpent, b: ActionSpent | null): ActionSpent => (b === null ? a : sumSpent(a, b))
        const notFinished = (why: string, spentHere: ActionSpent): ActionResult => ({
          verdict: 'did-not-finish',
          evidence: `the cases for #${issue.ref} were not committed: the form check could not translate them (${why})`,
          findings: [],
          spent: spentHere,
        })

        // **After a red `verify:` this is the cases agent's review, not a first writing** (#1714): it answers *the
        // cases stand* or the lines it changes, each quoting the ticket, and only that.
        if (context.again?.verifyRed === true || answeredCases) {
          const round = context.round ?? 0
          const answerKey = context.redo?.answered ?? ''
          const section = answeredCases ? answerSectionOf(issue.body, answerKey) : null
          if (answeredCases && section === null) {
            return {
              verdict: 'did-not-finish',
              evidence: `the answer was not applied to the cases for #${issue.ref}: its section (${answerKey}) is not in the ticket body`,
              findings: [],
              environment: {
                said: `the answer was not applied to the cases for #${issue.ref}`,
                detail: `its section (${answerKey}) is not in the ticket body`,
                answerRefused: true,
              },
            }
          }
          /** What an edit's quotation must be found in: the answer's section where a person's answer is applied. */
          const quoted = section ?? issue.body
          /** The prompt of the review, or of the answer (#1812), over the cases as they stand. */
          const promptOf = (i: ReviewIssue, now: string, translated: readonly StepEntry[]): string =>
            section !== null
              ? casesAnsweredText(i, now, section)
              : casesReviewText(i, now, context.again?.printed?.detail ?? '', context.disputed ?? null, translated)
          const stands = (why: string, spentHere?: ActionSpent, byTheAgent = false): ActionResult =>
            answeredCases
              ? {
                  // Not a pass and not a fixer's loop: the person is told the answer was not applied, and why (#1812).
                  verdict: 'did-not-finish',
                  evidence: `the answer was not applied to the cases for #${issue.ref}: ${why}`,
                  findings: [],
                  environment: {
                    said: `the answer was not applied to the cases for #${issue.ref}`,
                    detail: why,
                    // Told to the person and never asked again: no `personAsks` is spent on a refusal (#1812).
                    answerRefused: true,
                  },
                  ...(spentHere === undefined ? {} : { spent: spentHere }),
                }
              : standsInRound(why, spentHere, byTheAgent)
          // `disputed` only where the cases agent itself answered `stand` (#1827): a person's cases, an unreadable reply and a
          // refused or empty change record a `stand` too, and none of those is an agent objecting to its line.
          const standsInRound = (why: string, spentHere?: ActionSpent, byTheAgent = false): ActionResult => ({
            verdict: 'passed',
            evidence: `the cases for #${issue.ref} stand in round ${round}: ${why}`,
            findings: [],
            reviewed: { round, answer: { _tag: 'stand', why, ...(byTheAgent ? { disputed: true as const } : {}) } },
            ...(spentHere === undefined ? {} : { spent: spentHere }),
          })
          const changed = (
            edits: readonly CaseEdit[],
            head: string | undefined,
            entries: readonly StepEntry[],
            spentHere?: ActionSpent,
            note?: string | null,
          ): ActionResult => ({
            verdict: 'passed',
            evidence: boundedEvidence(
              `changed ${edits.length} line${edits.length === 1 ? '' : 's'} of the cases for #${issue.ref} ${answeredCases ? `to the answer ${answerKey}` : `in round ${round}, each quoting the ticket`}, and committed them${note == null ? '' : `\n${note}`}`,
            ),
            findings: [],
            ...(answeredCases ? {} : { reviewed: { round, answer: { _tag: 'change' as const, edits: [...edits] } } }),
            translated: translatedOf(entries),
            ...(spentHere === undefined ? {} : { spent: spentHere }),
            ...(head === undefined ? {} : { head }),
          })
          /** Commits the changed cases alone under the round's subject, where nobody else has written them meanwhile. */
          const keepEdits = (
            text: string,
            edits: readonly CaseEdit[],
            spentHere: ActionSpent,
            entries: readonly StepEntry[],
            note: string | null = null,
          ) =>
            Effect.gen(function* () {
              const after = yield* deps.whoWrote(path)
              if (after._tag === 'unreadable') {
                return {
                  verdict: 'did-not-finish',
                  evidence: `the history of \`${path}\` could not be read (${after.detail}), so nothing was written`,
                  findings: [],
                  spent: spentHere,
                } satisfies ActionResult
              }
              if (after._tag === 'a-person') return stands('a person committed cases meanwhile', spentHere)
              if (yield* stepsMoved) return stepsMovedResult(spentHere)
              const kept = yield* deps.keep({
                path,
                document: text,
                over: current,
                also: [{ path: stepsPath, document: writeSteps(entries), over: stepsSeen }],
                message: roundMessage(
                  answeredCases ? casesAnsweredSubject(issue.ref, answerKey) : casesRoundSubject(issue.ref, round),
                  edits,
                  note,
                ),
              })
              if ('notKept' in kept) {
                return {
                  verdict: 'did-not-finish',
                  evidence: `the changed cases were not kept at \`${path}\`: ${kept.notKept}`,
                  findings: [],
                  spent: spentHere,
                } satisfies ActionResult
              }
              return changed(edits, kept.head, entries, spentHere, note)
            })
          const current = yield* deps.read(path)
          if (current === null) {
            return {
              verdict: 'did-not-finish',
              evidence: `the cases at \`${path}\` could not be read, so they were not reviewed`,
              findings: [],
            }
          }
          /** An edit that leaves the file as it is changes nothing: it is neither committed nor reported as a change. */
          const leavesAsIs = (text: string): boolean => text.trimEnd() === current.trimEnd()
          const readSeedNames = readSeeds(deps.seeds).pipe(
            Effect.provideService(SeedFiles, deps.seedFiles),
            Effect.map((r) => ({ ok: true as const, names: r.seeds.map((sd) => sd.name) })),
            Effect.catch((e) => Effect.succeed({ ok: false as const, said: e.message })),
          )
          /**
           * The sentences are right and their translations are wrong: those entries are dropped and the lines are
           * translated again, told why, and the translation alone is committed (the cases are not touched).
           */
          const retranslate = (lines: readonly Mistranslated[], spentHere: ActionSpent, id: string) =>
            Effect.gen(function* () {
              if (answeredCases) {
                return stands(
                  "the cases agent answered retranslate, which is not a reply to a person's answer",
                  spentHere,
                )
              }
              const names = yield* readSeedNames
              if (!names.ok) {
                return {
                  verdict: 'did-not-finish',
                  evidence: `the seeds under \`${deps.seeds}\` could not be read (${names.said}), so the translations were not checked`,
                  findings: [],
                  spent: spentHere,
                } satisfies ActionResult
              }
              const now = parseAgainst(current, names.names)
              if (!now.ok)
                return stands(`the cases as they stand do not parse: ${refusalsText(now.refusals)}`, spentHere)
              const sentenceAt = new Map(
                now.useCases.flatMap((u) =>
                  u.steps.flatMap((st) => (st.kind === 'sentence' ? [[st.line, st.sentence] as const] : [])),
                ),
              )
              for (const m of lines) {
                if (!sentenceAt.has(m.line)) return stands(`line ${m.line} is not a sentence of the cases`, spentHere)
                if (!quoteInBody(quoted, m.quote)) {
                  return stands(
                    `the change to line ${m.line} quotes a sentence that is not in the ticket: "${m.quote}"`,
                    spentHere,
                  )
                }
              }
              const before = yield* existingSteps
              const hashes = new Set(lines.map((m) => sentenceHash(sentenceAt.get(m.line)!)))
              const requested = [...sentenceAt]
                .filter(([, sentence]) => hashes.has(sentenceHash(sentence)))
                .map(([l]) => l)
              const c = yield* checkCases(
                rerunId(`${id}:check`, context),
                current,
                now.useCases,
                requested,
                new Map(lines.map((m) => [m.line, m.why])),
                before.filter((e) => !hashes.has(e.hash)),
              )
              spentHere = addSpent(spentHere, c.spent)
              if (!c.ok) return notFinished(c.why, spentHere)
              if (c.refused !== null) return notFinished(refusalsText(c.refused), spentHere)
              const next = mergeEntries(
                now.useCases,
                before.filter((e) => !hashes.has(e.hash)),
                c.added,
                true,
              )
              if (writeSteps(next) === writeSteps(mergeEntries(now.useCases, before, [], true))) {
                return stands('the translation came out as it was', spentHere)
              }
              const edits = lines.map((m): CaseEdit => ({
                line: m.line,
                now: current.split('\n')[m.line - 1] ?? '',
                quote: m.quote,
              }))
              return yield* keepEdits(current, edits, spentHere, next)
            })
          const reviewId = rerunId(
            `${context.runId}:${STEP}:${spec.name}:${answeredCases ? 'answered' : `round:${round}`}`,
            context,
          )
          context.log?.note(STEP, `${reviewId} · reviewing the cases for #${issue.ref}`)
          const translatedNow = yield* existingSteps
          const reviewPrompt = composePrompt(partsOf(issue, (i) => promptOf(i, current, translatedNow)))
          if (context.prompted !== undefined) {
            const version = yield* runtimeVersionOfEffect(agent.runtime, context.env, context.cwd)
            yield* liftPromise(() =>
              context.prompted?.(`acceptance-review@${reviewPrompt.handed.length}`, reviewPrompt, version),
            )
          }
          const reviewed = yield* agent.runtime.run({
            ...(context.signal === undefined ? {} : { signal: context.signal }),
            runId: reviewId,
            cwd,
            prompt: reviewPrompt.handed,
            ...(spec.model === undefined ? {} : { model: spec.model }),
            settingsPath: agent.settingsPath,
            ...(agent.sandboxFor === undefined
              ? {}
              : yield* agent.sandboxFor(reviewId, cwd, {
                  step: STEP,
                  action: spec.name,
                  runtime: agent.runtime.capabilities.id,
                })),
            log: context.log,
            traceTools: true,
            env: context.env,
            outputSchema: ANSWER_SCHEMAS.casesReview(),
            // No `turns`: a schema answer is a forced tool call.
            limits: { wallMs: agent.limits.wallMs, usd: agent.limits.usd ?? 2 },
          })
          let spentHere = spentOf(reviewed, agent.runtime)
          const outcomeAnswer = draftAnswer(reviewed, agent.runtime.capabilities.id)
          const review = reviewed.failure === null ? casesReviewOf(reviewed.structured) : null
          if (review === null) {
            // An agent that did not start or did not finish is the drafter's own answer; one that answered in a
            // shape this does not read changed nothing, and the cases stand for the round.
            if (outcomeAnswer.verdict !== 'passed' && reviewed.failure !== null)
              return { ...outcomeAnswer, spent: spentHere }
            return stands(
              answeredCases
                ? 'the reply was not in a shape that was read'
                : 'the review answered in a shape that was not read',
              spentHere,
            )
          }
          if (review._tag === 'retranslate') return yield* retranslate(review.lines, spentHere, reviewId)
          if (review._tag === 'stand')
            return stands(
              answeredCases
                ? `the cases agent answered stand, which is not a reply to a person's answer${review.why === '' ? '' : `: ${review.why}`}`
                : review.why === ''
                  ? 'no change is called for'
                  : review.why,
              spentHere,
              true,
            )
          const applied = applyEdits(current, review.edits, quoted)
          if (!applied.ok) {
            return stands(`the change was refused, ${applied.refused}`, spentHere)
          }
          if (leavesAsIs(applied.text)) return stands('the change left the cases as they were', spentHere)
          const seedsRead = yield* readSeedNames
          if (!seedsRead.ok) {
            return {
              verdict: 'did-not-finish',
              evidence: `the seeds under \`${deps.seeds}\` could not be read (${seedsRead.said}), so the changed cases were not checked`,
              findings: [],
              spent: spentHere,
            }
          }
          const parsedNow = parseAgainst(applied.text, seedsRead.names)
          let refusedNow: readonly Refusal[] | null = parsedNow.ok ? null : parsedNow.refusals
          let entriesNow: StepEntry[] = []
          // Claims of the ticket's use cases no step checks (#1885): sent back only where the form check passed and a
          // person's answer is not what is being applied (an edit restoring a claim must quote the answer).
          let coverNow: CoverResult | null = null
          if (parsedNow.ok) {
            const existing = yield* existingSteps
            const c = yield* checkCases(
              rerunId(`${reviewId}:check`, context),
              applied.text,
              parsedNow.useCases,
              untranslatedOf(parsedNow.useCases, existing).map((u) => u.line),
              undefined,
              existing,
            )
            spentHere = addSpent(spentHere, c.spent)
            if (!c.ok) return notFinished(c.why, spentHere)
            refusedNow = c.refused
            entriesNow = mergeEntries(parsedNow.useCases, existing, c.added, true)
            if (refusedNow === null) {
              coverNow = yield* coverCases(rerunId(`${reviewId}:cover`, context), applied.text, parsedNow.useCases)
              if (coverNow !== null) spentHere = addSpent(spentHere, coverNow.spent)
            }
          }
          const coverSendBack =
            refusedNow === null && !answeredCases && coverNow !== null && coverNow.ok && coverNow.uncovered.length > 0
              ? coverNow.uncovered
              : null
          if (refusedNow !== null || coverSendBack !== null) {
            // One send-back with the refusals quoted, as the first writing has: the edits are the agent's to redo.
            const appliedBlock = applied.text
              .split('\n')
              .map((l) => `    ${l}`)
              .join('\n')
            const sentText =
              coverSendBack !== null
                ? `\n## Your last answer left claims unchecked\n\nApplied to the cases it gave:\n\n${appliedBlock}\n\nThe edits pass the checks. The ticket's use cases say these, and no step checks them:\n\n${refusalsText(coverageRefusals(coverSendBack))}\n\nAnswer with edits that also check them, or \`stand\` to keep the edits as given.\n`
                : `\n## Your last answer was refused\n\nApplied to the cases it gave:\n\n${appliedBlock}\n\nWhich is refused:\n\n${refusalsText(refusedNow ?? [])}\n\nAnswer again, with the edits fixed.\n`
            const retryPrompt = composePrompt([...partsOf(issue, (i) => promptOf(i, current, translatedNow)), sentText])
            const retryId = rerunId(`${reviewId}:again`, context)
            const retried = yield* agent.runtime.run({
              ...(context.signal === undefined ? {} : { signal: context.signal }),
              runId: retryId,
              cwd,
              prompt: retryPrompt.handed,
              ...(spec.model === undefined ? {} : { model: spec.model }),
              settingsPath: agent.settingsPath,
              ...(agent.sandboxFor === undefined
                ? {}
                : yield* agent.sandboxFor(retryId, cwd, {
                    step: STEP,
                    action: spec.name,
                    runtime: agent.runtime.capabilities.id,
                  })),
              log: context.log,
              traceTools: true,
              env: context.env,
              outputSchema: ANSWER_SCHEMAS.casesReview(),
              limits: { wallMs: agent.limits.wallMs, usd: agent.limits.usd ?? 2 },
            })
            spentHere = sumSpent(spentHere, spentOf(retried, agent.runtime))
            const again = retried.failure === null ? casesReviewOf(retried.structured) : null
            const refusedTwice = (why: string): ActionResult => ({
              verdict: 'failed',
              evidence: boundedEvidence(
                `the cases agent twice changed the cases to something the check refuses, so none was committed:\n${why}`,
              ),
              findings: [],
              environment: {
                said: `the cases agent could not change the cases for #${issue.ref}: the check refused them twice`,
                detail: why,
                ...(answeredCases ? { answerRefused: true as const } : {}),
              },
              spent: spentHere,
            })
            // **After a coverage-only send-back the first edits passed**, and anything but a passing change commits them
            // with the note rather than dropping them (#1885): the unchecked claim is said, never a reason to lose a pass.
            const coverageOnly = coverSendBack !== null
            const keepFirst = () =>
              Effect.gen(function* () {
                // A second answer cut short by a cancel is not a second answer that failed: nothing is committed.
                yield* stopIfAborted
                return yield* keepEdits(applied.text, review.edits, spentHere, entriesNow, coverageNote(coverNow))
              })
            if (again === null) return coverageOnly ? yield* keepFirst() : refusedTwice(refusalsText(refusedNow ?? []))
            if (again._tag === 'retranslate') {
              if (coverageOnly) return yield* keepFirst()
              return yield* retranslate(again.lines, spentHere, retryId)
            }
            if (again._tag === 'stand') {
              if (coverageOnly) return yield* keepFirst()
              return stands(
                answeredCases
                  ? `the cases agent answered stand, which is not a reply to a person's answer${again.why === '' ? '' : `: ${again.why}`}`
                  : again.why === ''
                    ? 'no change is called for'
                    : again.why,
                spentHere,
                true,
              )
            }
            const appliedAgain = applyEdits(current, again.edits, quoted)
            if (!appliedAgain.ok) {
              if (coverageOnly) return yield* keepFirst()
              return stands(`the change was refused, ${appliedAgain.refused}`, spentHere)
            }
            if (leavesAsIs(appliedAgain.text)) {
              if (coverageOnly) return yield* keepFirst()
              return stands('the change left the cases as they were', spentHere)
            }
            const parsedAgain = parseAgainst(appliedAgain.text, seedsRead.names)
            if (!parsedAgain.ok) {
              if (coverageOnly) return yield* keepFirst()
              return refusedTwice(refusalsText(parsedAgain.refusals))
            }
            const existingAgain = yield* existingSteps
            const checkedAgain = yield* checkCases(
              rerunId(`${retryId}:check`, context),
              appliedAgain.text,
              parsedAgain.useCases,
              untranslatedOf(parsedAgain.useCases, existingAgain).map((u) => u.line),
              undefined,
              existingAgain,
            )
            spentHere = addSpent(spentHere, checkedAgain.spent)
            if (!checkedAgain.ok) {
              if (coverageOnly) return yield* keepFirst()
              return notFinished(checkedAgain.why, spentHere)
            }
            if (checkedAgain.refused !== null) {
              if (coverageOnly) return yield* keepFirst()
              return refusedTwice(refusalsText(checkedAgain.refused))
            }
            // The second answer is committed, and coverage reports on it: there is no third answer.
            const coverAgain = yield* coverCases(
              rerunId(`${retryId}:cover`, context),
              appliedAgain.text,
              parsedAgain.useCases,
            )
            if (coverAgain !== null) spentHere = addSpent(spentHere, coverAgain.spent)
            return yield* keepEdits(
              appliedAgain.text,
              again.edits,
              spentHere,
              mergeEntries(parsedAgain.useCases, existingAgain, checkedAgain.added, true),
              coverageNote(coverAgain),
            )
          }
          return yield* keepEdits(applied.text, review.edits, spentHere, entriesNow, coverageNote(coverNow))
        }

        const first = composePrompt([
          ...(context.redo === undefined ? [] : [`${redoParagraph(context.redo, [], true)}\n\n`]),
          ...partsOf(issue, text),
        ])
        const composed = recordedOr(
          context,
          spec.name,
          first,
          context.redo === undefined ? undefined : redoParagraph(context.redo, [], true),
        )
        const one = yield* runOnce(draftId, composed, 'acceptance')
        // A question, a runtime that never started, or one that did not finish: the drafter's own answers.
        if (one.answer.verdict !== 'passed') return { ...one.answer, spent: one.spent }

        // A decline is read before the cases parser, which would refuse the fence (#1676).
        const declinedFrom = (document: string | undefined) => {
          const reason = declinedReasonOfAnswer(document ?? '')
          return reason === null ? null : brief && reason !== '' ? reason : ('refused' as const)
        }
        const declinedResult = (reason: string, spent: ActionSpent): ActionResult => ({
          verdict: 'passed',
          evidence: `no acceptance cases: ${reason}`,
          findings: [],
          declined: { reason },
          spent,
        })
        // No seed fits: a `brief` ticket declines, a `spec` one stops for a person (#1700).
        const missingFrom = (document: string | undefined) => missingSeedOfAnswer(document ?? '')
        const missingResult = (description: string, spent: ActionSpent): ActionResult =>
          brief
            ? declinedResult(description, spent)
            : {
                verdict: 'did-not-finish',
                because: NEEDS_INPUT,
                evidence: boundedEvidence(missingTestData(description, issue.ref)),
                findings: [],
                spent,
              }
        const noMissingState: Refusal = {
          line: null,
          text: '',
          reason: 'a `missing-seed` answer needs the state it is missing in its fence',
        }
        const miss1 = missingFrom(one.answer.document)
        if (miss1 !== null && miss1 !== '') return missingResult(miss1, one.spent)
        const first1 = declinedFrom(one.answer.document)
        if (first1 !== null && first1 !== 'refused') return declinedResult(first1, one.spent)

        let cases = withoutExampleTitle(casesTextOf(one.answer.document ?? ''), example.text)
        let parsed =
          miss1 === ''
            ? ({ ok: false, refusals: [noMissingState] } as const)
            : first1 === 'refused'
              ? ({ ok: false, refusals: [{ line: null, text: '', reason: noDecline(brief) }] } as const)
              : parseAgainst(cases, names)
        let spent = one.spent
        let useCaseCount = parsed.ok ? parsed.useCases.length : 0
        let entries: StepEntry[] = []
        // What is on the branch already is kept for every sentence the new cases do not ask the check about; the first
        // writing asks about every sentence, so its translation of one replaces the entry the branch holds for it.
        const existingFirst = yield* existingSteps

        let problem: { kind: 'parse' | 'check' | 'coverage'; refusals: readonly Refusal[] } | null = parsed.ok
          ? null
          : { kind: 'parse', refusals: parsed.refusals }
        if (parsed.ok) {
          const c = yield* checkCases(
            rerunId(`${context.runId}:${STEP}:${spec.name}:check`, context),
            cases,
            parsed.useCases,
            allSentenceLines(parsed.useCases),
            undefined,
            existingFirst,
          )
          spent = addSpent(spent, c.spent)
          if (!c.ok) return notFinished(c.why, spent)
          if (c.refused !== null) problem = { kind: 'check', refusals: c.refused }
          else entries = mergeEntries(parsed.useCases, existingFirst, c.added, true)
        }
        // **Coverage (#1885)**: where the form check passed, which claims of the ticket's use cases does no step check?
        // It never fails the cases: what is unchecked is sent back once, and is said in the evidence either way.
        let cover: CoverResult | null = null
        let firstKept: { cases: string; entries: StepEntry[]; useCaseCount: number } | null = null
        if (parsed.ok && problem === null) {
          cover = yield* coverCases(
            rerunId(`${context.runId}:${STEP}:${spec.name}:cover`, context),
            cases,
            parsed.useCases,
          )
          if (cover !== null) spent = addSpent(spent, cover.spent)
          if (cover !== null && cover.ok && cover.uncovered.length > 0) {
            firstKept = { cases, entries, useCaseCount }
            problem = { kind: 'coverage', refusals: coverageRefusals(cover.uncovered) }
          }
        }
        let sentBack: readonly Refusal[] = []
        let coverSentBack = 0
        if (problem !== null) {
          const kind = problem.kind
          const sentRefusals = problem.refusals
          const again = composePrompt([
            ...partsOf(issue, text),
            `\n## Your last answer was refused\n\nYou answered:\n\n${
              cases === ''
                ? '(nothing)'
                : cases
                    .split('\n')
                    .map((l) => `    ${l}`)
                    .join('\n')
            }\n\n${kind === 'check' ? 'The runner cannot do these steps:' : kind === 'coverage' ? "It passes the checks, but the ticket's use cases say these and no step checks them:" : 'It does not parse:'}\n\n${refusalsText(sentRefusals)}\n\nReply with the whole cases file again${kind === 'coverage' ? ', with these claims checked' : ', fixed'}, and nothing else.\n`,
          ])
          // **After a coverage send-back the first answer passed**: any second answer but a passing one commits the first
          // with the note, whatever it is (#1885), and an interrupt alone commits nothing.
          const second2 = yield* Effect.gen(function* () {
            const stop = (result: ActionResult): Effect.Effect<ActionResult | null> => {
              if (kind !== 'coverage' || firstKept === null) return Effect.succeed(result)
              return Effect.map(stopIfAborted, () => keepFirstAnswer())
            }
            const keepFirstAnswer = (): null => {
              if (firstKept === null) return null
              cases = firstKept.cases
              entries = firstKept.entries
              useCaseCount = firstKept.useCaseCount
              return null
            }
            const two = yield* runOnce(
              rerunId(`${context.runId}:${STEP}:${spec.name}:again`, context),
              again,
              'acceptance',
            )
            spent = sumSpent(spent, two.spent)
            if (two.answer.verdict !== 'passed') return yield* stop({ ...two.answer, spent })
            const miss2 = missingFrom(two.answer.document)
            if (miss2 !== null && miss2 !== '') return yield* stop(missingResult(miss2, spent))
            const second = declinedFrom(two.answer.document)
            if (second !== null && second !== 'refused') return yield* stop(declinedResult(second, spent))
            const casesTwo = withoutExampleTitle(casesTextOf(two.answer.document ?? ''), example.text)
            const parsedTwo =
              miss2 === ''
                ? ({ ok: false, refusals: [noMissingState] } as const)
                : second === 'refused'
                  ? ({ ok: false, refusals: [{ line: null, text: '', reason: noDecline(brief) }] } as const)
                  : parseAgainst(casesTwo, names)
            if (!parsedTwo.ok) {
              return yield* stop({
                verdict: 'failed',
                evidence: boundedEvidence(
                  `the acceptance agent twice wrote cases that do not parse, so none was committed:\n${refusalsText(parsedTwo.refusals)}`,
                ),
                findings: [],
                unreadable: true,
                spent,
              })
            }
            const c = yield* checkCases(
              rerunId(`${context.runId}:${STEP}:${spec.name}:check:again`, context),
              casesTwo,
              parsedTwo.useCases,
              allSentenceLines(parsedTwo.useCases),
              undefined,
              existingFirst,
            )
            spent = addSpent(spent, c.spent)
            if (!c.ok) return yield* stop(notFinished(c.why, spent))
            if (c.refused !== null) {
              return yield* stop({
                verdict: 'failed',
                evidence: boundedEvidence(
                  `the acceptance agent twice wrote cases with steps the runner cannot do, so none was committed:\n${refusalsText(c.refused)}`,
                ),
                findings: [],
                unreadable: true,
                spent,
              })
            }
            cases = casesTwo
            parsed = parsedTwo
            useCaseCount = parsedTwo.useCases.length
            entries = mergeEntries(parsedTwo.useCases, existingFirst, c.added, true)
            if (kind === 'check') sentBack = sentRefusals
            if (kind === 'coverage') coverSentBack = sentRefusals.length
            // The second answer passed, and coverage reports on it: there is no third answer.
            cover = yield* coverCases(
              rerunId(`${context.runId}:${STEP}:${spec.name}:cover:again`, context),
              casesTwo,
              parsedTwo.useCases,
            )
            if (cover !== null) spent = addSpent(spent, cover.spent)
            return null
          })
          if (second2 !== null) return second2
        }

        // **The cases are committed after the implementer's last commit, and only when it passed** (#1752): wait for
        // the others in the step to end. Where they did not pass, the result is thrown away and nothing is kept.
        if (context.keepAfterOthers !== undefined && !(yield* context.keepAfterOthers)) {
          return {
            verdict: 'passed',
            evidence: `the cases for #${issue.ref} were written and not committed: the other actions in this step did not pass`,
            findings: [],
            spent,
          }
        }
        const turn = yield* Effect.gen(function* () {
          // The agent took minutes: a person may have committed cases meanwhile. The text is read before the history
          // is asked, so a commit between the two is a difference the keep finds at its write.
          const casesSeen = yield* deps.read(path)
          const after = yield* deps.whoWrote(path)
          if (after._tag === 'unreadable') {
            return {
              _tag: 'stop',
              result: {
                verdict: 'did-not-finish',
                evidence: `the history of \`${path}\` could not be read (${after.detail}), so nothing was written`,
                findings: [],
                spent,
              } satisfies ActionResult,
            } as const
          }
          if (after._tag === 'a-person') return { _tag: 'stop', result: { ...keptAsItIs(), spent } } as const
          if (yield* stepsMoved) return { _tag: 'stop', result: stepsMovedResult(spent) } as const
          return {
            _tag: 'kept',
            kept: yield* deps.keep({
              path,
              document: cases,
              over: casesSeen,
              also: [{ path: stepsPath, document: writeSteps(entries), over: stepsSeen }],
            }),
          } as const
        })
        if (turn._tag === 'stop') return turn.result
        const kept = turn.kept
        if ('notKept' in kept) {
          return {
            verdict: 'did-not-finish',
            evidence: `the cases were not kept at \`${path}\`: ${kept.notKept}`,
            findings: [],
            spent,
          }
        }
        const coverLine = coverageNote(cover)
        return {
          verdict: 'passed',
          evidence: boundedEvidence(
            `wrote the cases for #${issue.ref} to \`${kept.at}\` (${useCaseCount} use case${useCaseCount === 1 ? '' : 's'}), committed to the branch${
              sentBack.length === 0
                ? ''
                : `; the check sent back line${sentBack.length === 1 ? '' : 's'} ${sentBack.map((r) => r.line).join(', ')} and the agent rewrote them`
            }${coverSentBack === 0 ? '' : `; coverage sent back ${coverSentBack} claim${coverSentBack === 1 ? '' : 's'}`}${coverLine === null ? '' : `\n${coverLine}`}`,
          ),
          findings: [],
          spent,
          translated: translatedOf(entries),
          ...(kept.head === undefined ? {} : { head: kept.head }),
        }
      }),
  }
}
