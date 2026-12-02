/**
 * The board's half of the pr-fix rule: the rule itself (`fixingOf` and its types) is `@lingtai/domain`'s, so the board, the
 * PR page, the `PRs` count and `lingtai pr` decide it the same way. Only what needs the board's own `ticketPath` stays here.
 */
import {
  type Fixing,
  type PrState,
  prFixLimitReached,
  prFixLimitSentence,
  spentPrFixes,
  ticketStream,
} from '@lingtai/domain'

import { ticketPath } from './paths.ts'

export {
  type Fixing,
  type FixingTicket,
  type PrFixRead,
  type PrFixTicket,
  NOT_FIXING,
  claimedFixes,
  countsAsWaiting,
  fixingOf,
  movesToProgress,
  unknownLine,
} from '@lingtai/domain'

/** One `fixing:` line per ticket, each a link to the ticket's page; the address is `ticketPath`'s and nothing else's. */
export const fixingLines = (project: string, fixing: Fixing): { readonly text: string; readonly href: string }[] =>
  fixing.tickets.map((t) => ({
    text: `fixing: #${t.issue} ${t.title} · ${t.word}`,
    href: ticketPath(ticketStream(project, String(t.issue))),
  }))

/**
 * The limit line of a `ci-red` wait Lingtai opened no pr-fix for because it had opened two (0131 §6 item 4): the sentence
 * `openPrFix` wrote into the wait's detail, and a link to each ticket it names. A pr-fix whose number was never recorded
 * has no ticket page to link to and is in the sentence only. Null while the limit is not what the wait is about.
 */
export const fixLimitLine = (
  project: string,
  pr: PrState,
): { readonly text: string; readonly links: readonly { readonly text: string; readonly href: string }[] } | null => {
  const wait = pr.wait
  if (pr.status !== 'waiting' || wait === null || wait.reason !== 'ci-red' || wait.headSha === undefined) return null
  if (!prFixLimitReached(pr, wait.headSha)) return null
  return {
    text: prFixLimitSentence(pr),
    links: spentPrFixes(pr).flatMap((f) =>
      f.issue === null ? [] : [{ text: `#${f.issue}`, href: ticketPath(ticketStream(project, String(f.issue))) }],
    ),
  }
}
