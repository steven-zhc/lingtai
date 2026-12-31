'use client'
/**
 * The footer's one tip (#1992). It is picked after mount, never while rendering,
 * so the server's markup carries none and the browser's cannot differ from it; and
 * it is picked again only when the path changes — `router.refresh()` keeps a
 * client component's state, so a refresh keeps the tip. No timer, no carousel.
 * Imports `react`, `next/navigation` and `@/lib/tips` only.
 */
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'

import { kindOf, nextTip, pickTip, type Held, type Part } from '@/lib/tips'

const has = (selector: string): boolean => document.querySelector(selector) !== null

export function renderParts(parts: readonly Part[]) {
  return parts.map((p, i) =>
    typeof p === 'string' ? (
      p
    ) : 'kbd' in p ? (
      <kbd key={i}>{p.kbd}</kbd>
    ) : (
      <span key={i}>
        <kbd className="k-mac">{p.kbd2[0]}</kbd>
        <kbd className="k-pc">{p.kbd2[1]}</kbd>
      </span>
    ),
  )
}

export function FooterTip() {
  const path = usePathname() ?? ''
  const [held, setHeld] = useState<Held | null>(null)
  useEffect(() => {
    setHeld((h) => nextTip(h, path, () => pickTip(kindOf(path), has, Math.random)))
  }, [path])
  const tip = held?.tip ?? null
  if (tip === null) return null
  return (
    <span className="tip">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" />
      </svg>
      <span>{renderParts(tip.parts)}</span>
    </span>
  )
}
