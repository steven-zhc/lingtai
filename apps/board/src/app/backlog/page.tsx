import type { BacklogEntry } from '@lingtai/projector'
/**
 * The backlog: minor findings passing gates raised, and what was decided
 * about each ([0038](../../../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md)
 * §5, `#137`).
 *
 * A read of `finding_backlog`, which is a reducer like `task_view` — nothing on
 * this page writes to it but the reducer. The two buttons append, through the same
 * functions `lingtai backlog` calls, and the next reduce closes the entry.
 *
 * **Read as it stands, and said so.** The page reduces nothing: a daemon older
 * than this projection follows `task_view` alone, so each render reads the table
 * and its lag (`@/lib/backlog`), and the footer (`FooterFetched`, a separate read at mount) says how far behind it is. It
 * catches up when something next appends with a projector, or on `lingtai
 * projection rebuild finding_backlog`. *Nothing open* is printed only at lag 0.
 */
import Link from 'next/link'

import { LockBanner, pauseSlot } from '@/app/lock-banner.tsx'
import { RecipeBar } from '@/app/p/[project]/recipe/recipe-bar.tsx'
import { backlogChip, currentBacklog } from '@/lib/backlog'
import { ticketPath } from '@/lib/paths'
import { readPlaceBar } from '@/lib/place-bar.ts'
import { prLinksOf } from '@/lib/prs.ts'

import { FooterFetched } from '../footer-fetched'
import { DecideFinding, OpenAccepted } from './decide-finding.tsx'

export const dynamic = 'force-dynamic'

function Entry({ entry, prs }: { entry: BacklogEntry; prs: Map<string, { name: string; href: string } | null> }) {
  const pr = entry.pr ? (prs.get(`${entry.project}:${entry.pr.n}`) ?? null) : null
  const where = entry.line === null ? entry.file : `${entry.file}:${entry.line}`
  return (
    <li>
      <p>
        <span className="mono">{where}</span> — {entry.claim}
      </p>
      <p className="why">fails when: {entry.failureScenario}</p>
      <p className="why">
        {entry.pr ? (
          pr === null ? (
            <>a PR of {entry.project}</>
          ) : (
            <Link href={pr.href}>{pr.name}</Link>
          )
        ) : entry.taskId !== null ? (
          <Link href={ticketPath(entry.taskId)}>#{entry.issue}</Link>
        ) : (
          <>unknown subject</>
        )}{' '}
        · {entry.step}:{entry.action} · <span className="mono">{entry.runId}</span> · seq {entry.raisedSeq} ·{' '}
        <span className="mono">{entry.key}</span>
      </p>
      {entry.status === 'open' ? (
        <DecideFinding project={entry.project} entryKey={entry.key} />
      ) : entry.status === 'accepted' && entry.proposedRef === null ? (
        <p className="why">
          accepted as {entry.kind} by {entry.decidedBy}, and no issue is recorded yet —{' '}
          <OpenAccepted project={entry.project} entryKey={entry.key} />
        </p>
      ) : entry.status === 'accepted' ? (
        <p className="why">
          accepted by {entry.decidedBy} →{' '}
          {entry.proposedUrl ? (
            <a href={entry.proposedUrl} target="_blank" rel="noreferrer">
              #{entry.proposedRef} ↗
            </a>
          ) : (
            entry.proposedRef
          )}
        </p>
      ) : (
        <p className="why">
          declined by {entry.decidedBy}: {entry.reason}
        </p>
      )}
    </li>
  )
}

export default async function BacklogPage() {
  return BacklogBody({ project: undefined })
}

/** `/backlog`, and `/p/<project>/backlog`, which shows the entries of that project alone. */
export async function BacklogBody({ project }: { project: string | undefined }) {
  const [read, bar] = await Promise.all([currentBacklog(), readPlaceBar(project)])
  const { currency } = read
  const entries = project === undefined ? read.entries : read.entries.filter((e) => e.project === project)
  const chip = backlogChip(currency)
  // An accepted entry whose issue is not recorded still owes something, so it
  // is listed with the open ones.
  const owed = (e: BacklogEntry) => e.status === 'open' || (e.status === 'accepted' && e.proposedRef === null)
  const open = entries.filter(owed)
  const decided = entries.filter((e) => !owed(e))
  const prs = await prLinksOf(entries.flatMap((e) => (e.pr ? [{ project: e.project, n: e.pr.n }] : [])))

  return (
    <>
      <main className="detail">
        <RecipeBar
          project={project}
          here={null}
          tail="Backlog"
          filters={bar.filters}
          registered={bar.registered}
          app={bar.app}
          locks={bar.locks}
          sandbox={bar.sandbox}
          mode={bar.mode}
          views={bar.views}
          pause={bar.isRegistered ? await pauseSlot(project) : undefined}
        />
        <LockBanner project={project} />
        {bar.listingError === null ? null : (
          <p className="pr-refusal" role="alert">
            The list of projects could not be read: {bar.listingError}
          </p>
        )}
        <div className="detail-body">
          <p className="pagefacts">{open.length} open · from findings the reviews raised</p>
          <section>
            <h2 className="sec-h">Open</h2>
            {open.length === 0 ? (
              <p className="why">
                {chip.current ? 'nothing open' : `nothing open that this page could read — ${chip.title}`}
              </p>
            ) : (
              <ul>
                {open.map((e) => (
                  <Entry key={`${e.project}:${e.key}`} entry={e} prs={prs} />
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="sec-h">Decided</h2>
            {decided.length === 0 ? (
              <p className="why">nothing decided yet</p>
            ) : (
              <ul>
                {decided.map((e) => (
                  <Entry key={`${e.project}:${e.key}`} entry={e} prs={prs} />
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
      <FooterFetched />
    </>
  )
}
