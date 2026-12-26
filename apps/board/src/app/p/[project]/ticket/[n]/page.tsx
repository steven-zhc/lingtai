import { notFound } from 'next/navigation'

import { ticketIdOf } from '@/lib/paths'
import { measure } from '@/lib/timing'
import { TimingMeta } from '@/lib/timing-meta'

import { AttemptTab } from '../../../../attempt-tab.tsx'
import { TabFailed } from '../../../../tab-failed.tsx'
import { loadDefaultTab } from '../../../../tab-view.ts'
import { UseCasesView } from '../../../../use-cases-view.tsx'

export const dynamic = 'force-dynamic'

/**
 * `/p/<project>/ticket/<n>`: the default tab, in place (#885). The attempt the page is
 * deciding on while the ticket is blocked, else the newest — `defaultTabOf`, the function the tab row marks the
 * selection with. A ticket with no attempt has no record and draws nothing here (#1653). Not a redirect: the URL stays
 * the one that was asked for. `?recipe=1` opens the attempt's Recipe, which is where an old `/sandbox` link lands.
 */
export default async function TaskDefaultTab({
  params,
  searchParams,
}: {
  params: Promise<{ project: string; n: string }>
  searchParams: Promise<{ recipe?: string | string[] }>
}) {
  const { project, n } = await params
  const taskId = ticketIdOf(project, n)
  if (taskId === null) notFound()
  const recipeOpen = (await searchParams).recipe === '1'
  const [read, timings] = await measure(() => loadDefaultTab(taskId), { label: '/task tab' })
  if (read.status === 'missing') notFound()
  return (
    <>
      <TimingMeta timings={timings} />
      {read.status === 'failed' ? (
        <TabFailed what="this tab" />
      ) : read.detail.kind === 'none' ? null : read.detail.kind === 'use-cases' ? (
        <UseCasesView detail={read.detail.detail} />
      ) : (
        <AttemptTab key={read.detail.detail.run.runId} detail={read.detail.detail} recipeOpen={recipeOpen} />
      )}
    </>
  )
}
