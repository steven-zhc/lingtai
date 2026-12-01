/**
 * The board's half of the pr-fix rule: the rule itself (`fixingOf` and its types) is `@lingtai/domain`'s, so the board, the
 * PR page, the `PRs` count and `lingtai pr` decide it the same way. Only what needs the board's own `ticketPath` stays here.
 */
import { type Fixing, ticketStream } from '@lingtai/domain'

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
