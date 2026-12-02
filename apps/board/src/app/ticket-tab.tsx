import type { TicketView } from '@/lib/task'

import { DocumentBody } from './markdown.tsx'
import { Skeleton } from './skeleton.tsx'

/**
 * *The whole ticket*, in the right column (#1653): the title, the kind, the labels, the link and the whole body.
 *
 * It is drawn only once the link that opens it has been followed, so the link already disclosed it and the body is not
 * folded again inside.
 *
 * The body renders as markdown, sanitised, because it *is* markdown: somebody
 * wrote it on GitHub in a box that says so. It is also the one thing on this
 * page written by whoever can file an issue on a managed repository, so how it
 * is rendered is a security question and is answered once, in `markdown.tsx`.
 */
export function Ticket({ ticket, pending = false }: { ticket: TicketView; pending?: boolean }) {
  return (
    <>
      <p className="tref">
        <span className="mono">#{ticket.ref}</span>
        {ticket.kind ? <span className="pill">{ticket.kind}</span> : null}
        {/* The kind *is* one of the labels — that is how `source.kinds` picks it
            up — so listing every label beside it showed `bug  bug` on every
            ticket in the repository (#111). The pill first, because it is the
            one label the conductor acts on; the rest after, once each. */}
        {ticket.labels
          .filter((l) => l !== ticket.kind)
          .map((l) => (
            <span key={l} className="pill">
              {l}
            </span>
          ))}
        {ticket.url ? (
          <a className="tlink" href={ticket.url} target="_blank" rel="noreferrer">
            on GitHub ↗
          </a>
        ) : null}
      </p>

      <h3 className="ttitle">{ticket.title ?? '(no title was recorded)'}</h3>

      <div className={pending ? undefined : 'arrive'}>
        {ticket.body ? <DocumentBody source="ticket-body" text={ticket.body} rawClass="tbodytext" /> : null}

        {/* Never merely absent. An App that cannot reach the repository, a
          project that was never registered and an issue that has been deleted
          all render as a ticket with no body, and only the reason tells them
          apart (#76, one page along). The sentence names GitHub only where
          GitHub was actually asked — `askedGitHub` — because a project whose
          tickets live in the database was never going to be (#384). */}
        {pending ? (
          <Skeleton shape="lines" count={3} />
        ) : ticket.problem ? (
          <p className={ticket.askedGitHub ? 'refusal' : 'note'}>
            {ticket.askedGitHub ? `The issue could not be read from GitHub: ${ticket.problem}` : ticket.problem}
          </p>
        ) : ticket.body ? null : (
          <p className="empty">This issue has no body.</p>
        )}
      </div>
    </>
  )
}
