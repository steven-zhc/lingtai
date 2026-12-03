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
import { askedText, cutProse, type JudgeWhen, STEPS, TRIAGE_TEXT_MAX, triageQuestionsOf } from '@lingtai/domain'
import { JUDGE_CAUSES, JudgeAnswer, judgeRouteFor, type Cause } from '@lingtai/domain/wait'

import type { Judging } from './attempt-steps.ts'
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

/** Total on purpose: a fifteenth reason does not compile until somebody writes what it is asked. */
const WHEN_ROWS: Record<JudgeWhen, WhenRow> = {
  red: REFUSED_ROW,
  'verify-failed': REFUSED_ROW,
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
carries two to four answers. Every text field is at most ${TRIAGE_TEXT_MAX} characters and prose over it is cut; an \`id\`, \`path\` or \`recommended\` over it is not read. An answer that is not one cause is not read, and you will not be asked again.`
}

function judgeText(on: Judging, evidence: string): string {
  if (on.when === 'findings') return causeText(on, evidence)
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
naming anything else is refused and the pass is held for a person — you will not
be asked again, so a destination you are unsure of is worth less than
\`waiting\` with your reason on it.`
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
 * somebody made. What it must not do is retry: an agent that cannot answer the
 * question twice costs twice and terminates no sooner.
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
  | null {
  // #1672: an answer a runtime enforced is the one candidate, and the text is not read beside it.
  if (structured !== undefined) {
    const one = readRoute(structured, offering)
    return one === 'skip' ? null : one
  }
  if (!text) return null

  const candidates: string[] = []
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/g) ?? []
  for (const block of fenced) candidates.push(block.replace(/```(?:json)?/g, '').replace(/```/g, ''))
  for (let i = text.length - 1; i >= 0; i--) if (text[i] === '{') candidates.push(text.slice(i))
  candidates.push(text)

  for (const candidate of candidates) {
    let raw: unknown
    try {
      raw = JSON.parse(candidate.trim())
    } catch {
      continue
    }
    const one = readRoute(raw, offering)
    if (one !== 'skip') return one
  }

  return null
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
  | 'skip' {
  const value = cutProse(raw)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'skip'
  const why = (value as { why?: unknown }).why
  const filled = {
    ...(value as Record<string, unknown>),
    why: typeof why === 'string' && why.trim() !== '' ? why.trim() : 'it gave no reason',
  }
  const parsed = judgeRouteFor(offering).safeParse(filled)
  if (parsed.success) return { next: parsed.data.next, why: parsed.data.why }
  const next = (value as { next?: unknown }).next
  if (isDestination(next) && !offering.includes(next)) return { refused: next, why: filled.why }
  return 'skip'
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
 * two answers, and null where there is no cause to read. Prose over the bound is cut; nothing else is repaired, and nothing is asked again.
 */
export function causeIn(
  text: string | null,
  structured?: unknown,
): { readonly cause: Cause; readonly summary: string } | { readonly refused: string } | null {
  // #1671: an answer a runtime enforced is the one candidate, and the text is not read beside it — a result text that
  // restates it differently must not void it. It meets the same rules as a candidate found in text.
  if (structured !== undefined) {
    const one = readCandidate(structured)
    if (one === null || one.kind === 'skip') return null
    return one.kind === 'refused' ? { refused: one.refused } : one.read
  }
  if (!text) return null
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
    if (one === null) return null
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
  if (new Set(found.map((f) => f.key)).size !== 1) return null
  if (refused !== null) return { refused }
  const { cause, summary } = found[0]!
  return { cause, summary }
}

type Candidate =
  | { kind: 'skip' }
  | { kind: 'refused'; refused: string; cause: Cause; key: string }
  | { kind: 'read'; read: { cause: Cause; summary: string }; key: string }

/** The rules one parsed answer meets, in text or structured: null where it fails `JudgeAnswer`, which ends the reading. */
function readCandidate(raw: unknown): Candidate | null {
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
  if (!parsed.success) return null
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
