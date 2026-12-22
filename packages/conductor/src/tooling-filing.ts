/**
 * **A `tooling` line is filed and the attempt goes on** (#1826, 0108 §25).
 *
 * When the acceptance judge says a failed line is the tooling's — a seed, the translation, the runner — no agent may fix
 * it. What is done instead is one held `bug` ticket that carries the evidence, in the project's own repository:
 *
 * 1. **Search first, over every open ticket of the bug kind.** One that is about this failure — it carries this
 *    implementation's marker, or its body names the same tooling part and holds the same quote, whitespace collapsed, whoever
 *    filed it and however long ago — is commented on with this line's evidence and the attempt's ticket number, and no new
 *    one is opened. The listing is not windowed by age and a body is not required to carry a marker: neither is part of
 *    *the same failure*. A closed ticket matches nothing: the failure came back. Two attempts filing one failure at once may
 *    open two tickets; that is accepted and not locked.
 * 2. **Otherwise open one** — `bug`, whatever kinds the queue takes, and `lingtai:hold`, assigned as the recipe says — with the
 *    house four-row body and the evidence under it.
 * 3. **Where it is Lingtai's, and the project is not Lingtai, nothing is opened.** The translation and the runner are
 *    Lingtai's own; their bug is reported to Lingtai, and this project's ticket tracker is not the place. The line is
 *    still blocked, and the PR and the page say *a Lingtai issue*, with the evidence. A seed is always the project's.
 *
 * **Retried here, because the port does not retry a write.** The GitHub adapter repeats a read and nothing else, so a
 * create (or a comment) that meets a 503 is the caller's to answer. Each try is the whole of it — the search again, then the
 * comment or the create — so a create that landed and whose answer was lost is found by its own marker on the next try and
 * commented on, never opened twice. A filing that still fails after its tries is the caller's: nothing is recorded for that
 * line and a person is asked.
 */
import { createHash } from 'node:crypto'

import { type BlockedLine, sentenceOfStep, seedOfStep } from '@lingtai/domain'
import type { Recipe } from '@lingtai/recipe'
import { assigneeTakenFor, verifyOf } from '@lingtai/recipe/settings'
import { Effect } from 'effect'

import { asFailure } from './port-face.ts'
import { keyMarker, type Ticket, type Tickets } from './ticket-store.ts'

/** Lingtai's own repository, compared case-insensitively against a project's GitHub `owner/repo` (#1826). */
export const LINGTAI_REPOSITORY = 'steven-zhc/lingtai'

/** A project is Lingtai when its tickets are GitHub issues in Lingtai's repository; any other tracker is not. */
export const isLingtai = (repository: string | null): boolean =>
  repository !== null && repository.toLowerCase() === LINGTAI_REPOSITORY

/** How many times a filing is tried, and how long it waits between: a transient refusal is answered, a lasting one is a person's. */
const TRIES = 3
const RETRY_WAIT_MS = 1_000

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
  /** `caseKeysOf` of the use case: the case itself by its words, not where it stands; cases that agree in every word share it. */
  readonly caseKey: string
  /** Which step of the case failed (`BlockedLine.stepIndex`), -1 where the refusal did not say. */
  readonly stepIndex: number
  /** The `verify.environments` name the line failed in. */
  readonly environment: string
  readonly part: 'seed' | 'translation' | 'runner'
  readonly quote: string
  readonly read: string
  readonly expected: string
  /** The seed log of the `given:` this line failed in (its tail), where the seed at fault is read from; null where there is none. */
  readonly seedLog: string | null
}

const translatedRow = (l: ToolingLine): string => {
  const seed = seedOfStep(l.sentence)
  return seed === null
    ? `- Translated to: ${l.translation ?? '(the translation could not be read)'}`
    : `- Translated to: (not translated: a \`given:\` step runs its seed, \`${seed}\`)`
}

const evidenceRows = (l: ToolingLine, attempt: string): string[] => [
  `- Sentence (line ${l.line} of use case "${l.useCase}"): ${l.sentence}`,
  translatedRow(l),
  `- Tooling part: \`${l.part}\``,
  `- The tooling said: \`${l.quote}\``,
  `- What it read: ${l.read}`,
  `- What it should have: ${l.expected}`,
  `- Found by the acceptance of #${attempt}`,
]

const TITLE_MAX = 80

/**
 * The title of the held bug ticket (#1841): one plain lower-case sentence of what should be true,
 * in the house commit style, `fix(<part>): …`, built from `expected` alone and cut at a word.
 */
export function toolingTitle(part: string, expected: string): string {
  const scope = `fix(${part}): `
  const budget = TITLE_MAX - scope.length
  let text = expected.replace(/\s+/g, ' ').trim()
  const stop = text.search(/[.?!]\s/)
  if (stop >= 0) text = text.slice(0, stop)
  if (text.length > budget) {
    const cut = [', so ', ', or ', ', but ', '; '].map((j) => text.indexOf(j)).filter((i) => i > 0)
    if (cut.length > 0) text = text.slice(0, Math.min(...cut))
  }
  const first = text.split(' ')[0] ?? ''
  if (/^[A-Z][a-z]+$/.test(first.replace(/['’]s$/, '').replace(/[^\w]+$/, ''))) {
    text = `${text.charAt(0).toLowerCase()}${text.slice(1)}`
  }
  if (text.length > budget) {
    const space = text.lastIndexOf(' ', budget)
    text = space > 0 ? text.slice(0, space) : text.slice(0, budget)
  }
  return `${scope}${text.replace(/[.,;:\s]+$/, '')}`
}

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

/**
 * The seed whose call a quote stands under (#1883): the nearest `[<seed> run] $` or `[<seed> taken-if] $` line above the
 * **last** place the quote occurs, whitespace collapsed on both sides. A command's own output is logged with no prefix, so
 * the nearest `$` line above is the call that produced it. Null where the log has no such line above the quote.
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

/** A shell word in single quotes, so a sentence with `"`, `$` or a backtick pastes whole. */
const shellQuoted = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

/** A name as one shell word: bare where it is plainly safe, quoted otherwise, so `web local` stays one argument. */
const shellWord = (text: string): string => (/^[A-Za-z0-9_./:@%+=-]+$/.test(text) ? text : shellQuoted(text))

/**
 * The body of the held bug ticket for a seed (#1883): the project's own seed, which one, where it lives and how to try it.
 * It keeps `evidenceRows`, so `isSameFailure` reads it as it reads the generic body, and an old body matches a new filing.
 */
export function seedBody(l: ToolingLine, attempt: string, seedsDir: string, fault: string | null): string {
  const stepSeed = seedOfStep(l.sentence)
  const name = fault ?? stepSeed
  const dir = seedsDir.replace(/\/+$/, '')
  const sentence = sentenceOfStep(l.sentence).at(-1) ?? l.sentence
  const command = [
    'lingtai seed run',
    shellQuoted(sentence),
    ...(stepSeed === null ? [] : ['--name', shellWord(stepSeed)]),
    ...(l.environment === '' ? [] : ['--env', shellWord(l.environment)]),
    // Without --here the run is cut from the base branch as pushed, which would not carry the repaired local seed.
    '--here',
  ].join(' ')
  const where =
    name === null
      ? `the seeds directory \`${dir}/\` and the \`seeds.log\` of the run`
      : `\`${dir}/${name}/\` (\`SEED.md\` and the scripts it calls)`
  const who = name === null ? "a seed of the project's" : `the project's seed \`${name}\``
  const chain =
    name !== null && stepSeed !== null && name !== stepSeed
      ? ` The seed at fault is \`${name}\`; it runs in the chain of \`${stepSeed}\`, which is the seed the command names.`
      : ''
  return [
    '| | |',
    '|---|---|',
    `| **Problem** | ${who} answered wrong for a sentence of #${attempt}'s cases: ${l.read} |`,
    `| **Want** | ${l.expected} |`,
    `| **Fix** | Edit ${where}.${chain} Try it with the command below, which runs the whole chain, and read its \`seeds.log\`; \`lingtai seed write\` proves a seed by five answers before it lands. |`,
    `| **Watch out** | The seed is the project's, not Lingtai's: never change the application to fit the seed, and never the cases' sentence. |`,
    '',
    '---',
    '',
    '## Try it',
    '',
    '```sh',
    command,
    '```',
    '',
    '## Evidence',
    '',
    ...evidenceRows(l, attempt),
    '',
    '## Done when',
    '',
    '- [ ] The command under *Try it* says the seed took for the sentence',
    '',
  ].join('\n')
}

export interface FileToolingOptions {
  readonly tickets: Pick<Tickets, 'listOpenIssues' | 'getIssue' | 'createIssue' | 'comment'>
  readonly recipe: Recipe
  /** The project's GitHub `owner/repo`, or null where its tickets are not GitHub issues. */
  readonly repository: string | null
  /** The attempt's ticket number. */
  readonly attempt: string
  /** How long between tries; tests say 0. */
  readonly retryWaitMs?: number
}

const PARTS = ['seed', 'translation', 'runner'] as const

/** The parts named, as whole words, in `text`. */
const partsNamedIn = (text: string): Set<string> =>
  new Set(PARTS.filter((p) => new RegExp(`\\b${p}\\b`, 'i').test(text)))

/**
 * The parts named in the sentence each occurrence of `quote` stands in (`said` and `quote` already collapsed): the body's own
 * words about *whose* output this is, and nothing else it happens to mention. A sentence ends at a full stop, `!` or `?`
 * (a closing quote — straight or typographic, or a backtick — or bracket after it belongs to it) followed by a space, and the quote's own punctuation is not a boundary.
 */
const partsNamedBesideQuote = (said: string, quote: string): Set<string> => {
  const named = new Set<string>()
  for (let from = said.indexOf(quote); from !== -1; from = said.indexOf(quote, from + quote.length)) {
    const before = said.slice(0, from)
    const after = said.slice(from + quote.length)
    const start = [...before.matchAll(/[.!?]["'’”`»)\]]*\s/g)].at(-1)
    // A quote that itself ends in a full stop, `!` or `?` ends the sentence there when what follows its closing quote or
    // bracket begins a new one (a capital, or nothing): its punctuation was taken out with it, so the sentence is read to
    // there and not on into the next. Followed by a lower-case word, it is the quote's own and the sentence goes on.
    const closed = /[.!?]$/.test(quote) ? /^["'’”`»)\]]*(?:\s+(?=[^a-z\s])|\s*$)/.exec(after) : null
    const end = closed === null ? /[.!?]["'’”`»)\]]*(?:\s|$)/.exec(after) : null
    const tail =
      closed !== null
        ? after.slice(0, closed[0].length)
        : end === null
          ? after
          : after.slice(0, end.index + end[0].length)
    // Without the quote itself: the tooling's own words say "seed" and "runner" about anything, and are not the body's blame.
    const sentence = `${start === undefined ? before : before.slice(start.index + start[0].length)} ${tail}`
    for (const p of partsNamedIn(sentence)) named.add(p)
  }
  return named
}

/**
 * Whether an open ticket's body is about this failure: this implementation's marker, or the same part and the same quote.
 * **The part is read from what the body says about the quote, never from a word somewhere in the text.** A body this
 * implementation wrote says its part in a `Tooling part:` row, and that row alone decides it (a runner ticket that mentions
 * "seed users" is not a seed's). A body somebody wrote by hand has no such row, and its part is the one its sentence about
 * the quote names — *The seed refused with "…". The runner only relays it.* is the seed's, however the next sentence goes on —
 * and, where that sentence names none, the one part the whole body names. A sentence that names two parts, or a body that
 * names two and says nothing of the quote, is not evidence of either: a duplicate ticket is the cheaper mistake than a
 * blocker that is another failure.
 */
export const isSameFailure = (body: string, l: Pick<ToolingLine, 'part' | 'quote'>): boolean => {
  if (body.includes(keyMarker(toolingKey(l.part, l.quote)))) return true
  const said = collapse(body)
  const quote = collapse(l.quote)
  if (quote === '' || !said.includes(quote)) return false
  const row = /Tooling part: `(seed|translation|runner)`/.exec(said)
  if (row !== null) return row[1] === l.part
  const beside = partsNamedBesideQuote(said, quote)
  const named = beside.size > 0 ? beside : partsNamedIn(said.split(quote).join(' '))
  return named.size === 1 && named.has(l.part)
}

/**
 * Files one tooling line, and answers the record that blocks it: the ticket it was filed on, or `lingtaiIssue` where
 * nothing was opened. Fails with the port's own error when the search or the create does after its tries, having recorded
 * nothing.
 */
export const fileTooling = (options: FileToolingOptions, l: ToolingLine): Effect.Effect<BlockedLine, Error> => {
  const blocked = {
    line: l.line,
    sentence: l.sentence,
    useCase: l.useCase,
    caseKey: l.caseKey,
    stepIndex: l.stepIndex,
    environment: l.environment,
    part: l.part,
    quote: l.quote,
  }
  const fault = l.part === 'seed' ? (seedAtFault(l.seedLog ?? '', l.quote) ?? seedOfStep(l.sentence)) : null
  if (fault !== null) Object.assign(blocked, { seed: fault })
  if (l.part !== 'seed' && !isLingtai(options.repository)) {
    return Effect.succeed({ ...blocked, ticket: null, url: null, lingtaiIssue: true } satisfies BlockedLine)
  }
  const lift = <A>(f: () => Promise<A>): Effect.Effect<A, Error> =>
    Effect.tryPromise({ try: () => f(), catch: asFailure })
  // **Always `bug`**: what kind a tooling fault is does not depend on which kinds this project's queue takes, so a queue that
  // excludes `bug` neither hides an open bug from the search nor gets another kind opened in its place.
  const kind = 'bug'
  const marker = keyMarker(toolingKey(l.part, l.quote))

  /** The oldest open ticket of the kind that is about this failure. A body that cannot be read fails the search: it is not "no match". */
  const search = Effect.gen(function* () {
    const open = yield* lift(() => options.tickets.listOpenIssues())
    const candidates = open.filter((t) => t.state === 'open' && t.labels.some((x) => x.name === kind))
    const matching: Ticket[] = []
    for (const listing of candidates.sort((a, b) => a.number - b.number)) {
      const t = yield* lift(() => options.tickets.getIssue(listing.number))
      if (t.state === 'open' && isSameFailure(t.body, l)) matching.push(t)
    }
    return matching[0]
  })

  const attemptOnce = Effect.gen(function* () {
    const found = yield* search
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
        title: toolingTitle(l.part, l.expected),
        body: `${(l.part === 'seed'
          ? seedBody(l, options.attempt, verifyOf(options.recipe).seeds, fault)
          : toolingBody(l, options.attempt)
        ).trimEnd()}\n\n${marker}\n`,
        labels: [kind, 'lingtai:hold'],
        ...(assignee === null ? {} : { assignees: [assignee] }),
      }),
    )
    return { ...blocked, ticket: String(opened.number), url: opened.url, lingtaiIssue: false }
  }) satisfies Effect.Effect<BlockedLine, Error>

  const wait = options.retryWaitMs ?? RETRY_WAIT_MS
  const tries = (left: number): Effect.Effect<BlockedLine, Error> =>
    attemptOnce.pipe(
      Effect.catch((error) =>
        left <= 1 ? Effect.fail(error) : Effect.sleep(wait).pipe(Effect.andThen(tries(left - 1))),
      ),
    )
  return tries(TRIES)
}
