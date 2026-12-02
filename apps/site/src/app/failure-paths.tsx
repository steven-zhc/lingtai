import { HOME_COPY, type HomeCopy } from '@/lib/home-copy'

import { DEMO_TICKET } from './demo-ticket'
import { FailurePathsStage, type PathItem } from './failure-paths-stage'

/**
 * Where each failure goes (#1265, #1291; the agreed mock `doc/design/smart-routing.html`). `PATHS` and the words behind it are the one
 * source: the drawing is handed them, and the FAQ's table is mapped over them, so the two cannot disagree. Without
 * script the table is the whole of the paths.
 * The words are `HOME_COPY.en.failurePaths`, handed in as `copy` and written out as they are shown:
 * `unit/failure-paths.test.tsx` holds every number in them to the constant it states.
 */

type Lane = 'rule' | 'look' | 'you'
type PathKey = keyof HomeCopy['failurePaths']['items']

/** The seven paths in the order the chips and the table show them. The words are `copy.items[key]`. */
const PATHS: { key: PathKey; lane: Lane }[] = [
  { key: 'api', lane: 'rule' },
  { key: 'flaky', lane: 'rule' },
  { key: 'review', lane: 'look' },
  { key: 'unclear', lane: 'you' },
  { key: 'big', lane: 'look' },
  { key: 'main', lane: 'rule' },
  { key: 'limit', lane: 'rule' },
]

const LEGEND: Lane[] = ['rule', 'look', 'you']

type PathsCopy = HomeCopy['failurePaths']

function itemsOf(copy: PathsCopy): PathItem[] {
  return PATHS.map(({ key, lane }) => ({ key, lane, ...copy.items[key] }))
}

function QuestionCard({ copy }: { copy: PathsCopy['ask'] }) {
  return (
    <figure className="fp-ask">
      <div className="fp-ask-top">
        <span>
          <b>{`#${DEMO_TICKET.number} · ${DEMO_TICKET.title}`}</b>
          <small>{copy.status}</small>
        </span>
      </div>
      <ol>
        <li>
          <p>{copy.question}</p>
          <ul>
            <li className="fp-rec">
              {copy.round}
              <small>{copy.suggested}</small>
            </li>
            <li>{copy.nearest}</li>
            <li>{copy.under}</li>
          </ul>
        </li>
      </ol>
      <p className="fp-ask-own">{copy.own}</p>
      <div className="fp-ask-moves">
        <span className="fp-ask-btn">{copy.send}</span>
      </div>
      <figcaption>{copy.caption}</figcaption>
    </figure>
  )
}

export function FailurePaths({ copy = HOME_COPY.en.failurePaths }: { copy?: PathsCopy } = {}) {
  return (
    <section className="fp" id="when-it-fails" aria-labelledby="fp-title">
      <div className="fp-head">
        <div className="fp-head-box" data-route-to>
          <h2 id="fp-title">{copy.title}</h2>
          <p className="fp-legend">
            {LEGEND.map((lane, i) => (
              <span className="fp-leg" key={lane}>
                <span className={`fp-dot-key fp-${lane}`} aria-hidden="true" />
                <b>{copy.legend[lane].bold}</b>
                {copy.legend[lane].rest}
                {i < LEGEND.length - 1 ? copy.legend.sep : copy.legend.end}
              </span>
            ))}
          </p>
        </div>
      </div>

      <FailurePathsStage items={itemsOf(copy)} words={copy.stage}>
        <QuestionCard copy={copy.ask} />
      </FailurePathsStage>
    </section>
  )
}

/** The seven paths as one table: the FAQ's first answer, and the whole of the section without script. */
export function FailurePathsTable({ copy = HOME_COPY.en.failurePaths }: { copy?: PathsCopy } = {}) {
  return (
    <>
      <table className="fp-table">
        <thead>
          <tr>
            <th>{copy.table.when}</th>
            <th>{copy.table.who}</th>
            <th>{copy.table.what}</th>
            <th>{copy.table.limit}</th>
          </tr>
        </thead>
        <tbody>
          {PATHS.map(({ key, lane }) => {
            const it = copy.items[key]
            return (
              <tr key={key} data-key={key}>
                <th scope="row" className="fp-say">
                  {it.say}
                </th>
                <td>
                  <span className={`fp-lanetag fp-${lane}`}>{copy.lanes[lane]}</span>
                </td>
                <td className="fp-what">{it.what}</td>
                <td>
                  <b className="fp-bound">{it.bound}</b>
                  {it.ext ? (
                    <>
                      <br />
                      <span className="fp-ext">{it.ext}</span>
                    </>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="fp-edge">{copy.table.edge}</p>
    </>
  )
}
