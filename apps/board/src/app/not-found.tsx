/**
 * The 404 page (#1565): Next's default is a dead end, so this one names the projects there are, each a link home.
 * Next passes no params to a not-found boundary, so it cannot name the address that missed. A failed read is a
 * sentence here and never a throw — an error from this boundary would replace the 404 with the error page.
 */
import Link from 'next/link'

import { readRegistered } from '@/lib/locks.ts'
import { homePath } from '@/lib/paths'

export default async function NotFound() {
  const names = await readRegistered().then(
    (projects) => projects.map((p) => p.project).filter((p): p is string => p !== null),
    () => null,
  )
  return (
    <main>
      <h1>Not found</h1>
      {names === null ? (
        <p>The list of projects could not be read.</p>
      ) : names.length === 0 ? (
        <p>No project is registered on this machine.</p>
      ) : (
        <>
          <p>This is not a project this machine knows. The projects there are:</p>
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
