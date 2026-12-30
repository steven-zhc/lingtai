'use client'

/**
 * One use case's row of steps, and the lightbox its thumbnails open (#1961). The server draws every thumbnail as a link
 * to the full image, so the row works without JavaScript; this is the enhancement: a click opens the screenshot over the
 * page with the step's caption, `←`/`→` move within this use case, and Escape closes it.
 *
 * **Its whole import graph is React and `acceptance-view.ts`** (a type and one pure function) and `marks-layer.tsx`: nothing from `task.ts`, `acceptance-read.ts`
 * or `verify-io.ts`, since only the Next build after the merge would see a server module here (#230).
 */
import { useCallback, useEffect, useState } from 'react'

import {
  cropOf,
  fitOf,
  lightboxOfRows,
  zoomOf,
  type OpenImage,
  type StepMarks,
  type StepRow,
} from '@/lib/acceptance-view'

import { drawingOf, labelSides, MarksLayer, nextShown, toggleLabel, underOf } from './marks-layer'

export type KeyAction = 'prev' | 'next' | 'close'

/** What a key does while the overlay is open; `null` is a key it leaves to the browser. */
export function keyAction(key: string): KeyAction | null {
  if (key === 'ArrowLeft') return 'prev'
  if (key === 'ArrowRight') return 'next'
  if (key === 'Escape') return 'close'
  return null
}

/**
 * The overlay. The close button sits inside the image's own wrapper, so it is at the image's corner whatever the caption.
 * Where the step has marks, a line above the picture says *passed* or *failed* and the sentence, with the button that
 * hides them; where it has none the overlay is as #1961 left it. Stateless: whether the marks are shown is the caller's.
 */
export function Lightbox({
  image,
  onClose,
  shown = true,
  onToggle = () => {},
  scale = 1,
  onScale = () => {},
}: {
  image: { href: string; caption: string; pill?: 'passed' | 'failed' | 'not tested'; marks?: OpenImage['marks'] }
  onClose: () => void
  shown?: boolean
  onToggle?: () => void
  /** CSS pixels per picture pixel, as drawn: what a label's room is measured against. */
  scale?: number
  onScale?: (scale: number) => void
}) {
  const marks = image.marks ?? null
  const pill = image.pill ?? 'failed'
  const zoom = zoomOf(marks)
  const zoomLines = marks === null || zoom === null ? [] : drawingOf(marks).lines
  const sides = marks === null ? {} : labelSides(marks, scale)
  const under = marks === null ? [] : underOf(marks, sides)
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={image.caption} onClick={() => onClose()}>
      <figure onClick={(e) => e.stopPropagation()}>
        {marks === null ? null : (
          <div className="says">
            <span className={`pill ${pill === 'passed' ? 'green' : pill === 'failed' ? 'red' : 'muted'}`}>{pill}</span>
            <span className="sentence">{marks.says}</span>
            {marks.boxes.length === 0 ? null : (
              <button type="button" className="btn sm hide-marks" onClick={() => onToggle()}>
                {toggleLabel(shown)}
              </button>
            )}
          </div>
        )}
        <div className="shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image.href}
            alt={image.caption}
            onLoad={(e) => marks !== null && onScale(e.currentTarget.clientWidth / marks.picture.width)}
          />
          {marks === null ? null : (
            <MarksLayer marks={marks} tone={pill === 'passed' ? 'pass' : 'fail'} shown={shown} sides={sides} />
          )}
          {/* The first stop for the keyboard: the dialog renders after the whole page. */}
          <button type="button" className="btn sm close" aria-label="close" autoFocus onClick={() => onClose()}>
            ×
          </button>
        </div>
        {marks === null || zoom === null || !shown ? null : (
          <svg
            className="zoom"
            viewBox={`${zoom.left} ${zoom.top} ${zoom.width} ${zoom.height}`}
            width={zoom.width * 6}
            height={zoom.height * 6}
            role="img"
            aria-label={`enlarged: ${marks.says}`}
          >
            <image href={image.href} width={marks.picture.width} height={marks.picture.height} />
            {zoomLines.map((l, i) => (
              <line
                key={i}
                x1={l.x1}
                y1={l.y1}
                x2={l.x2}
                y2={l.y2}
                stroke={pill === 'passed' ? 'var(--pass)' : 'var(--fail)'}
                strokeWidth={1}
                strokeDasharray="3 2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
        )}
        {under.length === 0 || !shown ? null : (
          <ol className="under">
            {under.map((u) => (
              <li key={u.n}>
                {u.n} {u.text}
              </li>
            ))}
          </ol>
        )}
        <figcaption>{image.caption}</figcaption>
      </figure>
    </div>
  )
}

/** A thumbnail: the part of the picture round the marks, boxed, or the top left where there is nothing marked. */
export function Thumb({
  src,
  alt,
  marks,
  tone = 'fail',
}: {
  src: string
  alt: string
  marks: StepMarks | null
  tone?: 'pass' | 'fail'
}) {
  const crop = cropOf(marks)
  if (marks === null || crop === null)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} loading="lazy" />
  const { inner, img, scale } = fitOf(crop, marks.picture)
  return (
    <span className="crop" style={{ left: inner.left, top: inner.top, width: inner.width, height: inner.height }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        style={{ left: img.left, top: img.top, width: img.width, height: img.height }}
      />
      <svg viewBox={`${crop.left} ${crop.top} ${crop.width} ${crop.height}`} aria-hidden="true" data-scale={scale}>
        {marks.boxes.map((b, i) => (
          <rect
            key={i}
            x={b.left}
            y={b.top}
            width={b.right - b.left}
            height={b.bottom - b.top}
            fill="none"
            stroke={tone === 'pass' ? 'var(--pass)' : 'var(--fail)'}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </span>
  )
}

export function UseCaseRow({ rows }: { rows: readonly StepRow[] }) {
  // The images, in step order: what the arrow keys walk.
  const images = lightboxOfRows(rows)
  const [open, setOpen] = useState<number | null>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    if (open === null) return
    const onResize = () => {
      const img = document.querySelector<HTMLImageElement>('.lightbox .shot img')
      const w = images[open]?.marks?.picture.width
      if (img !== null && w !== undefined && img.clientWidth > 0) setScale(img.clientWidth / w)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open, images])
  // The picture whose marks are hidden: any other one opens with its marks shown.
  const [hidden, setHidden] = useState<number | null>(null)
  const marksShown = hidden === null || hidden !== open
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

  const current = open === null ? null : images[open]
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
          // The first picture of a row is its thumbnail's: the page before, for an act that has one.
          const at = images.findIndex((e) => e.row === i)
          const marks = at < 0 ? null : (images[at]?.marks ?? null)
          return (
            <li key={i} className={`step ${r.red ? 'red' : ''} ${r.frame}`}>
              {r.href === null ? (
                <span className="frame" role="img" aria-label={r.note ?? 'no screenshot'}>
                  {r.note ?? 'no screenshot'}
                </span>
              ) : (
                <a
                  className="thumb"
                  href={at < 0 ? r.href : (images[at]?.href ?? r.href)}
                  onClick={(e) => {
                    // A modified click is the browser's own: a new tab, a download.
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                    e.preventDefault()
                    setOpen(at)
                  }}
                >
                  <Thumb
                    src={at < 0 ? r.href : (images[at]?.href ?? r.href)}
                    alt={r.caption}
                    marks={marks}
                    tone={images[at]?.pill === 'passed' ? 'pass' : 'fail'}
                  />
                </a>
              )}
              <span className="cap">{marks === null || marks.boxes.length === 0 ? r.caption : marks.says}</span>
              {r.href !== null && r.note !== null && !r.red ? <span className="note">{r.note}</span> : null}
            </li>
          )
        })}
      </ol>
      {current === null || current === undefined ? null : (
        <Lightbox
          image={current}
          shown={marksShown}
          scale={scale}
          onScale={setScale}
          onToggle={() => setHidden(nextShown(marksShown) ? null : open)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
