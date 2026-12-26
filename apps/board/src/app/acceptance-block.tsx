import Link from 'next/link'

import { type AcceptanceCase, type AcceptanceView, acceptanceLine, stepKindOf } from '@/lib/acceptance-view'

/**
 * The build row's acceptance block (#1651, the mock `doc/design/ticket-page-b.html` §1): a facts line, each failed use
 * case open with its line, the value read, the element and its screenshot, and the passed ones folded into one line.
 * Colour is `--fail`, `--pass`, `--signal` and `--muted` only. A `broken` use case is the environment's and is drawn in
 * the refusal style, never as a red one; a `look:` observation is never in `--fail` (0132 §9).
 */

const when = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
const secs = (ms: number): string =>
  ms >= 60_000 ? `${Math.round(ms / 6000) / 10} min` : `${Math.round(ms / 100) / 10} s`

function UseCase({ c, n }: { c: AcceptanceCase; n: number }) {
  const broken = c.status === 'broken'
  const f = c.failed
  return (
    <details className={`ucx ${broken ? 'hold' : 'red'}`} open>
      <summary>
        <span className="uc">UC{n}</span> {c.name}
        <span className="line">
          {c.earlier !== null ? ' red on the first run, not on the rerun' : broken ? ' could not run' : ' red'}
          {f?.line != null ? ` at line ${f.line}` : ''}
        </span>
      </summary>
      {f === null ? (
        c.message === null ? null : (
          <p className={broken ? 'hold' : 'no'}>{c.message}</p>
        )
      ) : (
        <div className="ucbody">
          <p>
            <code>{f.name}</code>
          </p>
          {f.message === null ? null : <p className={broken ? 'hold' : 'no'}>{f.message}</p>}
          {f.readFrom === null ? null : (
            <p className="muted">
              read from <code>{f.readFrom}</code>
            </p>
          )}
          {c.sameAsBefore ? <p className="muted">the same both times</p> : null}
          {f.screenshot === null || stepKindOf(f.name) === 'given' ? null : (
            <a className="thumb" href={f.screenshot}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.screenshot} alt={`the page at ${f.name}`} width={160} />
            </a>
          )}
          {c.trace === null ? null : <a href={`/trace/index.html?trace=${encodeURIComponent(c.trace)}`}>trace ↗</a>}
        </div>
      )}
      <Looks c={c} />
    </details>
  )
}

/** A `look:` observation, opened with its verdict and reason: a use case's own, passed or not, and never in `--fail`. */
function Looks({ c, label = 'with an observation' }: { c: AcceptanceCase; label?: string }) {
  if (c.looks.length === 0) return null
  return (
    <details className="look">
      <summary>{label}</summary>
      {c.looks.map((l) => (
        <p key={l.line ?? l.name} className="muted">
          <code>{l.name}</code> — {l.look?.verdict}: {l.look?.reason}
        </p>
      ))}
    </details>
  )
}

export function AcceptanceBlock({
  view,
  problem,
  useCasesHref = null,
}: {
  view: AcceptanceView | null
  problem?: string | null
  /** The ticket's Use cases view, offered only on the attempt whose results it shows (#1961); absent elsewhere. */
  useCasesHref?: string | null
}) {
  if (view === null && !problem) return null
  if (view === null)
    return (
      <div className="acc">
        <p className="no">{problem}</p>
      </div>
    )
  const order = view.cases.map((c, i) => ({ c, n: i + 1 }))
  const bad = [
    ...order.filter(({ c }) => c.status !== 'passed'),
    ...view.earlierRed.map((c, i) => ({
      c,
      n: order.find((o) => o.c.key === c.key)?.n ?? view.cases.length + i + 1,
    })),
  ]
  const good = order.filter(({ c }) => c.status === 'passed')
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
      {view.gone && view.cases.length > 0 ? (
        <p className="muted">The use cases below are read from the refusal's text; the results are gone.</p>
      ) : null}
      {view.unreadable.map((u) => (
        <p key={u.file} className="no">
          1 result could not be read{view.running ? ' yet (the run is still writing it)' : ''}: <code>{u.file}</code> —{' '}
          {u.why}
        </p>
      ))}
      {problem ? <p className="no">{problem}</p> : null}
      {bad.map(({ c, n }) => (
        <UseCase key={c.key} c={c} n={n} />
      ))}
      {good.length === 0 ? null : (
        <details className="passed">
          <summary>
            {good.length} passed
            {good.length === view.cases.length ? '' : ` of ${view.cases.length}`}
          </summary>
          {good.map(({ c, n }) => (
            <div key={c.key}>
              <p>
                <span className="uc">UC{n}</span> {c.name}
                {c.checks > 0 ? ` · ${c.checksPassed} of ${c.checks} checks` : ''}
                {c.looks.length > 0 ? ' · with an observation' : ''}
              </p>
              <Looks c={c} label="the observation" />
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
