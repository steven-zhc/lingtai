import Link from 'next/link'
import type { ReactNode } from 'react'

import { ticketPath } from '@/lib/paths'
import { laneName } from '@/lib/pr-branches.ts'
import type { PageFix, PrPageView } from '@/lib/pr-page.ts'
/**
 * One PR's page, drawn (#1320): `prPage`'s view as the mock's panels — header, where it is, what Lingtai did, its tickets,
 * the summary, Do, Facts, CI and History. Markup over the view and nothing else, so a unit test renders it; the code
 * host's one word arrives as `host`, a slot the page streams in.
 */
import type { PrLine } from '@/lib/pr-route.ts'

import { ObjectTitle, joinMeta } from './object-title.tsx'
import { PrButtons } from './pr-buttons.tsx'
import { GeneratedBox } from './pr-generated-box.tsx'
import { PrSummaryEditor } from './pr-summary-editor.tsx'
import { ScrollEnd } from './scroll-end.tsx'

/** A ticket's task page: the task id is `ticket-<project>-<issue>`, as the home page and the standing list link it. */
const taskHref = (project: string, ticket: string): string => ticketPath({ project, issue: ticket })

const Mark = () => (
  <svg className="pr-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <circle cx="4" cy="3" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="4" cy="13" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="12" cy="6" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M4 5v6M12 8c0 2-4 2-8 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

const LEGEND: readonly { readonly cls: string; readonly text: string }[] = [
  { cls: 'done', text: 'happened' },
  { cls: 'todo', text: 'still to come' },
  { cls: 'running', text: 'running now' },
  { cls: 'waiting', text: 'waiting on you' },
  { cls: 'ticket', text: 'a ticket landed' },
]

/** The most characters a lane name shows before its head is cut. */
const LANE_NAME_CAP = 40

/** The PR's three branches, drawn from `lib/pr-branches.ts`'s laid-out list: lanes, nodes, 45° connectors, *now*. */
function Branches({ view }: { view: PrPageView }) {
  const d = view.drawing
  if (d === null) return null
  const y = d.laneY
  const names = [
    { lane: 'main' as const, idle: false, ...laneName(d.lanes.main, LANE_NAME_CAP) },
    ...(d.prLane
      ? [{ lane: 'pr' as const, idle: d.lanes.pr === null, ...laneName(d.lanes.pr ?? 'no PR yet', LANE_NAME_CAP) }]
      : []),
    { lane: 'personal' as const, idle: false, ...laneName(d.lanes.personal, LANE_NAME_CAP) },
  ]
  const legend = LEGEND.filter((l) => d.nodes.some((n) => !n.hidden && n.kind === l.cls))
  return (
    <>
      <div className="prp-drawing-row">
        <div
          className="prp-lnames"
          style={{ width: `${Math.max(...names.map((nm) => nm.text.length))}ch`, height: d.height }}
        >
          {names.map((nm) => (
            <span
              key={nm.lane}
              className={nm.idle ? 'prp-lname idle' : 'prp-lname'}
              style={{ top: y[nm.lane] }}
              title={nm.title}
            >
              {nm.text}
            </span>
          ))}
        </div>
        <ScrollEnd className="prp-drawing-scroll">
          <svg
            className="prp-drawing"
            width={d.width}
            height={d.height}
            viewBox={`0 0 ${d.width} ${d.height}`}
            role="img"
            aria-label="the PR branch between main and the personal branch"
          >
            <line x1={d.gutter} y1={y.main} x2={d.width - 15} y2={y.main} className="prp-line main" />
            <line x1={d.gutter} y1={y.personal} x2={d.width - 15} y2={y.personal} className="prp-line personal" />
            {d.prSpan === null ? null : (
              <line
                x1={d.prSpan[0]}
                y1={y.pr}
                x2={d.prSpan[1]}
                y2={y.pr}
                className={d.lanes.gone ? 'prp-line pr gone' : 'prp-line pr'}
              />
            )}
            {d.nowX === null ? null : (
              <>
                <line x1={d.nowX} y1="18" x2={d.nowX} y2={d.height - 30} className="prp-now" />
                <text x={d.nowX + 4} y="22" className="prp-now-t">
                  now
                </text>
              </>
            )}
            {d.pointer === null ? null : (
              <>
                <path
                  d={`M${d.pointer.x1} ${d.pointer.y1} L${d.pointer.x2} ${d.pointer.y2}`}
                  className="prp-edge todo prp-pointer"
                />
                <text x={d.pointer.x2 + 6} y={d.pointer.y2 + 4} className="prp-svg-t">
                  {d.pointer.text}
                </text>
              </>
            )}
            {d.edges.map((e) => (
              <path
                key={`${e.from}-${e.to}`}
                d={`M${e.x1} ${e.y1} H${Math.max(e.x1, e.x2 - Math.abs(e.y2 - e.y1))} L${e.x2} ${e.y2}`}
                className={`prp-edge ${e.kind} ${e.state}`}
              />
            ))}
            {d.brace === null ? null : (
              <>
                <path d={`M${d.brace.x1} ${y.personal + 40} v6 H${d.brace.x2} v-6`} className="prp-brace" />
                <text x={d.brace.x1} y={y.personal + 62} className="prp-svg-t">
                  {d.brace.text}
                </text>
              </>
            )}
            {d.nodes.map((n) => (
              <g key={n.id} className="prp-node-g">
                {n.hidden ? null : (
                  <circle cx={n.x} cy={n.y} r={n.kind === 'ticket' ? 4.5 : 7} className={`prp-nd ${n.kind}`}>
                    <title>
                      {[n.title ?? (n.label === '' ? n.lane : n.label), n.sha].filter((t) => t !== null).join(' · ')}
                    </title>
                  </circle>
                )}
                {n.lines.map((l, i) => (
                  <text
                    key={i}
                    x={n.box!.x}
                    y={n.baselines[i]}
                    textAnchor={n.anchor}
                    className={`prp-svg-t ${l.tone ?? ''}`}
                  >
                    {l.text}
                  </text>
                ))}
              </g>
            ))}
          </svg>
        </ScrollEnd>
      </div>
      {legend.length === 0 ? null : (
        <p className="prp-small prp-legend">
          {legend.map((l) => (
            <span key={l.cls}>
              <svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true">
                <circle cx="7" cy="7" r="5" className={`prp-nd ${l.cls}`} />
              </svg>{' '}
              {l.text}{' '}
            </span>
          ))}
        </p>
      )}
      {d.words.length === 0 ? null : <p className="prp-small prp-words">{d.words.join(' · ')}</p>}
    </>
  )
}

/** The *New pr-fix ticket* offer as the view holds it: a button for the form, or the command for a local source. */
export function PrFixOffer({ project, n, fix }: { project: string; n: number | null; fix: PageFix | null }) {
  if (fix === null) return null
  if (fix.kind === 'link')
    return (
      <PrButtons project={project} n={n} buttons={[{ kind: 'link', label: 'New pr-fix ticket', href: fix.href }]} />
    )
  return (
    <p className="prp-small">
      New pr-fix ticket: <code>{fix.command}</code> — {fix.note}
    </p>
  )
}

export function PrDetail({
  project,
  view,
  host,
  generated,
  fix,
  lines = [],
}: {
  project: string
  view: PrPageView
  /** The sentences under the header: what an old address meant, Next PR beside a submitted PR, how a closed PR ended. */
  lines?: readonly PrLine[]
  /** The code host's one word, streamed; absent where nothing is asked. */
  host: ReactNode
  /** The generated description, streamed; absent draws the view's own. */
  generated?: ReactNode
  /** The pr-fix offer, streamed behind the code host's word; absent draws the view's own. */
  fix?: ReactNode
}) {
  // Do is drawn only when it holds something. The host cannot empty it: a PR the host is asked about is in review (its
  // *Review on GitHub* button is there without the fix) or waiting on CI (its wait is), so the section never waits on the stream.
  const doing =
    view.doNote !== null ||
    (view.fixing ?? []).length > 0 ||
    view.wait !== null ||
    view.merge !== null ||
    view.buttons.length > 0 ||
    view.fix !== null
  return (
    <div className="prp">
      <ObjectTitle
        tag={view.poster.word.toLowerCase()}
        tone={view.poster.tone}
        title={view.header.title}
        meta={joinMeta([
          <>
            <Mark /> {view.header.name}
          </>,
          view.header.host === null ? null : (
            <a href={view.header.host.href} target="_blank" rel="noreferrer">
              {view.header.host.label}
            </a>
          ),
          view.subTitle === undefined ? view.sub : <span title={view.subTitle}>{view.sub}</span>,
        ])}
      />
      {lines.map((l) => (
        <p key={`${l.lead}|${l.link?.href ?? ''}`} className="prp-prev">
          {l.lead} {l.link === null ? null : <a href={l.link.href}>{l.link.name}</a>}
          {l.tail}
        </p>
      ))}
      <div className="prp-grid">
        <div className="prp-main">
          <section className="prp-panel" aria-label="Where it is">
            <h2 className="sec-h">Where it is</h2>
            {view.previous === null ? null : (
              <p className="prp-prev">
                {view.previous.lead}{' '}
                {view.previous.href === null ? (
                  `${view.previous.name} · ${view.previous.state}`
                ) : (
                  <a href={view.previous.href}>
                    {view.previous.name} · {view.previous.state}
                  </a>
                )}
              </p>
            )}
            <p className="prp-poster">
              <b className={`prp-word ${view.poster.word.toLowerCase().replace(/ /g, '-')}`}>{view.poster.word}</b>{' '}
              <span className="prp-small">{view.poster.line}</span>
              {host === null ? null : <> · {host}</>}
            </p>
            <ol className="prp-life">
              {view.strip.map((s) => (
                <li key={s.id} className={`${s.id} ${s.mode}`}>
                  {s.label}
                </li>
              ))}
            </ol>
            <Branches view={view} />
          </section>

          {view.kind === 'draft' ? null : (
            <section className="prp-panel" aria-label="What Lingtai did">
              <h2 className="sec-h">What Lingtai did — the last time through In progress</h2>
              {view.stepsNote === null ? null : <p className="prp-small">{view.stepsNote}</p>}
              <ol className="prp-steps">
                {view.steps.map((s) => (
                  <li key={s.step} className={`prp-step ${s.status}`}>
                    <span className="prp-mark" aria-hidden="true">
                      {s.mark}
                    </span>
                    <b>{s.label}</b>
                    <span className="prp-step-text">{s.text}</span>
                    {s.duration === null ? null : <span className="prp-small">{s.duration}</span>}
                    {s.link === null ? null : (
                      <a href={s.link.href} target="_blank" rel="noreferrer">
                        {s.link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="prp-panel" aria-label="Its tickets">
            <h2 className="sec-h">{`Its tickets · ${view.tickets.length}${view.kind === 'pr' ? ', in the order they landed' : ''}`}</h2>
            {view.tickets.length === 0 ? (
              <p className="prp-small">no tickets</p>
            ) : (
              <ol className="pr-rail prp-tickets">
                {view.tickets.map((t) => (
                  <li key={`${t.fix ? 'fix' : 't'}${t.ticket}`} className="pr-slip">
                    <span className="pr-dot" aria-hidden="true" />{' '}
                    <Link className="pr-slip-id" href={taskHref(project, t.ticket)}>
                      #{t.ticket}
                    </Link>{' '}
                    <Link className="pr-slip-title" href={taskHref(project, t.ticket)}>
                      {t.title}
                    </Link>
                    {t.fix ? <span className="pr-fix"> pr-fix</span> : null}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {view.summary === null || view.n === null ? null : (
            <section className="prp-panel" aria-label="Summary">
              <h2 className="sec-h">{view.summary.heading}</h2>
              <PrSummaryEditor
                project={project}
                n={view.n}
                summary={view.summary}
                generated={generated ?? <GeneratedBox value={view.summary.generated} />}
              />
            </section>
          )}
        </div>

        <aside className="prp-side">
          {doing ? (
            <section className="prp-panel" aria-label="Do">
              <h2 className="sec-h">Do</h2>
              {view.doNote === null ? null : <p className="prp-small">{view.doNote}</p>}
              {(view.fixing ?? []).map((f) => (
                <p key={f.href} className="prp-small">
                  <Link href={f.href}>{f.text}</Link>
                </p>
              ))}
              {view.wait === null ? null : (
                <div className="prp-wait">
                  <p>
                    <b>{view.wait.word}</b> — {view.wait.detail}
                  </p>
                  {view.wait.lines.map((l) => (
                    <p key={l} className="prp-small">
                      {l}
                    </p>
                  ))}
                  {view.fixLimit === undefined ? null : (
                    <p className="prp-small">
                      {view.fixLimit.text}
                      {view.fixLimit.links.map((l) => (
                        <span key={l.href}>
                          {' · '}
                          <Link href={l.href}>{l.text}</Link>
                        </span>
                      ))}
                    </p>
                  )}
                  {view.wait.byHand.length === 0 ? null : (
                    <details className="pr-hand" open>
                      <summary>or resolve it by hand</summary>
                      <pre>{view.wait.byHand.join('\n')}</pre>
                    </details>
                  )}
                </div>
              )}
              {view.merge === null ? null : (
                <details className="pr-hand" open>
                  <summary>merge it into {view.merge.main}</summary>
                  <pre>{view.merge.commands.join('\n')}</pre>
                </details>
              )}
              <PrButtons project={project} n={view.n} buttons={view.buttons} />
              {fix !== undefined ? fix : <PrFixOffer project={project} n={view.n} fix={view.fix} />}
            </section>
          ) : null}

          <section className="prp-panel" aria-label="Facts">
            <h2 className="sec-h">Facts</h2>
            <dl className="prp-facts">
              {view.facts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd title={f.title}>{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {view.kind === 'draft' ? null : (
            <section className="prp-panel" aria-label="CI">
              <h2 className="sec-h">{`CI · ${view.checks.head}`}</h2>
              {view.checks.flaky === null ? null : (
                <p className="prp-flaky">{`flaky, re-run: ${view.checks.flaky.join(', ')}`}</p>
              )}
              <ul className="prp-checks">
                {view.checks.rows.map((c) => (
                  <li key={c.name} className={c.failing ? 'failing' : ''}>
                    <b>{c.name}</b> {c.result}{' '}
                    {c.url === null ? null : (
                      <a href={c.url} target="_blank" rel="noreferrer">
                        ↗
                      </a>
                    )}
                    {c.unread === undefined ? null : <span className="prp-unread">{` not read: ${c.unread}`}</span>}
                    {c.failure === undefined ? null : (
                      <div className="prp-failure">
                        {c.failure.step === null && c.failure.command === null ? null : (
                          <code className="prp-failure-cmd">
                            {[c.failure.step, c.failure.command].filter((x) => x !== null).join(' · ')}
                          </code>
                        )}
                        {c.failure.annotations.map((a, i) => (
                          <div key={i} className="prp-failure-note">{`${a.path}:${a.line} ${a.message}`}</div>
                        ))}
                        <pre>{c.failure.excerpt}</pre>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {view.kind === 'draft' ? null : (
            <section className="prp-panel" aria-label="History">
              <h2 className="sec-h">History</h2>
              <ul className="prp-history">
                {view.history.map((h, i) => (
                  <li key={`${h.at}-${i}`}>
                    <time className="prp-small">{h.at.slice(5, 16).replace('T', ' ')}</time> {h.text}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
