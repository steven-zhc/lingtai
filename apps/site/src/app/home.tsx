import { Fragment } from 'react'

import type { Books } from '@/lib/books'
import { docImageSrc } from '@/lib/docs'
import { HOME_COPY, type HomeCopy } from '@/lib/home-copy'
import { localise, type Lang } from '@/lib/lang'

import { BooksSection } from './books-section'
import { Bar, Foot, INSTALL_URL } from './chrome'
import { CopyCommand } from './copy-command'
import { DEMO_TICKET } from './demo-ticket'
import { FailurePaths, FailurePathsTable } from './failure-paths'
import { Film } from './film'
import { ReplayReceipt } from './replay-receipt'
import { Rich } from './rich'
import { RouteArrow } from './route-arrow'
import { SandboxShield } from './sandbox-shield'
import { Shots } from './shots'
import { SHOT_NAMES } from './shots-list'

/** The agents the page names, as the products are written. */
const AGENTS = ['Claude Code', 'Codex', 'Copilot']

/** The ticket the drawings are about, as the board writes a ticket: its number, then its title. */
const TICKET = `#${DEMO_TICKET.number} · ${DEMO_TICKET.title}`

export function HomePage({ books, lang, copy = HOME_COPY.en }: { books: Books | null; lang: Lang; copy?: HomeCopy }) {
  return (
    <>
      <Bar lang={lang} here="/" />
      <main className="home">
        {/* Empty, and kept: `/` has always drawn it, and the #1662 snapshot holds it. */}
        <div className="wrap" />
        <div className="wrap">
          <div className="hero-row">
            <section className="hero" aria-labelledby="hero-title">
              <div className="hero-copy">
                <p className="kicker">{copy.hero.kicker}</p>
                <h1 id="hero-title">
                  {copy.hero.title.split('\n').map((line, i) => (
                    <Fragment key={i}>
                      {i > 0 ? <br /> : null}
                      {line}
                    </Fragment>
                  ))}
                </h1>
                {copy.hero.source === null ? null : (
                  <p className="hero-source">
                    <cite>{copy.hero.source}</cite>
                  </p>
                )}
                {copy.hero.subtitle === null ? null : <p className="hero-subtitle">{copy.hero.subtitle}</p>}
                <p className="lede">{copy.hero.lede}</p>
                <div className="install">
                  <CopyCommand command={`curl -fsSL ${INSTALL_URL} | sh`} copy={copy.copyCommand} />
                  <p className="install-note">{copy.hero.installNote}</p>
                </div>
                <div className="hero-actions">
                  <a className="way-in" href="#setup">
                    {copy.hero.setup} <span aria-hidden="true">↓</span>
                  </a>
                  <a className="watch" href="#replay">
                    {copy.hero.watch} <span aria-hidden="true">↓</span>
                  </a>
                  <a className="watch" href="#film">
                    {copy.hero.film} <span aria-hidden="true">↓</span>
                  </a>
                </div>
              </div>
            </section>
            <Shots
              copy={copy.shots}
              shots={SHOT_NAMES.map((name) => ({
                name,
                ...copy.shots.items[name],
                src: docImageSrc(`img/shot-${name}.png`),
                full: docImageSrc(`img/shot-${name}-full.png`),
              }))}
            />
          </div>

          <section className="film" id="film" aria-labelledby="film-title">
            <p className="kicker">{copy.film.kicker}</p>
            <h2 id="film-title">{copy.film.title}</h2>
            <Film copy={copy.film} />
          </section>

          <div className="tale">
            <div className="tale-main">
              <section className="replay" id="replay" aria-labelledby="replay-title">
                <p className="kicker">
                  {copy.replay.kicker} <span className="tag ill">{copy.replay.tag}</span>
                </p>
                <h2 id="replay-title">{copy.replay.title}</h2>
                <p className="sub">{copy.replay.sub}</p>
                <div className="rp-scenes">
                  {copy.replay.scenes.map((scene, i) => (
                    <div className="rp-scene" data-step={i + 1} id={`s${i + 1}`} key={i}>
                      <div className="time">{scene.time}</div>
                      <h3>{scene.title}</h3>
                      <pre className="term">
                        <Rich parts={scene.term} />
                      </pre>
                    </div>
                  ))}
                </div>
              </section>
            </div>
            <ReplayReceipt copy={copy.replay.receipt} />
          </div>

          <section className="sandbox-pitch" aria-labelledby="sandbox-title">
            <div className="sandbox-inner">
              <div className="sandbox-copy">
                <p className="kicker">{copy.sandbox.kicker}</p>
                <svg
                  className="sandbox-shield"
                  viewBox="0 0 24 24"
                  width="36"
                  height="36"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3 5 6v5.5c0 4.2 2.9 7.9 7 9.5 4.1-1.6 7-5.3 7-9.5V6l-7-3Z" />
                  <path d="m9 12 2.2 2.2L15.2 10" />
                </svg>
                <h2 id="sandbox-title">
                  {copy.sandbox.title} <span className="accent">{copy.sandbox.accent}</span>
                </h2>
                <p className="sandbox-sub">{copy.sandbox.sub}</p>
                <ul className="sandbox-labels">
                  {copy.sandbox.labels.map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
                <p className="sandbox-small">
                  <Rich parts={copy.sandbox.small} />
                </p>
                <a className="link" href={localise(lang, '/docs/safety/')}>
                  {copy.sandbox.link}
                </a>
              </div>
              <div className="sandbox-side">
                <SandboxShield copy={copy.sandbox.shield} />
                <p className="sandbox-small">
                  <Rich parts={copy.sandbox.side} />
                </p>
              </div>
            </div>
          </section>

          <div className="route">
            <section className="why" aria-labelledby="why-title">
              <div className="why-head">
                <p className="kicker">{copy.why.kicker}</p>
                <h2 id="why-title">{copy.why.title}</h2>
                <p className="sub">
                  <Rich parts={copy.why.sub} />
                </p>
              </div>
              <div className="why-pair">
                <figure className="why-card">
                  <figcaption className="why-cap">
                    <span className="why-alone">{copy.why.alone.tag}</span>
                    {AGENTS.map((agent) => (
                      <span className="why-chip" key={agent}>
                        {agent}
                      </span>
                    ))}
                  </figcaption>
                  <div className="vsm">
                    <p className="vsm-k">{copy.why.alone.file}</p>
                    <div className="vsm-issue">
                      <div className="vsm-ihead">
                        <span className="vsm-open">{copy.why.alone.open}</span>
                        <b>{TICKET}</b>
                      </div>
                    </div>
                    <p className="vsm-k">{copy.why.alone.type}</p>
                    <div className="vsm-term">
                      <div className="vsm-bar">
                        <i />
                        <i />
                        <i />
                        <span>claude · {DEMO_TICKET.repo}</span>
                      </div>
                      <div className="vsm-prompts">
                        {copy.why.prompts.map(({ ask, reply }, i) => (
                          <div key={i}>
                            <p className="vsm-in">
                              <span className="vsm-ps">{i + 1}</span> {ask}
                            </p>
                            <p className="vsm-out">{reply}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                    <p className="vsm-then">{copy.why.alone.then}</p>
                  </div>
                </figure>
                <span className="why-vs" aria-hidden="true">
                  {copy.why.vs}
                </span>
                <figure className="why-card why-card-with">
                  <figcaption className="why-cap">
                    <span className="why-with">{copy.why.with.tag}</span>
                    {AGENTS.map((agent) => (
                      <span className="why-chip" key={agent}>
                        {agent}
                      </span>
                    ))}
                    <span className="why-chip">{copy.why.with.rules}</span>
                  </figcaption>
                  <div className="vsm">
                    <p className="vsm-k">{copy.why.with.file}</p>
                    <div className="vsm-issue">
                      <div className="vsm-ihead">
                        <span className="vsm-open">{copy.why.alone.open}</span>
                        <b>{TICKET}</b>
                      </div>
                    </div>
                    <p className="vsm-then">
                      {copy.why.with.built} <a href="#replay">{copy.why.with.seeAbove}</a>
                    </p>
                    <p className="vsm-then">
                      <b>{copy.why.with.you}</b>
                    </p>
                  </div>
                </figure>
              </div>
              <div className="ledger">
                <div className="ledger-top">
                  <span>{copy.why.ledger.top}</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
                    <path d="M9 8h6M9 12h6" />
                  </svg>
                </div>
                <table data-route-table>
                  <caption className="sr-only">{copy.why.ledger.caption}</caption>
                  <colgroup>
                    <col className="lg-key" />
                    <col />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <td />
                      <th scope="col">{copy.why.ledger.alone}</th>
                      <th scope="col">{copy.why.ledger.with}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {copy.why.ledger.rows.map((row, i) => (
                      <tr key={i} className={row.see ? 'lg-new' : undefined}>
                        <th scope="row">{row.key}</th>
                        <td className="lg-a">{row.alone}</td>
                        <td className="lg-b">
                          {row.lingtai}
                          {row.see ? (
                            <>
                              {' '}
                              <a className="lg-see" href="#when-it-fails" data-route-from>
                                {row.see}
                              </a>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <FailurePaths copy={copy.failurePaths} />
            <RouteArrow note={copy.failurePaths.note} />
          </div>

          <section className="mode" aria-labelledby="mode-title">
            <div className="mode-head">
              <p className="kicker">{copy.mode.kicker}</p>
              <h2 id="mode-title">
                <Rich parts={copy.mode.title} />
              </h2>
              <p className="sub">
                <Rich parts={copy.mode.sub} />
              </p>
            </div>
            <div className="mode-pair">
              <article className="mode-card">
                <div className="mode-title-row">
                  <h3 className="mode-name">{copy.mode.solo.name}</h3>
                  <code className="mode-flag">--mode solo</code>
                </div>
                <p className="mode-promise">{copy.mode.solo.promise}</p>
                <div className="mode-graph">
                  <svg viewBox="0 0 520 150" aria-hidden="true" focusable="false">
                    <line x1="30" y1="60" x2="490" y2="60" className="mg-rail" />
                    <circle cx="60" cy="60" r="7" className="mg-dot-hollow" />
                    <circle cx="200" cy="60" r="9" className="mg-dot" />
                    <circle cx="330" cy="60" r="9" className="mg-dot" />
                    <circle cx="460" cy="60" r="9" className="mg-dot" />
                    <path
                      d="M195.500 60.500l3 3 5.500-6M325.500 60.500l3 3 5.500-6M455.500 60.500l3 3 5.500-6"
                      className="mg-check"
                    />
                  </svg>
                  <span className="mg-label mg-mono" style={{ left: '5.8%', top: '22%' }}>
                    main
                  </span>
                  <span className="mg-label mg-tick" style={{ left: '38.5%', top: '50%' }}>
                    #1
                  </span>
                  <span className="mg-label mg-tick" style={{ left: '63.5%', top: '50%' }}>
                    #2
                  </span>
                  <span className="mg-label mg-tick" style={{ left: '88.5%', top: '50%' }}>
                    #3
                  </span>
                  <span className="mg-cap" style={{ left: '5.8%', top: '78%' }}>
                    {copy.mode.solo.cap}
                  </span>
                </div>
                <dl className="mode-rows">
                  <div>
                    <dt>{copy.mode.solo.reviewKey}</dt>
                    <dd>{copy.mode.solo.review}</dd>
                  </div>
                  <div>
                    <dt>{copy.mode.solo.forKey}</dt>
                    <dd>{copy.mode.solo.for}</dd>
                  </div>
                </dl>
              </article>
              <article className="mode-card mode-card-team">
                <div className="mode-title-row">
                  <h3 className="mode-name">{copy.mode.team.name}</h3>
                  <span className="mode-tag">{copy.mode.team.tag}</span>
                  <code className="mode-flag">--mode team</code>
                </div>
                <p className="mode-promise">{copy.mode.team.promise}</p>
                <div className="mode-graph mode-graph-team">
                  <svg viewBox="0 0 520 180" aria-hidden="true" focusable="false">
                    <line x1="30" y1="36" x2="490" y2="36" className="mg-rail" />
                    <line x1="90" y1="100" x2="400" y2="100" className="mg-rail mg-rail-branch" />
                    <path d="M60 36 C60 76 70 100 100 100" className="mg-curve" />
                    <rect x="150" y="76" width="240" height="62" rx="12" className="mg-box" />
                    <path d="M390 100 C430 100 460 80 460 36" className="mg-curve mg-curve-merge" />
                    <circle cx="60" cy="36" r="7" className="mg-dot-hollow" />
                    <circle cx="190" cy="100" r="9" className="mg-dot" />
                    <circle cx="270" cy="100" r="9" className="mg-dot" />
                    <circle cx="350" cy="100" r="9" className="mg-dot" />
                    <circle cx="460" cy="36" r="13" className="mg-dot-merge" />
                  </svg>
                  <span className="mg-label mg-mono" style={{ left: '5.8%', top: '5%' }}>
                    main
                  </span>
                  <span className="mg-label mg-mono mg-accent" style={{ left: '5.8%', top: '59%' }}>
                    {copy.mode.team.branch}
                  </span>
                  <span className="mg-label mg-tick" style={{ left: '36.5%', top: '63%' }}>
                    #1
                  </span>
                  <span className="mg-label mg-tick" style={{ left: '51.9%', top: '63%' }}>
                    #2
                  </span>
                  <span className="mg-label mg-tick" style={{ left: '67.3%', top: '63%' }}>
                    #3
                  </span>
                  <span className="mg-label mg-box-label" style={{ left: '29%', top: '31%' }}>
                    {copy.mode.team.box}
                  </span>
                  <span className="mg-cap" style={{ left: '29%', top: '79%' }}>
                    {copy.mode.team.cap}
                  </span>
                  <span className="mg-label mg-merge" style={{ left: '88.5%', top: '5%' }}>
                    {copy.mode.team.merge}
                  </span>
                </div>
                <dl className="mode-rows">
                  <div>
                    <dt>{copy.mode.team.reviewKey}</dt>
                    <dd>{copy.mode.team.review}</dd>
                  </div>
                  <div>
                    <dt>{copy.mode.team.forKey}</dt>
                    <dd>{copy.mode.team.for}</dd>
                  </div>
                </dl>
              </article>
            </div>
            <div className="mode-day">
              <div className="mode-day-head">
                <h3 className="mode-day-title">{copy.mode.day.title}</h3>
                <a className="link" href={localise(lang, '/docs/team/')}>
                  {copy.mode.day.link}
                </a>
              </div>
              <ol className="mode-steps">
                <li>
                  <span className="mode-step-n">1</span>
                  <b>{copy.mode.day.take.name}</b>
                  <p>{copy.mode.day.take.text}</p>
                </li>
                <li>
                  <span className="mode-step-n">2</span>
                  <b>{copy.mode.day.land.name}</b>
                  <p>{copy.mode.day.land.text}</p>
                </li>
                <li>
                  <span className="mode-step-n">3</span>
                  <b>{copy.mode.day.submit.name}</b> <code>lingtai pr submit</code>
                  <p>{copy.mode.day.submit.text}</p>
                </li>
                <li>
                  <span className="mode-step-n mode-step-last">4</span>
                  <b>{copy.mode.day.merge.name}</b>
                  <p>{copy.mode.day.merge.text}</p>
                </li>
              </ol>
              <p className="mode-day-foot">
                <span>
                  <Rich parts={copy.mode.day.change} />
                </span>
                <span>
                  <Rich parts={copy.mode.day.red} />
                </span>
              </p>
            </div>
          </section>

          <section className="why-faq">
            <div className="faq">
              <h3 className="faq-title">{copy.faq.title}</h3>
              <div className="faq-list">
                <details className="faq-item">
                  <summary>{copy.faq.approve.q}</summary>
                  <p>{copy.faq.approve.a}</p>
                </details>
                <details className="faq-item faq-wide">
                  <summary>{copy.faq.cases.q}</summary>
                  <FailurePathsTable copy={copy.failurePaths} />
                </details>
                <details className="faq-item">
                  <summary>{copy.faq.breaks.q}</summary>
                  <p>{copy.faq.breaks.a}</p>
                </details>
                <details className="faq-item">
                  <summary>{copy.faq.bill.q}</summary>
                  <p>{copy.faq.bill.a}</p>
                </details>
                <details className="faq-item">
                  <summary>{copy.faq.restart.q}</summary>
                  <p>{copy.faq.restart.a}</p>
                </details>
                <details className="faq-item">
                  <summary>{copy.faq.weaken.q}</summary>
                  <p>{copy.faq.weaken.a}</p>
                </details>
              </div>
            </div>
          </section>

          {books ? <BooksSection books={books} copy={copy.books} /> : null}

          <section className="home-setup" id="setup" aria-labelledby="setup-title">
            <div className="setup-lead">
              <p className="kicker">{copy.setup.kicker}</p>
              <h2 id="setup-title">{copy.setup.title}</h2>
              <p>
                <a className="link" href={localise(lang, '/docs/tutorial/')}>
                  {copy.setup.tutorial}
                </a>
              </p>
            </div>
            <ol className="setup-steps">
              <li>
                <span className="step-number">01</span>
                <div>
                  <h3>{copy.setup.install}</h3>
                  <div className="command">
                    <span>$</span> lingtai init
                  </div>
                </div>
              </li>
              <li>
                <span className="step-number">02</span>
                <div>
                  <h3>{copy.setup.ticket}</h3>
                  <p>
                    <Rich parts={copy.setup.ticketNote} />
                  </p>
                </div>
              </li>
              <li>
                <span className="step-number">03</span>
                <div>
                  <h3>{copy.setup.start}</h3>
                  <div className="command">
                    <span>$</span> lingtai start
                  </div>
                </div>
              </li>
            </ol>
          </section>

          <p className="home-edges">
            {copy.edges.text}{' '}
            <a className="link" href={localise(lang, '/docs/requirements/')}>
              {copy.edges.link}
            </a>
          </p>
        </div>
      </main>
      <Foot lang={lang} />
    </>
  )
}
