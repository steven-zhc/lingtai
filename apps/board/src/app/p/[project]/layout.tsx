/**
 * One check for every page under `/p/<project>/…` (#1565): a name this machine does not know answers 404, so a typed or
 * stale address never draws a bar and columns for a project that is not there.
 *
 * Known is registered (`readRegistered`, the read the pages already share through `cache`) or on the board (a card
 * can outlive its project, so its home and backlog keep showing). `onBoardProjects` is not cached, so it is asked only
 * when the name is not registered. A read that fails renders the children: the page says what failed, and a failed read
 * is never a claim that the project does not exist. `notFound()` stays outside every `try` — it works by throwing, and a
 * `catch` around it would turn every unknown name back into a 200.
 */
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'

import { onBoardProjects } from '@/lib/board'
import { readRegistered } from '@/lib/locks.ts'

/** The registry is read per request; a prerendered layout would freeze the build's answer. */
export const dynamic = 'force-dynamic'

const decodeName = (raw: string): string | null => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

export default async function ProjectLayout({
  params,
  children,
}: {
  params: Promise<{ project: string }>
  children: ReactNode
}) {
  const raw = (await params).project
  // A name that does not decode is not this layout's to answer: the pages and the ticket layout (`ticketIdOf`) already
  // turn it into their own 404, so it renders the children unchanged.
  const name = decodeName(raw)
  if (name === null) return children
  const registered = await readRegistered().then(
    (projects) => projects.map((p) => p.project).filter((p): p is string => p !== null),
    () => null,
  )
  if (registered === null) return children
  if (registered.includes(name)) return children
  const onBoard = await onBoardProjects().then(
    (names) => names,
    () => null,
  )
  if (onBoard === null) return children
  if (!onBoard.includes(name)) notFound()
  return children
}
