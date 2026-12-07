/**
 * `/ingest/*` → PostHog (US cloud), same origin, so a list that blocks
 * `posthog.com` does not apply.
 *
 * `next.config.ts` says "there is no server at the other end of a request", and
 * that still holds for every page: this forwards bytes and no page queries it.
 * Kept free of imports from `src/` because wrangler bundles this file alone.
 */
const API = 'us.i.posthog.com'
const ASSETS = 'us-assets.i.posthog.com'

/** `/ingest/static/x?y` → the assets host; anything else under `/ingest/` → the API host. */
export function upstreamOf(url: URL): URL {
  const rest = url.pathname.replace(/^\/ingest/, '') || '/'
  const target = new URL(url.toString())
  target.protocol = 'https:'
  target.port = ''
  target.hostname = rest.startsWith('/static/') ? ASSETS : API
  target.pathname = rest
  return target
}

export const onRequest = async ({ request }: { request: Request }): Promise<Response> => {
  const upstream = upstreamOf(new URL(request.url))
  const headers = new Headers(request.headers)
  headers.set('host', upstream.hostname)
  // PostHog's cookieless hash includes the IP; without this every visitor behind
  // Cloudflare's egress hashes together.
  const visitor = request.headers.get('cf-connecting-ip')
  if (visitor !== null) headers.set('x-forwarded-for', visitor)
  headers.delete('cookie')
  try {
    return await fetch(upstream, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
    })
  } catch {
    return new Response(null, { status: 502 })
  }
}
