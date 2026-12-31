/**
 * Every step of the cases is a sentence (ADR 0132 §1); a sentence is translated once into a step the runner can run
 * and the result is kept in `cases.steps.json` beside the cases, each entry carrying its sentence's hash (§2).
 *
 * Pure but for `translateMissing`, which is an Effect over a model port and a write port. `resolve` has neither: the
 * `build` path can neither translate nor write (0132 §7).
 */
import { createHash, randomUUID } from 'node:crypto'

import { Effect } from 'effect'

import {
  ALIGN_FORM,
  SPACE_FORM,
  type SentenceUseCase,
  type Parsed,
  type Step,
  type UseCase,
  parseSentences,
  parseStep,
} from './cases.ts'
import { type JsonSchema, type Model, UPLOAD_REFUSAL, actionList } from './ports.ts'

export const STEPS_FILE = 'cases.steps.json'

/** Where the translation of the cases at `casesPath` lives: the same folder. */
export const stepsPathOf = (casesPath: string): string => {
  const slash = casesPath.lastIndexOf('/')
  return slash < 0 ? STEPS_FILE : `${casesPath.slice(0, slash + 1)}${STEPS_FILE}`
}

/**
 * One sentence and its translation. `step` is a line in one of §2's forms, kept as text so `parseStep` reads it. A
 * sentence that says several things (#1834) is `steps`, one line per thing, in order, and has no `step`: a reader
 * that only knows `step` refuses such an entry, and never parses it as one step. A one-step translation is always
 * written as `step`, so a file written before this stays byte for byte.
 */
export type StepEntry =
  | { readonly hash: string; readonly sentence: string; readonly step: string }
  | { readonly hash: string; readonly sentence: string; readonly steps: readonly string[] }

/** The lines of an entry's translation, in order: one for a `step` entry. */
export const stepsOf = (e: StepEntry): readonly string[] => ('steps' in e ? e.steps : [e.step])

/** An entry for `sentence` holding `steps`: the one-step shape for one line, `steps` for two or more. */
export const entryOf = (hash: string, sentence: string, steps: readonly string[]): StepEntry =>
  steps.length === 1 ? { hash, sentence, step: steps[0]! } : { hash, sentence, steps: [...steps] }

const WORD = /[\p{L}\p{N}]/u
/** What closes a quote that opens with the key. */
const CLOSER: Readonly<Record<string, string>> = {
  '`': '`',
  '"': '"',
  '\u201c': '\u201d',
  '\u2018': '\u2019',
  "'": "'",
}

/** The next `closer` from `from` that a backslash has not escaped (`\"` does not end a span), or -1. */
const closeAt = (text: string, closer: string, from: number): number => {
  for (let k = from; k < text.length; k++) {
    if (text[k] === '\\') k++
    else if (text[k] === closer) return k
  }
  return -1
}

/**
 * The sentence after its bullet is dropped and whitespace is collapsed; the hint word stays in it. **Whitespace inside
 * a quoted span is kept exactly**, whichever quotes it is in (`"…"`, `'…'`, `“…”`, `‘…’`): it is text a step types or
 * compares, so `"a b"` and `"a  b"` are two inputs and must not share a hash (and so a translation). A `'` or `‘`
 * opens a span only where no word comes before it and closes it only where no word follows, so an apostrophe
 * (`it's`, `users'`, `don’t`) is not a quote. A quote left open keeps the rest of the sentence as written.
 */
export const normalSentence = (body: string): string => {
  const text = body.trim().replace(/^-\s+/, '')
  let out = ''
  let plain = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '\\' && i + 1 < text.length) {
      const q = text[i + 1]!
      if (CLOSER[q] !== undefined && q !== "'" && q !== '‘') {
        // An escaped quote still marks quoted text: it runs to the next copy of the same escape, or to the end, as written.
        // The closer is an escape of the same depth as the opener (one backslash): a quote behind three backslashes is
        // a nested escape inside the span and does not end it.
        let j = -1
        for (let k = i + 2; k < text.length;) {
          if (text[k] !== '\\') {
            k++
            continue
          }
          let m = 1
          while (text[k + m] === '\\') m++
          if (m === 1 && text[k + 1] === CLOSER[q]) {
            j = k
            break
          }
          k += m + (text[k + m] === CLOSER[q] ? 1 : 0)
        }
        if (j < 0) return (out + plain.replace(/\s+/g, ' ') + text.slice(i)).trim()
        out += plain.replace(/\s+/g, ' ') + text.slice(i, j + 2)
        plain = ''
        i = j + 1
        continue
      }
      // Any other escaped character is plain text.
      plain += ch + q
      i++
      continue
    }
    if (ch === '`') {
      // A run of n backticks opens a span that only a run of exactly n backticks closes (`` a b `` is one span).
      let n = 1
      while (text[i + n] === '`') n++
      let end = -1
      for (let k = i + n; k < text.length;) {
        if (text[k] !== '`') {
          k++
          continue
        }
        let m = 1
        while (text[k + m] === '`') m++
        if (m === n) {
          end = k + m - 1
          break
        }
        k += m
      }
      if (end < 0) return (out + plain.replace(/\s+/g, ' ') + text.slice(i)).trim()
      out += plain.replace(/\s+/g, ' ') + text.slice(i, end + 1)
      plain = ''
      i = end
      continue
    }
    const closer = CLOSER[ch]
    if (closer !== undefined && ((ch !== "'" && ch !== '\u2018') || i === 0 || !WORD.test(text[i - 1]!))) {
      let j = closeAt(text, closer, i + 1)
      while ((ch === "'" || ch === '\u2018') && j >= 0 && j + 1 < text.length && WORD.test(text[j + 1]!))
        j = closeAt(text, closer, j + 1)
      if (j < 0) return (out + plain.replace(/\s+/g, ' ') + text.slice(i)).trim()
      out += plain.replace(/\s+/g, ' ') + text.slice(i, j + 1)
      plain = ''
      i = j
      continue
    }
    plain += ch
  }
  return (out + plain.replace(/\s+/g, ' ')).trim()
}

export const sentenceHash = (body: string): string => createHash('sha256').update(normalSentence(body)).digest('hex')

export type StepsRead =
  | { readonly ok: true; readonly entries: StepEntry[] }
  | { readonly ok: false; readonly reason: string }

/** `null` is an absent file: no entries, not a failure. */
export function readSteps(text: string | null): StepsRead {
  if (text === null) return { ok: true, entries: [] }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (e) {
    return { ok: false, reason: `not JSON: ${(e as Error).message}` }
  }
  if (!Array.isArray(json)) return { ok: false, reason: 'the file is not an array of entries' }
  const entries: StepEntry[] = []
  for (const [i, e] of json.entries()) {
    if (typeof e !== 'object' || e === null || Array.isArray(e))
      return { ok: false, reason: `entry ${i} is not an object` }
    const { hash, sentence, step, steps } = e as Record<string, unknown>
    if (typeof hash !== 'string' || typeof sentence !== 'string') {
      return { ok: false, reason: `entry ${i} needs a string hash, sentence and step` }
    }
    if (steps === undefined) {
      if (typeof step !== 'string') return { ok: false, reason: `entry ${i} needs a string hash, sentence and step` }
      entries.push({ hash, sentence, step })
      continue
    }
    if (step !== undefined) return { ok: false, reason: `entry ${i} has both a step and steps` }
    if (!Array.isArray(steps) || steps.length === 0 || !steps.every((x) => typeof x === 'string')) {
      return { ok: false, reason: `entry ${i}: steps must be a non-empty array of strings` }
    }
    entries.push({ hash, sentence, steps: steps as string[] })
  }
  return { ok: true, entries }
}

/** The file's text: two-space JSON and a trailing newline, so a round's diff stays readable. */
export const writeSteps = (entries: readonly StepEntry[]): string => `${JSON.stringify(entries, null, 2)}\n`

/** One line of a translation read through `parseStep`: the same reasons a person gets for a hand-written line. */
function stepOfLine(text: string, sentence: string, line: number): Parsed {
  const m = /^(do|check|look):\s*([\s\S]*)$/.exec(text.trim())
  if (!m) return { reason: 'a translation starts with do:, check: or look:' }
  const parsed = parseStep(line, m[1]!, m[2]!.trim())
  if (!('step' in parsed)) return parsed
  return { step: { ...parsed.step, sentence } as Step }
}

/**
 * An entry's translation read into runnable steps: one for a one-line entry, one per line otherwise, each knowing which
 * part of the sentence it is. A part that does not parse refuses the whole entry, naming the part: running the parts
 * that do would turn a sentence green for something nobody checked.
 */
export function entryStep(entry: StepEntry, line: number): { steps: Step[] } | { reason: string } {
  const lines = stepsOf(entry)
  const out: Step[] = []
  for (const [k, text] of lines.entries()) {
    const parsed = stepOfLine(text, entry.sentence, line)
    if (!('step' in parsed))
      return { reason: lines.length === 1 ? parsed.reason : `part ${k + 1} of ${lines.length}: ${parsed.reason}` }
    const step =
      lines.length === 1
        ? parsed.step
        : ({ ...parsed.step, part: { index: k + 1, of: lines.length, text: text.trim() } } as Step)
    out.push(step)
  }
  return { steps: out }
}

/**
 * The runnable cases: each sentence becomes its entry's steps, or an `untranslated` step where it has no entry that
 * parses. No model and no file: this is what `build` runs.
 */
export function resolve(useCases: readonly SentenceUseCase[], entries: readonly StepEntry[]): UseCase[] {
  const byHash = new Map(entries.map((e) => [e.hash, e]))
  return useCases.map((uc) => ({
    name: uc.name,
    line: uc.line,
    steps: uc.steps.flatMap((s): Step[] => {
      if (s.kind === 'given') return [s]
      const entry = byHash.get(sentenceHash(s.sentence))
      if (entry === undefined) return [{ kind: 'untranslated', line: s.line, sentence: s.sentence }]
      const parsed = entryStep(entry, s.line)
      if ('steps' in parsed) return parsed.steps
      return [{ kind: 'untranslated', line: s.line, sentence: s.sentence, why: parsed.reason }]
    }),
  }))
}

/** Each distinct sentence that has no entry which parses, with the first line it is on. */
export function untranslatedOf(
  useCases: readonly SentenceUseCase[],
  entries: readonly StepEntry[],
): { line: number; sentence: string; hash: string }[] {
  const seen = new Set<string>()
  const out: { line: number; sentence: string; hash: string }[] = []
  for (const uc of resolve(useCases, entries).flatMap((u) => u.steps)) {
    if (uc.kind !== 'untranslated') continue
    const hash = sentenceHash(uc.sentence)
    if (seen.has(hash)) continue
    seen.add(hash)
    out.push({ line: uc.line, sentence: uc.sentence, hash })
  }
  return out
}

/**
 * `existing` with `added` laid over it, in the order the sentences first appear. `prune` drops an entry no sentence
 * carries any more (the form check's commit); without it such entries stay, after the rest (a person's file).
 */
export function mergeEntries(
  useCases: readonly SentenceUseCase[],
  existing: readonly StepEntry[],
  added: readonly StepEntry[],
  prune: boolean,
): StepEntry[] {
  const map = new Map(existing.map((e) => [e.hash, e]))
  for (const e of added) map.set(e.hash, e)
  const out: StepEntry[] = []
  const placed = new Set<string>()
  for (const uc of useCases) {
    for (const s of uc.steps) {
      if (s.kind === 'given') continue
      const hash = sentenceHash(s.sentence)
      const entry = map.get(hash)
      if (entry === undefined || placed.has(hash)) continue
      placed.add(hash)
      out.push(entry)
    }
  }
  if (!prune) for (const e of map.values()) if (!placed.has(e.hash)) out.push(e)
  return out
}

/**
 * The entries of a steps file that the cases text carries a sentence for, in the order the sentences appear: what the
 * runner would run, with the orphans a `verify run` leaves behind (an entry whose sentence was edited away) left out.
 * `null` where either text cannot be read.
 */
export function currentEntries(casesText: string, stepsText: string): StepEntry[] | null {
  const cases = parseSentences(casesText)
  const read = readSteps(stepsText)
  if (!cases.ok || !read.ok) return null
  return mergeEntries(cases.useCases, read.entries, [], true)
}

/** Two entries that say the same thing: the same hash, sentence and steps. Content, never how many there are. */
export const sameEntry = (a: StepEntry, b: StepEntry): boolean => {
  const x = stepsOf(a)
  const y = stepsOf(b)
  return a.hash === b.hash && a.sentence === b.sentence && x.length === y.length && x.every((t, i) => t === y[i])
}

/**
 * What `verify run` writes once it has translated: what it added or repaired (the entries of `translated` that
 * differ from `snapshot`, which it read before the model call) laid over `current`, the file as it is now. A hash
 * a person changed since `snapshot` keeps their entry, and every entry they added or edited stays. Nothing pruned.
 */
export function settleWriteBack(
  useCases: readonly SentenceUseCase[],
  snapshot: readonly StepEntry[],
  current: readonly StepEntry[],
  translated: readonly StepEntry[],
): StepEntry[] {
  const was = new Map(snapshot.map((e) => [e.hash, e]))
  const now = new Map(current.map((e) => [e.hash, e]))
  const added = translated.filter((e) => {
    const before = was.get(e.hash)
    if (before !== undefined && sameEntry(before, e)) return false
    const there = now.get(e.hash)
    // Somebody wrote this hash's entry since the snapshot: theirs stands.
    return there === undefined || (before !== undefined && sameEntry(before, there))
  })
  return added.length === 0 ? [...current] : mergeEntries(useCases, current, added, false)
}

export const TRANSLATION_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    refused: {
      type: 'array',
      items: {
        type: 'object',
        properties: { line: { type: 'integer' }, why: { type: 'string' } },
        required: ['line', 'why'],
        additionalProperties: false,
      },
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: { line: { type: 'integer' }, step: { type: 'string' } },
        required: ['line', 'step'],
        additionalProperties: false,
      },
    },
  },
  required: ['refused', 'steps'],
  additionalProperties: false,
}

export type Translation = {
  readonly refused: { readonly line: number; readonly why: string }[]
  /** One item per part: a sentence that says several things has several items with the same `line`, in order. */
  readonly steps: { readonly line: number; readonly step: string }[]
}

/**
 * The translator's answer, validated here and not trusted to the schema. `null` only where the answer is not the
 * schema's shape at all (not an object, an extra key, `refused` or `steps` not an array, an item not an object with
 * only its keys and a numeric `line`). Everything else is settled per line: a line named twice in `steps` is a
 * sentence split into parts, in the order given; a line given both a step and a refusal is refused; an empty or
 * non-string step refuses its line; a line nobody asked about is ignored; a part that does not parse (or that hands
 * the comparison to the model) refuses the whole line, naming the part; a requested line with no answer is refused.
 */
export function readTranslation(
  structured: unknown,
  stepLines: ReadonlySet<number>,
  requested: readonly number[],
  sentenceAt: ReadonlyMap<number, string> = new Map(),
): Translation | null {
  if (typeof structured !== 'object' || structured === null) return null
  const { refused, steps, ...rest } = structured as { refused?: unknown; steps?: unknown }
  if (Object.keys(rest).length > 0 || !Array.isArray(refused) || !Array.isArray(steps)) return null
  const wanted = new Set(requested)
  const asked = (line: number): boolean => stepLines.has(line) && wanted.has(line)
  const refusedOut = new Map<number, string>()
  for (const r of refused) {
    if (typeof r !== 'object' || r === null || Array.isArray(r)) return null
    const { line, why, ...more } = r as { line?: unknown; why?: unknown }
    if (Object.keys(more).length > 0 || typeof line !== 'number') return null
    if (!asked(line)) continue
    const said = typeof why === 'string' ? why.trim() : ''
    if (!refusedOut.has(line)) refusedOut.set(line, said === '' ? 'the translator refused it without a reason' : said)
  }
  const stepsOut = new Map<number, string[]>()
  const emptied = new Set<number>()
  for (const s of steps) {
    if (typeof s !== 'object' || s === null || Array.isArray(s)) return null
    const { line, step, ...more } = s as { line?: unknown; step?: unknown }
    if (Object.keys(more).length > 0 || typeof line !== 'number') return null
    if (!asked(line)) continue
    if (typeof step !== 'string' || step.trim() === '') {
      emptied.add(line)
      continue
    }
    const parts = stepsOut.get(line) ?? []
    parts.push(step.trim())
    stepsOut.set(line, parts)
  }
  const refusedFinal: { line: number; why: string }[] = []
  const stepsFinal: { line: number; step: string }[] = []
  for (const line of [...wanted].filter((l) => stepLines.has(l)).sort((a, b) => a - b)) {
    const why = refusedOut.get(line)
    if (why !== undefined) {
      refusedFinal.push({ line, why })
      continue
    }
    if (emptied.has(line)) {
      refusedFinal.push({ line, why: 'an empty translation' })
      continue
    }
    const parts = stepsOut.get(line)
    if (parts === undefined) {
      refusedFinal.push({ line, why: 'no translation was given' })
      continue
    }
    let bad: string | null = null
    for (const [k, part] of parts.entries()) {
      const b = badTranslation(line, part, sentenceAt.get(line))
      if (b !== null) {
        bad = parts.length === 1 ? b : `part ${k + 1} of ${parts.length}: ${b}`
        break
      }
    }
    if (bad !== null) refusedFinal.push({ line, why: bad })
    else for (const step of parts) stepsFinal.push({ line, step })
  }
  return { refused: refusedFinal, steps: stepsFinal }
}

/**
 * The entries a translation holds: one per line, its parts together in the order given. The one place both the form
 * check and `verify run` turn an answer into entries, so a split sentence is written the same way by each.
 */
export function entriesOf(read: Translation, sentenceAt: ReadonlyMap<number, string>): StepEntry[] {
  const byLine = new Map<number, string[]>()
  for (const t of read.steps) byLine.set(t.line, [...(byLine.get(t.line) ?? []), t.step])
  return [...byLine].map(([line, parts]) => {
    const sentence = sentenceAt.get(line)!
    return entryOf(sentenceHash(sentence), sentence, parts)
  })
}

/**
 * Whether the sentence itself carries `word` as the text on the page: quoted (`says "Yes"`), or written as a label, a
 * capitalised `Yes`/`No` that is not the sentence's first word (`The confirmation button says Yes.`). A lowercase
 * `no` in running prose (`there is no error`) is English and not the page's text.
 */
const sentenceCarries = (sentence: string, word: string): boolean => {
  const quoted = new RegExp(`["\u201c\u201d'\u2018\u2019]${word}["\u201c\u201d'\u2018\u2019]`, 'i')
  if (quoted.test(sentence)) return true
  const label = word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  const rest = sentence
    .trim()
    .replace(/^-\s+/, '')
    .replace(/^(?:do|check|look|given)\b:?\s*/i, '')
  const at = new RegExp(`(?<![\\p{L}\\p{N}])${label}(?![\\p{L}\\p{N}])`, 'gu')
  for (const m of rest.matchAll(at)) if (m.index > 0) return true
  return false
}

/**
 * Words that mean a position or a drawn shape, outside quotes (#1985). A closed list on purpose: bare "edge" and bare
 * "line" are never on it, since "the line of "Upcoming Copy"" is a row of text and a good check.
 */
const POSITION_WORDS: readonly RegExp[] = [
  /\d\s*(?:px|pixels?)\b/i,
  /\b(?:left|right|top|bottom)\s+edges?\b/i,
  /\bborders?\b/i,
  /\bhorizontal\s+rules?\b/i,
  /\bcomputed\b/i,
  /\b(?:aligned|lines\s+up|margin|padding)\b/i,
]
const PIXELS = POSITION_WORDS[0]!
const outOfQuotes = (text: string) => text.replace(/"[^"]*"|\u201c[^\u201d]*\u201d|`[^`]*`/g, ' ')

const POSITION_REASON = `where something sits is read by code, never as text: write \`${ALIGN_FORM}\` or \`${SPACE_FORM}\`; a drawn line or box is a look: question; an exact pixel amount or font size is not a case, so leave it out`

/** A `check:` that reads a position as text, or a `look:` that asks for an exact pixel amount; otherwise `null`. */
function positionAsText(step: Step): string | null {
  if (step.kind === 'look') return PIXELS.test(outOfQuotes(step.question)) ? POSITION_REASON : null
  if (step.kind !== 'check') return null
  const read = outOfQuotes(step.quoted ? step.description : `${step.description} ${step.expected}`)
  return POSITION_WORDS.some((w) => w.test(read)) ? POSITION_REASON : null
}

/**
 * Why a translated line is not accepted, or `null`: it parses, and it leaves the comparison to code. A yes/no expected
 * value is the model comparing, unless the sentence itself carries that word as the page's literal text.
 */
function badTranslation(line: number, text: string, sentence: string | undefined): string | null {
  const m = /^(do|check|look):\s*([\s\S]*)$/.exec(text)
  if (!m) return 'a translation starts with do:, check: or look:'
  const parsed = parseStep(line, m[1]!, m[2]!.trim())
  if (!('step' in parsed)) return parsed.reason
  const step = parsed.step
  const placed = positionAsText(step)
  if (placed !== null) return placed
  if (step.kind === 'check' && step.op !== 'count =' && /^(yes|no)$/i.test(step.expected)) {
    if (sentence !== undefined && sentenceCarries(sentence, step.expected)) return null
    return `the expected value is a yes/no, which makes the model the comparer: name what to read, and compare it with contains, does not contain or =`
  }
  return null
}

/**
 * How a person or the cases agent writes a check as a sentence (ADR 0132 §2): the cases prompt and the two prompts that
 * rewrite lines carry it, so a sentence is written to be read by code before the form check sees it.
 */
export const CASE_WRITING_RULES = `Write each check as a sentence, by these rules:
- Name the thing being read: an element by its label or heading, quoted ("the heading of the board", never "the screen" or "it").
- A group of things is counted: say how many of the case's own rows, cards or lines there are ("the lines containing "Foundation" count = 2"), never how many the whole list holds.
- "The page" only ever contains or does not contain a quoted text.
- Prefer a positive sentence. Say that there are none as a count of the case's own rows being 0 ("the lines containing "Foundation" count = 0").
- A negative ("the page does not say ...") comes after a positive sentence about the same page, after the case's last open.
- The application may already hold data no \`given:\` line made (demo data, an earlier case's rows). Find the case's rows by a
  value its \`given:\` lines chose (a title, an imprint, a name) and compare them with each other: "the line containing "A"
  comes before the line containing "B"" (a sentence about order may become a \`look:\`). Never a count of the whole list, nor a
  row by its position in it, unless the ticket asks for that.
- Where something sits is what it lines up with, never a number of pixels: write "the title and the logo line up on the left", never "the left edge of the title = the left edge of the logo" or "16 pixels from the left edge". A ticket that gives only a number: name what the thing lines up with if the ticket or the use case says so, else say the space is the same on both sides if the ticket gives both, else leave the number out.
- One thing per sentence: one subject and one expected value, so two things are two sentences.
- An expected value is copied word for word from the ticket's own quoted text or use-case wording, with its case and
  punctuation. You never see the page, so never paraphrase ("waiting on a person" for "waiting on you"). Where the ticket gives
  no exact words, check a fragment it does quote, a count of the case's own rows, or ask a question about how it looks (never about where something sits: name what it lines up with).`

export const RULES = `A step is one of these forms:
- \`do: open /path\` or \`do: open /path at <W>×<H>\`: navigate to a path on the application.
- \`do: <instruction>\`: ONE action on ONE element of the page (${actionList()}, choosing an option). ${UPLOAD_REFUSAL}
- \`check: <description> <op> <expected>\`: \`<op>\` is \`=\`, \`!=\`, \`contains\`, \`does not contain\`, \`matches\` or \`count =\`.
- \`check: align <edge> of <A> and <B>\`: two elements share an edge; \`<edge>\` is \`left\`, \`right\`, \`top\`, \`bottom\`, \`center\` (left to right) or \`middle\` (top to bottom). Code reads where each is, to 1 pixel.
- \`check: same space left and right of <A> in <B>\` (or \`above and below\`): \`<A>\` has the same space on both sides inside \`<B>\`, an element or \`the window\`.
- \`look: <question>\`: a question about how the page looks, answered yes or no from a screenshot.

Rules:
- The description of a \`check:\` names WHAT TO READ (an element, a line, the page, the address), never the comparison or the answer.
  A yes/no inside the description, or \`= "yes"\`, is wrong, unless the sentence itself quotes that word as the text
  on the page ("the button says "Yes"" is \`check: the confirmation button = "Yes"\`). "The line of X does not say Overdue" is
  \`check: the line of "X" does not contain "Overdue"\`.
- \`the page\` as a whole takes \`contains\` or \`does not contain\` only, and code reads the page's visible text. With \`=\`,
  \`matches\` or \`count =\` name a thing on the page instead. The address is a subject only when the sentence names it (the address, the URL).
- A ticked or unticked checkbox or radio button is read as \`checked\` or \`not checked\`: "the remember-me box is ticked" is
  \`check: the remember-me box = checked\`.
- A tab, chip, button or option that is selected, pressed or expanded is read from the page's own state, as one of
  \`selected\`, \`not selected\`, \`pressed\`, \`not pressed\`, \`expanded\` or \`collapsed\`: "the first chip is selected" is
  \`check: the first chip = selected\`. A state word the sentence quotes is text on the page and is written quoted.
- A sentence about where something sits: "starts where X starts" is \`check: align left of <A> and <B>\`; "N px on both sides", or the same space on the left and the right, is \`check: same space left and right of <A> in the window\`. A single number with nothing to line up with is refused: say in \`why\` to name what it lines up with, or leave the number out.
- A sentence about how the page LOOKS (colour, muted, bold, a drawn line or box) is a \`look:\`. A use case made only of
  \`look:\` steps is fine.
- A sentence that says several things joined by "and" is split into one step per assertion, and each part may be any form:
  "the line is not red and does not say Overdue" is a \`look:\` ("is the line not red?": YES passes, so the question asserts what the sentence says) and a
  \`check: the line of "X" does not contain "Overdue"\`. Give each as its own item of \`steps\` with the same \`line\`, in the
  order the sentence says them. A \`look:\` question is asked so that YES means the sentence holds: keep the negation in it. Never split a \`look:\` question: a yes/no question with "and" in it stays one \`look:\`.
- Write a negation as \`does not contain\` or \`!=\`, never as a yes/no.
- Refuse a description that names nothing a reader could find on the page (the screen, it, the result, the text, the section, with no
  label). Say in \`why\`: name the element by its label or heading, quoted. \`the page\` with \`contains\` or \`does not contain\`
  is not vague.
- Refuse a sentence that carries two subjects or two expected values that cannot be split into steps each with its own
  subject and value ("the title and date are right" gives no value for either). Say in \`why\`: write each as its own
  sentence, with its own quoted value. A sentence that can be split is split, never refused for its "and".
- A negative (\`does not contain\`, \`!=\`) is only meaningful after a positive sentence about the same page, after the
  case's last open: say what the page shows first, then what it does not. "There are none" is \`count = 0\`, which is allowed
  and needs no sentence before it. Code refuses an unanchored negative, so do not refuse it yourself.
- A sentence about something off the page (an email, a command line, a file) cannot be a step: refuse its line, and say why.
- Translate nothing but the lines you are asked for. Do not rewrite a sentence. One sentence may give several \`steps\`
  items with the same \`line\`; every other line is in exactly one of \`refused\` and \`steps\`.`

/** What the form check is asked: translate the requested lines, refuse what cannot be one step. */
export const translationPrompt = (
  numbered: string,
  requested: readonly number[],
  notes: ReadonlyMap<number, string> = new Map(),
): string => `You translate acceptance cases. Each step of the cases below is a plain sentence; a runner runs only the forms below.

${RULES}

Translate lines ${requested.join(', ')} (numbered as in the file).${[...notes].map(([l, n]) => `\nLine ${l} was translated before and is mistranslated: ${n}`).join('')}
Answer {"refused": [{"line": N, "why": "..."}], "steps": [{"line": N, "step": "check: ..."}]}: every requested line in exactly one of the two.

${numbered}
`

export interface TranslateDeps {
  readonly model: Model
  readonly modelName: string
  readonly signal: AbortSignal
}

export interface Translated {
  readonly entries: StepEntry[]
  readonly refused: { line: number; sentence: string; why: string }[]
  readonly calls: number
  readonly costUsd: number | null
}

/**
 * The `verify run` write-back: one model call over the whole file, translating only the sentences that have no entry.
 * Returns the merged entries (nothing pruned); the caller writes them. No sentence missing: no call.
 */
export function translateMissing(
  deps: TranslateDeps,
  text: string,
  useCases: readonly SentenceUseCase[],
  existing: readonly StepEntry[],
): Effect.Effect<Translated> {
  return Effect.gen(function* () {
    const missing = untranslatedOf(useCases, existing)
    if (missing.length === 0) return { entries: [...existing], refused: [], calls: 0, costUsd: null }
    const numbered = text
      .split(/\r?\n/)
      .map((l, i) => `${i + 1}: ${l}`)
      .join('\n')
    const stepLines = new Set(useCases.flatMap((u) => u.steps.filter((s) => s.kind === 'sentence').map((s) => s.line)))
    const lineOf = new Map(
      useCases.flatMap((u) => u.steps.flatMap((s) => (s.kind === 'sentence' ? [[s.line, s.sentence] as const] : []))),
    )
    // Every line carrying a missing sentence is asked, so a repeated sentence is translated by one answer.
    const hashes = new Set(missing.map((m) => m.hash))
    const requested = [...stepLines].filter((l) => hashes.has(sentenceHash(lineOf.get(l)!)))
    const got = yield* deps.model.ask({
      prompt: translationPrompt(numbered, requested),
      schema: TRANSLATION_SCHEMA,
      model: deps.modelName,
      signal: deps.signal,
      callId: `translate-${randomUUID()}`,
    })
    const read = got.answer === null ? null : readTranslation(got.answer, stepLines, requested, lineOf)
    if (read === null) {
      const why = got.failure ?? 'the answer could not be read'
      return {
        entries: [...existing],
        refused: missing.map((m) => ({ line: m.line, sentence: m.sentence, why })),
        calls: 1,
        costUsd: got.costUsd,
      }
    }
    const added = entriesOf(read, lineOf)
    // A sentence repeated on two lines needs one of its lines translated.
    const have = new Set(added.map((a) => a.hash))
    const refused = read.refused
      .filter((r) => !have.has(sentenceHash(lineOf.get(r.line)!)))
      .map((r) => ({ line: r.line, sentence: lineOf.get(r.line)!, why: r.why }))
    return {
      entries: mergeEntries(useCases, existing, added, false),
      refused,
      calls: 1,
      costUsd: got.costUsd,
    }
  })
}

/**
 * Negative checks with no positive check before them on the same page (0132 §2). A page starts at the case's start and
 * after every `open`; `=`, `contains`, `matches`, a `count =` other than 0 and a positive `style` check anchor it, and
 * `count = 0`, `look`, `do`, a negative `style` (`!=`) and `given` neither anchor nor need one. A line the form check refused (`untranslated`) counts as an anchor, so
 * a negative is not blamed for an anchor that is being rewritten. Run over the resolved cases the check is about to commit.
 */
export function unanchoredNegatives(useCases: readonly UseCase[]): { line: number; why: string }[] {
  const out: { line: number; why: string }[] = []
  for (const uc of useCases) {
    let anchored = false
    let since = `the start of the case "${uc.name}" (line ${uc.line})`
    for (const st of uc.steps) {
      if (st.kind === 'open') {
        anchored = false
        since = `the open of ${st.path} (line ${st.line})`
      } else if (st.kind === 'untranslated') anchored = true
      else if (st.kind === 'align' || st.kind === 'space') anchored = true
      else if (st.kind === 'style') {
        if (st.op !== '!=') anchored = true
      } else if (st.kind === 'check') {
        if (st.op === '=' || st.op === 'contains' || st.op === 'matches') anchored = true
        else if (st.op === 'count =') {
          if (st.expected.trim() !== '0') anchored = true
        } else if (!anchored) {
          out.push({
            line: st.line,
            why: `a negative with nothing positive before it on this page, since ${since}: add a sentence before it that quotes what the page shows (its heading, say), or say it as a count of 0`,
          })
        }
      }
    }
  }
  return out
}
