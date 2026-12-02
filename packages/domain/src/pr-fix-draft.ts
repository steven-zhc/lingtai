/**
 * The ticket a red PR is given, as the title and the body of a `lingtai:pr-fix` issue (0131 §6 item 3, §8): the four-row
 * table, then Evidence, then — when the failure was read — a `## CI failure` section. **One function for two callers**: the
 * board's *New pr-fix ticket* fits it into a new-issue URL for a person, and the conductor's `ci` step creates the issue
 * with it. Like `pr-fix.ts` it imports types only, so a client graph may import it.
 */
import type { PayloadOf } from './events.ts'
import type { PrState } from './pr.ts'

/** GitHub refuses an issue body past this many characters. */
export const ISSUE_BODY_LIMIT = 65_536
/** GitHub refuses an issue title past this many characters. */
export const ISSUE_TITLE_LIMIT = 256

/** How many failing checks the title and the Problem row name before `, and N more`. */
const NAMED_CHECKS = 3
/** A wait's `detail` is cut here, so the fixed part of the body cannot fill the URL on its own. */
const DETAIL_CUT = 500
/** A check's name is cut here in the title and the Problem row. */
export const NAME_CUT = 100

/** What each tier of the draft keeps; a tier is tried only when the one before it did not fit the URL. */
export type Keep = { named: number; name: number; detail: number; branch: number }
/** The tier that keeps the most: what the daemon writes, which no URL limit binds. */
export const FIRST_TIER: Keep = { named: NAMED_CHECKS, name: NAME_CUT, detail: DETAIL_CUT, branch: Infinity }

type WaitReason = PayloadOf<'PrWaiting'>['reason']

/** What a person reads for each reason a PR waits. Typed on the enum, so a new reason is a type error here. */
export const WAIT_WORDS: Record<WaitReason, string> = {
  denied: 'push denied',
  'branch-moved': 'branch moved',
  'several-open': 'several pull requests open',
  'draft-unsupported': 'drafts unsupported',
  'ci-red': 'CI failed',
  'ci-none-started': 'CI never started',
  'ci-timeout': 'CI timed out',
  'sync-conflict': 'conflicts with main',
  'sync-red': 'build red',
  'sync-unknown': 'could not tell',
  'sync-rewritten': 'branch rewritten',
  'sync-locked': 'conflicts, agent locked out',
  'outside-conflict': 'conflicts with commits others pushed',
  'outside-red': 'build red after merging commits others pushed',
}

/** What a person reads for each step of the PR conductor; a step this table does not know is shown by its id. */
export const STEP_LABELS: Record<string, string> = {
  sync: 'Bring main in',
  outside: 'Merge what others pushed',
  build: 'Build',
  summary: 'Summary',
  push: 'Push',
  open: 'Open the draft PR',
  ci: 'CI',
  topup: 'Extend the summary',
  ready: 'Ready for review',
}

/** A wait's word as a title: `sync-unknown` is said under the label of the step that recorded it, the rest as they are. */
export const waitWord = (reason: WaitReason, step: string): string =>
  reason === 'sync-unknown' ? `${STEP_LABELS[step] ?? step}: ${WAIT_WORDS[reason]}` : WAIT_WORDS[reason]

/** The word for each state the PR is in, as the poster draws it. */
export const POSTER: Record<string, string> = {
  requested: 'SUBMITTED',
  'in-progress': 'IN PROGRESS',
  waiting: 'WAITING ON YOU',
  'in-review': 'IN REVIEW',
  refused: 'REFUSED',
  merged: 'MERGED',
  closed: 'CLOSED',
}

/** The failing checks of the last read, picked as `lingtai pr` picks them: the flagged rows, else any not passing or pending. */
export function failingChecks(pr: PrState): readonly NonNullable<PrState['checks']>['checks'][number][] {
  const read = pr.checks
  if (read === null) return []
  const flagged = read.checks.some((c) => c.failing === true)
  return read.checks.filter((c) =>
    flagged ? c.failing === true : !['success', 'neutral', 'skipped', 'queued', 'running'].includes(c.state),
  )
}

/** Cut at `n` code points, never inside a surrogate pair: `encodeURIComponent` throws on a lone one. */
export const cutText = (text: string, n: number): string => {
  const chars = Array.from(text)
  return chars.length > n ? `${chars.slice(0, n).join('')}…` : text
}

/** Any lone surrogate (from a name or a detail the board did not write) becomes U+FFFD, so the URL can be encoded. */
export const wellFormedText = (text: string): string =>
  text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')

/** A value in a table row: `|` would end the cell and a newline would end the row. */
export const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s*[\r\n]+\s*/g, ' ')

/** The rest of a table row after its label: an empty value is `| |`, as the house shape writes it. */
export const row = (text: string): string => (text === '' ? ' |' : ` ${cell(text)} |`)

/** One failing check's line in Evidence; a check with no link has nothing after its state. */
export const checkLine = (c: { name: string; state: string; url: string }): string =>
  `  - ${c.name.replace(/[\r\n]+/g, ' ')} — ${c.state}${c.url === '' ? '' : ` — ${c.url}`}`

/**
 * Text from a CI log or a check, made safe to put in a body Lingtai later reads: lone surrogates become U+FFFD, and `<!--`
 * becomes `<! --`, so nothing in it can pass for a marker (`<!-- lingtai:pr-fix … -->`) or open a comment that swallows the rest.
 */
export const neutralise = (text: string): string => wellFormedText(text).replace(/<!--/g, '<! --')

/** A fence one backtick longer than the longest run in `text`, and at least three. */
const fenceFor = (text: string): string => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  return '`'.repeat(Math.max(3, longest + 1))
}

/** `text` as inline code on one line: the ticks around it are one longer than any run inside it. */
const inlineCode = (text: string): string => {
  const one = text.replace(/\s*[\r\n]+\s*/g, ' ')
  const ticks = '`'.repeat(Math.max(0, ...(one.match(/`+/g) ?? []).map((run) => run.length)) + 1)
  return `${ticks} ${one} ${ticks}`
}

type FailureRead = PayloadOf<'PrCiFailureRead'>

/** The `## CI failure` section: per check the job, step, command, annotations, then the fenced excerpt. */
const failureSection = (
  read: FailureRead,
  excerpts: readonly string[],
  annotationsKept: number = Infinity,
): string[] => [
  '## CI failure',
  '',
  ...read.checks.flatMap((c, i): string[] => {
    const name = neutralise(c.name).replace(/[\r\n]+/g, ' ')
    if ('unread' in c) return [`### ${name}`, '', `- not read: ${neutralise(c.unread).replace(/[\r\n]+/g, ' ')}`, '']
    const f = c.failure
    const excerpt = excerpts[i] ?? ''
    const fence = fenceFor(excerpt)
    return [
      `### ${name}`,
      '',
      `- Job: ${neutralise(f.job).replace(/[\r\n]+/g, ' ')}`,
      ...(f.step === null ? [] : [`- Step: ${neutralise(f.step).replace(/[\r\n]+/g, ' ')}`]),
      ...(f.command === null ? [] : [`- Command: ${inlineCode(neutralise(f.command))}`]),
      ...(f.annotations.length === 0
        ? []
        : [
            '- Annotations:',
            ...f.annotations
              .slice(0, annotationsKept)
              .map(
                (a) =>
                  `  - ${neutralise(a.path).replace(/[\r\n]+/g, ' ')}:${a.line}: ${neutralise(a.message).replace(/[\r\n]+/g, ' ')}`,
              ),
            ...(f.annotations.length > annotationsKept
              ? [`  - … and ${f.annotations.length - annotationsKept} more not shown`]
              : []),
          ]),
      '',
      fence,
      excerpt,
      fence,
      '',
    ]
  }),
]

/**
 * What is known of the PR's wait, as the title and the body of the ticket (the four-row table, then Evidence).
 * Reads only `pr`: a wait counts only while the PR is waiting, and the failing checks only when they were read on the
 * head the wait names — never a failure the state does not hold.
 *
 * `failure`, when handed, adds the `## CI failure` section after Evidence, and `marker` ends the body on a line of its own.
 * With those the body is held to GitHub's {@link ISSUE_BODY_LIMIT} by cutting the longest excerpt first.
 */
export function prFixDraft(
  name: string,
  pr: PrState | null,
  keep: Keep,
  extra: { readonly failure?: FailureRead; readonly marker?: string } = {},
): {
  title: string
  body: (n: number, more: number) => string
  checks: readonly { name: string; state: string; url: string }[]
  prUrl: string | null
} {
  // A pr-fix landing or an adopted head moves `lastPushed` and leaves `wait`, `checks` and `following` on the head before
  // it: until In progress starts again they are about a head that is no longer the PR's. `adopted` stays set until a build
  // of it is recorded, so it is stale only against a wait that names another head: a wait recorded on the adopted head is
  // the build's own, and is written.
  const moved = pr !== null && (pr.fixOwed || (pr.adopted !== null && pr.wait?.headSha !== pr.adopted))
  const wait = pr !== null && !moved && pr.status === 'waiting' && pr.wait !== null ? pr.wait : null
  // The head the state last knew: the wait's; else, when nothing has moved it since, the last checked or followed; else
  // what Lingtai means to push (a sync or an outside merge moves `target` past `lastPushed`).
  const head =
    wait !== null
      ? wait.headSha
      : pr === null
        ? null
        : moved
          ? (pr.lastPushed ?? pr.target)
          : (pr.checks?.headSha ?? pr.following ?? pr.target ?? pr.lastPushed)
  const sha = head === null ? null : head.slice(0, 7)
  const headWords = sha === null ? '' : ` (head \`${sha}\`)`
  const failing =
    pr !== null && wait !== null && wait.reason === 'ci-red' && pr.checks !== null && pr.checks.headSha === wait.headSha
      ? failingChecks(pr)
      : []
  const named = failing.slice(0, keep.named).map((c) => cutText(c.name, keep.name))
  const namedWords =
    named.length === 0
      ? `${failing.length} failing checks`
      : named.join(', ') + (failing.length > named.length ? `, and ${failing.length - named.length} more` : '')

  let suffix = ''
  let problem = ''
  let want = ''
  if (wait !== null) {
    const words = waitWord(wait.reason, wait.step)
    if (failing.length > 0) {
      suffix = `CI red in ${namedWords}`
      problem = `CI is red on ${name}${headWords}: ${namedWords}.`
      want = "CI is green on the PR's next head."
    } else {
      suffix = words
      const detail = wait.detail.trim()
      problem = `${words} on ${name}${headWords}${detail === '' ? '.' : `: ${cutText(detail, keep.detail)}${/[.!?]$/.test(detail) ? '' : '.'}`}`
    }
  }

  const title = suffix === '' ? `pr-fix for ${name}` : `pr-fix for ${name}: ${suffix}`
  const stateWord = pr?.status != null && POSTER[pr.status] !== undefined ? POSTER[pr.status]!.toLowerCase() : null
  const prUrl = pr?.host?.url ?? null
  const facts = [
    name,
    stateWord,
    pr?.prBranch ? `branch \`${cutText(pr.prBranch, keep.branch)}\`` : null,
    sha === null ? null : `head \`${sha}\``,
  ]
    .filter((x) => x !== null)
    .join(', ')

  const { failure, marker } = extra
  const excerptsOf = (): string[] =>
    failure === undefined ? [] : failure.checks.map((c) => ('failure' in c ? neutralise(c.failure.excerpt) : ''))

  const compose = (n: number, more: number, excerpts: readonly string[], annotationsKept: number = Infinity): string =>
    [
      '| | |',
      '|---|---|',
      `| **Problem** |${row(problem)}`,
      `| **Want** |${row(want)}`,
      '| **Fix** | |',
      '| **Watch out** | |',
      '',
      '---',
      '',
      '## Evidence',
      '',
      `- ${facts}.`,
      ...(more > 0 && prUrl !== null ? [`- PR page: ${prUrl}`] : []),
      ...(failing.length > 0 ? ['- Failing checks:', ...failing.slice(0, n).map(checkLine)] : []),
      ...(more > 0 ? [`  - … and ${more} more on the PR page`] : []),
      '',
      ...(failure === undefined ? [] : failureSection(failure, excerpts, annotationsKept)),
      ...(marker === undefined ? [] : [marker, '']),
    ]
      .join('\n')
      .replace(/\n+$/, '\n')

  const body = (n: number, more: number): string => {
    const excerpts = excerptsOf()
    let text = compose(n, more, excerpts)
    // Over GitHub's limit: the longest excerpt gives up the excess first, so the table and the annotations survive.
    while (text.length > ISSUE_BODY_LIMIT) {
      let at = -1
      let most = 0
      excerpts.forEach((e, i) => {
        const size = Array.from(e).length
        if (size > most) {
          most = size
          at = i
        }
      })
      if (at < 0 || most <= 1) break
      const excess = text.length - ISSUE_BODY_LIMIT
      excerpts[at] = cutText(excerpts[at]!, Math.max(0, Math.min(most - 1, most - excess - 1)))
      text = compose(n, more, excerpts)
    }
    // The excerpts gave all they had: the annotations are halved until the body fits, then dropped.
    let kept = Math.max(0, ...(failure?.checks ?? []).map((c) => ('failure' in c ? c.failure.annotations.length : 0)))
    while (text.length > ISSUE_BODY_LIMIT && kept > 0) {
      kept = Math.floor(kept / 2)
      text = compose(n, more, excerpts, kept)
    }
    // What is left is the fixed part (names, jobs, commands): the body is cut, and the marker still ends it, since the
    // marker is what finds the issue again. An unbalanced fence is the price of a body GitHub will take.
    if (text.length > ISSUE_BODY_LIMIT) {
      const tail = marker === undefined ? '' : `\n${marker}\n`
      const head = Array.from(text.slice(0, ISSUE_BODY_LIMIT - tail.length - 1))
      // Never end inside a surrogate pair.
      const last = head[head.length - 1]
      if (last !== undefined && /[\uD800-\uDBFF]/.test(last)) head.pop()
      text = `${head.join('')}…${tail}`
    }
    return text
  }

  return { title: cutText(cell(title), ISSUE_TITLE_LIMIT - 1), body, checks: failing, prUrl }
}
