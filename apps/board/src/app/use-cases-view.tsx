import { useCasesFacts, useCasesNotes, useCasesOf, type UseCaseModel } from '@/lib/acceptance-view'
import type { UseCasesDetail } from '@/lib/task'

import { UseCaseRow } from './use-case-row.tsx'

/**
 * The ticket's Use cases view (#1961, the mock `doc/design/ticket-page-use-cases.html`): one block per use case in cases
 * order, each its title, a pill and a row of the steps. Everything it says is a function of `AcceptanceView` in
 * `acceptance-view.ts`; this only draws it. Colour is `--fail`, `--pass` and `--held`: a use case that could not run is
 * the environment's and is never red, and a `look:` is never in the fail colour (0132 §9).
 */

function Body({ m }: { m: UseCaseModel }) {
  return (
    <>
      {m.earlierRed === null ? null : <p className="muted">{m.earlierRed}</p>}
      {m.message === null ? null : <p className={m.pill === 'red' ? 'no' : 'hold'}>{m.message}</p>}
      <UseCaseRow rows={m.rows} hidden={m.hidden} />
      {m.trace === null ? null : <a href={`/trace/index.html?trace=${encodeURIComponent(m.trace)}`}>trace ↗</a>}
    </>
  )
}

function Case({ m }: { m: UseCaseModel }) {
  return (
    <details className={`uc ${m.pill === 'could not run' ? 'hold' : m.pill}`} open={!m.folded}>
      <summary>
        <span className="title">{m.name}</span>{' '}
        <span className={`pill ${m.pill === 'could not run' ? 'hold' : m.pill}`}>{m.pill}</span>
        {m.line === null ? null : <span className="line"> line {m.line}</span>}
      </summary>
      <Body m={m} />
    </details>
  )
}

export function UseCasesView({ detail }: { detail: UseCasesDetail }) {
  const { acceptance: view, acceptanceProblem: problem, attempt } = detail
  if (view === null)
    return (
      <section className="usecases" data-rank="use-cases">
        <p className={problem ? 'no' : 'muted'}>{problem ?? `Attempt ${attempt} has no acceptance results to show.`}</p>
      </section>
    )
  const cases = useCasesOf(view)
  return (
    <section className="usecases" data-rank="use-cases">
      <p className="facts">
        {useCasesFacts(view, attempt)}
        {view.zip === null ? null : (
          <>
            {' · '}
            <a href={view.zip}>export allure-results.zip</a>
          </>
        )}
      </p>
      {useCasesNotes(view).map((n) => (
        <p key={n.text} className={n.tone}>
          {n.text}
        </p>
      ))}
      {problem ? <p className="no">{problem}</p> : null}
      {cases.length === 0 && view.unreadable.length === 0 && !problem ? (
        <p className="muted">No use case was written.</p>
      ) : null}
      {cases.map((m) => (
        <Case key={m.key} m={m} />
      ))}
    </section>
  )
}
