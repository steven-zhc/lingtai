import { reduceTicket, ticketStream } from '@lingtai/domain'
import { eventStore } from '@lingtai/event-store'
import { headers } from 'next/headers'
/**
 * The 404 page (#1565, #1573): Next's default is a dead end, so this one names the address that missed and the projects
 * there are, each a link home. Next passes no params to a not-found boundary; `proxy.ts` passes the pathname on as a
 * request header and this reads it. A failed read is a sentence here and never a throw — an error from this boundary
 * would replace the 404 with the error page.
 *
 * Inside a registered project it says what the address asked for and what the log has (#1574): at most one read, the
 * ticket's own stream, and never GitHub (#113) — this file imports neither `lib/task.ts` nor `@lingtai/github`.
 */
import Link from 'next/link'
import { connection } from 'next/server'

import { readRegistered } from '@/lib/locks.ts'
import { attemptTabPath, homePath, sandboxTabPath, ticketPath } from '@/lib/paths'
import { ALL_PARAM } from '@/lib/remember'

import { type AddressKind, addressKind } from '../lib/address-kind.ts'
import { PATH_HEADER, projectNamed, SEARCH_HEADER } from '../lib/address.ts'
import { Bar } from './bar.tsx'
import { ErrorPage } from './error-page.tsx'
import { ProjectLink } from './project-link.tsx'

type Words = { title: string; explanation: string; primary: { href: string; label: string } }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The ticket's own stream, folded to the number of events and of claims (the attempts the tabs are numbered by). */
const readClaims = (project: string, n: number) =>
  eventStore.read(ticketStream(project, String(n))).then(
    (own) => ({ events: own.length, claims: reduceTicket(own).claims.length }),
    () => null,
  )

/** The title and the sentence for an address inside a known project, from the address and the one read. */
async function wordsFor(a: Exclude<AddressKind, { kind: 'other' }>): Promise<Words> {
  const tickets = { href: homePath(a.project), label: 'Tickets' }
  if (a.kind === 'ticket-number')
    return {
      title: 'No ticket at this address',
      explanation: 'Ticket numbers are whole numbers from 1.',
      primary: tickets,
    }
  const asked = a.kind === 'attempt' ? a.attempt : a.kind === 'sandbox' ? a.attempt : null
  const title =
    a.kind === 'attempt-segment'
      ? 'No attempt at this address'
      : asked !== null
        ? `${a.project} has no attempt ${asked} of ticket #${a.n}`
        : `Nothing on ticket #${a.n}`
  const log = await readClaims(a.project, a.n)
  const ticket = { href: ticketPath({ project: a.project, issue: a.n }), label: `Ticket #${a.n}` }
  if (log === null) return { title, explanation: 'The log could not be read.', primary: tickets }
  if (log.events === 0) return { title, explanation: `The log has nothing on ticket #${a.n}.`, primary: tickets }
  if (log.claims === 0) return { title, explanation: `Ticket #${a.n} has no attempts yet.`, primary: ticket }
  if (asked !== null && asked <= log.claims)
    return {
      title,
      explanation: `Attempt ${asked} has started since — open it.`,
      primary: { href: attemptTabPath({ project: a.project, issue: a.n }, asked), label: `Attempt ${asked}` },
    }
  const has = `Ticket #${a.n} has ${plural(log.claims, 'attempt')}.`
  const target = { project: a.project, issue: a.n }
  if (a.kind === 'sandbox' && asked === null)
    return { title, explanation: has, primary: { href: sandboxTabPath(target), label: 'Sandbox' } }
  return { title, explanation: has, primary: ticket }
}

export default async function NotFound() {
  // The registry is the machine's at request time; without this the page is prerendered at build time with whatever
  // the build saw, so a release built with no store would serve 'could not be read' forever.
  await connection()
  const seen = await headers()
  const address = seen.get(PATH_HEADER)
  const named = projectNamed(address)
  const kind = addressKind(address, seen.get(SEARCH_HEADER))
  const names = await readRegistered().then(
    (projects) => projects.map((p) => p.project).filter((p): p is string => p !== null),
    () => null,
  )
  // A name that is registered is a known project: the miss is an object in it, which wears the object's own wording.
  const known = named !== undefined && names?.includes(named) === true
  const words = known && kind !== null && kind.kind !== 'other' ? await wordsFor(kind) : null
  const title =
    words?.title ?? (named === undefined || known ? 'Nothing at this address' : `No project called ${named}`)
  return (
    <>
      <Bar project={undefined} />
      <ErrorPage
        kind={404}
        title={title}
        explanation={
          words !== null
            ? words.explanation
            : names === null
              ? 'The list of projects could not be read.'
              : names.length === 0
                ? 'No project is registered on this machine.'
                : 'The projects on this machine are below.'
        }
        secondary={
          <Link className="btn" href="/setup">
            Add a repository
          </Link>
        }
        primary={
          words !== null ? (
            <Link className="btn pri" href={words.primary.href}>
              {words.primary.label}
            </Link>
          ) : (
            <ProjectLink className="btn pri" href={`${homePath(undefined)}?${ALL_PARAM}`} choice={undefined}>
              All projects
            </ProjectLink>
          )
        }
        help={
          names === null || names.length === 0 ? (
            <p>Add a repository to give the board something to show.</p>
          ) : (
            <ul>
              {names.map((name) => (
                <li key={name}>
                  <ProjectLink href={homePath(name)} choice={name}>
                    {name}
                  </ProjectLink>
                </li>
              ))}
            </ul>
          )
        }
        facts={address ?? 'address not seen'}
      />
    </>
  )
}
