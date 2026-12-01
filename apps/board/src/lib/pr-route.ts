/**
 * What `/p/<project>/pr/<typed>` shows (ADR 0131 §10, #1588): decided here, from what `prByAddress` answered and the project's
 * PRs, so a unit test reaches every row without rendering a page. Pure: no store, no `next/*`.
 *
 * **A redirect happens if and only if the PR's own address is not what was typed.** Matching by `n` is not the rule: a PR
 * opened with `host: 'none'` on a GitHub project matches only by `n`, and its own address *is* `n`, so redirecting it would
 * send it to itself. Comparing against `prAddress` makes a loop impossible by construction.
 */
import { type CodeHost, type Envelope, type PrState, prAddress, prName, wentBackBeforeClose } from '@lingtai/domain'

import { prLink, prPath } from './paths.ts'

/** What `prByAddress` answered (`@lingtai/project`'s `PrAddress`, restated so this file stays free of the store). */
export type Addressed =
  | { readonly kind: 'pr'; readonly n: number; readonly by: 'host' | 'n'; readonly alsoN?: number }
  | { readonly kind: 'next' }
  | { readonly kind: 'none' }

/** One PR's read, as the project's listing returns it: the state, or why it could not be read. */
export type PrReadOf = { readonly n: number; readonly pr: PrState } | { readonly n: number; readonly error: string }

/**
 * The address a person may ask for beyond the PR's own (`?view=`): `n` is the older PR a host number shadows, `draft` is Next
 * PR while a PR being submitted holds `/pr/next`. Neither redirects, so neither can loop.
 */
export type RouteView = 'n' | 'draft'

export const withView = (href: string, view: RouteView): string => `${href}?view=${view}`

export type Route =
  /**
   * Render this PR; `alsoMeant` is the PR this address used to mean (both matched: the host wins), or `alsoMeantError` is
   * why it could not be named.
   */
  | {
      readonly kind: 'render'
      readonly pr: PrState
      readonly alsoMeant: PrState | null
      readonly alsoMeantError: string | null
      readonly name: string
    }
  /** The `next` address: the PR being submitted when there is one, else the draft. */
  | { readonly kind: 'next'; readonly submitted: PrState | null; readonly name: string }
  | { readonly kind: 'redirect'; readonly to: string }
  | { readonly kind: 'none' }
  /** A read the answer depended on failed: never *no such PR*, and never a redirect. */
  | { readonly kind: 'failed'; readonly error: string }

/** The one submitted PR a GitHub project has that is not yet opened: it lives at the `next` address beside the draft. */
export const submittedOf = (prs: readonly PrState[], codeHost: CodeHost): PrState | null =>
  prs.find((pr) => pr.status !== 'draft' && prAddress(pr, codeHost) === 'next') ?? null

export function routeOf(
  project: string,
  typed: string,
  address: Addressed,
  reads: readonly PrReadOf[],
  codeHost: CodeHost,
  view?: RouteView,
): Route {
  if (address.kind === 'none') return { kind: 'none' }
  const prs = reads.flatMap((r) => ('pr' in r ? [r.pr] : []))
  if (address.kind === 'next') {
    if (view === 'draft') return { kind: 'next', submitted: null, name: 'Next PR' }
    const submitted = submittedOf(prs, codeHost)
    if (submitted === null) {
      // The PR being submitted is the highest PR that is not the draft: a read that failed above every PR that was read could be it.
      const top = Math.max(0, ...prs.map((p) => p.n ?? 0))
      const unread = reads.find((r): r is Extract<PrReadOf, { error: string }> => 'error' in r && r.n > top)
      if (unread !== undefined) return { kind: 'failed', error: unread.error }
    }
    return { kind: 'next', submitted, name: submitted === null ? 'Next PR' : prName(submitted, codeHost) }
  }
  const read = reads.find((r) => r.n === address.n)
  // `prByAddress` named a PR the project's own read did not return: nothing to show, and nothing to redirect to.
  if (read === undefined) return { kind: 'none' }
  if ('error' in read) return { kind: 'failed', error: read.error }
  const pr = read.pr
  if (view === 'n' && address.alsoN !== undefined) {
    // The older PR a host number shadows, asked for by its own `n`: shown, never redirected.
    const older = reads.find((r) => r.n === address.alsoN)
    if (older !== undefined && 'error' in older) return { kind: 'failed', error: older.error }
    if (older !== undefined && String(prAddress(older.pr, codeHost)) === typed) {
      return { kind: 'render', pr: older.pr, alsoMeant: null, alsoMeantError: null, name: prName(older.pr, codeHost) }
    }
  }
  if (String(prAddress(pr, codeHost)) !== typed) return { kind: 'redirect', to: prLink(project, pr, codeHost).href }
  const also = address.alsoN === undefined ? undefined : reads.find((r) => r.n === address.alsoN)
  return {
    kind: 'render',
    pr,
    alsoMeant: also !== undefined && 'pr' in also ? also.pr : null,
    alsoMeantError: also !== undefined && 'error' in also ? also.error : null,
    name: prName(pr, codeHost),
  }
}

/** One sentence under a page's header: words, then (optionally) a PR by name with its address. */
export interface PrLine {
  readonly lead: string
  readonly link: { readonly name: string; readonly href: string } | null
  readonly tail: string
}

/** *This address used to mean …*: the other PR a number named before the code host gave this one its own. */
export function alsoMeantLine(project: string, other: PrState, codeHost: CodeHost): PrLine {
  const { name, href } = prLink(project, other, codeHost)
  // A PR whose own address is shadowed by another PR's host number is reached by asking for its `n` exactly.
  const reachable = other.host !== null || prAddress(other, codeHost) === 'next'
  return {
    lead: 'This address used to mean',
    link: { name, href: reachable ? href : withView(href, 'n') },
    tail: '.',
  }
}

/** *This address used to mean …* where the other PR could not be read: said, never dropped. */
export const alsoMeantUnreadLine = (error: string): PrLine => ({
  lead: 'This address used to mean a PR that could not be read:',
  link: null,
  tail: error,
})

/**
 * The line under the PR being submitted: Next PR is what `/pr/next` would show were nothing submitted, and it is linked
 * (`?view=draft`) because the plain address is the submission.
 */
export const nextPrLine = (project: string, gathering: number | null): PrLine => ({
  lead: 'Beside it:',
  link: { name: 'Next PR', href: withView(prPath(project, 'next'), 'draft') },
  tail:
    gathering === null
      ? ' · its tickets could not be read'
      : gathering === 0
        ? ' · nothing in it yet'
        : ` · ${gathering} ${gathering === 1 ? 'ticket' : 'tickets'} gathering`,
})

/** Whether this later PR's own stream records a ticket that `pr` handed back (`PrDraftTicketAdded.from`): history, which a freeze does not erase. */
export const tookTicketsFrom = (pr: PrState, laterEvents: readonly Envelope[]): boolean =>
  pr.n !== null &&
  laterEvents.some((e) => e.type === 'PrDraftTicketAdded' && (e.data as { from?: number | null }).from === pr.n)

/** The PR that took a closed PR's tickets: found, none, or why it could not be looked for. */
export interface HandedTo {
  readonly pr: PrState | null
  readonly unread: string | null
}

/** The closed page's line: how it ended, and the PR that took its tickets. `[]` for a PR that is not closed. */
export function closedLines(
  project: string,
  pr: PrState,
  events: readonly Envelope[],
  prs: readonly PrState[],
  handed: HandedTo,
  codeHost: CodeHost,
): PrLine[] {
  if (pr.status !== 'closed') return []
  const how = wentBackBeforeClose(events)
    ? 'closed · went back to the draft'
    : codeHost === 'github'
      ? 'closed on GitHub'
      : 'closed'
  if (handed.pr === null) {
    return handed.unread === null
      ? [{ lead: how, link: null, tail: '' }]
      : [
          { lead: how, link: null, tail: '' },
          { lead: 'Where its tickets went could not be read:', link: null, tail: handed.unread },
        ]
  }
  const link = prLink(project, handed.pr, codeHost)
  // A draft shares `/pr/next` with a PR being submitted, which holds it: the draft is asked for by `?view=draft`.
  const shadowed = handed.pr.status === 'draft' && submittedOf(prs, codeHost) !== null
  return [
    {
      lead: `${how} · its tickets went to`,
      link: shadowed ? { ...link, href: withView(link.href, 'draft') } : link,
      tail: '',
    },
  ]
}
