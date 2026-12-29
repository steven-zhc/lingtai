import { z } from 'zod'

/**
 * **A failed line of the acceptance a judge read as the tooling's** (#1826, 0108 §25): the record is made from the judge's
 * answer, nothing is filed, and the attempt goes on with the line blocked. A sentence is not an identity — the same words can be a product regression in another use case or
 * another environment — so a blocked line is the use case it failed in, the `verify.environments` name it ran in, **the
 * case itself** (`caseKey`, `caseKeyOf`: a hash of its title and every step's sentence), **which step of it**
 * (`stepIndex`: the same sentence twice in one case is two steps) and the sentence together (`blockedKey`). **A line
 * number is never part of it, and nor is any position**: a title is the cases' own text and two use cases may share one,
 * and a place is where a case stands today — deleting or adding a use case slides a neighbour onto it, and the
 * neighbour's product failure would be passed with the first one's ticket. Two cases that agree in every word are one
 * case: nothing in them tells them apart, and a position is not allowed to. A cases round that changes the case's words
 * makes it red again and it is judged and blocked again, where the other way costs a product
 * regression let through. `line` is kept to say where the step was (the PR and the page read it) and decides nothing.
 * `ticket`, `url` and `lingtaiIssue` are read from events written before #1989 filed a ticket; new records carry none of them.
 */
export const BlockedLine = z.object({
  /** Where the step stood when it was blocked: shown, never matched. */
  line: z.number().int(),
  sentence: z.string(),
  useCase: z.string(),
  /** `caseKeyOf` of the use case: what makes it this case and not a same-titled one with other words. */
  caseKey: z.string(),
  /** Which step of the case failed, counted from 0 among all its steps; -1 where the refusal did not say, which matches nothing. */
  stepIndex: z.number().int().default(-1),
  /** The `verify.environments` name the line failed in; empty where the refusal did not say. */
  environment: z.string(),
  part: z.enum(['seed', 'translation', 'runner']),
  quote: z.string(),
  /** Only on a record written before #1989, when a held ticket was opened: its number. */
  ticket: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  lingtaiIssue: z.boolean().optional(),
  /** The project's seed at fault, where the part is a seed and a name was found; events before it carry none. */
  seed: z.string().optional(),
})
export type BlockedLine = z.infer<typeof BlockedLine>

/** The sentence a failed step's name stands for: a seed's step is named `given: <seed> <sentence>` (`translationFor`'s rule). */
export const sentenceOfStep = (step: string): readonly string[] => {
  const given = /^given: \S+ (.*)$/s.exec(step)
  return given === null ? [step] : [step, given[1]!]
}

/** The seed a failed step names: `given: <seed> <sentence>`, or null for any other step. */
export const seedOfStep = (step: string): string | null => {
  const given = /^given: (\S+) (.*)$/s.exec(step)
  return given === null ? null : given[1]!
}

/** What makes two blocked lines one: the environment, the use case, the case's own words and the sentence. Never a position, never the sentence alone. */
export const blockedKey = (
  b: Pick<BlockedLine, 'environment' | 'useCase' | 'caseKey' | 'stepIndex' | 'sentence'>,
): string => JSON.stringify([b.environment, b.useCase, b.caseKey, b.stepIndex, b.sentence])

/** `fresh` laid over `held`: a line blocked again replaces the one it names, and every other stays. */
export const mergeBlocked = (held: readonly BlockedLine[], fresh: readonly BlockedLine[]): BlockedLine[] => {
  const keys = new Set(fresh.map(blockedKey))
  return [...held.filter((b) => !keys.has(blockedKey(b))), ...fresh]
}

/** Where a failing step stands, for `isBlocked`: the run's environment, its use case by title and by `caseKeyOf`, and the step's place in it. */
export interface BlockedScope {
  readonly environment: string
  readonly useCase: string
  readonly caseKey: string
  readonly stepIndex: number
}

/**
 * The blocked line `step` is, or undefined: the same environment, the same case (title and words), the same step of it and the exact sentence (never by containment, never by line number).
 */
export const isBlocked = (
  step: string,
  blocked: readonly BlockedLine[],
  scope: BlockedScope,
): BlockedLine | undefined =>
  blocked.find(
    (b) =>
      b.sentence !== '' &&
      b.environment === scope.environment &&
      b.useCase === scope.useCase &&
      b.caseKey !== '' &&
      b.caseKey === scope.caseKey &&
      b.stepIndex >= 0 &&
      b.stepIndex === scope.stepIndex &&
      sentenceOfStep(step).includes(b.sentence),
  )

const QUOTE_MAX = 200

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

/**
 * The seed whose call a quote stands under (#1883): the nearest `[<seed> run] $` or `[<seed> taken-if] $` line above the
 * **last** place the quote occurs, whitespace collapsed on both sides. Null where the log has no such line above the quote.
 */
export const seedAtFault = (log: string, quote: string): string | null => {
  const said = collapse(log)
  const wanted = collapse(quote)
  if (wanted === '') return null
  const at = said.lastIndexOf(wanted)
  if (at < 0) return null
  const call = [...said.slice(0, at).matchAll(/\[(\S+) (?:run|taken-if)\] \$ /g)].at(-1)
  return call?.[1] ?? null
}

/** The judge's own words for a `tooling` line: which part, and what it printed. */
export interface ToolingQuote {
  readonly part: BlockedLine['part']
  readonly quote: string
}

/** A blocked line made from the judge's answer and the material line it was shown (#1989): nothing is filed. */
export const blockedOf = (
  l: ToolingQuote,
  shown: {
    readonly line: number
    readonly step: string
    readonly useCase: string
    readonly caseKey: string
    readonly stepIndex: number
    readonly seedLog?: string | null | undefined
  },
  environment: string,
): BlockedLine => {
  const seed = l.part === 'seed' ? (seedAtFault(shown.seedLog ?? '', l.quote) ?? seedOfStep(shown.step)) : null
  return {
    line: shown.line,
    sentence: shown.step,
    useCase: shown.useCase,
    caseKey: shown.caseKey,
    stepIndex: shown.stepIndex,
    environment,
    part: l.part,
    quote: l.quote,
    ...(seed === null ? {} : { seed }),
  }
}

/**
 * The sentence a blocked line is written as in the PR and on the page. The quote is whitespace-collapsed and cut, and
 * `quote` formats it (the PR escapes Markdown there; the page shows text).
 */
export const blockedWords = (b: BlockedLine, quote: (q: string) => string = (q) => q): string => {
  const flat = collapse(b.quote)
  const q = quote(flat.length > QUOTE_MAX ? `${flat.slice(0, QUOTE_MAX)}…` : flat)
  const ticket = b.ticket === null || b.ticket === undefined ? '' : ` — #${b.ticket}`
  if (b.part === 'seed') {
    const who = b.seed === undefined || b.seed === '' ? "a seed of the project's" : `the project's seed \`${b.seed}\``
    return `line ${b.line} was not checked: ${who} failed: "${q}"${ticket}`
  }
  return `line ${b.line} was not checked. This is a fault in Lingtai, not in your code: "${q}"${ticket}`
}

/** Where Lingtai's bug form lives; `@lingtai/github`'s `LINGTAI_URL` is held equal to it by a test there. */
export const LINGTAI_ISSUE_NEW_URL = 'https://github.com/steven-zhc/lingtai/issues/new'

/** GitHub refuses an address much past this; what we make stays under it, measured on the encoded address. */
export const REPORT_URL_MAX = 6000

const CUT = '… (cut)'

/** `encodeURIComponent` leaves these alone, and a bare `)` ends a `[text](address)` link in the PR body. */
const encode = (s: string): string =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** A path under a person's home is written `~/`: the report is public and the host is not this process's to read. */
const unhome = (s: string): string =>
  wellFormed(s)
    .replace(/\/Users\/[^/\r\n"'`]+\//g, '~/')
    .replace(/\/home\/[^/\r\n"'`]+\//g, '~/')
    .replace(/[A-Za-z]:\\Users\\[^\\\r\n"'`]+\\/g, '~/')

/**
 * A quote cut at a fixed number of UTF-16 units can end on half an emoji, and `encodeURIComponent` throws on that: a lone
 * surrogate is written U+FFFD, as `String.prototype.toWellFormed` does.
 */
const wellFormed = (s: string): string =>
  s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')

/** A fence one backtick longer than the longest run in the text, so Markdown inside it stays text. */
const fenced = (text: string): string => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return `${fence}\n${text}\n${fence}`
}

const cutTo = (chars: readonly string[], n: number): string =>
  n >= chars.length ? chars.join('') : `${chars.slice(0, n).join('')}${CUT}`

/**
 * The link that opens Lingtai's own bug form, filled in, for a line that was not checked because of a fault in Lingtai
 * (#1991). Null for a seed — the seed is the project's own — and for an old line that carries a ticket's number. Nothing
 * is sent: the person reads the form and submits it. Only the sentence, the part, the quote and the version go in;
 * never the use case, the environment, the case key or the line, and paths under a home are written `~/`.
 */
export const reportLink = (b: BlockedLine, version: string): string | null => {
  if (b.part === 'seed' || (b.ticket !== null && b.ticket !== undefined)) return null
  const what = b.part === 'runner' ? 'the runner failed on a step' : 'the translation failed on a step'
  const title = `acceptance: ${what}`
  const problem = `${title}.\n\nThis report is public. Remove anything private to your project.`
  const sentence = [...unhome(b.sentence)]
  const quote = [...unhome(b.quote)]
  const make = (s: number, q: number): string => {
    const evidence = [
      `Lingtai ${version}`,
      `Part at fault: ${b.part}`,
      `Sentence: ${cutTo(sentence, s)}`,
      `Quoted failure:\n${fenced(cutTo(quote, q))}`,
    ].join('\n\n')
    const query = [
      ['template', 'bug.yml'],
      ['title', title],
      ['problem', problem],
      ['want', 'The step is carried out as written.'],
      ['watch-out', 'none known'],
      ['evidence', evidence],
    ]
      .map(([k, v]) => `${k}=${encode(v as string)}`)
      .join('&')
    return `${LINGTAI_ISSUE_NEW_URL}?${query}`
  }
  const fits = (u: string): boolean => u.length <= REPORT_URL_MAX
  const largest = (ok: (n: number) => boolean, hi: number): number => {
    let lo = 0
    let top = hi
    while (lo < top) {
      const mid = Math.ceil((lo + top) / 2)
      if (ok(mid)) lo = mid
      else top = mid - 1
    }
    return lo
  }
  if (fits(make(sentence.length, quote.length))) return make(sentence.length, quote.length)
  // The quote is cut first; the sentence only where the quote is gone and it is still too long.
  const q = largest((n) => fits(make(sentence.length, n)), quote.length)
  if (fits(make(sentence.length, q)) && q > 0) return make(sentence.length, q)
  const s = largest((n) => fits(make(n, 0)), sentence.length)
  return make(s, 0)
}
