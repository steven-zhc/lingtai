'use client'

/**
 * One use case's row of steps, and the lightbox its thumbnails open (#1961). The server draws every thumbnail as a link
 * to the full image, so the row works without JavaScript; this is the enhancement: a click opens the screenshot over the
 * page with the step's caption, `←`/`→` move within this use case, and Escape closes it.
 *
 * **Its whole import graph is React and `acceptance-view.ts`** (types only): nothing from `task.ts`, `acceptance-read.ts`
 * or `verify-io.ts`, since only the Next build after the merge would see a server module here (#230).
 */
import { useCallback, useEffect, useState } from 'react'

import type { StepRow } from '@/lib/acceptance-view'

export function UseCaseRow({ rows, hidden }: { rows: readonly StepRow[]; hidden: number }) {
  // The images, in step order: what the arrow keys walk.
  const images = rows.flatMap((r) =>
    r.kind === 'page' && r.href !== null ? [{ href: r.href, caption: r.caption }] : [],
  )
  const [open, setOpen] = useState<number | null>(null)
  const move = useCallback(
    (by: number) => setOpen((i) => (i === null ? null : Math.min(images.length - 1, Math.max(0, i + by)))),
    [images.length],
  )
  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') move(-1)
      else if (e.key === 'ArrowRight') move(1)
      else if (e.key === 'Escape') setOpen(null)
      else return
      e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, move])

  const shown = open === null ? null : images[open]
  return (
    <>
      <ol className="ucrow">
        {rows.map((r, i) => {
          if (r.kind === 'seed')
            return (
              <li key={i} className={`seed ${r.mark}`}>
                <span className="mark" aria-hidden="true">
                  {r.mark === 'ok' ? '✓' : r.mark === 'failed' ? '✗' : '·'}
                </span>{' '}
                <span>given: {r.sentence}</span>
                {r.note === null ? null : <span className="why"> — {r.note}</span>}
              </li>
            )
          const at = r.href === null ? -1 : images.findIndex((x) => x.href === r.href)
          return (
            <li key={i} className={`step ${r.red ? 'red' : ''} ${r.frame}`}>
              {r.href === null ? (
                <span className="frame" role="img" aria-label={r.note ?? 'no screenshot'}>
                  {r.note ?? 'no screenshot'}
                </span>
              ) : (
                <a
                  className="thumb"
                  href={r.href}
                  onClick={(e) => {
                    // A modified click is the browser's own: a new tab, a download.
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                    e.preventDefault()
                    setOpen(at)
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.href} alt={r.caption} loading="lazy" />
                </a>
              )}
              <span className="cap">{r.caption}</span>
              {r.href !== null && r.note !== null && !r.red ? <span className="note">{r.note}</span> : null}
            </li>
          )
        })}
        {hidden > 0 ? <li className="more">{hidden} more steps not drawn</li> : null}
      </ol>
      {shown === null || shown === undefined ? null : (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={shown.caption}
          onClick={() => setOpen(null)}
        >
          <figure onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown.href} alt={shown.caption} />
            <figcaption>{shown.caption}</figcaption>
          </figure>
          <button type="button" className="close" aria-label="close" onClick={() => setOpen(null)}>
            ×
          </button>
        </div>
      )}
    </>
  )
}
