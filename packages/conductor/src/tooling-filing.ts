/**
 * **A `tooling` line is filed and the attempt goes on** (#1826, 0108 §25).
 *
 * When the acceptance judge says a failed line is the tooling's — a seed, the translation, the runner — no agent may fix
 * it. What is done instead is one held `bug` ticket that carries the evidence, in the project's own repository:
 *
 * 1. **Search first.** An open ticket of the bug kind that carries this failure's key is commented on with this line's
 *    evidence and the attempt's ticket number, and no new one is opened. The key is `part` plus the whitespace-collapsed
 *    `quote`, held in the body as the same marker `TicketStore.propose` writes. A closed ticket matches nothing: the
 *    failure came back. Two attempts filing one failure at once may open two tickets; that is accepted and not locked.
 * 2. **Otherwise open one** — `bug` (or the recipe's first kind), `lingtai:hold`, assigned as the recipe says — with the
 *    house four-row body and the evidence under it.
 * 3. **Where it is Lingtai's, and the project is not Lingtai, nothing is opened.** The translation and the runner are
 *    Lingtai's own; their bug is reported to Lingtai, and this project's ticket tracker is not the place. The line is
 *    still blocked, and the PR and the page say *a Lingtai issue*, with the evidence. A seed is always the project's.
 *
 * A search or a create that fails is the caller's to answer: nothing is recorded for that line and a person is asked.
 */
import { createHash } from 'node:crypto'

import { type BlockedLine } from '@lingtai/domain'
import type { Recipe } from '@lingtai/recipe'
import { assigneeTakenFor, kindsOf } from '@lingtai/recipe/settings'
import { Effect } from 'effect'

import { asFailure } from './port-face.ts'
import { keyMarker, type Tickets } from './ticket-store.ts'

/** Lingtai's own repository, compared case-insensitively against a project's GitHub `owner/repo` (#1826). */
export const LINGTAI_REPOSITORY = 'steven-zhc/lingtai'

/** A project is Lingtai when its tickets are GitHub issues in Lingtai's repository; any other tracker is not. */
export const isLingtai = (repository: string | null): boolean =>
  repository !== null && repository.toLowerCase() === LINGTAI_REPOSITORY

/** How far back an open ticket is looked for: a bug older than this and still open is opened again. */
const SEARCH_BACK_MS = 180 * 24 * 60 * 60_000

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** What "the same failure" is: the tooling part and the quote, whitespace collapsed. */
export const toolingKey = (part: string, quote: string): string =>
  `tooling:${createHash('sha256')
    .update(`${part}\n${collapse(quote)}`)
    .digest('hex')
    .slice(0, 16)}`

export interface ToolingLine {
  readonly line: number
  readonly sentence: string
  readonly translation: string | null
  readonly useCase: string
  readonly environment: string
  readonly part: 'seed' | 'translation' | 'runner'
  readonly quote: string
  readonly read: string
  readonly expected: string
}

const evidenceRows = (l: ToolingLine, attempt: string): string[] => [
  `- Sentence (line ${l.line} of use case "${l.useCase}", environment \`${l.environment}\`): ${l.sentence}`,
  `- Translated to: ${l.translation ?? '(the translation could not be read)'}`,
  `- Tooling part: \`${l.part}\``,
  `- The tooling said: \`${l.quote}\``,
  `- What it read: ${l.read}`,
  `- What it should have: ${l.expected}`,
  `- Found by the acceptance of #${attempt}`,
]

/** The body of the held bug ticket: the house shape, written to be worked from. */
export function toolingBody(l: ToolingLine, attempt: string): string {
  return [
    '| | |',
    '|---|---|',
    `| **Problem** | The acceptance of #${attempt} failed on a line the judge read as the ${l.part}'s, not the product's: ${l.read} |`,
    `| **Want** | The ${l.part} does what the line asks: ${l.expected} |`,
    `| **Fix** | Find where the ${l.part} produces the failure quoted below and fix that, in the smallest change. |`,
    `| **Watch out** | The cases are right and the product may be: do not change the sentence to get past the ${l.part}. |`,
    '',
    '---',
    '',
    '## Evidence',
    '',
    ...evidenceRows(l, attempt),
    '',
    '## Done when',
    '',
    `- [ ] The line above passes without the ${l.part} refusing or misreading it`,
    '- [ ] `pnpm typecheck` and `HOME=/nonexistent pnpm test` are green',
    '',
  ].join('\n')
}

export interface FileToolingOptions {
  readonly tickets: Pick<Tickets, 'listIssuesSince' | 'createIssue' | 'comment'>
  readonly recipe: Recipe
  /** The project's GitHub `owner/repo`, or null where its tickets are not GitHub issues. */
  readonly repository: string | null
  /** The attempt's ticket number. */
  readonly attempt: string
  readonly now: Date
}

/**
 * Files one tooling line, and answers the record that blocks it: the ticket it was filed on, or `lingtaiIssue` where
 * nothing was opened. Fails with the port's own error when the search or the create does, having recorded nothing.
 */
export const fileTooling = (options: FileToolingOptions, l: ToolingLine): Effect.Effect<BlockedLine, Error> =>
  Effect.gen(function* () {
    const blocked = {
      line: l.line,
      sentence: l.sentence,
      useCase: l.useCase,
      part: l.part,
      quote: l.quote,
    }
    if (l.part !== 'seed' && !isLingtai(options.repository)) {
      return { ...blocked, ticket: null, url: null, lingtaiIssue: true } satisfies BlockedLine
    }
    const lift = <A>(f: () => Promise<A>): Effect.Effect<A, Error> =>
      Effect.tryPromise({ try: () => f(), catch: asFailure })
    const kinds = kindsOf(options.recipe)
    const kind = kinds.includes('bug') ? 'bug' : (kinds[0] ?? 'bug')
    const marker = keyMarker(toolingKey(l.part, l.quote))

    const listed = yield* lift(() => options.tickets.listIssuesSince(new Date(options.now.getTime() - SEARCH_BACK_MS)))
    const found = listed
      .filter((t) => t.state === 'open' && t.body.includes(marker) && t.labels.some((x) => x.name === kind))
      .sort((a, b) => a.number - b.number)[0]
    if (found !== undefined) {
      yield* lift(() =>
        options.tickets.comment(
          found.number,
          ['The same failure again:', '', ...evidenceRows(l, options.attempt)].join('\n'),
        ),
      )
      return { ...blocked, ticket: String(found.number), url: found.url, lingtaiIssue: false }
    }

    const assignee = assigneeTakenFor(options.recipe)
    const opened = yield* lift(() =>
      options.tickets.createIssue({
        title: `fix(tooling): the ${l.part} ${l.read.length > 70 ? `${l.read.slice(0, 67)}...` : l.read}`.replace(
          /\s+/g,
          ' ',
        ),
        body: `${toolingBody(l, options.attempt).trimEnd()}\n\n${marker}\n`,
        labels: [kind, 'lingtai:hold'],
        ...(assignee === null ? {} : { assignees: [assignee] }),
      }),
    )
    return { ...blocked, ticket: String(opened.number), url: opened.url, lingtaiIssue: false }
  })
