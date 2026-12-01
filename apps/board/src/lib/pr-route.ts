/**
 * What `/p/<project>/pr/<typed>` shows (ADR 0131 §10, #1588): decided here, from what `prByAddress` answered and the project's
 * PRs, so a unit test reaches every row without rendering a page. Pure: no store, no `next/*`.
 *
 * **A redirect happens if and only if the PR's own address is not what was typed.** Matching by `n` is not the rule: a PR
 * opened with `host: 'none'` on a GitHub project matches only by `n`, and its own address *is* `n`, so redirecting it would
 * send it to itself. Comparing against `prAddress` makes a loop impossible by construction.
 */
import { type CodeHost, type Envelope, type PrState, prAddress, prName, wentBackBeforeClose } from '@lingtai/domain'

import { prLink } from './paths.ts'

/** What `prByAddress` answered (`@lingtai/project`'s `PrAddress`, restated so this file stays free of the store). */
export type Addressed =
  | { readonly kind: 'pr'; readonly n: number; readonly by: 'host' | 'n'; readonly alsoN?: number }
  | { readonly kind: 'next' }
  | { readonly kind: 'none' }

export type Route =
  /** Render this PR; `alsoMeant` is the PR this address used to mean (both matched: the host wins). */
  | { readonly kind: 'render'; readonly pr: PrState; readonly alsoMeant: PrState | null; readonly name: string }
  /** The `next` address: the PR being submitted when there is one, else the draft. */
  | { readonly kind: 'next'; readonly submitted: PrState | null; readonly name: string }
  | { readonly kind: 'redirect'; readonly to: string }
  | { readonly kind: 'none' }

/** The one submitted PR a GitHub project has that is not yet opened: it lives at the `next` address beside the draft. */
export const submittedOf = (prs: readonly PrState[], codeHost: CodeHost): PrState | null =>
  prs.find((pr) => pr.status !== 'draft' && prAddress(pr, codeHost) === 'next') ?? null

export function routeOf(
  project: string,
  typed: string,
  address: Addressed,
  prs: readonly PrState[],
  codeHost: CodeHost,
): Route {
  if (address.kind === 'none') return { kind: 'none' }
  if (address.kind === 'next') {
    const submitted = submittedOf(prs, codeHost)
    return { kind: 'next', submitted, name: submitted === null ? 'Next PR' : prName(submitted, codeHost) }
  }
  const pr = prs.find((p) => p.n === address.n)
  // `prByAddress` named a PR the project's own read did not return: nothing to show, and nothing to redirect to.
  if (pr === undefined) return { kind: 'none' }
  if (String(prAddress(pr, codeHost)) !== typed) return { kind: 'redirect', to: prLink(project, pr, codeHost).href }
  const also = address.alsoN === undefined ? null : (prs.find((p) => p.n === address.alsoN) ?? null)
  return { kind: 'render', pr, alsoMeant: also, name: prName(pr, codeHost) }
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
  // A PR whose own address resolves to the other PR has none of its own: it is named, not linked.
  const reachable = other.host !== null || prAddress(other, codeHost) === 'next'
  return {
    lead: 'This address used to mean',
    link: reachable ? { name, href } : null,
    tail: reachable ? '.' : ` (${name}).`,
  }
}

/** The line under the PR being submitted: Next PR is this very page's sibling, so it is said and not linked. */
export const nextPrLine = (gathering: number | null): PrLine => ({
  lead:
    gathering === null
      ? 'Next PR · its tickets could not be read'
      : gathering === 0
        ? 'Next PR · nothing in it yet'
        : `Next PR · ${gathering} ${gathering === 1 ? 'ticket' : 'tickets'} gathering`,
  link: null,
  tail: '',
})

/** The later PRs whose draft holds a ticket this one handed back (`from`), in `n` order. Only the direct holder, and only while it gathers: once a PR freezes its tickets the reducer drops `from`. */
export function holdersOfHandedBack(pr: PrState, prs: readonly PrState[]): PrState[] {
  return prs.filter((p) => p.n !== null && pr.n !== null && p.n > pr.n && p.draft.some((t) => t.from === pr.n))
}

/** The closed page's line: how it ended, and the PR that took its tickets. `[]` for a PR that is not closed. */
export function closedLines(
  project: string,
  pr: PrState,
  events: readonly Envelope[],
  prs: readonly PrState[],
  codeHost: CodeHost,
): PrLine[] {
  if (pr.status !== 'closed') return []
  const how = wentBackBeforeClose(events)
    ? 'closed · went back to the draft'
    : codeHost === 'github'
      ? 'closed on GitHub'
      : 'closed'
  const holders = holdersOfHandedBack(pr, prs)
  if (holders.length === 0) return [{ lead: how, link: null, tail: '' }]
  return holders.map((h, i) => ({
    lead: i === 0 ? `${how} · its tickets went to` : 'and',
    link: prLink(project, h, codeHost),
    tail: '',
  }))
}
