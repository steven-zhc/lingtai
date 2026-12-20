import type { ActionFinding } from '@lingtai/actions'
/**
 * **An agent, paid for a judgement** — the prompt a runtime judge is given and
 * the reading of what it answers (`#277`).
 *
 * `judge.ts` is the decision and the bound; this is the half that costs money,
 * and the two are separate files for the reason that one says so at its head:
 * *a rule about spending money that lives inside an `if` in a 3,000-line file is
 * a rule nobody can check.* Neither function here decides anything — the
 * destination comes back from the model and is held to the offer by `judged` in
 * `attempt-steps.ts`, which is where every other route is held to it too.
 *
 * **Why an agent at all, for one of the twelve directions.** 0061 §3 measured
 * `findings` at 231 refusals in fourteen days and calls it *the one judgement
 * worth an agent*, because it is the only arrival where the two answers are
 * different work: *these lines are wrong* is another round in the worktree that
 * is already cut, and *this approach is wrong* is a fresh one
 * ([#223](https://github.com/steven-zhc/lingtai/issues/223)). A `switch` cannot
 * tell those apart from a findings array; reading the findings is the whole of
 * the job, and it is what the run buys.
 *
 * **The vocabulary here is the pass's** — `Destination` is `Step | "waiting"` —
 * and not `judge.ts`'s three. That is deliberate and is the same split
 * `MECHANICALLY` is on the other side of: the loop offers `build` from `merge`
 * and the asking step back to itself, neither of which `implement | claim |
 * human` can say, so an agent told the three would be told a set the workflow
 * never computed. What it is shown is `Judging.offering`, verbatim.
 *
 * **No ceiling reaches this file**, which is `JudgeBrief`'s property kept where
 * the money is: the prompt is built from `Judging`, which carries the set and no
 * count, so there is no number here for a prompt to leak and no arithmetic for
 * one to argue with. A judge cannot widen what it cannot see.
 */
import {
  askedText,
  type BlockedLine,
  cutProse,
  seedOfStep,
  type JudgeWhen,
  STEPS,
  TRIAGE_TEXT_MAX,
  triageQuestionsOf,
} from '@lingtai/domain'
import { JUDGE_CAUSES, JudgeAnswer, judgeRouteFor, type Cause } from '@lingtai/domain/wait'

import type { AcceptanceLine, AcceptanceMaterial, Judging } from './attempt-steps.ts'
import { jsonCandidates } from './read-step.ts'
import type { RecordPart } from './record-prompt.ts'
import type { Destination } from './run-attempt.ts'

/**
 * What each offered destination *is*, in the words the agent is asked to choose
 * between.
 *
 * Partial on purpose, and the fallback below is the honest reading of the rest:
 * the destinations with a meaning worth spelling out are the four the router can
 * offer for a refusal, and a `needs-input` arrival offers the step that asked —
 * `admit`, `design` or `implement` — where *that step again* is the whole of it
 * (0058 §3c). A total record would need an invented sentence for six steps
 * nothing offers, which is six sentences nobody would ever check.
 */
const MEANS: Partial<Record<Destination, string>> = {
  waiting: 'stop the attempt and put this to a person, with your reasoning on the card',
  implement:
    'another round in the worktree that is already cut, with what refused — for when the diff ' +
    'is the right approach and some of its lines are wrong',
  claim:
    'release the ticket and start over from the base, in a fresh worktree — for when the ' +
    'approach itself is wrong and patching these lines would be patching the wrong thing',
  build:
    'back through the build and the cold reviewer, against the base as it now stands — for a ' +
    'conflict somebody has resolved',
}

/** A finding as a judge is shown it: the claim, the scenario behind it, and where. */
function said(finding: ActionFinding): string {
  const at = finding.line === null ? finding.file : `${finding.file}:${finding.line}`
  return `- **${finding.severity}** ${at} — ${finding.claim}\n  _${finding.failureScenario}_`
}

/**
 * **The whole of what a runtime judge is asked**, and it asks one question.
 *
 * The shape is `buildReviewPrompt`'s, deliberately: what refused, what it said,
 * and a JSON answer with a named key, because a model asked for JSON usually
 * gives JSON and `chosenIn` is defensive about the times it does not. What is
 * different is that the answer is a *choice from a list the caller wrote*, so the
 * list is in the prompt verbatim and the instruction not to invent one is in it
 * twice — once as a rule and once as what happens if it is broken, which is the
 * only thing that makes the rule worth anything to a model.
 *
 * **It is told the cost of each destination and never the budget.** *Another
 * round* and *start over* are what the choices mean; how many of either are left
 * is the workflow's arithmetic and is already spent in building `offering`. So a
 * judge that reasons *I should be careful, there may be only one round left* is
 * reasoning about something it was not told and cannot get wrong: the set it is
 * choosing from is what is left.
 */
export function judgePrompt(on: Judging): string {
  return judgeText(on, on.evidence.slice(0, 8_000))
}

const EVIDENCE_SLOT = '\u0000evidence\u0000'

/**
 * `judgePrompt` as parts (#928): the step's printed output is an `onStep` part, so
 * the record points at the `StepEnded` that holds it when its evidence is exactly
 * what was pasted, and writes it out when the 8,000-character cut left it
 * shorter. The text handed is `judgePrompt`'s, byte for byte.
 */
export function judgePromptParts(on: Judging): RecordPart[] {
  const evidence = on.evidence.slice(0, 8_000)
  if (on.evidence.trim() === '') return [judgePrompt(on)]
  const pieces = judgeText(on, EVIDENCE_SLOT).split(EVIDENCE_SLOT)
  // A NUL in a finding would make more than one slot; then it is one plain string.
  if (pieces.length !== 2) return [judgePrompt(on)]
  return [pieces[0]!, { text: evidence, onStep: { field: 'evidence', trimmed: false } }, pieces[1]!]
}

/** What each reason is asked, in its own words: what arrived, what a destination means, what to weigh. */
interface WhenRow {
  /** The body of `## What refused, and why`, after the sentence naming the reason. */
  readonly arrived: (on: Judging, evidence: string) => string
  /** Meanings that replace `MEANS` for this reason. */
  readonly means?: Partial<Record<Destination, string>>
  /** The body of `## What to weigh`. */
  readonly weigh: string
}

/** Every reason but `fixer-disagrees`: a step refused, and said what it did. */
const REFUSED_ROW: WhenRow = {
  arrived: (on, evidence) => `${
    on.findings.length > 0
      ? `The cold reviewer's findings, verbatim:\n\n${on.findings.map(said).join('\n')}`
      : 'The cold reviewer raised no findings.'
  }

${
  on.evidence.trim() === ''
    ? 'The step printed nothing beyond that.'
    : `What the step printed:\n\n\`\`\`\n${evidence}\n\`\`\``
}`,
  weigh: `The question is **whether the lines are wrong or the approach is**. Findings that
name specific lines, with failure scenarios an edit would answer, are the lines.
Findings that say the shape of the change is wrong — the wrong seam, the wrong
data structure, a rule in the wrong module — are the approach, and another round
patching those lines spends money to arrive back here.`,
}

/** 0108 §18: the fixer declined a round — it changed nothing and said why. */
const FIXER_DISAGREES_ROW: WhenRow = {
  arrived: (on, evidence) => `${
    on.findings.length > 0
      ? `The findings the fixer was sent with, verbatim:\n\n${on.findings.map(said).join('\n')}`
      : 'The round was not bought on findings, so the fixer was sent no list of them.'
  }

The fixer's message, verbatim:

${on.evidence.trim() === '' ? '(it said nothing)' : `\`\`\`\n${evidence}\n\`\`\``}`,
  means: {
    implement: 'the reviewer is right: one more round, and the fixer is told it was overruled and why',
  },
  weigh: `The question is **whether the fixer's objection shows that a finding cannot happen,
or is not this diff's — or merely restates that it declined**. An objection that
names the code, the test or the rule that makes a finding impossible is a fixer
that is right: choose \`waiting\` and say so, because a person decides what
happens to a change its fixer disputes. An objection with no such ground — it
disagrees, or says the code is fine, without showing it — is the reviewer's
to win: choose \`implement\`. If you cannot tell, choose \`waiting\`.`,
}

/**
 * 0108 §25: a red acceptance is answered line by line, and what each cause means is this row's `weigh`. Its `arrived`
 * is only the generic reading, for an arrival `conduct.ts` had no failed lines for; the line-by-line prompt is `linesText`.
 */
const ACCEPTANCE_RED_ROW: WhenRow = {
  arrived: REFUSED_ROW.arrived,
  weigh: `Each failed line has one owner, and the owner is who fixes it:

- \`code\` — the sentence is right and its translation carries it, and the product does not do it. The implementer owns it.
- \`cases\` — the sentence, or the step it was translated to, is wrong or asks for something the ticket does not. The cases agent owns it.
- \`tooling\` — neither agent may change what failed: a seed under \`verify.seeds\` that refused or answered wrongly, the runner, or the translation step. A \`tooling\` entry carries a \`tooling\` object — \`part\` (\`seed\`, \`translation\` or \`runner\`), \`quote\` (the blamed part's own words, copied from its own output above: the seed's log for a \`seed\`, the step it was translated to for the \`translation\`, the failure message for the \`runner\`), \`read\` (what it read) and \`expected\` (what it should have) — and a \`tooling\` line whose quote is not in the output of the part it blames is not read.`,
}

/**
 * 0108 §25, #1827: an agent given a line disputed it, and the judge that assigned it rules once more. Its `arrived` is only the
 * generic reading; the prompt is `linesText`'s, with **every** failed line (the judge answers the whole set again, and a line
 * the dispute did not name is still owed its round), plus a section holding the disputed lines' first ruling and the objection.
 */
const DISPUTE_ROW: WhenRow = {
  arrived: REFUSED_ROW.arrived,
  weigh: `${ACCEPTANCE_RED_ROW.weigh}

You have already ruled on each of these lines once, and the agent you gave it to says it is not theirs. Weigh the objection against your first ruling and the evidence: if it shows the line belongs to another owner, or to \`tooling\`, say so; if it does not, keep your cause. A cause kept is not a vote for the agent that objected: it is your reading of the evidence. **This is the last ruling.** A line disputed again after it goes to a person whatever you answer here.`,
}

/** Total on purpose: a sixteenth reason does not compile until somebody writes what it is asked. */
const WHEN_ROWS: Record<JudgeWhen, WhenRow> = {
  red: REFUSED_ROW,
  'verify-failed': REFUSED_ROW,
  'acceptance-red': ACCEPTANCE_RED_ROW,
  'implementer-disagrees': DISPUTE_ROW,
  'cases-disagrees': DISPUTE_ROW,
  conflict: REFUSED_ROW,
  'needs-input': REFUSED_ROW,
  findings: REFUSED_ROW,
  'setup-refused': REFUSED_ROW,
  'check-refused': REFUSED_ROW,
  'answer-unreadable': REFUSED_ROW,
  'fixer-disagrees': FIXER_DISAGREES_ROW,
  'merge-refused': REFUSED_ROW,
  'budget-exhausted': REFUSED_ROW,
  'base-moved': REFUSED_ROW,
  'sandbox-refused': REFUSED_ROW,
  // The environment is the operator's: nothing offers a judge a round for it (0108 §18, #1648).
  environment: REFUSED_ROW,
  // Never asked: `check-done` is a rule's move, taken before any judge (#1251).
  'already-done': REFUSED_ROW,
}

/** What a judge at `findings` is told each cause it may answer means — `wait.ts`'s own words for them. */
const CAUSE_MEANS: Record<(typeof JUDGE_CAUSES)[number], string> = {
  FixableLines: 'specific edits would answer the findings, and the approach is sound',
  WrongApproach: 'patching will not converge: the shape of the change is wrong',
  UndecidedQuestion: 'the findings turn on a question only a person can answer',
}

/** The prompt at `findings` (0108 §6): the judge names a cause, and what follows is the system's — no offer, no count. */
function causeText(on: Judging, evidence: string): string {
  const row = WHEN_ROWS[on.when]
  const causes = JUDGE_CAUSES.map((tag) => `- \`${tag}\` — ${CAUSE_MEANS[tag]}`).join('\n')
  return `# Why the pass did not pass

A pass over one ticket did not pass. You say what the cause is; what is done about it is not yours to choose.

## What refused, and why

The reason the step gave is **\`${on.when}\`**.

${row.arrived(on, evidence)}

## The causes you may answer

${causes}

Any other cause is refused and the pass is held for a person.

## What to weigh

${row.weigh}

Read only what is above. You have no worktree and nothing to run; this is a
judgement about what has already been said, not a fresh investigation.

## Answer

One JSON object, and nothing else that could be read as one:

\`\`\`json
{"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "<one sentence>"}
{"cause": {"_tag": "WrongApproach", "why": "<one sentence>"}, "summary": "<one sentence>"}
{"cause": {"_tag": "UndecidedQuestion", "questions": [...]}, "summary": "<one sentence>"}
\`\`\`

Answer with exactly one of those. A \`fixes\` entry names \`path\` (or null where no one file applies), \`line\` (or null) and \`what\` to change; a question has an \`id\`, \`text\`, \`answers\` and a \`recommended\` answer id; a question
carries two to four answers. Every text field is at most ${TRIAGE_TEXT_MAX} characters and prose over it is cut; an \`id\`, \`path\` or \`recommended\` over it is not read. An answer that is not one cause is not read: you are asked once more, with your answer and why it could not be read, and a second answer that is not read goes to a person.`
}

/** What a cause of one failed line means (#1825): the owner, and why it is that owner's. */
const LINE_CAUSE_MEANS: Record<LineCause, string> = {
  code: 'the sentence is right and its translation carries it; the product does not do it — the implementer fixes it, told the cases were judged right',
  cases: 'the sentence, or the step it was translated to, is wrong — the cases agent reads it first',
  tooling:
    "a seed, the runner or the translation step failed, which neither agent may change — add a `tooling` object: `part`, `quote` (the blamed part's own words, copied from its own output: the seed's log, the translated step, or the failure message), `read` and `expected`",
  flaky:
    'a timeout, or a service that answered late, with nothing in the evidence that says the line is wrong — the cases run once more with no agent and no round spent',
}

/** The causes a judge may answer for a line: `flaky` only where the offer holds the build run again. */
export function lineCausesOffered(offering: readonly Destination[]): readonly LineCause[] {
  return offering.includes('build') ? ['code', 'cases', 'tooling', 'flaky'] : ['code', 'cases', 'tooling']
}

/** What is in the fence: the cut keeps one huge diff from being the whole of what a judge is paid to read. */
const BODY_CUT = 12_000
const DIFF_CUT = 40_000
const cut = (text: string, at: number): string => (text.length > at ? `${text.slice(0, at)}\n(cut)` : text)

/** What a seed that did not take printed, in the line's own words, or why it could not be read. */
function seedLogOf(l: AcceptanceMaterial['lines'][number]): string {
  if (l.seedLog !== null) return `\nSeed log (\`seeds.log\`, the end of it):\n\`\`\`\n${l.seedLog}\n\`\`\``
  return l.seedLogUnread === null ? '' : `\nSeed log: not read — ${l.seedLogUnread}`
}

/** What the agent that disputed its lines said, beside what the judge ruled the first time (#1827). */
function disputeSection(dispute: NonNullable<Judging['dispute']>): string {
  return `## Your first ruling, and the objection

You ruled on these lines once already:

${dispute.lines.map((l) => `- line ${l.line} \`${l.cause}\`: ${l.why}`).join('\n')}

The ${dispute.by === 'cases-agent' ? "cases agent, who was given them as the cases' fault" : "implementer, who was given them as the code's fault"}, disputed them — verbatim:

\`\`\`
${cut(dispute.objection, BODY_CUT)}
\`\`\``
}

/** A `given:` step is never translated, it runs its seed; only a translated step with none "could not be read". */
function translationOf(l: AcceptanceLine): string {
  const seed = seedOfStep(l.step)
  if (seed !== null) return `(not translated: a \`given:\` step runs its seed, \`${seed}\`)`
  return l.translation === null ? '(the translation could not be read for this sentence)' : l.translation
}

/** The prompt at `acceptance-red` (0108 §25): the failed lines only, the body and the diff, and a cause for each line. */
function linesText(on: Judging, material: AcceptanceMaterial): string {
  const causes = lineCausesOffered(on.offering)
  const lines = material.lines
    .map(
      (l) =>
        `### Line ${l.line}\n\nUse case: ${l.useCase}\n\nSentence: ${l.step}\n\nTranslated to: ${translationOf(l)}\n\nEvidence: ${l.message}${seedLogOf(l)}${l.screenshot === null ? '' : `\nScreenshot (an image, not shown to you; what the model saw in it is in the evidence): ${l.screenshot}`}`,
    )
    .join('\n\n')
  return `# Why the acceptance did not pass

The acceptance of one ticket did not pass. What the runs did is below, as the acceptance wrote it. You say, for each failed line, whose it is; what is done about it is not yours to choose.

## The runs

${material.observedOn.length === 0 ? '' : `The red was observed on commit${material.observedOn.length === 1 ? '' : 's'} ${material.observedOn.map((s) => `\`${s.slice(0, 7)}\``).join(' and ')}.\n\n`}${material.header === '' ? '(the refusal says nothing of the runs before its failed lines)' : cut(material.header, BODY_CUT)}

## The ticket

${cut(material.body, BODY_CUT)}

## The diff

\`\`\`diff
${cut(material.diff, DIFF_CUT)}
\`\`\`

## The failed lines

Only the lines that failed are shown. A line that passed is not, and is not yours to answer.

${lines}
${on.dispute === undefined ? '' : `\n${disputeSection(on.dispute)}\n`}
## The causes you may answer

${causes.map((c) => `- \`${c}\` — ${LINE_CAUSE_MEANS[c]}`).join('\n')}

Any other cause is not read.

## What to weigh

${WHEN_ROWS[on.when].weigh}

Read only what is above. You have no worktree and nothing to run; this is a judgement about what has already been said, not a fresh investigation.

## Answer

One JSON object, and nothing else that could be read as one:

\`\`\`json
{"lines": [{"line": <number>, "cause": "<${causes.join('|')}>", "why": "<one sentence>"}]}
\`\`\`

A \`tooling\` entry also carries \`"tooling": {"part": "seed|translation|runner", "quote": "<copied from the blamed part's own output>", "read": "<what it read>", "expected": "<what it should have>"}\`; without it, or with a quote that is not in the output of the part it blames, the answer is not read.

Answer **every** failed line, once: ${material.lines.map((l) => l.line).join(', ')}. A line left out, a line named twice, a line that is not one of those, a cause outside the list, or an empty \`why\` is an answer that is not read: you are asked once more, with your answer and why it could not be read, and a second answer that is not read goes to a person.`
}

function judgeText(on: Judging, evidence: string): string {
  if (on.when === 'findings') return causeText(on, evidence)
  if (
    (on.when === 'acceptance-red' || on.when === 'implementer-disagrees' || on.when === 'cases-disagrees') &&
    on.acceptance !== undefined
  ) {
    return linesText(on, on.acceptance)
  }
  const row = WHEN_ROWS[on.when]
  const offered = on.offering
    .map((to) => `- \`${to}\` — ${row.means?.[to] ?? MEANS[to] ?? `run the \`${to}\` step again`}`)
    .join('\n')
  return `# Which step is next

A pass over one ticket did not pass. You decide where it goes.

## What refused, and why

The reason the step gave is **\`${on.when}\`**.

${row.arrived(on, evidence)}
${on.questions.length > 0 ? `\n## The questions the implementer asked\n\n${askedText({ questions: on.questions })}\n` : ''}
## The choices

These are the only destinations on offer. The list is the workflow's: it has
already counted what this pass may spend, so anything not on it is not a thing
you can ask for.

${offered}

## What to weigh

${row.weigh}

Read only what is above. You have no worktree and nothing to run; this is a
judgement about what has already been said, not a fresh investigation.

## Answer

One JSON object, and nothing else that could be read as one:

\`\`\`json
{"next": "<one of the destinations above, spelled exactly>", "why": "<one or two sentences>"}
\`\`\`

\`next\` must be one of ${on.offering.map((to) => `\`${to}\``).join(', ')}. An answer
naming anything else is refused and the pass is held for a person; a refusal is final, so a destination you are unsure of is worth less than
\`waiting\` with your reason on it. An answer that cannot be read at all is asked for once more, with the reason.`
}

/** A destination the pass has a name for — not necessarily one that was offered. */
function isDestination(value: unknown): value is Destination {
  return value === 'waiting' || (typeof value === 'string' && (STEPS as readonly string[]).includes(value))
}

/**
 * **The choice, from whatever the judge actually said** — or null, where it said
 * nothing that is a destination.
 *
 * `parseFindings`' shape and for its reason (`#272`): every brace is a candidate,
 * tried last first, because the object is what the answer *ends* in and the first
 * brace in the text is the prose's whenever the model quoted anything. A fenced
 * block is tried before either.
 *
 * **Null is the answer that costs nothing, and it is not the same as `waiting`.**
 * A judge that answered nothing readable has not judged, exactly as a reviewer
 * whose answer will not parse has not reviewed (`agent-action.ts`), and the
 * caller says so in the words on the card rather than filing it as a choice
 * somebody made. It says why (`Unread`), because the caller asks once more with the reason (#1674); it does not retry itself.
 *
 * **A destination it was not offered is returned as `refused`, not dropped**, and that is the
 * one case where being permissive here is the safe thing. `chosenIn` classifies; `decideRoute` still says why. The refusal a person
 * reads names what the judge asked for and which entry of the recipe to edit —
 * `judged` in `attempt-steps.ts` builds it — and a null here would lose that,
 * leaving *the judge said nothing* on the card for a judge that said `implement`
 * with every round spent.
 */
export function chosenIn(
  text: string | null,
  offering: readonly Destination[],
  structured?: unknown,
):
  | { readonly next: Destination; readonly why: string }
  | { readonly refused: Destination; readonly why: string }
  | { readonly unreadable: Unread } {
  // #1672: an answer a runtime enforced is the one candidate, and the text is not read beside it.
  if (structured !== undefined) {
    const one = readRoute(structured, offering)
    return 'skip' in one ? { unreadable: { kind: 'shape', path: one.skip } } : one
  }
  if (!text) return { unreadable: EMPTY }

  const candidates: string[] = []
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/g) ?? []
  for (const block of fenced) candidates.push(block.replace(/```(?:json)?/g, '').replace(/```/g, ''))
  for (let i = text.length - 1; i >= 0; i--) if (text[i] === '{') candidates.push(text.slice(i))
  candidates.push(text)

  let skipped: string | null = null
  for (const candidate of candidates) {
    let raw: unknown
    try {
      raw = JSON.parse(candidate.trim())
    } catch {
      continue
    }
    const one = readRoute(raw, offering)
    if (!('skip' in one)) return one
    skipped ??= one.skip
  }

  // A brace candidate that does not parse is the reason an inner object that parses was not an answer.
  return { unreadable: notJson(text) ?? { kind: 'shape', path: skipped ?? 'next' } }
}

/**
 * One parsed answer through `JudgeRoute` for this offer: read, `refused` where `next` is a destination the pass has
 * but this call did not offer, or `skip`. A missing or blank `why` is filled in before the parse, because `waiting`
 * displays it (0043) and a pass that named a valid destination is not refused for it.
 */
function readRoute(
  raw: unknown,
  offering: readonly Destination[],
):
  | { readonly next: Destination; readonly why: string }
  | { readonly refused: Destination; readonly why: string }
  | { readonly skip: string } {
  const value = cutProse(raw)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { skip: 'next' }
  const why = (value as { why?: unknown }).why
  const filled = {
    ...(value as Record<string, unknown>),
    why: typeof why === 'string' && why.trim() !== '' ? why.trim() : 'it gave no reason',
  }
  const parsed = judgeRouteFor(offering).safeParse(filled)
  if (parsed.success) return { next: parsed.data.next, why: parsed.data.why }
  const next = (value as { next?: unknown }).next
  if (isDestination(next) && !offering.includes(next)) return { refused: next, why: filled.why }
  return { skip: pathOf(parsed.error.issues[0]?.path, 'next') }
}

/** The lines a judge at `acceptance-red` was shown: what its answer is held to. */
export const linesOf = (material: AcceptanceMaterial): readonly number[] => material.lines.map((l) => l.line)

/**
 * The translations of a `cases.steps.json`, read as the file is written (`@lingtai/verify`'s `writeSteps`): an array of
 * `{ sentence, step }`. A file that is absent or is not that reads as none, because a translation that cannot be read
 * is shown to the judge as such and never stops it (#1825). The conductor does not depend on `@lingtai/verify`.
 */
export function translationsOf(text: string | null): readonly { readonly sentence: string; readonly step: string }[] {
  if (text === null) return []
  try {
    const json: unknown = JSON.parse(text)
    if (!Array.isArray(json)) return []
    return json.flatMap((e: unknown) => {
      const { sentence, step } = (e ?? {}) as { sentence?: unknown; step?: unknown }
      return typeof sentence === 'string' && typeof step === 'string' ? [{ sentence, step }] : []
    })
  } catch {
    return []
  }
}

/**
 * **The translation of the failed step, where its sentence is one the file holds and only then** (#1825): the step's
 * name is its sentence (or `given: <seed> <sentence>`, which the runner names a seed's step), so it is the sentence
 * itself that is compared, **exactly**: the runner hashes a sentence with the whitespace inside its quotes kept, so
 * `"a b"` and `"a  b"` are two sentences, and the evidence keeps that whitespace (`evidenceOfRed` breaks only lines). A
 * sentence that merely *contains* another (`Click Save` in `Click Save as new`) is another sentence with its own
 * translation. A name the evidence had to change is no sentence the file holds, and nothing is shown for it.
 */
export function translationFor(
  entries: readonly { readonly sentence: string; readonly step: string }[],
  step: string,
): string | null {
  const given = /^given: \S+ (.*)$/s.exec(step)
  const wanted = new Set([step, ...(given === null ? [] : [given[1]!])])
  const found = entries.filter((e) => e.sentence !== '' && wanted.has(e.sentence))
  const steps = new Set(found.map((e) => e.step))
  return steps.size === 1 ? found[0]!.step : null
}

/** One failed line's owner, as a judge at `acceptance-red` answers it (#1825, 0108 §25). */
export type LineCause = 'code' | 'cases' | 'tooling' | 'flaky'
/** The tooling's own words for a `tooling` line (#1826, 0108 §25): which part, what it printed, what was read, what was due. */
export interface ToolingEvidence {
  readonly part: 'seed' | 'translation' | 'runner'
  readonly quote: string
  readonly read: string
  readonly expected: string
}
export const TOOLING_PARTS = ['seed', 'translation', 'runner'] as const
export interface LineAnswer {
  readonly line: number
  readonly cause: LineCause
  readonly why: string
  /** Present on a `tooling` line and only there: the evidence `readLines` held to the material the judge was shown. */
  readonly tooling?: ToolingEvidence
  /** Set by the filing, never by the judge: where a `tooling` line was filed and the sentence it now blocks (#1826). */
  readonly blocked?: BlockedLine
}

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

/**
 * **The answer of a judge at `acceptance-red`, held to the lines it was shown** (#1825): `{ lines }` where there is one
 * entry for each failed line, once, each with a cause that was offered and a reason; otherwise `{ unreadable }` saying
 * which line and which fault, so the second ask can name it (#1674). **Nothing is defaulted and nothing is refused:** a
 * cause outside the offer, a line the answer leaves out and a line it names twice are all unreadable, and a person is
 * what follows the second.
 */
export function linesIn(
  text: string | null,
  structured: unknown,
  lines: readonly number[],
  causes: readonly LineCause[],
  material: readonly AcceptanceLine[],
): { readonly lines: readonly LineAnswer[] } | { readonly unreadable: Unread } {
  const candidates: unknown[] = []
  if (structured !== undefined) candidates.push(structured)
  else {
    if (!text) return { unreadable: EMPTY }
    for (const c of [...jsonCandidates(text), ...balancedObjects(text)]) {
      try {
        candidates.push(JSON.parse(c.trim()))
      } catch {
        // not one
      }
    }
  }
  const answers: { key: string; fault: string | null; read: LineAnswer[] }[] = []
  for (const raw of candidates) {
    const value = (raw ?? null) as { lines?: unknown } | null
    if (value === null || typeof value !== 'object' || !Array.isArray(value.lines)) continue
    answers.push({ key: JSON.stringify(value.lines), ...readLines(value.lines, lines, causes, material) })
  }
  if (answers.length === 0) {
    return { unreadable: (text ? notJson(text) : null) ?? { kind: 'shape', path: 'lines' } }
  }
  if (new Set(answers.map((a) => a.key)).size !== 1) return { unreadable: { kind: 'not-one-answer' } }
  const one = answers[0]!
  return one.fault === null ? { lines: one.read } : { unreadable: { kind: 'lines', fault: one.fault } }
}

/**
 * **Where the part a judge blames says what it did** (#1826): a seed's own log, the translation's own step, the runner's own
 * message. A quote is held to the source of the part it blames and to no other, so a seed that refused cannot be blamed with
 * the translation's words, nor the translation with the seed's.
 */
const SOURCE_OF: Record<ToolingEvidence['part'], (shown: AcceptanceLine) => string | null> = {
  seed: (shown) => shown.seedLog,
  translation: (shown) => shown.translation,
  runner: (shown) => shown.message,
}
const SOURCE_NAME: Record<ToolingEvidence['part'], string> = {
  seed: "the seed's log",
  translation: 'the translation',
  runner: "the runner's message",
}

/**
 * **A `tooling` entry's evidence, held to what the judge was shown** (#1826): every field is there, and the `quote` is in
 * the source of the part it blames (`SOURCE_OF`, whitespace collapsed) — a part with nothing shown has nothing to quote, and a
 * line the judge was not shown has no evidence at all. Null is the evidence; a string is the fault.
 */
function toolingOf(raw: unknown, shown: AcceptanceLine | undefined): ToolingEvidence | string {
  const t = (raw ?? null) as Record<string, unknown> | null
  if (t === null || typeof t !== 'object') return 'a `tooling` line has no `tooling` evidence'
  const field = (k: string): string => (typeof t[k] === 'string' ? (t[k] as string).trim() : '')
  const part = field('part')
  if (!(TOOLING_PARTS as readonly string[]).includes(part)) {
    return `its tooling \`part\` is not one of ${TOOLING_PARTS.map((p) => `\`${p}\``).join(', ')}`
  }
  const [quote, read, expected] = [field('quote'), field('read'), field('expected')]
  if (quote === '' || read === '' || expected === '')
    return 'its tooling evidence leaves `quote`, `read` or `expected` empty'
  if (shown === undefined) return 'it is not a line the judge was shown, so there is no evidence to quote'
  const named = part as ToolingEvidence['part']
  const source = SOURCE_OF[named](shown)
  if (source === null || source.trim() === '')
    return `it names the ${part}, and the line has no ${SOURCE_NAME[named]} to quote`
  if (!collapse(source).includes(collapse(quote))) return `its tooling \`quote\` is not in ${SOURCE_NAME[named]}`
  return {
    part: part as ToolingEvidence['part'],
    quote: quote.slice(0, TRIAGE_TEXT_MAX),
    read: read.slice(0, TRIAGE_TEXT_MAX),
    expected: expected.slice(0, TRIAGE_TEXT_MAX),
  }
}

function readLines(
  raw: readonly unknown[],
  lines: readonly number[],
  causes: readonly LineCause[],
  material: readonly AcceptanceLine[],
): { fault: string | null; read: LineAnswer[] } {
  const read: LineAnswer[] = []
  const seen = new Set<number>()
  const bad = (fault: string) => ({ fault, read: [] })
  for (const [i, entry] of raw.entries()) {
    const e = (entry ?? null) as { line?: unknown; cause?: unknown; why?: unknown; tooling?: unknown } | null
    if (e === null || typeof e !== 'object' || !Number.isInteger(e.line) || typeof e.cause !== 'string') {
      return bad(`entry ${i} is not a line with a cause`)
    }
    const line = e.line as number
    if (!lines.includes(line)) return bad(`line ${line} is not one of the failed lines (${lines.join(', ')})`)
    if (seen.has(line)) return bad(`line ${line} is answered more than once`)
    seen.add(line)
    if (!(causes as readonly string[]).includes(e.cause)) {
      return bad(`line ${line}'s cause \`${e.cause}\` is not one of ${causes.map((c) => `\`${c}\``).join(', ')}`)
    }
    if (typeof e.why !== 'string' || e.why.trim() === '') return bad(`line ${line} has no reason`)
    const why = e.why.trim().slice(0, TRIAGE_TEXT_MAX)
    if (e.cause === 'tooling') {
      const tooling = toolingOf(
        e.tooling,
        material.find((m) => m.line === line),
      )
      if (typeof tooling === 'string') return bad(`line ${line}: ${tooling}`)
      read.push({ line, cause: 'tooling', why, tooling })
      continue
    }
    read.push({ line, cause: e.cause as LineCause, why })
  }
  const missing = lines.filter((l) => !seen.has(l))
  if (missing.length > 0) return bad(`${missing.length === 1 ? 'line' : 'lines'} ${missing.join(', ')} not answered`)
  return { fault: null, read }
}

const CAUSE_TAGS = [
  'UndecidedQuestion',
  'FixableLines',
  'WrongApproach',
  'ConflictingHunks',
  'TicketTooBig',
  'SetupBroken',
  'Unfinished',
]

/**
 * **The cause a judge at `findings` answered** (0108 §6): `{ cause }` where it is one of `JUDGE_CAUSES` and
 * within the bounds triage's is, `{ refused }` naming a cause a judge may not answer or a question with fewer than
 * two answers, and `{ unreadable }` where there is no cause to read, saying which of three ways (`Unread`). Prose over the bound is cut; nothing else is repaired. Asking once more is the caller's (#1674).
 */
export function causeIn(
  text: string | null,
  structured?: unknown,
):
  | { readonly cause: Cause; readonly summary: string }
  | { readonly refused: string }
  | { readonly unreadable: Unread } {
  // #1671: an answer a runtime enforced is the one candidate, and the text is not read beside it — a result text that
  // restates it differently must not void it. It meets the same rules as a candidate found in text.
  if (structured !== undefined) {
    const one = readCandidate(structured)
    if (one.kind === 'invalid') return { unreadable: { kind: 'shape', path: one.path } }
    if (one.kind === 'skip') return { unreadable: { kind: 'shape', path: 'cause' } }
    return one.kind === 'refused' ? { refused: one.refused } : one.read
  }
  if (!text) return { unreadable: EMPTY }
  const candidates = jsonCandidates(text)
  // Every balanced object in the text is a candidate too, so two unfenced answers are two candidates and
  // not one suffix that fails to parse and hides the first.
  candidates.push(...balancedObjects(text))
  const found: { cause: Cause; summary: string; key: string }[] = []
  let refused: string | null = null
  for (const candidate of candidates) {
    let raw: unknown
    try {
      raw = JSON.parse(candidate.trim())
    } catch {
      continue
    }
    const one = readCandidate(raw)
    if (one.kind === 'invalid') return { unreadable: { kind: 'shape', path: one.path } }
    if (one.kind === 'skip') continue
    if (one.kind === 'refused') {
      found.push({ cause: one.cause, summary: '', key: one.key })
      refused ??= one.refused
      continue
    }
    found.push({ ...one.read, key: one.key })
  }
  // The same answer seen through several candidates (a fence, then the text) is one answer; two different
  // causes are an ambiguous one, and an ambiguous answer is not read.
  if (found.length === 0) return { unreadable: notJson(text) ?? { kind: 'shape', path: 'cause' } }
  if (new Set(found.map((f) => f.key)).size !== 1) return { unreadable: { kind: 'not-one-answer' } }
  if (refused !== null) return { refused }
  const { cause, summary } = found[0]!
  return { cause, summary }
}

type Candidate =
  | { kind: 'skip' }
  | { kind: 'invalid'; path: string }
  | { kind: 'refused'; refused: string; cause: Cause; key: string }
  | { kind: 'read'; read: { cause: Cause; summary: string }; key: string }

/** The rules one parsed answer meets, in text or structured: `invalid` where it fails `JudgeAnswer`, which ends the reading. */
function readCandidate(raw: unknown): Candidate {
  // Ambiguity is judged on the cause as written: cutting could make two different causes identical.
  const key = JSON.stringify((raw as { cause?: unknown } | null)?.cause)
  const value = cutProse(raw)
  const cause = (value as { cause?: { _tag?: unknown } } | null)?.cause
  if (cause === undefined || cause === null || typeof cause !== 'object') return { kind: 'skip' }
  const tag = cause._tag
  if (typeof tag === 'string' && CAUSE_TAGS.includes(tag) && !(JUDGE_CAUSES as readonly string[]).includes(tag)) {
    return { kind: 'refused', refused: tag, cause: cause as Cause, key }
  }
  const parsed = JudgeAnswer.safeParse(value)
  if (!parsed.success) return { kind: 'invalid', path: pathOf(parsed.error.issues[0]?.path, 'cause') }
  const parsedCause = parsed.data.cause as Cause
  if (triageQuestionsOf(parsedCause).some(({ question }) => question.answers.length < 2)) {
    return { kind: 'refused', refused: 'a question with fewer than two answers', cause: parsedCause, key }
  }
  return { kind: 'read', read: { cause: parsedCause, summary: parsed.data.summary.trim() }, key }
}

/** Each outermost balanced `{…}` that parses as JSON, in order; a brace that opens no parseable object is skipped. */
function balancedObjects(text: string): string[] {
  const out: string[] = []
  let i = 0
  while (i < text.length) {
    if (text[i] !== '{') {
      i++
      continue
    }
    let depth = 0
    let inString = false
    let end = -1
    for (let j = i; j < text.length; j++) {
      const c = text[j]!
      if (inString) {
        if (c === '\\') j++
        else if (c === '"') inString = false
      } else if (c === '"') inString = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) {
        end = j
        break
      }
    }
    let slice: string | null = null
    if (end >= 0) {
      try {
        JSON.parse(text.slice(i, end + 1))
        slice = text.slice(i, end + 1)
      } catch {
        slice = null
      }
    }
    if (slice !== null) {
      out.push(slice)
      i = end + 1
    } else i++
  }
  return out
}

/** Why a judge's answer could not be read (#1674): the three ways, kept distinct so the second ask can name which. */
export type Unread =
  | { readonly kind: 'not-json'; readonly detail: string }
  | { readonly kind: 'not-one-answer' }
  | { readonly kind: 'shape'; readonly path: string }
  /** An `acceptance-red` answer that is JSON of the right shape and still not one cause per failed line (#1825). */
  | { readonly kind: 'lines'; readonly fault: string }

const EMPTY: Unread = { kind: 'not-json', detail: 'the answer was empty' }

/** One sentence for an `Unread`, shared by the second ask and the held reason so they always agree. */
export function unreadSentence(u: Unread): string {
  switch (u.kind) {
    case 'not-json':
      return `it was not valid JSON (${u.detail})`
    case 'not-one-answer':
      return 'it held more than one different cause, so it was not one answer'
    case 'shape':
      return `it did not fit the answer's shape at \`${u.path}\``
    case 'lines':
      return `it was not one cause for each failed line: ${u.fault}`
  }
}

function pathOf(path: readonly PropertyKey[] | undefined, fallback: string): string {
  return path === undefined || path.length === 0 ? fallback : path.map(String).join('.')
}

/** The parser's complaint about the brace candidate, its position counted from the start of the judge's own text; null where it parses. */
function notJson(text: string): Unread | null {
  // A candidate that parsed (a fenced block, or the text as a whole) was validated and failed on its shape, so it is not
  // reported as not-JSON by reparsing the text around it.
  for (const block of text.match(/```(?:json)?\s*([\s\S]*?)```/g) ?? []) {
    try {
      JSON.parse(
        block
          .replace(/```(?:json)?/g, '')
          .replace(/```/g, '')
          .trim(),
      )
      return null
    } catch {
      // not this one
    }
  }
  try {
    JSON.parse(text.trim())
    return null
  } catch {
    // fall through to the brace candidate
  }
  const brace = text.indexOf('{')
  if (brace < 0) return { kind: 'not-json', detail: 'no `{` in the answer' }
  try {
    JSON.parse(text.slice(brace).trim())
    return null
  } catch (err) {
    const message = (err as Error).message.replace(/\s*\(line \d+ column \d+\)/, '')
    return {
      kind: 'not-json',
      detail: message.replace(/position (\d+)/, (_, n: string) => `position ${Number(n) + brace}`),
    }
  }
}

const REASK_CUT = 8_000

/**
 * **The section a second ask adds to `judgePrompt`** (#1674): the judge's own previous answer and why it could not be
 * read. `previous` is null where the runtime gave no text at all, and `why` is then the runtime's own detail.
 */
export function reaskSection(previous: string | null, why: string): string {
  const shown =
    previous === null || previous.trim() === ''
      ? 'There was no text to show: the runtime gave no answer.'
      : `Here it is:\n\n\`\`\`\n${previous.slice(0, REASK_CUT)}\n\`\`\``
  return `## Your previous answer could not be read

Your previous answer could not be read: ${why}.

${shown}

Answer again with one object in the shape above. This is the last time you are asked; an answer that cannot be read goes to a person.`
}
