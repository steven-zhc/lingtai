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

export type KeyAction = 'prev' | 'next' | 'close'

/** What a key does while the overlay is open; `null` is a key it leaves to the browser. */
export function keyAction(key: string): KeyAction | null {
  if (key === 'ArrowLeft') return 'prev'
  if (key === 'ArrowRight') return 'next'
  if (key === 'Escape') return 'close'
  return null
}

/** The overlay. The close button sits inside the image's own wrapper, so it is at the image's corner whatever the caption. */
export function Lightbox({ image, onClose }: { image: { href: string; caption: string }; onClose: () => void }) {
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={image.caption} onClick={() => onClose()}>
      <figure onClick={(e) => e.stopPropagation()}>
        <div className="shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.href} alt={image.caption} />
          {/* The first stop for the keyboard: the dialog renders after the whole page. */}
          <button type="button" className="btn sm close" aria-label="close" autoFocus onClick={() => onClose()}>
            ×
          </button>
        </div>
        <figcaption>{image.caption}</figcaption>
      </figure>
    </div>
  )
}

export function UseCaseRow({ rows }: { rows: readonly StepRow[] }) {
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
      const action = keyAction(e.key)
      if (action === 'prev') move(-1)
      else if (action === 'next') move(1)
      else if (action === 'close') setOpen(null)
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
      </ol>
      {shown === null || shown === undefined ? null : <Lightbox image={shown} onClose={() => setOpen(null)} />}
    </>
  )
}
