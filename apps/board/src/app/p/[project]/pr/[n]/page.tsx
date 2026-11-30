/**
 * `/p/<project>/pr/<n>` — one PR's page (#1320, 0130 §5); `n` is Lingtai's id, or `next` for the draft. Everything the log
 * answers is sent at once; the code host's one word streams in after it (#884). Appends nothing: its buttons are server
 * actions that call `@lingtai/project`'s commands.
 */
import { hasGitHubAuth } from '@lingtai/env'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'

import { filterOptions, onBoardProjects } from '@/lib/board'
import { lockMap } from '@/lib/lock-marks.ts'
import { readProjectLocks, readRegistered } from '@/lib/locks.ts'
import { modeMarks } from '@/lib/mode-mark.ts'
import { recipePath } from '@/lib/paths'
import { soloSentence } from '@/lib/pr-board.ts'
import { loadPrDetail, placeViewsOf, readHostPull } from '@/lib/prs.ts'
import { sandboxStates } from '@/lib/sandbox-state.ts'
import { TimingMeta } from '@/lib/timing-meta'

import { FooterFetched } from '../../../../footer-fetched'
import { Follow } from '../../../../live'
import { LockBanner, pauseSlot } from '../../../../lock-banner'
import { PrDetail } from '../../../../pr-detail'
import { HostFallback, PrFixSlot, PrGeneratedStream, PrHostLine } from '../../../../pr-host-stream'
import { Skeleton } from '../../../../skeleton'
import { RecipeBar } from '../../recipe/recipe-bar'

export const dynamic = 'force-dynamic'

async function Detail({
  project,
  n,
  load,
}: {
  project: string
  n: number | 'next' | null
  load: ReturnType<typeof loadPrDetail> | null
}) {
  if (n === null || load === null) return <p className="pr-note">There is no PR numbered like that.</p>
  const [read, timings] = await load
  const withMeta = (node: ReactNode) => (
    <>
      <TimingMeta timings={timings} />
      {node}
    </>
  )
  if (read.kind === 'unknown')
    return withMeta(<p className="pr-note">No project named {project} is registered here.</p>)
  if (read.kind === 'none')
    return withMeta(
      <p className="pr-note">
        {project} has no PR {n}.
      </p>,
    )
  if (read.kind === 'failed') {
    return withMeta(
      <p className="pr-refusal" role="alert">
        PR {n} of {project} could not be read: {read.error}
      </p>,
    )
  }
  if (read.kind === 'solo') {
    return withMeta(
      <p className="pr-note">
        {soloSentence(project, read.recipe)} — <Link href={recipePath(project)}>its recipe</Link>
      </p>,
    )
  }
  // One request for the poster line and the pr-fix offer: the promise is made here, once, and handed to both.
  const hostRead = read.ask === null ? null : readHostPull(project, read.ask)
  const host =
    hostRead === null ? null : (
      <Suspense fallback={<HostFallback />}>
        <PrHostLine read={hostRead} status={read.status} />
      </Suspense>
    )
  const fix =
    hostRead === null ? undefined : (
      <Suspense fallback={<Skeleton shape="lines" count={1} />}>
        <PrFixSlot project={project} n={read.view.n} read={hostRead} fix={read.view.fix} />
      </Suspense>
    )
  const generated =
    n === 'next' ? undefined : (
      <Suspense fallback={<HostFallback />}>
        <PrGeneratedStream project={project} n={n} />
      </Suspense>
    )
  return withMeta(<PrDetail project={project} view={read.view} host={host} generated={generated} fix={fix} />)
}

/** The breadcrumb's tail: the name the detail load computed, else `PR <n>` — a read that failed or threw leaves the address. */
async function PrTail({ load, n }: { load: ReturnType<typeof loadPrDetail>; n: number }) {
  const loaded = await load.catch(() => null)
  const read = loaded === null ? null : loaded[0]
  return read !== null && read.kind === 'team' && read.view.kind === 'pr' ? read.view.header.name : `PR ${n}`
}

export default async function Page({ params }: { params: Promise<{ project: string; n: string }> }) {
  const raw = await params
  const name = decodeURIComponent(raw.project)
  const n = raw.n === 'next' ? 'next' : /^[1-9]\d*$/.test(raw.n) ? Number(raw.n) : null
  // The detail load starts before any read of the bar, so the two run together. An invalid `n` starts none. The branch
  // below marks the promise handled while this page is still awaiting the bar; `Detail`'s own `await` still sees a
  // rejection.
  const load = n === null ? null : loadPrDetail(name, n)
  load?.catch(() => undefined)
  // The bar's reads depend on nothing of each other.
  const [listing, onBoardListing, locks, views, pause] = await Promise.all([
    readRegistered().then(
      (projects) => ({ projects, error: null as string | null }),
      (err: unknown) => ({ projects: [] as Awaited<ReturnType<typeof readRegistered>>, error: (err as Error).message }),
    ),
    onBoardProjects().then(
      (onBoard) => ({ onBoard, error: null as string | null }),
      (err: unknown) => ({ onBoard: [] as string[], error: (err as Error).message }),
    ),
    readProjectLocks(),
    placeViewsOf(name),
    pauseSlot(name),
  ])
  // The registered listing's message wins over the onboard listing's.
  const listingError = listing.error ?? onBoardListing.error
  const projects = listing.projects
  const onBoard = onBoardListing.onBoard
  const registered = projects.map((p) => p.project).filter((p): p is string => p !== null)
  return (
    <Follow>
      <main className="detail pr-page">
        <RecipeBar
          project={name}
          here="prs"
          tail={
            n === 'next' ? (
              'Next PR'
            ) : n === null || load === null ? undefined : (
              <Suspense fallback={`PR ${n}`}>
                <PrTail load={load} n={n} />
              </Suspense>
            )
          }
          filters={filterOptions(registered, onBoard)}
          registered={registered}
          app={hasGitHubAuth()}
          locks={lockMap(locks)}
          sandbox={sandboxStates(projects)}
          mode={modeMarks(projects)}
          views={views}
          pause={pause}
        />
        <LockBanner project={name} />
        {listingError === null ? null : (
          <p className="pr-refusal" role="alert">
            The list of projects could not be read: {listingError}
          </p>
        )}
        <Suspense fallback={null}>
          <Detail project={name} n={n} load={load} />
        </Suspense>
      </main>
      <FooterFetched />
    </Follow>
  )
}
