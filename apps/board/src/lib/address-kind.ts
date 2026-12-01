/**
 * What a `/p/<project>/…` address asked for (#1574), read back from the pathname `proxy.ts` forwards, so the not-found
 * page can name the object that missed. Pure: no IO. It calls `ticketIdOf` and `attemptOfSegment` rather than copying
 * their tests, so this parser and the pages cannot disagree about what parses. It is its own file, and not
 * `address.ts`, because the proxy imports that one and must not pull `@lingtai/domain` into its bundle.
 */
import { projectNamed } from './address.ts'
import { ticketIdOf } from './paths.ts'
import { attemptOfSegment, attemptOfQuery } from './tabs.ts'

export type AddressKind =
  | { kind: 'ticket-number'; project: string }
  | { kind: 'attempt-segment'; project: string; n: number }
  | { kind: 'attempt'; project: string; n: number; attempt: number }
  | { kind: 'sandbox'; project: string; n: number; attempt: number | null }
  | { kind: 'ticket'; project: string; n: number }
  | { kind: 'other'; project: string }

/** The kind of address `pathname` (and its `search`, for the sandbox's `?attempt=`) is, or null outside `/p/<project>`. */
export function addressKind(pathname: string | null, search: string | null = null): AddressKind | null {
  const project = projectNamed(pathname)
  if (project === undefined || pathname === null) return null
  const [, , rawProject = '', view, segment, tab, extra, ...rest] = pathname.split('/')
  if (view !== 'ticket' || segment === undefined || segment === '') return { kind: 'other', project }
  if (ticketIdOf(rawProject, segment) === null) return { kind: 'ticket-number', project }
  const n = Number(segment)
  if (tab === undefined || tab === '' || (tab === 'history' && extra === undefined))
    return { kind: 'ticket', project, n }
  if (tab === 'sandbox' && extra === undefined) {
    const asked = new URLSearchParams(search ?? '').get('attempt')
    return { kind: 'sandbox', project, n, attempt: attemptOfQuery(asked ?? undefined) }
  }
  if (tab === 'attempt' && extra !== undefined && rest.length === 0) {
    const attempt = attemptOfSegment(extra)
    return attempt === null ? { kind: 'attempt-segment', project, n } : { kind: 'attempt', project, n, attempt }
  }
  return { kind: 'other', project }
}
