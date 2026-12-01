/**
 * Three answers. A bare `/` with a remembered project is answered **307** to that
 * project's home (#1435): the memory changes, so it must never be cached. A
 * `project` parameter on `/`, `/landed` or `/backlog` is an old address and is
 * answered **404**, never served and never redirected (#1501). **This file never
 * writes the cookie**: only `rememberProject`, on a person's click, does.
 *
 * Under `/p/…` it does no more than pass the pathname on as a request header (#1573), so the not-found page can name the
 * address that missed. No IO, and the `project` parameter is only an old address on the three paths above.
 */
import { NextResponse, type NextRequest } from 'next/server'

import { PATH_HEADER, SEARCH_HEADER } from './lib/address.ts'
import { homeRedirect, rememberedProject } from './lib/remember.ts'

const OLD_PATHS = new Set(['/', '/landed', '/backlog'])

export function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl
  if (OLD_PATHS.has(pathname) && searchParams.has('project')) return new NextResponse(null, { status: 404 })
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
