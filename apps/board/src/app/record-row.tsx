'use client'

/**
 * This attempt's record, as one row (#1655, 0118 §2): Changes, Prompt, Recipe,
 * Run log and Events, one open at a time, its body beneath the row.
 *
 * **Only the open entry's body is rendered.** The server hands every body in as
 * an element, but an element nobody renders runs nothing: the diff stays behind
 * `RunDiff`'s button and the run log's follower is never mounted until its entry
 * is chosen. *Opening is the only thing that reads.*
 *
 * **The client graph is the #230 trap.** This file imports nothing but `react`:
 * its facts arrive as strings, already worded, so no server-only module can
 * reach a `'use client'` graph through it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

export interface RecordEntry {
  key: string
  name: string
  /** One mono fact, already worded. */
  fact: string
  factTitle?: string
  /** Null draws the entry as plain text: there is nothing to open. */
  body: ReactNode | null
}

export function AttemptRecord({
  entries,
  initial,
  openWhen = null,
}: {
  entries: RecordEntry[]
  /** The entry open at first paint. */
  initial: string | null
  /** An entry to open when this becomes non-null after mount (a run going live); nothing ever closes it but the reader. */
  openWhen?: string | null
}) {
  const [open, setOpen] = useState<string | null>(initial)
  const seen = useRef(openWhen)
  useEffect(() => {
    if (openWhen !== null && seen.current === null) setOpen(openWhen)
    seen.current = openWhen
  }, [openWhen])

  const shown = entries.find((e) => e.key === open && e.body !== null)

  return (
    <div className="arecord">
      <div className="rec-tabs">
        <span className="lbl">This attempt&apos;s record</span>
        {entries.map((e) => {
          const label = (
            <>
              <b>{e.name}</b>
              <small title={e.factTitle}>{e.fact}</small>
            </>
          )
          return e.body === null ? (
            <span key={e.key} className="rec-entry plain">
              {label}
            </span>
          ) : (
            <button
              key={e.key}
              type="button"
              className="rec-entry"
              aria-expanded={open === e.key}
              onClick={() => setOpen(open === e.key ? null : e.key)}
            >
              {label}
            </button>
          )
        })}
      </div>
      {shown === undefined ? null : (
        <div className="rec-body" data-entry={shown.key}>
          {shown.body}
        </div>
      )}
    </div>
  )
}
