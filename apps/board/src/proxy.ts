/**
 * Three answers. A bare `/` with a remembered project is answered **307** to that
 * project's home (#1435): the memory changes, so it must never be cached. A
 * `project` parameter on `/`, `/landed` or `/backlog` is an old address and is
 * answered **404**, never served and never redirected (#1501). **This file never
 * writes the cookie**: only `rememberProject`, on a person's click, does.
 *
 * Under `/p/…` it passes the pathname on as a request header (#1573), so the not-found page can name the address that
 * missed, and answers the two ticket routes #1653 deleted with **307** to where their content went: `…/history` is the
 * ticket page with the whole ticket open (`?whole=1`, or `?events=1` where it said so) and `…/sandbox?attempt=k` is
 * that attempt with its Recipe open (`?recipe=1`). 307 and not 308, because those targets move again (#1654) and a
 * cached permanent redirect would hold the old one. No IO, and the `project` parameter is only an old address on the
 * three paths above.
 */
import { NextResponse, type NextRequest } from 'next/server'

import { PATH_HEADER, SEARCH_HEADER } from './lib/address.ts'
import { homeRedirect, rememberedProject } from './lib/remember.ts'

const OLD_PATHS = new Set(['/', '/landed', '/backlog'])

/** `/p/<project>/ticket/<n>/history|sandbox`: the two routes whose tabs became panels (#1653). */
const OLD_TICKET_TAB = /^(\/p\/[^/]+\/ticket\/[^/]+)\/(history|sandbox)\/?$/

/** Where an old `…/history` or `…/sandbox` address went, or null for any other. The target is relative to the request. */
export function movedTicketTab(pathname: string, searchParams: URLSearchParams): string | null {
  const [, ticket, tab] = OLD_TICKET_TAB.exec(pathname) ?? []
  if (ticket === undefined) return null
  if (tab === 'history') return `${ticket}?${searchParams.get('events') === '1' ? 'events' : 'whole'}=1`
  const attempt = /^[1-9]\d*$/.test(searchParams.get('attempt') ?? '') ? searchParams.get('attempt') : null
  return `${attempt === null ? ticket : `${ticket}/attempt/${attempt}`}?recipe=1`
}

export function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl
  if (OLD_PATHS.has(pathname) && searchParams.has('project')) return new NextResponse(null, { status: 404 })
  const moved = movedTicketTab(pathname, searchParams)
  if (moved !== null) return NextResponse.redirect(new URL(moved, request.url), 307)
  if (pathname !== '/') {
    // On the request, not the response: a header on the response is not what `headers()` reads in the page.
    const forwarded = new Headers(request.headers)
    forwarded.set(PATH_HEADER, pathname)
    forwarded.set(SEARCH_HEADER, search)
    return NextResponse.next({ request: { headers: forwarded } })
  }
  const target = homeRedirect(searchParams, rememberedProject(request.headers.get('cookie')))
  return target === null ? NextResponse.next() : NextResponse.redirect(new URL(target, request.url), 307)
}

export const config = {
  matcher: ['/', '/landed', '/backlog', '/p/:path*'],
}
