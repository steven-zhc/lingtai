import { headers } from 'next/headers'
/**
 * The 404 page (#1565, #1573): Next's default is a dead end, so this one names the address that missed and the projects
 * there are, each a link home. Next passes no params to a not-found boundary; `proxy.ts` passes the pathname on as a
 * request header and this reads it. A failed read is a sentence here and never a throw — an error from this boundary
 * would replace the 404 with the error page.
 */
import Link from 'next/link'
import { connection } from 'next/server'

import { readRegistered } from '@/lib/locks.ts'
import { homePath } from '@/lib/paths'
import { ALL_PARAM } from '@/lib/remember'

import { PATH_HEADER, projectNamed } from '../lib/address.ts'
import { Bar } from './bar.tsx'
import { ErrorPage } from './error-page.tsx'
import { ProjectLink } from './project-link.tsx'

export default async function NotFound() {
  // The registry is the machine's at request time; without this the page is prerendered at build time with whatever
  // the build saw, so a release built with no store would serve 'could not be read' forever.
  await connection()
  const address = (await headers()).get(PATH_HEADER)
  const named = projectNamed(address)
  const names = await readRegistered().then(
    (projects) => projects.map((p) => p.project).filter((p): p is string => p !== null),
    () => null,
  )
  // A name that is registered is a known project: the miss is an object in it, which wears the object's own wording.
  const title =
    named === undefined || names?.includes(named) === true ? 'Nothing at this address' : `No project called ${named}`
  return (
    <>
      <Bar project={undefined} />
      <ErrorPage
        kind={404}
        title={title}
        explanation={
          names === null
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
          <ProjectLink className="btn pri" href={`${homePath(undefined)}?${ALL_PARAM}`} choice={undefined}>
            All projects
          </ProjectLink>
        }
        help={
          names === null || names.length === 0 ? (
            <p>Add a repository to give the board something to show.</p>
          ) : (
            <ul>
              {names.map((name) => (
                <li key={name}>
                  <Link href={homePath(name)}>{name}</Link>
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
