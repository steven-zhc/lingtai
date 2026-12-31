import { notFound } from 'next/navigation'

import { ticketIdOf } from '@/lib/paths'
import { loadUseCasesTab } from '@/lib/task'
import { measure } from '@/lib/timing'
import { TimingMeta } from '@/lib/timing-meta'

import { TabFailed } from '../../../../../tab-failed.tsx'
import { guarded } from '../../../../../tab-view.ts'
import { UseCasesView } from '../../../../../use-cases-view.tsx'

export const dynamic = 'force-dynamic'

/**
 * `/p/<project>/ticket/<n>/use-cases`: the ticket's Use cases view (#1961). Its loader is its own and **never
 * `loadTask`**; a ticket none of whose attempts ran acceptance has no such page.
 */
export default async function UseCasesPage({ params }: { params: Promise<{ project: string; n: string }> }) {
  const { project, n } = await params
  const taskId = ticketIdOf(project, n)
  if (taskId === null) notFound()
  const [read, timings] = await measure(() => guarded(() => loadUseCasesTab(taskId)), { label: '/task tab' })
  if (read.status === 'missing') notFound()
  return (
    <>
      <TimingMeta timings={timings} />
      {read.status === 'failed' ? <TabFailed what="the use cases" /> : <UseCasesView detail={read.detail} />}
    </>
  )
}
