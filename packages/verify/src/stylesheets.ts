/**
 * Which stylesheet of a document did not load (#2004). Free of Playwright: `playwright.ts` feeds plain events in, so the
 * rule is tested without a browser. A stylesheet did not load when its request failed, its final status is 400 or more,
 * or its content type is given and is not `text/css`. A redirect is followed and counts under the address first asked
 * for; a 304 is a success; a later success for the same address clears an earlier failure; one still in flight is not a
 * failure.
 */

/** What became of one request, in the order they settled. `first` is the address first asked for. */
export interface StyleRequest {
  readonly first: string
  readonly outcome: 'ok' | 'failed' | 'pending'
}

/** The statuses Chromium follows; a 300, 304, 305 or 306 is an answer with a body, whatever else it carries. */
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308])

/** A redirect hop is one of those statuses that names where to go: without `Location` it is an answer. */
const isRedirectHop = (status: number, location: string | undefined): boolean =>
  REDIRECT_STATUSES.has(status) && (location ?? '') !== ''

/** Whether a response settles a stylesheet request as loaded: a redirect hop is not an answer yet (pending). */
export function responseOutcome(
  status: number,
  contentType: string | undefined,
  location?: string,
): 'ok' | 'failed' | 'pending' {
  if (isRedirectHop(status, location)) return 'pending'
  if (status >= 400) return 'failed'
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  return type !== '' && type !== 'text/css' ? 'failed' : 'ok'
}

/**
 * Whether the response to a main-frame navigation request replaces the document on display. A redirect hop (301, 302, 303, 307 or 308 with a `Location`) is not the
 * answer yet; a 204 or 205 and a download (`content-disposition: attachment`) leave the current document where it is.
 */
export function replacesDocument(status: number, headers: Readonly<Record<string, string>>): boolean {
  if (status === 204 || status === 205) return false
  if (isRedirectHop(status, headers['location'])) return false
  return !/^\s*attachment/i.test(headers['content-disposition'] ?? '')
}

const bare = (url: string): string => url.split('#')[0] ?? url

const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * The first stylesheet in `uses` (the page's order) that did not load, one from another server before the application's own.
 * `requests` is in the order the requests settled; the last settled one of an address decides.
 */
export function unstyledOf(
  requests: readonly StyleRequest[],
  uses: readonly string[],
  origin: string,
): { url: string; own: boolean } | null {
  const last = new Map<string, boolean>()
  for (const r of requests) if (r.outcome !== 'pending') last.set(r.first, r.outcome === 'failed')
  let ownFailure: string | null = null
  for (const use of uses) {
    const url = bare(use)
    if (last.get(url) !== true) continue
    if (originOf(url) !== origin) return { url, own: false }
    ownFailure ??= url
  }
  return ownFailure === null ? null : { url: ownFailure, own: true }
}

/**
 * Keeps what became of each stylesheet request by the page and the document that made it. `P` is an opaque page, `R` an
 * opaque request (Playwright's own object, one per redirect hop). A document is a navigation response of the page's main
 * frame that replaces the one on display (not a 204, a redirect hop or a download); a change of address inside one is not one.
 */
export interface StyleRecorder<P, R> {
  request(page: P, req: R, url: string, redirectedFrom: R | null): void
  response(req: R, status: number, contentType: string | undefined, location?: string): void
  failed(req: R): void
  /** The main frame of `page` got the response to a navigation: a new document. */
  navigated(page: P): void
  /** The document number of `page` now. */
  document(page: P): number
  /** The requests of `page`'s current document, in the order they settled. */
  requests(page: P): StyleRequest[]
}

export function styleRecorder<P, R>(): StyleRecorder<P, R> {
  interface Rec {
    page: P
    doc: number
    first: string
    outcome: 'ok' | 'failed' | 'pending'
    seq: number
  }
  const docs = new Map<P, number>()
  const recs = new Map<R, Rec>()
  let seq = 0
  const settle = (req: R, outcome: 'ok' | 'failed' | 'pending'): void => {
    const r = recs.get(req)
    if (r === undefined) return
    r.outcome = outcome
    if (outcome !== 'pending') r.seq = ++seq
  }
  return {
    request: (page, req, url, redirectedFrom) => {
      const from = redirectedFrom === null ? undefined : recs.get(redirectedFrom)
      recs.set(req, { page, doc: docs.get(page) ?? 0, first: from?.first ?? url, outcome: 'pending', seq: 0 })
    },
    response: (req, status, contentType, location) => settle(req, responseOutcome(status, contentType, location)),
    failed: (req) => settle(req, 'failed'),
    navigated: (page) => {
      const n = (docs.get(page) ?? 0) + 1
      docs.set(page, n)
      for (const [k, r] of recs) if (r.page === page && r.doc < n) recs.delete(k)
    },
    document: (page) => docs.get(page) ?? 0,
    requests: (page) => {
      const n = docs.get(page) ?? 0
      return [...recs.values()]
        .filter((r) => r.page === page && r.doc === n)
        .sort((a, b) => a.seq - b.seq)
        .map((r) => ({ first: r.first, outcome: r.outcome }))
    },
  }
}
