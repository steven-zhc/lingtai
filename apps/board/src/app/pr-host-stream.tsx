/**
 * The one thing a PR's page asks the code host (#1320, 0130 §5): *is this PR still open there?* — streamed in after
 * everything the log answers, as the Queued column's GitHub half is (#884). One request per render, and a failed one is
 * said in place and never read as *closed*. **Nothing is appended from here**: #1317's sweep records a merge.
 */
import { type PrState } from '@lingtai/domain'

import { type HostRead, fixOffered, hostLine, type PageFix } from '@/lib/pr-page.ts'
import { readGeneratedBody } from '@/lib/prs.ts'

import { PrFixOffer } from './pr-detail'
import { GeneratedBox } from './pr-generated-box'
import { Skeleton } from './skeleton'

export function HostFallback() {
  return <Skeleton shape="lines" count={1} />
}

/**
 * The poster's line and the pr-fix offer both wait on one host answer, so the page makes one request and hands the
 * promise to both: a second request would be GitHub asked twice per render. It never rejects (`readHostPull` answers
 * `failed`).
 */
export async function PrHostLine({ read, status }: { read: Promise<HostRead>; status: PrState['status'] }) {
  const line = hostLine({ status }, await read)
  return (
    <span className={line.failed ? 'prp-host failed' : 'prp-host'} role={line.failed ? 'alert' : undefined}>
      {line.text}
    </span>
  )
}

/** The pr-fix offer behind the host's word: drawn unless the host says the PR has ended; a failed read keeps it. */
export async function PrFixSlot({
  project,
  n,
  read,
  fix,
}: {
  project: string
  n: number | null
  read: Promise<HostRead>
  fix: PageFix | null
}) {
  if (fix === null || !fixOffered(await read)) return null
  return <PrFixOffer project={project} n={n} fix={fix} />
}

/** The read-only rest of the description, whose `Closes` lines wait on each ticket's state at its host. */
export async function PrGeneratedStream({ project, n }: { project: string; n: number }) {
  let body: string
  try {
    body = await readGeneratedBody(project, n)
  } catch (err) {
    return (
      <p
        className="pr-refusal"
        role="alert"
      >{`The rest of the description could not be read: ${(err as Error).message}`}</p>
    )
  }
  return <GeneratedBox value={body} />
}
