/**
 * The 404 page (#1565): Next's default is a dead end, so this one names the projects there are, each a link home.
 * Next passes no params to a not-found boundary, so it cannot name the address that missed. A failed read is a
 * sentence here and never a throw — an error from this boundary would replace the 404 with the error page.
 */
import Link from 'next/link'
import { connection } from 'next/server'

import { readRegistered } from '@/lib/locks.ts'
import { homePath } from '@/lib/paths'

export default async function NotFound() {
  // The registry is the machine's at request time; without this the page is prerendered at build time with whatever
  // the build saw, so a release built with no store would serve 'could not be read' forever.
  await connection()
  const names = await readRegistered().then(
    (projects) => projects.map((p) => p.project).filter((p): p is string => p !== null),
    () => null,
  )
  return (
    <main>
      <p>Not found.</p>
      {names === null ? (
        <p>The list of projects could not be read.</p>
      ) : names.length === 0 ? (
        <p>No project is registered on this machine.</p>
      ) : (
        <>
          <p>The projects on this machine are:</p>
          <ul>
            {names.map((name) => (
              <li key={name}>
                <Link href={homePath(name)}>{name}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
