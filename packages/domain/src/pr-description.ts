/**
 * The description of a PR, generated from the log (0131 §5) — pure.
 *
 * **A list of sections, each `(pr) → markdown | null`, rendered in order.** A later release adds one more (the
 * *Evidence* a project's CI keeps) as one more function, with no change to the others. The syncs of 0130 §6 are never
 * listed here. Nothing about the body is stored: it is written when the PR is opened and when `lingtai pr` prints it.
 */

import type { AcceptanceNotPassed, CaseEdit, TranslatedStep } from './action.ts'
import { blockedWords, reportLink } from './blocked-line.ts'
import { LINGTAI_VERSION } from './lingtai-version.ts'
import { hostIsReachable, verifyFileHref } from './verify-files.ts'

/**
 * A quote made safe inside one list item: the characters Markdown reads are escaped (`~` strikethrough, `&` entities
 * included), and a word GitHub reads as an issue-closing keyword has a zero-width space put inside it, so a quoted
 * `fixes #123` cannot close an issue when the PR merges.
 */
const escapeMarkdown = (q: string): string =>
  q
    .replace(/\b(clos|fix|resolv)(e[sd]?|ed|es)?\b/gi, (w) => `${w.slice(0, 1)}\u200b${w.slice(1)}`)
    .replace(/[`*_[\]<>\\~&]/g, (c) => `\\${c}`)

/** One ticket the PR holds, with the fact read for it: `open` is null where it could not be read. */
export interface DescribedTicket {
  readonly ticket: string
  readonly title: string
  /** Whether the ticket is still open on GitHub; null when that could not be read. */
  readonly open: boolean | null
  /**
   * Acceptance that passed without being green (#1658), null where it was green or nothing was recorded, `'unread'`
   * where the log could not be read: an unreadable record is listed, never taken as a pass.
   */
  readonly acceptance?: readonly AcceptanceNotPassed[] | null | 'unread'
  /**
   * The lines the cases agent changed in each fix round after a red `verify:` (#1714), with the sentence of the ticket
   * behind each; null or empty where none were, `'unread'` where the log could not be read.
   */
  readonly amended?: readonly { readonly round: number; readonly edits: readonly CaseEdit[] }[] | null | 'unread'
  /**
   * Each sentence of its acceptance cases beside the step it was translated to, as last committed (0132 §8): what a
   * person reads to catch a mistranslation. Null or empty where none was recorded, `'unread'` where the log could not be.
   */
  readonly translated?: readonly TranslatedStep[] | null | 'unread'
}

export interface DescribedPr {
  /** The title a summary run wrote, or null: the first ticket's is used. */
  readonly title: string | null
  /** The summary a `pr:` agent wrote (#1318), or null. */
  readonly summary: string | null
  /** In the order they landed. */
  readonly tickets: readonly DescribedTicket[]
  /** Whether the project's tickets are GitHub issues: only then does a ticket's number name one (`Closes #n`). */
  readonly ticketsAreIssues: boolean
  /**
   * Where the board is, for a screenshot's link (#1676): the configured `board.host` and the origin built from it.
   * Null or absent: no link is made. A host that is unset, a wildcard or loopback makes none either.
   */
  readonly board?: { readonly host: string; readonly origin: string } | null
}

export type PrSection = (pr: DescribedPr) => string | null

const isGithubTicket = (ticket: string): boolean => /^\d+$/.test(ticket)

const hasSummary = (pr: DescribedPr): boolean => pr.summary !== null && pr.summary.trim() !== ''

const summarySection: PrSection = (pr) => (hasSummary(pr) ? (pr.summary ?? '').trim() : null)

const label = (t: DescribedTicket, pr: DescribedPr): string =>
  pr.ticketsAreIssues && isGithubTicket(t.ticket) ? `#${t.ticket}` : t.ticket

/**
 * A screenshot as a reader on the code host can use it: a link where it is one, a link through the board's file route
 * where the board is reachable from elsewhere (#1676), else said to be on the machine.
 */
const shotOf = (screenshot: string, board: DescribedPr['board']): string => {
  if (/^https?:\/\//.test(screenshot)) return `[screenshot](${screenshot})`
  const href = board === null || board === undefined || !hostIsReachable(board.host) ? null : verifyFileHref(screenshot)
  return href === null
    ? `screenshot (on the conducting machine, not linked): \`${screenshot}\``
    : `[screenshot](${board!.origin.replace(/\/+$/, '')}${href})`
}

/** What the person reading the PR must see first (0132 §8): a ticket that landed with its acceptance not passed. */
const acceptanceSection: PrSection = (pr) => {
  const flagged = pr.tickets.filter((t) => t.acceptance === 'unread' || (t.acceptance ?? []).length > 0)
  if (flagged.length === 0) return null
  const blocks = flagged.map((t) => {
    const all = t.acceptance
    if (all === 'unread' || all === null || all === undefined) return `- ${label(t, pr)} — acceptance could not be read`
    return all
      .map((a) => {
        const env = all.length > 1 ? ` (${a.environment})` : ''
        const head =
          a.nothingTested === true
            ? `${label(t, pr)}${env} — not accepted: nothing could be tested`
            : a.why === 'blocked'
              ? `${label(t, pr)}${env} — acceptance passed with lines blocked by tooling`
              : a.why === 'untested'
                ? `${label(t, pr)}${env} — acceptance passed with lines that could not be tested`
                : a.why === 'verification-path'
                  ? `${label(t, pr)}${env} — acceptance skipped: this change is the verification path`
                  : a.why !== 'red'
                    ? `${label(t, pr)}${env} — no acceptance cases: ${a.reason ?? 'no reason is recorded'}`
                    : `${label(t, pr)}${env} — acceptance not passed`
        // A landing's dispute and ruling (#1859): said under the red heading, where an older row has none.
        const why =
          a.why === 'red' && a.reason !== null && a.reason !== '' ? a.reason.split('\n').map((l) => `  > ${l}`) : []
        const files = (a.files ?? []).map((f) => `  - \`${f}\``)
        const lines = a.useCases.flatMap((u) => [
          `  - ${u.name} (line ${u.line}): ${u.status}${u.screenshot === null ? '' : ` — ${shotOf(u.screenshot, pr.board)}`}`,
          ...(u.blocked ?? []).map((b) => {
            const link = reportLink(b, LINGTAI_VERSION)
            return `    - ${blockedWords(b, escapeMarkdown)}${link === null ? '' : ` [Report it to Lingtai](${link})`}`
          }),
          ...(u.untested ?? []).map(
            (n) => `    - line ${n.line} could not be tested: ${escapeMarkdown(n.step)} — ${escapeMarkdown(n.reason)}`,
          ),
        ])
        return [`- ${head}`, ...why, ...files, ...lines].join('\n')
      })
      .join('\n')
  })
  return ['**Acceptance not passed**', ...blocks].join('\n')
}

/** **Every round's changed lines and the quotation behind each** (#1714): a change to the cases is never invisible. */
const casesChangedSection: PrSection = (pr) => {
  const flagged = pr.tickets.filter((t) => t.amended === 'unread' || (t.amended ?? []).length > 0)
  if (flagged.length === 0) return null
  const quoted = (text: string): string => `> ${text.trim().replace(/\s+/g, ' ')}`
  const blocks = flagged.flatMap((t) => {
    const rounds = t.amended
    if (rounds === 'unread' || rounds === null || rounds === undefined) {
      return [`- ${label(t, pr)} — the changes to its cases could not be read`]
    }
    return rounds.flatMap((r) => [
      `- ${label(t, pr)} — round ${r.round}`,
      ...r.edits.flatMap((e) => [
        `  - line ${e.line} is now ${e.now === '' ? '(removed)' : `\`${e.now.replace(/\s*\n\s*/g, ' / ')}\``}, because the ticket says:`,
        `    ${quoted(e.quote)}`,
      ]),
    ])
  })
  return ['**Acceptance cases changed in fix rounds**', ...blocks].join('\n')
}

/** **Each sentence beside its translation** (0132 §8): a mistranslated case is a wrong test, and only a person sees it here. */
const translationsSection: PrSection = (pr) => {
  const flagged = pr.tickets.filter((t) => t.translated === 'unread' || (t.translated ?? []).length > 0)
  if (flagged.length === 0) return null
  const code = (text: string): string => {
    const one = text.replace(/\s*\n\s*/g, ' ')
    return one.includes('`') ? `\`\` ${one} \`\`` : `\`${one}\``
  }
  const blocks = flagged.flatMap((t) => {
    const all = t.translated
    if (all === 'unread' || all === null || all === undefined) {
      return [`- ${label(t, pr)} — its translated cases could not be read`]
    }
    return [`- ${label(t, pr)}`, ...all.map((s) => `  - ${s.sentence.replace(/\s*\n\s*/g, ' ')} → ${code(s.step)}`)]
  })
  return ['**Acceptance cases: each sentence and what it was translated to**', ...blocks].join('\n')
}

const ticketsSection: PrSection = (pr) => {
  if (pr.tickets.length === 0) return null
  const summarised = hasSummary(pr)
  // A ticket still open when this is written closes with the PR; GitHub ignores `Closes` on one already closed, and an
  // unreadable state is written as open.
  const closing = pr.tickets.filter((t) => pr.ticketsAreIssues && isGithubTicket(t.ticket) && t.open !== false)
  const closes = closing.length === 0 ? null : closing.map((t) => `Closes #${t.ticket}`).join(', ')
  // With a summary it names the tickets; without one the list is the only content (0131 §5).
  const list = summarised
    ? []
    : pr.tickets.map((t) => {
        const number = pr.ticketsAreIssues && isGithubTicket(t.ticket) ? `#${t.ticket}` : null
        const parts = [t.title, number === null ? null : t.title === '' ? number : `(${number})`].filter(
          (part): part is string => part !== null && part !== '',
        )
        // A ticket with neither a title nor a number to show is named by its id.
        return `- ${parts.length === 0 ? t.ticket : parts.join(' ')}`
      })
  const body = [list.length === 0 ? null : list.join('\n'), closes].filter((part): part is string => part !== null)
  if (body.length === 0) return null
  return `${summarised ? '---\n\n' : ''}${body.join('\n\n')}`
}

const footerSection: PrSection = (pr) =>
  `Made with Lingtai · ${pr.tickets.length} ticket${pr.tickets.length === 1 ? '' : 's'}`

/** The sections Lingtai writes itself, under the person's or the agent's summary. */
export const GENERATED_SECTIONS: readonly PrSection[] = [
  acceptanceSection,
  casesChangedSection,
  translationsSection,
  ticketsSection,
  footerSection,
]

/** In the order they are rendered: the summary, acceptance not passed, the tickets, the footer. */
export const PR_SECTIONS: readonly PrSection[] = [summarySection, ...GENERATED_SECTIONS]

/** The title and body of a PR. The title is the summary run's, or else the first ticket's (0131 §5). */
export function prDescription(
  pr: DescribedPr,
  sections: readonly PrSection[] = PR_SECTIONS,
): { title: string; body: string } {
  const body = sections
    .map((section) => section(pr))
    .filter((part): part is string => part !== null && part !== '')
    .join('\n\n')
  return { title: pr.title ?? pr.tickets[0]?.title ?? 'Pull request', body }
}
