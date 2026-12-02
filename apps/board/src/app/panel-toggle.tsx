'use client'

/**
 * The link that opens one of the right column's two panels — *The whole ticket* and the ticket's events (#1653) — or
 * closes it. A panel is a parallel-route slot that reads only when its parameter is in the URL (`?whole=1`,
 * `?events=1`), so opening is a navigation: the link adds or removes its one parameter and keeps the rest, and it works
 * without JavaScript because the hooks render on the server. Never a `<details>`, which would open with nothing read.
 */
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import type { ReactNode } from 'react'

export type Panel = 'whole' | 'events'

export function PanelToggle({
  panel,
  base,
  children,
  fact = null,
  className,
}: {
  panel: Panel
  /** The ticket page's own path, for where the router has none to give (a render outside the app). */
  base: string
  children: ReactNode
  /** What the panel holds, in a figure — the events' count. */
  fact?: string | null
  className?: string
}) {
  const path = usePathname() ?? base
  const params = new URLSearchParams(useSearchParams()?.toString() ?? '')
  const open = params.get(panel) === '1'
  if (open) params.delete(panel)
  else params.set(panel, '1')
  const query = params.toString()
  return (
    <Link
      href={query === '' ? path : `${path}?${query}`}
      scroll={false}
      className={className}
      aria-expanded={open}
      data-panel={panel}
    >
      {children}
      {fact === null ? null : <span className="hdocsize">{fact}</span>}
    </Link>
  )
}
