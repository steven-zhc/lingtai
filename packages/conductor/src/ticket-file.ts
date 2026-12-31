/**
 * **`<folder>/TICKET.md`** (#1724): what a landed ticket was and how it went, written by Lingtai into the merge commit
 * beside the ticket's design note and cases. The facts are read from the log and the attempt's worktree; `summary` and
 * `domain` are a small model's, and are left out — with a line saying why — where its call did not produce them.
 *
 * Pure: it takes the facts and the model's answer and returns the file's text. The frontmatter is `yaml`'s own output,
 * because a title holds quotes, colons and `#`, and a string built by hand breaks on them.
 */
import { stringify } from 'yaml'

/** What the log and the worktree say; every field is read, none is the model's. */
export interface TicketFacts {
  readonly ticket: number
  readonly title: string | null
  readonly kind: string | null
  readonly mode: 'spec' | 'brief'
  /** The card's own count: `TicketClaimed` ×N. */
  readonly attempts: number
  /**
   * Dollars. `reported` is the runtimes' own figures and `estimated` is what the rate card says of the rows that
   * reported none; **never summed together** (0110 §7). `unpriced` counts the rows that are neither.
   */
  readonly spend: { readonly reported: number; readonly estimated: number; readonly unpriced: number }
  readonly files: readonly string[]
  /** UTC `YYYY-MM-DD`. */
  readonly landed: string
}

/** What the model answered, or why there is no answer. */
export type TicketFileAnswer =
  | { readonly written: true; readonly summary: string; readonly domain: readonly string[] }
  | { readonly written: false; readonly why: string }

/** What the body links to, where they exist at the commit being landed. */
export interface TicketFileLinks {
  readonly design: boolean
  readonly cases: boolean
}

/** What the landed ticket's record is written from; a part that could not be read is `null`. */
export interface TicketFileAbout {
  readonly title: string | null
  readonly body: string | null
  readonly design: string | null
  readonly stat: string | null
}

/** The whole text the record's model is handed. */
export const ticketFilePrompt = (about: TicketFileAbout): string =>
  [
    'You write the record of one landed ticket. Answer only with JSON of the shape {"summary": string, "domain": string[]}.',
    '`summary`: one or two sentences — what changed and the decision taken. `domain`: a short list of the domain objects the change touched, by name.',
    'Read nothing and run nothing: everything you need is below.',
    '',
    `# Title\n${about.title ?? '(none)'}`,
    `# Body\n${about.body ?? '(none)'}`,
    `# Design note\n${about.design ?? '(there is no note)'}`,
    `# Diff stat\n${about.stat ?? '(unreadable)'}`,
  ].join('\n')

/** The model's answer read: an object under the schema's keys and nothing else, else why not. */
export function parseTicketFileAnswer(text: string | null, structured: unknown): TicketFileAnswer {
  let value: unknown = structured
  if (value === undefined || value === null) {
    if (text === null || text.trim() === '') return { written: false, why: 'the model answered nothing' }
    try {
      value = JSON.parse(text)
    } catch {
      return { written: false, why: 'the answer was not JSON' }
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { written: false, why: 'the answer was not an object' }
  }
  const { summary, domain, ...extra } = value as Record<string, unknown>
  if (Object.keys(extra).length > 0) return { written: false, why: 'the answer had keys outside the schema' }
  if (typeof summary !== 'string' || summary.trim() === '') return { written: false, why: 'the answer had no summary' }
  if (!Array.isArray(domain) || !domain.every((d): d is string => typeof d === 'string')) {
    return { written: false, why: 'the answer had no list of domain objects' }
  }
  return { written: true, summary: summary.trim(), domain: domain.map((d) => d.trim()).filter((d) => d !== '') }
}

/** The file's text: YAML frontmatter, then a short body. */
export function buildTicketFile(facts: TicketFacts, answer: TicketFileAnswer, links: TicketFileLinks): string {
  const front: Record<string, unknown> = {
    ticket: facts.ticket,
    title: facts.title,
    kind: facts.kind,
    mode: facts.mode,
    attempts: facts.attempts,
    spend: {
      reported: facts.spend.reported,
      estimated: facts.spend.estimated,
      unpriced: facts.spend.unpriced,
    },
    files: [...facts.files],
    landed: facts.landed,
    ...(answer.written ? { domain: [...answer.domain], summary: answer.summary } : {}),
  }
  const body = [
    `# #${facts.ticket}${facts.title === null ? '' : ` ${facts.title}`}`,
    ...(answer.written ? [] : ['', `summary: not written — ${answer.why}`]),
    ...(links.design || links.cases
      ? ['', ...(links.design ? ['- [design.md](design.md)'] : []), ...(links.cases ? ['- [cases.md](cases.md)'] : [])]
      : []),
  ]
  return `---\n${stringify(front)}---\n\n${body.join('\n')}\n`
}
