/**
 * **What `implement` produced is what the agent declared** (0108 §20, §21, #1250).
 *
 * The agent ends its final message with a fenced ```` ```outcome ```` block of JSON. The head
 * moving is a *fact* that corrects one declaration only — an `Implemented` that moved nothing.
 * Everything here is pure: the parse, and the decision from (declared, ended abnormally, first
 * start sha, head).
 */
import { z } from 'zod'

import { normaliseItem } from './done-when.ts'
import { AskedQuestions, TriageQuestion, askedText } from './triage.ts'
import { Finding } from './vocabulary.ts'

/** The stored outcome: lenient, because nothing on the log may become unreadable (#1253's bar is the writer's). */
export const ImplementOutcome = z.discriminatedUnion('_tag', [
  z.object({ _tag: z.literal('Implemented') }),
  /** Nothing usable was declared, or what was declared did not hold. Redone by rule. */
  z.object({
    _tag: z.literal('AgentFailed'),
    why: z.string().optional(),
    /** The final message's tail where no outcome could be read from it (#1398): kept apart from `why`, which `wallOf` reads. */
    said: z.string().optional(),
    /** Why a block that was found was refused (#1965): what the redo's brief names, kept apart from `why` so no sentence is parsed back. */
    refused: z.string().optional(),
  }),
  z.object({
    _tag: z.literal('Disputed'),
    /**
     * `finding` is the finding the number named, copied where the outcome is stored (#1763): the numbers index a list that
     * lives only in memory, so a person siding with the fixer could not otherwise say which findings are void. Absent on
     * an old outcome, and where the refusal was one command's output or a merge.
     */
    findings: z.array(z.object({ index: z.number().int(), why: z.string(), finding: Finding.optional() })),
  }),
  z.object({ _tag: z.literal('Unclear'), questions: z.array(TriageQuestion), said: z.string().optional() }),
  /** The work is already on the base (#1251): each `## Done when` item with what satisfies it; `baseSha` and `bodyVersion` are added where it is stored. */
  z.object({
    _tag: z.literal('AlreadyDone'),
    items: z.array(z.object({ item: z.string(), evidence: z.string() })),
    baseSha: z.string().optional(),
    bodyVersion: z.number().int().optional(),
  }),
])
export type ImplementOutcome = z.infer<typeof ImplementOutcome>

/** What an agent may declare (the three that are not the facts' to give). */
export type Declared =
  | { readonly _tag: 'Implemented' }
  | { readonly _tag: 'Disputed'; readonly findings: readonly { index: number; why: string }[] }
  | { readonly _tag: 'Unclear'; readonly questions: TriageQuestion[] }
  | { readonly _tag: 'AlreadyDone'; readonly items: readonly { item: string; evidence: string }[] }

const OPENS = /^[ \t]*```outcome[ \t]*$/gm
const CLOSES = /^[ \t]*```[ \t]*$/m

// `Implemented` carries nothing, so keys an agent adds beside it (`commit`, a findings recap) are dropped rather than
// voiding the block: #1371 lost a finished fix round to `{"outcome":"Implemented","commit":…}`. Its guard is the
// head moving (`decideImplementOutcome`), not its shape. The three that carry content stay strict.
const Block = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('Implemented') }),
  z.strictObject({
    outcome: z.literal('Disputed'),
    findings: z.array(z.strictObject({ index: z.number().int(), why: z.string().min(1) })).min(1),
  }),
  z.strictObject({ outcome: z.literal('Unclear'), questions: AskedQuestions }),
  z.strictObject({
    outcome: z.literal('AlreadyDone'),
    items: z.array(z.strictObject({ item: z.string(), evidence: z.string() })),
  }),
])

/** A key or path segment is printed only if it looks like an identifier: nothing the agent wrote reaches `why` as prose (`wallOf` classifies it). */
const IDENT = /^[A-Za-z_][\w-]{0,40}$/

function pathText(path: readonly PropertyKey[]): string {
  let out = ''
  for (const seg of path) {
    if (typeof seg === 'number') out += `[${seg}]`
    else if (typeof seg === 'string' && IDENT.test(seg)) out += out === '' ? seg : `.${seg}`
    else out += out === '' ? 'a key' : '.a key'
  }
  return out
}

function valueAt(json: unknown, path: readonly PropertyKey[]): unknown {
  let at: unknown = json
  for (const seg of path) {
    if (typeof at !== 'object' || at === null) return undefined
    at = (at as Record<PropertyKey, unknown>)[seg]
  }
  return at
}

/** What was wrong with a block's shape, in our own words from each issue's code and path. */
function refusalOf(json: unknown, issues: readonly z.core.$ZodIssue[]): string {
  const parts: string[] = []
  for (const i of issues) {
    const at = pathText(i.path)
    switch (i.code) {
      case 'unrecognized_keys':
        for (const k of i.keys) parts.push(IDENT.test(k) ? `unknown key \`${k}\`` : 'an unknown key')
        break
      case 'invalid_type':
        parts.push(
          valueAt(json, i.path) === undefined
            ? `\`${at}\` is required`
            : `\`${at}\` is not ${i.expected === 'array' ? 'an array' : `a ${i.expected}`}`,
        )
        break
      case 'invalid_union':
      case 'invalid_value':
        parts.push(
          i.path.length === 1 && i.path[0] === 'outcome'
            ? '`outcome` is not one of Implemented, Disputed, Unclear, AlreadyDone'
            : `\`${at}\` is not a valid value`,
        )
        break
      case 'too_small': {
        const items = i.origin === 'array' ? 'items' : 'characters'
        parts.push(
          i.origin !== 'string' && i.origin !== 'array'
            ? `\`${at}\` is below ${i.minimum}`
            : Number(i.minimum) <= 1
              ? `\`${at}\` is empty`
              : `\`${at}\` has fewer than ${i.minimum} ${items}`,
        )
        break
      }
      case 'too_big': {
        const items = i.origin === 'array' ? 'items' : 'characters'
        parts.push(
          i.origin !== 'string' && i.origin !== 'array'
            ? `\`${at}\` is above ${i.maximum}`
            : `\`${at}\` has more than ${i.maximum} ${items}`,
        )
        break
      }
      // A refinement's message is ours (`a question needs two to four answers`), never the agent's.
      case 'custom':
        parts.push(`\`${at === '' ? 'the block' : at}\`: ${i.message}`)
        break
      default:
        parts.push(`\`${at === '' ? 'the block' : at}\` is not valid`)
    }
  }
  return [...new Set(parts)].join('; ')
}

/**
 * What the JSON parser said was wrong, in our own words and where: the parser's message quotes the input, which the agent
 * wrote and `wallOf` classifies, so only a message of a known shape is kept, as the phrase for it, never as it came.
 */
const JSON_PROBLEMS: readonly (readonly [RegExp, string])[] = [
  [/^Expected double-quoted property name/, 'a property name is missing or not double-quoted'],
  [/^Expected property name or '\}'/, 'a property name is missing or not double-quoted'],
  [/^Unterminated fractional number/, 'a number has a decimal point with no digits after it'],
  [/^Exponent part is missing a number/, 'a number has an exponent with no digits'],
  [/^No number after minus sign/, 'a minus sign has no number after it'],
  [/^Unexpected number|^Unexpected string/, 'an unexpected number or string'],
  [/^Expected ',' or '}' after property value/, "a ',' or '}' is missing after a property value"],
  [/^Expected ',' or '\]' after array element/, "a ',' or ']' is missing after an array element"],
  [/^Expected ':' after property name/, "a ':' is missing after a property name"],
  [/^Unexpected non-whitespace character after JSON/, 'there is text after the JSON'],
  [/^Unexpected end of JSON input|^Unterminated string|^Expected .* but found end/, 'the JSON ends too soon'],
  [/^Bad control character in string literal/, 'a string holds an unescaped control character'],
  [/^Bad escaped character|^Bad Unicode escape/, 'a string holds a bad escape'],
  [/^Unexpected token/, 'an unexpected character'],
]

function jsonProblem(message: string): string {
  const at = /position (\d+)/.exec(message)
  const what = JSON_PROBLEMS.find(([re]) => re.test(message))?.[1]
  return `${what === undefined ? '' : `: ${what}`}${at === null ? '' : ` (position ${at[1]})`}`
}

type Read = { readonly declared: Declared } | { readonly refused: string }

function blockOf(body: string): Read {
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch (e) {
    return { refused: `the outcome block is not valid JSON${jsonProblem(e instanceof Error ? e.message : '')}` }
  }
  const parsed = Block.safeParse(json)
  if (!parsed.success) return { refused: refusalOf(json, parsed.error.issues) }
  const b = parsed.data
  switch (b.outcome) {
    case 'Implemented':
      return { declared: { _tag: 'Implemented' } }
    case 'Disputed':
      return { declared: { _tag: 'Disputed', findings: b.findings } }
    case 'Unclear':
      return { declared: { _tag: 'Unclear', questions: b.questions } }
    case 'AlreadyDone':
      return { declared: { _tag: 'AlreadyDone', items: b.items } }
  }
}

/** Which form the outcome was read from (#1398). */
export type OutcomeForm = 'fence' | 'json-fence' | 'last-line' | 'bare-word'

const JSON_OPENS = /^[ \t]*```json[ \t]*$/gm

/** A JSON object with an own `outcome` key: the only JSON that claims to be an outcome. Whether its name is one of the four is `Block`'s to say, so an unknown name invalidates the message. */
function looksLikeOutcome(body: string): boolean {
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return false
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return false
  return Object.hasOwn(json, 'outcome')
}

/** Whether the line at `index` sits inside a fence, closed or not: a fence opens at any ``` line and only a bare ``` closes it. */
function insideFence(lines: readonly string[], index: number): boolean {
  let open = false
  for (const l of lines.slice(0, index)) {
    if (open) open = !/^[ \t]*```[ \t]*$/.test(l.replace(/\r$/, ''))
    else open = /^[ \t]*```/.test(l)
  }
  return open
}

interface Candidate {
  readonly at: number
  readonly form: OutcomeForm
  readonly declared: Declared | null
  /** Why a block that was found was refused (#1965); set exactly where `declared` is `null`. */
  readonly refused?: string
}

const UNCLOSED = 'the outcome block was not closed'

function candidate(at: number, form: OutcomeForm, read: Read): Candidate {
  return 'declared' in read
    ? { at, form, declared: read.declared }
    : { at, form, declared: null, refused: read.refused }
}

/**
 * The outcome the final message declares, and the form it was read from, or `null` for *nothing
 * declared*. Candidates are every ```` ```outcome ```` fence, every ```` ```json ```` fence holding an
 * outcome object, and an outcome object alone on the last line; a bare `Implemented` in an outcome
 * fence is read too. The last decides and all must agree: two that disagree, an unclosed fence and
 * JSON that does not parse are `null` — the safe side, a redo bounded by `stepRedos`.
 */
export function parseImplementOutcome(text: string | null): { declared: Declared; form: OutcomeForm } | null {
  const read = readImplementOutcome(text)
  return read !== null && 'declared' in read ? read : null
}

/**
 * `parseImplementOutcome` that says why it refused (#1965): the outcome read, `{ refused }` where a block was found and
 * not accepted (the reason is our own words, never the agent's), or `null` where no block was found at all.
 */
export function readImplementOutcome(
  text: string | null,
): { declared: Declared; form: OutcomeForm } | { refused: string } | null {
  const answer = text ?? ''
  const found: Candidate[] = []
  for (const open of answer.matchAll(OPENS)) {
    const start = open.index + open[0].length
    const inside = answer.slice(start)
    const closed = CLOSES.exec(inside)
    if (closed === null) {
      found.push({ at: open.index, form: 'fence', declared: null, refused: UNCLOSED })
      continue
    }
    const body = inside.slice(0, closed.index).trim()
    found.push(
      body === 'Implemented'
        ? { at: open.index, form: 'bare-word', declared: { _tag: 'Implemented' } }
        : candidate(open.index, 'fence', blockOf(body)),
    )
  }
  for (const open of answer.matchAll(JSON_OPENS)) {
    const start = open.index + open[0].length
    const inside = answer.slice(start)
    const closed = CLOSES.exec(inside)
    const body = (closed === null ? inside : inside.slice(0, closed.index)).trim()
    if (!looksLikeOutcome(body)) continue
    if (closed === null) {
      found.push({ at: open.index, form: 'json-fence', declared: null, refused: UNCLOSED })
      continue
    }
    found.push(candidate(open.index, 'json-fence', blockOf(body)))
  }
  const lines = answer.split('\n')
  let end = lines.length
  while (end > 0 && lines[end - 1]!.trim() === '') end--
  if (end > 0) {
    const line = lines[end - 1]!.trim()
    const at = lines.slice(0, end - 1).reduce((n, l) => n + l.length + 1, 0)
    if (line.startsWith('{') && looksLikeOutcome(line) && !insideFence(lines, end - 1))
      found.push(candidate(at, 'last-line', blockOf(line)))
  }
  found.sort((x, y) => x.at - y.at)
  const last = found.at(-1)
  if (last === undefined) return null
  if (last.declared === null) return { refused: last.refused ?? UNCLOSED }
  const key = JSON.stringify(last.declared)
  if (found.every((f) => f.declared !== null && JSON.stringify(f.declared) === key))
    return { declared: last.declared, form: last.form }
  const earlier = found.find((f) => f.declared === null)
  return { refused: earlier === undefined ? 'the outcome blocks disagree' : (earlier.refused ?? UNCLOSED) }
}

export interface DecideInput {
  readonly declared: Declared | null
  /** Why a block was found and refused (#1965): only read where `declared` is `null`. */
  readonly refused?: string
  readonly endedAbnormally: boolean
  /** The sha the step first started at, and the head the agent left. */
  readonly startedAt: string
  readonly head: string
  /** How many findings the agent was shown: the 1-based range a `Disputed` index may name. */
  readonly findingsOffered: number
  /**
   * The acceptance-file lines the agent was shown as its own, in a visit of a round a judge split by line (#1827): a `Disputed`
   * names one of these by its number, and not a finding's ordinal, so they replace the 1-based range above.
   */
  readonly linesOffered?: readonly number[]
  /** The body's `## Done when` items (`doneWhenItems`), `null` where it has none. */
  readonly doneWhen?: readonly string[] | null
  /** Whether this call may answer `AlreadyDone`: the first implement call only (#1251). */
  readonly offersAlreadyDone?: boolean
}

/** 0108 §21's table. `AlreadyDone` with the head moved is `Implemented`; unmoved, every item answered. */
export function decideImplementOutcome(input: DecideInput): ImplementOutcome {
  if (input.endedAbnormally) return { _tag: 'AgentFailed', why: 'the agent ended abnormally' }
  const d = input.declared
  if (d === null)
    return input.refused === undefined
      ? { _tag: 'AgentFailed', why: 'the final message declared no outcome' }
      : { _tag: 'AgentFailed', why: `the outcome block did not parse: ${input.refused}`, refused: input.refused }
  switch (d._tag) {
    case 'Implemented':
      return input.head === input.startedAt
        ? { _tag: 'AgentFailed', why: 'declared Implemented and the head did not move' }
        : { _tag: 'Implemented' }
    case 'Disputed': {
      const lines = input.linesOffered
      if (lines === undefined ? input.findingsOffered === 0 : lines.length === 0)
        return { _tag: 'AgentFailed', why: 'declared Disputed with no finding to dispute' }
      if (lines !== undefined) {
        const off = d.findings.find((f) => !lines.includes(f.index))
        if (off !== undefined)
          return { _tag: 'AgentFailed', why: `Disputed names line ${off.index}, which was not offered` }
        return { _tag: 'Disputed', findings: [...d.findings] }
      }
      const bad = d.findings.find((f) => f.index < 1 || f.index > input.findingsOffered)
      if (bad !== undefined)
        return { _tag: 'AgentFailed', why: `Disputed names finding ${bad.index}, which was not offered` }
      return { _tag: 'Disputed', findings: [...d.findings] }
    }
    case 'Unclear':
      return { _tag: 'Unclear', questions: d.questions }
    case 'AlreadyDone': {
      if (input.offersAlreadyDone !== true)
        return { _tag: 'AgentFailed', why: 'AlreadyDone answers the ticket, not a finding; declare Disputed' }
      if (input.head !== input.startedAt) return { _tag: 'Implemented' }
      const wanted = input.doneWhen ?? null
      if (wanted === null)
        return {
          _tag: 'AgentFailed',
          why: 'declared AlreadyDone, and the ticket has no `## Done when` list to check it against',
        }
      const answered = new Map<string, string>()
      for (const i of d.items) answered.set(normaliseItem(i.item), i.evidence)
      const items: { item: string; evidence: string }[] = []
      for (const item of wanted) {
        const evidence = answered.get(item)?.trim() ?? ''
        if (evidence === '')
          return {
            _tag: 'AgentFailed',
            why: `declared AlreadyDone and gave no evidence for the Done-when item: ${item}`,
          }
        items.push({ item, evidence })
      }
      return { _tag: 'AlreadyDone', items }
    }
  }
}

/** A `Disputed` as the sentence the router and the judge read. */
export function disputedText(findings: readonly { index: number; why: string }[]): string {
  return findings.map((f) => `finding ${f.index}: ${f.why}`).join('\n')
}

/** An `Unclear` as text. */
export function unclearText(o: Extract<ImplementOutcome, { _tag: 'Unclear' }>): string {
  return askedText({ questions: o.questions, ...(o.said === undefined ? {} : { said: o.said }) })
}

/**
 * What the changed-file list said about the ticket's acceptance cases (0108 §21, #1647): it was not
 * among the files, it was, or the list could not be read — which fails closed, as touched.
 */
export type CasesCheck =
  | { readonly _tag: 'Untouched' }
  | { readonly _tag: 'Touched'; readonly path: string }
  | { readonly _tag: 'SeedTouched'; readonly path: string; readonly named: readonly string[] }
  | { readonly _tag: 'Unreadable' }

const normalPath = (p: string): string =>
  p
    .split('/')
    .filter((s) => s !== '' && s !== '.')
    .join('/')

/**
 * Git quotes a path with non-ASCII or control bytes (`core.quotePath`, on by default) as `"..."` with C escapes
 * and three-digit octal bytes; this is the path it names, so `"\351\252\214.md"` equals `验.md`.
 */
export function unquoteGitPath(line: string): string {
  if (line.length < 2 || !line.startsWith('"') || !line.endsWith('"')) return line
  const named: Record<string, number> = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, '"': 34, '\\': 92 }
  const bytes: number[] = []
  const body = line.slice(1, -1)
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (c !== '\\') {
      // The run up to the next escape is encoded whole, so a supplementary character is never split in two.
      const end = body.indexOf('\\', i)
      const run = body.slice(i, end === -1 ? body.length : end)
      bytes.push(...new TextEncoder().encode(run))
      i += run.length - 1
      continue
    }
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1))
    if (octal) {
      bytes.push(parseInt(octal[0], 8))
      i += 3
    } else if (named[body[i + 1]!] !== undefined) {
      bytes.push(named[body[i + 1]!]!)
      i += 1
    } else bytes.push(92)
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(bytes))
}

/**
 * `git diff --name-only --no-renames` names a renamed file as both of its paths, so a rename into or out of the
 * seeds directory puts a path under it in the list. The cases file is judged by equality; a seed is judged by
 * normalised segments, so `e2e/seeds-old/x` is not under `e2e/seeds` (#1701). The cases verdict wins.
 */
/**
 * **Where a pass's cases were, as the pass itself recorded it** (#1722): the first `AcceptanceModeDecided` that carries a
 * `verify` block (its `cases`, `{{issue}}` unexpanded) or `StepsResolved` (the recipe the attempt began under, from which
 * the caller reads its `ticket:` folder), whichever came first on the pass's stream. `null` where the pass recorded
 * neither, and the live recipe is then the attempt's. A recipe edited since moves nothing.
 */
export const recordedCasesOf = (
  events: readonly { readonly type: string; readonly data: unknown }[],
): { readonly cases: string } | { readonly recipe: unknown } | null => {
  const first = events.find(
    (e) =>
      e.type === 'StepsResolved' ||
      (e.type === 'AcceptanceModeDecided' && (e.data as { verify?: unknown } | null)?.verify !== undefined),
  )
  if (first === undefined) return null
  if (first.type === 'AcceptanceModeDecided') {
    const cases = (first.data as { verify: { cases?: unknown } }).verify.cases
    return typeof cases === 'string' ? { cases } : null
  }
  const recipe = (first.data as { recipe?: Record<string, unknown> } | null)?.recipe
  return recipe === undefined || recipe.verify === undefined ? null : { recipe }
}

/** The translation file beside the cases (0132 §2): the same folder, `cases.steps.json`. */
export const stepsPathBeside = (casesPath: string): string => {
  const slash = casesPath.lastIndexOf('/')
  return slash < 0 ? 'cases.steps.json' : `${casesPath.slice(0, slash + 1)}cases.steps.json`
}

/**
 * A seed name the design may list is one plain directory name: not empty, not `.` or `..`, no separator. Anything
 * else is recorded as written and matches nothing, so `seeds: [.]` cannot pass every seed (#1828).
 */
const plainSeedName = (n: string): boolean => n !== '' && n !== '.' && n !== '..' && !/[/\\]/.test(n)

/**
 * `named` is the list `design` committed (#1828, 0132 §7): a path inside `<seedsDir>/<name>/` for a listed name is
 * the implementer's to change, compared by whole segment so `<name>-old/x` is not. The cases and their translation
 * are judged first and the list never reaches them.
 */
export function casesCheckOf(
  casesPath: string,
  seedsDir: string,
  changed: readonly string[],
  named: readonly string[] = [],
): CasesCheck {
  const want = normalPath(casesPath)
  const dir = normalPath(seedsDir)
  const paths = changed.map((line) => normalPath(unquoteGitPath(line.replace(/[\r\n]+$/, ''))))
  if (paths.some((p) => p === want)) return { _tag: 'Touched', path: want }
  // The translation is the cases' too: the implementer's change to it is the same failure (0132 §7).
  const steps = normalPath(stepsPathBeside(casesPath))
  if (paths.some((p) => p === steps)) return { _tag: 'Touched', path: steps }
  // A seeds root of `.` normalises to '' and holds every path, so the root is judged apart from `dir + '/'`.
  const listed = named.filter(plainSeedName).map((n) => (dir === '' ? n : dir + '/' + n))
  const seed = paths.find(
    (p) =>
      p !== '' &&
      (dir === '' || p === dir || p.startsWith(dir + '/')) &&
      !listed.some((l) => p === l || p.startsWith(l + '/')),
  )
  return seed === undefined ? { _tag: 'Untouched' } : { _tag: 'SeedTouched', path: seed, named }
}

/**
 * **An outcome whose commits change the acceptance cases is `AgentFailed`**, whatever it declared (0108 §21):
 * the cases are the exam the work is graded by. One already `AgentFailed` keeps its tag and takes this `why`,
 * the sentence the redo's agent has to act on.
 */
export function withCasesCheck(outcome: ImplementOutcome, check: CasesCheck): ImplementOutcome {
  switch (check._tag) {
    case 'Untouched':
      return outcome
    case 'Touched':
      return {
        _tag: 'AgentFailed',
        why: `the commits change the acceptance cases ${check.path}, which is not the implementer's to edit; revert it`,
      }
    case 'SeedTouched':
      return {
        _tag: 'AgentFailed',
        why: `the commits change the seed ${check.path} under verify.seeds, which is not the implementer's to edit${
          check.named.length === 0
            ? ''
            : `; the seeds this ticket's design names are ${check.named.map((n) => `\`${n}\``).join(', ')}, and any other is not the implementer's to edit`
        }; revert it. If the seed itself is wrong, declare Disputed naming the seed.`,
      }
    case 'Unreadable':
      return {
        _tag: 'AgentFailed',
        why: 'could not list the changed files, so the acceptance cases and seeds were not checked',
      }
  }
}
