import { notFound } from 'next/navigation'

import { ticketIdOf } from '@/lib/paths'
import { loadTicketAnswer, loadTicketHead, loadTicketTab, withAnswer } from '@/lib/task'
import { measure } from '@/lib/timing'
import { TimingMeta } from '@/lib/timing-meta'

import { Deferred } from './deferred.tsx'
import { HistoryRow } from './history-row.tsx'
import { TabFailed } from './tab-failed.tsx'
import { guarded } from './tab-view.ts'
import { Ticket } from './ticket-tab.tsx'

/**
 * The right column's two panels, each a parallel-route slot (`@whole`, `@events`) under the ticket page (#1653, 0118 §2).
 *
 * **A panel reads only when its parameter says it is open.** A layout does not get `searchParams` and is not re-rendered
 * on a soft navigation, so the layout cannot decide this; a slot is a page of its own and can. With no parameter each
 * returns null having called nothing, so the layout's cost does not grow with the ticket's history. The link that opens
 * one is `PanelToggle`, drawn by the layout.
 */
type Params = Promise<{ project: string; n: string }>
type Search = Promise<{ whole?: string | string[]; events?: string | string[] }>

/** `?whole=1`: the whole ticket — the issue as GitHub has it, labels and body. */
export async function WholePanel({ params, searchParams }: { params: Params; searchParams: Search }) {
  if ((await searchParams).whole !== '1') return null
  const { project, n } = await params
  const taskId = ticketIdOf(project, n)
  if (taskId === null) notFound()
  // Not awaited: the panel is sent and the body streams in (0118 §2). Shared with the layout's read of the same answer.
  const answer = measure(() => loadTicketAnswer(taskId), { label: '/task github' }).then(([a]) => a)
  const [read, timings] = await measure(() => guarded(() => loadTicketHead(taskId)), { label: '/task tab' })
  if (read.status === 'missing') notFound()
  return (
    <div className="twhole" data-panel="whole">
      <TimingMeta timings={timings} />
      {read.status === 'failed' ? (
        <TabFailed what="the ticket" />
      ) : (
        <Deferred
          value={answer}
          fallback={
            <Ticket
              pending
              ticket={withAnswer(read.detail, {
                found: null,
                askedGitHub: false,
                title: null,
                labels: null,
                url: null,
                body: null,
                problem: null,
              })}
            />
          }
        >
          {(a) => <Ticket ticket={withAnswer(read.detail, a)} />}
        </Deferred>
      )}
    </div>
  )
}

/** `?events=1`: the ticket stream's own events. The one place `loadTicketTab` is called, and only when opened. */
export async function EventsPanel({ params, searchParams }: { params: Params; searchParams: Search }) {
  if ((await searchParams).events !== '1') return null
  const { project, n } = await params
  const taskId = ticketIdOf(project, n)
  if (taskId === null) notFound()
  const [read, timings] = await measure(() => guarded(() => loadTicketTab(taskId)), { label: '/task tab' })
  if (read.status === 'missing') notFound()
  return (
    <div className="tevents" data-panel="events">
      <TimingMeta timings={timings} />
      {read.status === 'failed' ? (
        <TabFailed what="the ticket's events" />
      ) : read.detail.events.length === 0 ? (
        <p className="empty">
          Nothing yet — this ticket has no events, and this is where the log will record what happens to it.
        </p>
      ) : (
        <ol className="history">
          {read.detail.events.map((h) => (
            <li key={h.seq}>
              <HistoryRow line={h} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
