import Link from 'next/link'

import { type AcceptanceView, acceptanceLine } from '@/lib/acceptance-view'

/**
 * The build row's acceptance block: the one summary line, a link to the ticket's Use cases view and the zip export
 * (#1961). The use cases themselves (each failed step, its screenshot, the `look:` observations, a use case that was red
 * on the first run) are drawn there, from `useCasesOf` in `acceptance-view.ts`, so the rules are in one place. What is
 * said of the results as a whole (stale, gone, unreadable) stays here, as it is about the build and not a use case.
 * Colour is `--fail`, `--pass`, `--signal` and `--muted` only.
 */

const when = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
const secs = (ms: number): string =>
  ms >= 60_000 ? `${Math.round(ms / 6000) / 10} min` : `${Math.round(ms / 100) / 10} s`

export function AcceptanceBlock({
  view,
  problem,
  useCasesHref = null,
}: {
  view: AcceptanceView | null
  problem?: string | null
  /** The ticket's Use cases view, where the use cases are drawn; absent where the page cannot say it. */
  useCasesHref?: string | null
}) {
  if (view === null && !problem) return null
  if (view === null)
    return (
      <div className="acc">
        <p className="no">{problem}</p>
      </div>
    )
  return (
    <div className="acc">
      <p className="facts">
        {acceptanceLine(view)}
        {view.onSha.length === 0 ? '' : ` · on ${view.onSha.join(', then ')}`}
        {view.durationMs === null ? '' : ` · ${secs(view.durationMs)}`}
        {view.gone ? '' : view.costUsd === null ? ' · cost unknown' : ` · $${view.costUsd.toFixed(2)}`}
        {view.executions > 1 ? ' · after a rerun' : ''}
        {useCasesHref === null ? null : (
          <>
            {' · '}
            <Link href={useCasesHref}>use cases →</Link>
          </>
        )}
        {view.zip === null ? null : (
          <>
            {' · '}
            <a href={view.zip}>export allure-results.zip</a>
          </>
        )}
        {view.keptUntil === null ? '' : ` · kept until ${when(view.keptUntil)}`}
      </p>
      {view.stale === null ? null : (
        <p className="muted">
          These results are of round {view.stale.round}
          {view.stale.onSha === null ? ',' : `, on ${view.stale.onSha} —`} an earlier commit than this one
          {view.stale.now === null ? '' : ` (${view.stale.now})`}: this commit&apos;s build has not written any yet.
        </p>
      )}
      {view.unreadable.map((u) => (
        <p key={u.file} className="no">
          1 result could not be read{view.running ? ' yet (the run is still writing it)' : ''}: <code>{u.file}</code> —{' '}
          {u.why}
        </p>
      ))}
      {problem ? <p className="no">{problem}</p> : null}
    </div>
  )
}
