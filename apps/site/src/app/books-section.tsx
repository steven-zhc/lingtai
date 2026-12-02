import type { ReactNode } from 'react'

import type { Books, MedianReceipt, Receipt as RealReceipt } from '@/lib/books'
import { HOME_COPY, type HomeCopy } from '@/lib/home-copy'

import { REPO } from './chrome'
import { Receipt } from './receipt'

/**
 * Lingtai's own books on the front page (#814).
 *
 * Server-only: it takes the parsed file and draws it, and imports a type alone
 * from `@/lib/books`. **Nothing here adds two figures together** — the file
 * carries medians, means, shares and per-ticket receipts, and so does the page.
 * A figure the file says is `null` is not rendered, never `0`.
 */

const pct = (x: number) => `${Math.round(x * 100)}%`
// Not `dollars` from ./replay-receipt: that file is 'use client', and a server component gets a reference to it, not the function.
const usd = (x: number) => `$${(Math.round(x * 100) / 100).toFixed(2)}`
const num = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1))

type BooksCopy = HomeCopy['books']

/** `N min` under an hour, `H h M min` from one up; the units are the dictionary's. */
function span(min: number, u: BooksCopy['units']): string {
  const m = Math.round(min)
  if (m < 60) return `${m} ${u.min}`
  const rest = m % 60
  return rest === 0 ? `${Math.floor(m / 60)} ${u.h}` : `${Math.floor(m / 60)} ${u.h} ${rest} ${u.min}`
}

/** The big figure: the number, with its unit small beside it. */
function Big({ min, units }: { min: number; units: BooksCopy['units'] }) {
  const m = Math.round(min)
  if (m < 60) {
    return (
      <>
        {m}
        <small>{units.min}</small>
      </>
    )
  }
  const rest = m % 60
  return (
    <>
      {Math.floor(m / 60)}
      <small>{units.h}</small>
      {rest === 0 ? null : (
        <>
          {' '}
          {rest}
          <small>{units.min}</small>
        </>
      )}
    </>
  )
}

const times = (n: number, t: BooksCopy['times']) => (n === 1 ? t.once : n === 2 ? t.twice : t.many(num(n)))

/** Sub-line parts that exist, joined with the separator; a part that is null takes its separator with it. */
const joined = (parts: (string | null | false)[]) => parts.filter((p): p is string => !!p).join(' · ')

/** What each purpose is drawn in; its words are `copy.purposes`. */
const PURPOSE_COLORS: Record<string, string> = {
  Work: 'var(--accent)',
  Answering: 'var(--signal)',
  Triage: '#7a8fa0',
  Judge: 'var(--pass)',
  Discussion: 'var(--held)',
  Pr: 'var(--held)',
}

function Figure({ big, label, sub }: { big: ReactNode; label: string; sub: string }) {
  return (
    <div className="fig">
      <div className="n">{big}</div>
      <div className="l">{label}</div>
      {sub ? <div className="s">{sub}</div> : null}
    </div>
  )
}

function receiptCard(r: MedianReceipt | RealReceipt, landed: number, copy: BooksCopy) {
  const cost = r.cost === null ? '—' : usd(r.cost)
  const rows = [
    { key: copy.receiptRows.fixRounds, value: num(r.fixRounds) },
    { key: copy.receiptRows.machine, value: span(r.machineMinutes, copy.units) },
    { key: copy.receiptRows.asked, value: times(r.waits, copy.times) },
  ]
  if (r.median) {
    return (
      <Receipt
        key="median"
        label={copy.receiptLabel}
        issue={copy.medianTicket.issue}
        title={copy.medianTicket.title(landed)}
        status={{ kind: 'landed', text: copy.landedStatus }}
        rows={rows}
        costLabel={copy.medianTicket.costLabel}
        cost={cost}
        stamp={{ kind: 'typical', text: copy.stamps.typical, shown: true }}
        footnote={
          <>
            <span className="r-real">{copy.real}</span> {copy.medianTicket.note}
          </>
        }
      />
    )
  }
  if (r.passes > 1) rows.push({ key: copy.receiptRows.attempts, value: num(r.passes) })
  const status =
    r.outcome === 'landed'
      ? ({ kind: 'landed', text: copy.landedStatus } as const)
      : r.outcome === 'closed'
        ? ({ kind: 'closed', text: copy.closedStatus } as const)
        : ({ kind: 'waiting', text: copy.openStatus } as const)
  const stamp =
    r.outcome === 'landed'
      ? { kind: 'landed' as const, text: copy.stamps.landed, shown: true }
      : r.outcome === 'closed'
        ? { kind: 'closed' as const, text: copy.stamps.notLanded, shown: true }
        : undefined
  return (
    <Receipt
      key={r.number}
      label={copy.receiptLabel}
      issue={joined([
        copy.ticket.issue(r.number),
        r.kind && r.kind.toUpperCase(),
        copy.ticket.percentile(r.percentile),
      ])}
      title={r.title}
      status={status}
      rows={rows}
      costLabel={copy.ticket.costLabel}
      cost={cost}
      stamp={stamp}
      footnote={
        <>
          <span className="r-real">{copy.real}</span> {copy.ticket.note}
          {r.outcome === 'open' ? ` · ${copy.ticket.stillOpen}` : null}
          {' · '}
          <a className="r-open" href={`${REPO}/issues/${r.number}`}>
            {copy.ticket.link(r.number)}
          </a>
        </>
      }
    />
  )
}

export function BooksSection({ books, copy = HOME_COPY.en.books }: { books: Books; copy?: BooksCopy }) {
  const { window, outcomes, fixRounds, cost, machineMinutes, elapsedMinutes } = books
  const finished = outcomes.landed + outcomes.closed
  const landedShare = finished > 0 ? pct(outcomes.landed / finished) : null
  const spend = (books.spendShare ?? []).filter((s) => Math.round(s.share * 100) > 0)
  const showSpend = books.spendShare !== null && cost.median !== null && spend.length > 0

  return (
    <section className="books" id="books" aria-labelledby="books-title">
      <div className="books-head">
        <div>
          <p className="kicker">{copy.kicker}</p>
          <h2 id="books-title">{copy.title}</h2>
          <p>
            {copy.intro.before}
            <code>{window.from}</code>
            {copy.intro.between}
            <code>{window.to}</code>
            {copy.intro.after}
          </p>
        </div>
        {books.landedAllTime ? (
          <div className="books-total">
            <span className="real-badge">{copy.realData}</span>
            <div className="books-total-n">{books.landedAllTime.count.toLocaleString('en-US')}</div>
            <div className="books-total-l">{copy.totalLabel}</div>
            <div className="books-total-s">
              {copy.since(books.landedAllTime.since, books.landedAllTime.asOf.slice(0, 10))}
            </div>
          </div>
        ) : (
          <div className="books-badge">
            <span className="real-badge">{copy.realData}</span>
          </div>
        )}
      </div>

      {finished > 0 ? (
        <div className="outcome">
          <div className="outcome-head">
            <b>{copy.finished(finished)}</b>
            <span>{copy.onceEach}</span>
          </div>
          <div className="outcome-bar">
            <i className="landed" style={{ width: `${(outcomes.landed / finished) * 100}%` }} />
            <i className="closed" style={{ width: `${(outcomes.closed / finished) * 100}%` }} />
          </div>
          <div className="outcome-key">
            <span>
              <i className="landed" />
              <b>{copy.landed(outcomes.landed)}</b> · {landedShare}
            </span>
            <span>
              <i className="closed" />
              <b>{copy.closed(outcomes.closed)}</b>
              {copy.closedBy}
            </span>
            <span>
              <i className="open" />
              <b>{copy.open(outcomes.open)}</b>
              {copy.openAt}
            </span>
          </div>
        </div>
      ) : null}

      <div className="figs">
        {fixRounds.zeroOrOneShare !== null ? (
          <Figure
            big={pct(fixRounds.zeroOrOneShare)}
            label={copy.fixRoundsLabel}
            sub={joined([
              fixRounds.median !== null && copy.median(num(fixRounds.median)),
              fixRounds.fiveOrMoreShare !== null && copy.neededFive(pct(fixRounds.fiveOrMoreShare)),
            ])}
          />
        ) : null}
        {cost.median !== null ? (
          <Figure
            big={usd(cost.median)}
            label={copy.costLabel}
            sub={joined([
              cost.mean !== null && copy.mean(usd(cost.mean)),
              cost.p90 !== null && copy.under90(usd(cost.p90)),
              cost.includesEstimates && copy.estimates,
              cost.costUnknown > 0 && copy.unpriced(cost.costUnknown),
            ])}
          />
        ) : null}
        {machineMinutes.median !== null ? (
          <Figure
            big={<Big min={machineMinutes.median} units={copy.units} />}
            label={copy.machineLabel}
            sub={joined([
              machineMinutes.mean !== null && copy.mean(span(machineMinutes.mean, copy.units)),
              copy.machineNote,
            ])}
          />
        ) : null}
        {elapsedMinutes.median !== null ? (
          <Figure
            big={<Big min={elapsedMinutes.median} units={copy.units} />}
            label={copy.elapsedLabel}
            sub={joined([
              elapsedMinutes.mean !== null && copy.mean(span(elapsedMinutes.mean, copy.units)),
              elapsedMinutes.withinHourShare !== null && copy.withinHour(pct(elapsedMinutes.withinHourShare)),
              books.waitedShare !== null && copy.waited(pct(books.waitedShare)),
            ])}
          />
        ) : null}
      </div>

      {showSpend && cost.median !== null ? (
        <div className="money">
          <div className="money-head">
            <b>{copy.moneyHead(usd(cost.median))}</b>
            <span>{copy.moneyNote}</span>
          </div>
          <div className="outcome-bar">
            {spend.map((s) => (
              <i
                key={s.purpose}
                style={{
                  width: `${s.share * 100}%`,
                  background: PURPOSE_COLORS[s.purpose] ?? 'var(--muted)',
                }}
              />
            ))}
          </div>
          <div className="outcome-key">
            {spend.map((s) => {
              const p = copy.purposes[s.purpose] ?? { label: s.purpose, rest: '' }
              return (
                <span key={s.purpose}>
                  <i style={{ background: PURPOSE_COLORS[s.purpose] ?? 'var(--muted)' }} />
                  <b>{p.label}</b> {pct(s.share)}
                  {p.rest ? ` — ${p.rest}` : ''}
                </span>
              )
            })}
          </div>
        </div>
      ) : null}

      {books.receipts.length > 0 ? (
        <div className="real-grid">{books.receipts.map((r) => receiptCard(r, outcomes.landed, copy))}</div>
      ) : null}

      <p className="books-repro">
        {copy.repro.lead}{' '}
        <code>
          lingtai report --from {window.from} --to {window.to} --project lingtai
        </code>
        {copy.repro.tail}
      </p>
    </section>
  )
}
