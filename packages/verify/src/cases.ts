/**
 * The acceptance cases format of ADR 0132 §1–§2, parsed. Pure: no IO, no Effect, no thrown
 * errors. A malformed line is a `Refusal` naming its line number; every one is collected.
 */

import { type Axis, EDGES, type Edge } from './align.ts'
import { UPLOAD_REFUSAL, actionList } from './ports.ts'
import { SEED_NAME } from './seed-name.ts'
import { DEFAULT_VIEWPORT } from './window.ts'

export type CheckOp = '=' | '!=' | 'contains' | 'does not contain' | 'matches' | 'count ='

/** The sentence a translated step came from: it names the step in the report and never reaches a model (0132 §3). */
type From = {
  sentence?: string
  /** Which part of its sentence this is, where the sentence was translated into several steps (#1834). */
  part?: { index: number; of: number; text: string }
}

export type Step =
  | { kind: 'given'; line: number; seed: string; sentence: string }
  | ({ kind: 'open'; line: number; path: string; viewport?: { width: number; height: number } } & From)
  | ({ kind: 'do'; line: number; instruction: string } & From)
  | ({ kind: 'check'; line: number; description: string; op: CheckOp; expected: string; quoted?: true } & From)
  | ({ kind: 'style'; line: number; property: string; description: string; expected: string; op?: '=' | '!=' } & From)
  /** Two elements share an edge (or a midpoint); the model names both, code compares their places (#1988). */
  | ({ kind: 'align'; line: number; edge: Edge; a: string; b: string } & From)
  /** `a` has the same space on both sides inside `b`, an element or `'window'` (#1988). */
  | ({ kind: 'space'; line: number; axis: Axis; a: string; b: string | 'window' } & From)
  | ({ kind: 'look'; line: number; question: string } & From)
  /** A sentence with no (readable) entry in `cases.steps.json`: the runner fails it, naming the sentence. */
  | { kind: 'untranslated'; line: number; sentence: string; why?: string }

export type UseCase = { name: string; line: number; steps: Step[] }

export type Refusal = { line: number | null; text: string; reason: string }

export type ParseResult = { ok: true; title: string | null; useCases: UseCase[] } | { ok: false; refusals: Refusal[] }

const STEP_WORDS = /^(given|do|check|look):/

export type Parsed = { step: Step } | { reason: string }

/** The rightmost operator token (whitespace on both sides) outside a `"…"` span. */
function findOperator(text: string): { op: CheckOp; start: number; end: number } | null {
  const outside: boolean[] = []
  let inQuote = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') inQuote = !inQuote
    outside.push(!inQuote && text[i] !== '"')
  }
  let found: { op: CheckOp; start: number; end: number } | null = null
  const re = /(?<=\s)(!=|=|does not contain|contains|matches)(?=\s)/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (!outside[m.index]) continue
    let op = m[1] as CheckOp
    let start = m.index
    if (op === '=' && /(?:^|\s)count $/.test(text.slice(0, start))) {
      op = 'count ='
      start -= 'count '.length
    }
    found = { op, start, end: m.index + m[1]!.length }
  }
  return found
}

function expectedValue(raw: string): { value: string; quoted?: true } | { reason: string } {
  const v = raw.trim()
  if (v === '') return { reason: 'the check has no expected value after its operator' }
  if (v.startsWith('"')) {
    if (v.length < 2 || !v.endsWith('"')) {
      return { reason: 'a quoted expected value must close with a " at the end of the line' }
    }
    return { value: v.slice(1, -1), quoted: true }
  }
  return { value: v }
}

/**
 * What a check reads (0132 §2). Quoted text is a label on the page and never the subject ("the line of "URL"" reads a
 * line). The address is tested before the page and is the head noun: "the address", "the URL", "the address of the page
 * now open"; the page is the whole description ("the page", "this page").
 */
export function subjectOf(description: string): 'page' | 'address' | 'thing' {
  const bare = description.replace(/"[^"]*"|\u201c[^\u201d]*\u201d|`[^`]*`/g, ' ').trim()
  const owner = String.raw`(?:(?:the|this)\s+)?(?:(?:current|open)\s+)?(?:(?:page|tab|browser)'?s?\s+)?`
  const place = String.raw`(?:current\s+)?(?:page|tab|browser|window|(?:browser'?s?\s+)?(?:address|location|url)\s+bar)(?:\s+(?:now\s+open|open|shown))?`
  const where = String.raw`(?:\s+(?:of|for|in|on|at|from)\s+(?:the|this)\s+${place})?`
  // The whole description is the address (an element such as "the URL field" is a thing, however it is worded).
  if (new RegExp(`^${owner}(?:address|url)(?:\\s+bar)?${where}\\s*[.:;,!]*$`, 'i').test(bare)) return 'address'
  if (/^(?:the|this)\s+(?:whole\s+)?page(?:\s+(?:now\s+open|shown))?\s*[.:;,!]*$/i.test(bare)) return 'page'
  return 'thing'
}

export const ALIGN_FORM = `check: align <${EDGES.join('|')}> of <A> and <B>`
export const SPACE_FORM =
  'check: same space left and right of <A> in <B> (or above and below), <B> an element or the window'

/** Where each character is outside a `"…"` span (the quotes themselves are not). */
function outsideQuotes(text: string): boolean[] {
  const outside: boolean[] = []
  let inQuote = false
  // By UTF-16 unit, as the regex offsets that index it are: a character outside the BMP is two entries.
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') inQuote = !inQuote
    outside.push(!inQuote && c !== '"')
  }
  return outside
}

/** Every ` word ` (whitespace on both sides) outside quotes, as the index of its first space. */
function wordsOutside(text: string, word: string): number[] {
  const outside = outsideQuotes(text)
  const out: number[] = []
  const re = new RegExp(`(?<=\\s)${word}(?=\\s)`, 'g')
  for (let m = re.exec(text); m; m = re.exec(text)) if (outside[m.index]) out.push(m.index)
  return out
}

const isWindow = (b: string): boolean => /^(the )?(window|viewport)$/i.test(b)

/** `align <edge> of <A> and <B>`: exactly one unquoted ` and `, so neither end is guessed (#1988). */
function parseAlign(line: number, rest: string): Parsed {
  const m = /^align (\S+) of (.*)$/.exec(rest)
  if (!m) return { reason: `align needs an edge and two elements; the form is ${ALIGN_FORM}` }
  const edge = m[1]!
  if (!(EDGES as readonly string[]).includes(edge)) {
    return { reason: `align has no edge "${edge}"; the form is ${ALIGN_FORM}` }
  }
  const names = m[2]!
  const ands = wordsOutside(names, 'and')
  if (ands.length !== 1) {
    return {
      reason: `align takes two elements: ${ALIGN_FORM}; quote a label that holds "and" (found ${ands.length} unquoted "and")`,
    }
  }
  const a = names.slice(0, ands[0]).trim()
  const b = names.slice(ands[0]! + 'and'.length).trim()
  if (a === '' || b === '') return { reason: `align needs both elements; the form is ${ALIGN_FORM}` }
  return { step: { kind: 'align', line, edge: edge as Edge, a, b } }
}

/** `same space left and right of <A> in <B>`: <B> follows the last unquoted ` in `, since <A> may hold "in" itself. */
function parseSpace(line: number, rest: string): Parsed {
  const m = /^same space (left and right|above and below) of (.*)$/.exec(rest)
  if (!m) return { reason: `same space needs a direction; the form is ${SPACE_FORM}` }
  const names = m[2]!
  const ins = wordsOutside(names, 'in')
  if (ins.length === 0) return { reason: `same space needs a container after "in"; the form is ${SPACE_FORM}` }
  const at = ins[ins.length - 1]!
  const a = names.slice(0, at).trim()
  const b = names.slice(at + 'in'.length).trim()
  if (a === '' || b === '') return { reason: `same space needs an element and a container; the form is ${SPACE_FORM}` }
  const axis: Axis = m[1] === 'left and right' ? 'horizontal' : 'vertical'
  return { step: { kind: 'space', line, axis, a, b: isWindow(b) ? 'window' : b } }
}

const OPERATORS_SENTENCE = 'check needs one of =, !=, contains, does not contain, matches, count ='

function parseCheck(line: number, rest: string): Parsed {
  // Neither place form has an operator, so both are taken before one is looked for (#1988).
  if (/^align \S+ of /.test(rest)) return parseAlign(line, rest)
  if (rest.startsWith('same space ')) return parseSpace(line, rest)
  const style = /^style ([a-z-]+) of (.*)$/.exec(rest)
  const found = findOperator(rest)
  if (!found) return { reason: OPERATORS_SENTENCE }
  const before = rest.slice(0, found.start).trim()
  const exp = expectedValue(rest.slice(found.end))
  if (style) {
    if (found.op !== '=' && found.op !== '!=') {
      return { reason: `a style check takes "=" or "!=" only: style <property> of <description> = <value>` }
    }
    const description = rest
      .slice(0, found.start)
      .replace(/^style [a-z-]+ of /, '')
      .trim()
    if (description === '') return { reason: 'a style check needs a description after "of"' }
    if ('reason' in exp) return { reason: exp.reason }
    return {
      step: {
        kind: 'style',
        line,
        property: style[1]!,
        description,
        expected: exp.value,
        ...(found.op === '!=' ? { op: '!=' as const } : {}),
      },
    }
  }
  if (before === '') return { reason: 'the check has no description before its operator' }
  if ('reason' in exp) return { reason: exp.reason }
  if (found.op === 'matches') {
    try {
      new RegExp(exp.value)
    } catch (e) {
      return { reason: `matches needs a valid regular expression: ${(e as Error).message}` }
    }
  }
  if (found.op === 'count =' && !/^\d+$/.test(exp.value)) {
    return { reason: 'count = needs a non-negative integer' }
  }
  if (subjectOf(before) === 'page' && found.op !== 'contains' && found.op !== 'does not contain') {
    return {
      reason: `a check on the page takes "contains" or "does not contain" only: name a thing on the page to use ${found.op}`,
    }
  }
  return {
    step: {
      kind: 'check',
      line,
      description: before,
      op: found.op,
      expected: exp.value,
      ...(exp.quoted ? { quoted: true as const } : {}),
    },
  }
}

/** What follows the seed's name, with one leading `——`, `—` or `--` dropped: punctuation, not part of the sentence. */
function sentenceAfter(text: string): string {
  const t = text.trim()
  for (const separator of ['——', '—', '--']) {
    if (t.startsWith(separator)) return t.slice(separator.length).trim()
  }
  return t
}

/**
 * The step forms the runner does today (0132 §2): what the cases check (#1713) holds every step to; its `do:` actions come from `PAGE_ACTIONS`. A new form is a
 * row here and a case in `parseStep`, in one change.
 */
export const STEP_TABLE = [
  "- `given: <seed> —— <sentence>`: a seed the project has, set up before the case's first `do:`.",
  '- `do: open /path`: navigates to a path on the application.',
  '- `do: open /path at <W>×<H>` or `at <W>`: navigates to a path with the window at that size, each side 200–7680. No other page setting (a viewport in words, a device) can be set.',
  `- \`do: <instruction>\`: ONE action on ONE element of the page, such as ${actionList()}, or choosing an option. ${UPLOAD_REFUSAL} Not a shell command or reading source.`,
  '- `check: <description> <op> <expected>`: reads a value that is on the page; `<op>` is `=`, `!=`, `contains`, `does not contain`, `matches` or `count =`.',
  '- `check: style <property> of <description> = <value>` (or `!=`): a computed style of one element on the page.',
  '- `check: align <left|right|top|bottom|center|middle> of <A> and <B>`: two elements share an edge (`center` is left to right, `middle` top to bottom), to 1 pixel, measured on what a person sees: the text, unless the element draws a border or a background.',
  '- `check: same space left and right of <A> in <B>` (or `above and below`): <A> has the same space on both sides inside <B>, an element or `the window`, to 1 pixel.',
  '- `look: <question>`: a question about the screen, answered YES or NO from a screenshot.',
].join('\n')

const OPEN_FORM = 'do: open /path at <W>×<H> or at <W>, each 200–7680'

/** Every `open /…` line is an open step or a refusal, never a model `do:`. */
function parseOpen(line: number, rest: string): Parsed {
  const m = /^open (\/\S*)(?: at ([1-9]\d*)(?:[×x]([1-9]\d*))?)?$/.exec(rest)
  if (!m)
    return { reason: `do: open … has something after the path that is not a window size; the form is ${OPEN_FORM}` }
  const path = m[1]!
  if (m[2] === undefined) return { step: { kind: 'open', line, path } }
  const width = Number(m[2])
  const height = m[3] === undefined ? DEFAULT_VIEWPORT.height : Number(m[3])
  for (const n of [width, height]) {
    if (n < 200 || n > 7680) return { reason: `do: open … at: a window side must be 200–7680, got ${n}` }
  }
  return { step: { kind: 'open', line, path, viewport: { width, height } } }
}

export function parseStep(line: number, word: string, rest: string): Parsed {
  if (rest === '') return { reason: `${word}: has nothing after it` }
  switch (word) {
    case 'given': {
      const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest)
      if (!m || !SEED_NAME.test(m[1]!)) return { reason: 'given: needs a seed name: given: <seed> <sentence>' }
      return { step: { kind: 'given', line, seed: m[1]!, sentence: sentenceAfter(m[2] ?? '') } }
    }
    case 'do':
      if (rest.startsWith('open /')) return parseOpen(line, rest)
      return { step: { kind: 'do', line, instruction: rest } }
    case 'check':
      return parseCheck(line, rest)
    default:
      return { step: { kind: 'look', line, question: rest } }
  }
}

export function parseCases(text: string): ParseResult {
  const refusals: Refusal[] = []
  const useCases: UseCase[] = []
  const sawStepLine = new Set<UseCase>()
  let title: string | null = null
  let current: UseCase | null = null

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1
    const trimmed = raw.trim()
    if (/^##(\s|$)/.test(trimmed)) {
      const name = trimmed.slice(2).trim()
      current = { name, line, steps: [] }
      useCases.push(current)
      if (name === '') refusals.push({ line, text: trimmed, reason: 'a use case heading needs a name' })
      return
    }
    if (trimmed.startsWith('# ')) {
      if (title === null) title = trimmed.slice(2).trim()
      return
    }
    const body = trimmed.startsWith('- ') ? trimmed.slice(2).trim() : trimmed
    const w = STEP_WORDS.exec(body)
    if (!w) return
    const word = w[1]!
    if (!current) {
      refusals.push({ line, text: trimmed, reason: 'a step outside a use case: put it under a "## " heading' })
      return
    }
    sawStepLine.add(current)
    const parsed = parseStep(line, word, body.slice(w[0].length).trim())
    if ('step' in parsed) current.steps.push(parsed.step)
    else refusals.push({ line, text: trimmed, reason: parsed.reason })
  })

  if (useCases.length === 0) {
    refusals.push({ line: null, text: '', reason: 'the cases have no use case: add a "## " heading' })
  }
  for (const uc of useCases) {
    if (!sawStepLine.has(uc)) {
      refusals.push({
        line: uc.line,
        text: `## ${uc.name}`,
        reason: `the use case "${uc.name}" has no step`,
      })
    }
  }
  refusals.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  return refusals.length > 0 ? { ok: false, refusals } : { ok: true, title, useCases }
}

/** A step of the cases as the writer wrote it: a plain sentence, translated once into `cases.steps.json`. */
export type SentenceStep = { kind: 'sentence'; line: number; sentence: string }
export type SentenceUseCase = {
  name: string
  line: number
  steps: (Extract<Step, { kind: 'given' }> | SentenceStep)[]
}
export type SentenceParse =
  | { ok: true; title: string | null; useCases: SentenceUseCase[] }
  | { ok: false; refusals: Refusal[] }

/**
 * The cases as sentences (0132 §1): inside a `## ` use case every `- ` item is one step, and so is an unbulleted line
 * that starts with a step word. Only `given:` is parsed here; the rest stay sentences, hint word and all.
 */
export function parseSentences(text: string): SentenceParse {
  const refusals: Refusal[] = []
  const useCases: SentenceUseCase[] = []
  let title: string | null = null
  let current: SentenceUseCase | null = null
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1
    const trimmed = raw.trim()
    if (/^##(\s|$)/.test(trimmed)) {
      const name = trimmed.slice(2).trim()
      current = { name, line, steps: [] }
      useCases.push(current)
      if (name === '') refusals.push({ line, text: trimmed, reason: 'a use case heading needs a name' })
      return
    }
    if (trimmed.startsWith('# ')) {
      if (title === null) title = trimmed.slice(2).trim()
      return
    }
    const bullet = trimmed.startsWith('- ')
    const body = (bullet ? trimmed.slice(2) : trimmed).trim()
    const w = STEP_WORDS.exec(body)
    if (!current) {
      if (w || bullet) {
        refusals.push({ line, text: trimmed, reason: 'a step outside a use case: put it under a "## " heading' })
      }
      return
    }
    if (!bullet && !w) return
    if (body === '') return
    if (w && w[1] === 'given') {
      const parsed = parseStep(line, 'given', body.slice(w[0].length).trim())
      if ('step' in parsed) current.steps.push(parsed.step as Extract<Step, { kind: 'given' }>)
      else refusals.push({ line, text: trimmed, reason: parsed.reason })
      return
    }
    current.steps.push({ kind: 'sentence', line, sentence: body })
  })
  if (useCases.length === 0) {
    refusals.push({ line: null, text: '', reason: 'the cases have no use case: add a "## " heading' })
  }
  for (const uc of useCases) {
    if (uc.steps.length === 0) {
      refusals.push({ line: uc.line, text: `## ${uc.name}`, reason: `the use case "${uc.name}" has no step` })
    }
  }
  refusals.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  return refusals.length > 0 ? { ok: false, refusals } : { ok: true, title, useCases }
}
