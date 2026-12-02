import type { Part } from '@/lib/home-copy'

/**
 * A sentence with markup inside it, drawn from a dictionary's `Part`s (#1662).
 *
 * No `'use client'`, no hook and nothing server-only: the words say where the markup sits and the class
 * stays here, so a translation cannot move a class name or a link. Never `dangerouslySetInnerHTML`.
 */
export function Rich({ parts }: { parts: readonly Part[] }) {
  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === 'string') return part
        if ('b' in part) return <b key={i}>{part.b}</b>
        if ('code' in part) return <code key={i}>{part.code}</code>
        if ('em' in part) return <em key={i}>{part.em}</em>
        if ('accent' in part)
          return (
            <span key={i} className="accent">
              {part.accent}
            </span>
          )
        if ('p' in part)
          return (
            <span key={i} className="p">
              {part.p}
            </span>
          )
        if ('bad' in part)
          return (
            <span key={i} className="bad">
              {part.bad}
            </span>
          )
        if ('ok' in part)
          return (
            <span key={i} className="ok">
              {part.ok}
            </span>
          )
        return (
          <span key={i} className="dim">
            {part.dim}
          </span>
        )
      })}
    </>
  )
}
