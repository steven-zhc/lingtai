/**
 * `/p/<project>/pr/<n>` — one PR's page (#1320, 0130 §5); `n` is Lingtai's id, or `next` for the draft. Everything the log
 * answers is sent at once; the code host's one word streams in after it (#884). Appends nothing: its buttons are server
 * actions that call `@lingtai/project`'s commands.
 */
import { hasGitHubAuth } from '@lingtai/env'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'

import { filterOptions, onBoardProjects } from '@/lib/board'
import { lockMap } from '@/lib/lock-marks.ts'
import { readProjectLocks, readRegistered } from '@/lib/locks.ts'
import { modeMarks } from '@/lib/mode-mark.ts'
import { recipePath } from '@/lib/paths'
import { soloSentence } from '@/lib/pr-board.ts'
import { type PrRouteRead, loadPrDetail, placeViewsOf, readHostPull, resolvePrRoute } from '@/lib/prs.ts'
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
  typed,
  route,
  load,
}: {
  project: string
  /** What the person typed as the last segment: the words for a PR that is not there, never an internal id. */
  typed: string
  route: PrRouteRead | null
  load: ReturnType<typeof loadPrDetail> | null
}) {
  if (route === null) return <p className="pr-note">There is no PR addressed like that.</p>
  if (route.kind === 'failed') {
    return (
      <p className="pr-refusal" role="alert">
        The PR at /pr/{typed} of {project} could not be read: {route.error}
      </p>
    )
  }
  if (route.kind === 'none') {
    return (
      <p className="pr-note">
        {project} has no PR #{typed}.
      </p>
    )
  }
  if (load === null) return <p className="pr-note">There is no PR addressed like that.</p>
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
        {project} has no PR #{typed}.
      </p>,
    )
  if (read.kind === 'failed') {
    return withMeta(
      <p className="pr-refusal" role="alert">
        The PR at /pr/{typed} of {project} could not be read: {read.error}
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
    read.view.n === null ? undefined : (
      <Suspense fallback={<HostFallback />}>
        <PrGeneratedStream project={project} n={read.view.n} />
      </Suspense>
    )
  return withMeta(
    <PrDetail project={project} view={read.view} host={host} generated={generated} fix={fix} lines={read.lines} />,
  )
}

/** The breadcrumb's tail: the name the detail load computed, else the one the route already knew. */
async function PrTail({ load, name }: { load: ReturnType<typeof loadPrDetail>; name: string }) {
  const loaded = await load.catch(() => null)
  const read = loaded === null ? null : loaded[0]
  return read !== null && read.kind === 'team' && read.view.kind === 'pr' ? read.view.header.name : name
}

/** The detail read for what the route resolved to; none for a redirect, a miss or a failure. */
function startLoad(project: string, typed: string, route: PrRouteRead): ReturnType<typeof loadPrDetail> | null {
  const load =
    route.kind === 'render'
      ? loadPrDetail(project, route.pr.n ?? 0, { alsoMeant: route.alsoMeant, alsoMeantError: route.alsoMeantError })
      : route.kind === 'next'
        ? route.submitted === null
          ? loadPrDetail(project, 'next')
          : loadPrDetail(project, route.submitted.n ?? 0, { nextBeside: true })
        : route.kind === 'direct'
          ? loadPrDetail(project, typed === 'next' ? 'next' : Number(typed))
          : null
  // Marked handled while the page still awaits the bar; `Detail`'s own `await` still sees a rejection.
  load?.catch(() => undefined)
  return load
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ project: string; n: string }>
  /** `?view=n` asks for the older PR a host number shadows; `?view=draft` for Next PR beside a PR being submitted. */
  searchParams?: Promise<{ view?: string | string[] }>
}) {
  const raw = await params
  const asked = searchParams === undefined ? undefined : (await searchParams).view
  const view = asked === 'n' || asked === 'draft' ? asked : undefined
  const name = decodeURIComponent(raw.project)
  const typed = raw.n
  const valid = typed === 'next' || /^[1-9]\d*$/.test(typed)
  // The route is resolved before anything renders, beside the bar's reads: `redirect()` is an HTTP 307 only while the
  // response has not started streaming, and `Detail` sits under `<Suspense>`. An invalid segment resolves nothing.
  // The detail load starts the moment the PR is known, beside the bar's reads. `loadPrDetail` takes Lingtai's id: the one place `n` is still the key.
  const resolving = valid
    ? resolvePrRoute(name, typed, view).then((route) => ({ route, load: startLoad(name, typed, route) }))
    : null
  resolving?.catch(() => undefined)
  // The bar's reads depend on nothing of each other.
  const [listing, onBoardListing, locks, views, pause, resolved] = await Promise.all([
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
    resolving,
  ])
  const route = resolved === null ? null : resolved.route
  const load = resolved === null ? null : resolved.load
  if (route !== null && route.kind === 'redirect') redirect(route.to)
  const tailName = route !== null && (route.kind === 'render' || route.kind === 'next') ? route.name : null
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
            load === null || tailName === null ? undefined : (
              <Suspense fallback={tailName}>
                <PrTail load={load} name={tailName} />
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
          <Detail project={name} typed={typed} route={route} load={load} />
        </Suspense>
      </main>
      <FooterFetched />
    </Follow>
  )
}
