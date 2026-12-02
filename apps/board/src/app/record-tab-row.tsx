'use client'

/**
 * The record's attempt stepper: `← Attempt N of M →`, the attempt's state, cost and time, and one chip per
 * attempt coloured by its outcome (0118 §2, #885, #1654). Every arrow and chip is a link to its own URL, so
 * each opens without JavaScript and a switch renders only the child segment.
 *
 * **The selection is read here, on the client.** The layout does not re-render on a soft navigation, so it
 * cannot know which attempt is open now; this reads it from the router and forms the chips and the arrows
 * from it (`stepperOf`). A `Bill` never enters this client graph: cost and time arrive already worded.
 */
import Link from 'next/link'
import { useSelectedLayoutSegments } from 'next/navigation'
import { useEffect } from 'react'

import { tabPath, ticketPanelPath, ticketPath } from '@/lib/paths'
import { attemptOfSegment, chipClass, stepperOf, tabOfFragment, type TabKey } from '@/lib/tabs'

export interface AttemptTabFact {
  attempt: number
  /** The outcome, in the board's word for it. */
  outcome: string
  /** The attempt's bill, already worded. */
  cost: string
  /** The attempt's duration, already worded; absent while it runs, since the receipt has none yet. */
  time?: string
  /** The ⓘ of `cost`: the figure, the breakdown, the model or `auto`, and the reason. Computed on the server. */
  costTitle?: string
}

/** The tab the router has selected; the default's key at `/p/<project>/ticket/<n>`. */
function selectedOf(segments: readonly string[] | null, fallback: TabKey | null): TabKey | null {
  const [kind, n] = segments ?? []
  const attempt = kind === 'attempt' && n !== undefined ? attemptOfSegment(n) : null
  return attempt === null ? fallback : { attempt }
}

export function AttemptStepper({
  taskId,
  attempts,
  fallback,
}: {
  taskId: string
  attempts: readonly AttemptTabFact[]
  /** The attempt `/p/<project>/ticket/<n>` itself shows — the same function the default page uses. */
  fallback: TabKey | null
}) {
  const selected = selectedOf(useSelectedLayoutSegments(), fallback)
  const { chosen, prev, next, shown, earlier, extra } = stepperOf({
    attempts: attempts.map((a) => a.attempt),
    selected,
  })
  const byNumber = new Map(attempts.map((a) => [a.attempt, a]))
  const now = chosen === null ? null : byNumber.get(chosen)!

  const chip = (n: number) => {
    const a = byNumber.get(n)!
    return (
      <Link
        key={n}
        href={tabPath(taskId, { attempt: n })}
        scroll={false}
        className={`chip ${chipClass(a.outcome)}`}
        title={`Attempt ${n} · ${a.outcome}`}
        aria-current={n === chosen ? 'page' : undefined}
      >
        {n}
      </Link>
    )
  }
  const arrow = (to: number | null, glyph: string, label: string) =>
    to === null ? (
      <span className="arr off" aria-disabled="true" aria-label={label}>
        {glyph}
      </span>
    ) : (
      <Link href={tabPath(taskId, { attempt: to })} scroll={false} className="arr" aria-label={label}>
        {glyph}
      </Link>
    )

  // One attempt, and it is the one open: a line, no controls.
  const lone = attempts.length === 1 && now !== null
  return (
    <nav className="stepper" aria-label="Attempts">
      {lone ? null : arrow(prev, '←', 'previous attempt')}
      {now === null ? null : (
        <>
          <span className="now">
            Attempt {now.attempt}
            {lone ? null : <span className="k"> of {attempts.length}</span>}
          </span>
          <span className={`what ${chipClass(now.outcome)}`}>{now.outcome}</span>
          <span className="k" title={now.costTitle}>
            {now.time ? `${now.cost} · ${now.time}` : now.cost}
          </span>
        </>
      )}
      {lone ? null : arrow(next, '→', 'next attempt')}
      {lone ? null : (
        <span className="chips">
          {earlier.length === 0 ? null : (
            <details className="earlier">
              <summary className="k">earlier ({earlier.length})</summary>
              <span className="earlierlist">{earlier.map(chip)}</span>
            </details>
          )}
          {extra === null ? null : chip(extra)}
          {shown.map(chip)}
        </span>
      )}
    </nav>
  )
}

/**
 * A pre-#885 link — `/p/<project>/ticket/<n>#attempt-7`, `#record-ticket`, `#record-diff` —
 * lands on the tab it meant. Without JavaScript it opens the default tab,
 * which is accepted. A full replace rather than a router push: it runs on a
 * link that was written before the tabs had URLs, on load and on a hash change.
 */
export function LegacyFragment({ taskId }: { taskId: string }) {
  useEffect(() => {
    const translate = () => {
      const tab = tabOfFragment(window.location.hash)
      if (tab === null) return
      window.location.replace(
        tab === 'default'
          ? ticketPath(taskId)
          : tab === 'whole'
            ? ticketPanelPath(taskId, 'whole')
            : tabPath(taskId, tab),
      )
    }
    translate()
    // A hash-only navigation on an open page fires `hashchange` and no mount.
    window.addEventListener('hashchange', translate)
    return () => window.removeEventListener('hashchange', translate)
  }, [taskId])
  return null
}
