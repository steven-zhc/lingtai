/**
 * The address a not-found page names (#1573): `proxy.ts` passes the request's pathname on as this header, since Next
 * hands a not-found boundary no params. Pure, with no import, so the proxy and the page share it.
 */
export const PATH_HEADER = 'x-lingtai-path'

/** The decoded project in `/p/<project>/…`, or `undefined` when there is none or it does not decode. */
export function projectNamed(pathname: string | null): string | undefined {
  const raw = /^\/p\/([^/]+)/.exec(pathname ?? '')?.[1]
  if (raw === undefined) return undefined
  try {
    return decodeURIComponent(raw)
  } catch {
    return undefined
  }
}

/** The request's query string (with its `?`), forwarded beside the path: the sandbox names its attempt in `?attempt=`. */
export const SEARCH_HEADER = 'x-lingtai-search'
