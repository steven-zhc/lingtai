import {
  roundOf,
  squareSlotsOf,
  squaresOf,
  useCasesFacts,
  useCasesNotes,
  useCasesOf,
  type UseCaseModel,
} from '@/lib/acceptance-view'
import type { UseCasesDetail } from '@/lib/task'

import { Deferred } from './deferred.tsx'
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
      <UseCaseRow rows={m.rows} />
      {m.trace === null ? null : <a href={`/trace/index.html?trace=${encodeURIComponent(m.trace)}`}>trace ↗</a>}
    </>
  )
}

/** What a case's squares are drawn from: the rounds, the top round the view read, and the lower rounds still arriving. */
interface Rounds {
  detail: UseCasesDetail
  top: number | null
  dashed: boolean
  gone: boolean
  key: string
  status: string | null
}

/**
 * One square per acceptance round, oldest first (#1962), arriving after the page: until it does the slot holds as many
 * grey placeholders as there are rounds, so the title line does not move. Titles name the round; a square links nowhere.
 */
function Squares({ r }: { r: Rounds }) {
  const { detail, top } = r
  if (top === null || detail.rounds.length === 0) return null
  return (
    <Deferred
      value={detail.squares}
      fallback={
        <span className="hist" aria-hidden="true">
          {detail.rounds.map((n) => (
            <i key={n} className="w" />
          ))}
        </span>
      }
    >
      {(got) =>
        'problem' in got ? (
          <span className="hist muted">rounds could not be read: {got.problem}</span>
        ) : (
          <span className="hist">
            {squaresOf({
              key: r.key,
              rounds: detail.rounds,
              top: { round: top, status: r.status, dashed: r.dashed, gone: r.gone },
              lower: got.rounds,
            }).map((q) => (
              <i
                key={q.round}
                className={`${q.state === 'green' ? 'g' : q.state === 'red' ? 'r' : 'h'}${q.dashed ? ' d' : ''}`}
                title={q.title}
              />
            ))}
          </span>
        )
      }
    </Deferred>
  )
}

function Case({ m, r }: { m: UseCaseModel; r: Rounds }) {
  return (
    <details className={`uc ${m.pill === 'could not run' ? 'hold' : m.pill}`} open={!m.folded}>
      <summary>
        <span className="title">{m.name}</span>{' '}
        <span className={`pill ${m.pill === 'could not run' ? 'hold' : m.pill}`}>{m.pill}</span>
        {m.line === null ? null : <span className="line"> line {m.line}</span>}
        <Squares r={r} />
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
  const slots = squareSlotsOf(view)
  const top = roundOf(view.round)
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
      {cases.map((m, i) => (
        <Case
          key={m.key}
          m={m}
          r={{
            detail,
            top,
            dashed: view.stale !== null,
            gone: view.gone,
            key: slots[i]!.key,
            status: slots[i]!.status,
          }}
        />
      ))}
    </section>
  )
}
