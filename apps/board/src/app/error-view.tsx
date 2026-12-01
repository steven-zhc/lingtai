/**
 * What the error boundary draws (#1573), apart from `error.tsx` because a Next special file exports its default and
 * nothing else, and so a test can render each state. Imports React-only modules (`bar.tsx`, `error-page.tsx`): it is
 * in a `"use client"` graph and no server module may be reached from it (#230).
 */
import Link from 'next/link'

import { homePath } from '@/lib/paths'

import { ErrorPage } from './error-page.tsx'

export type BoundaryState = 'asking' | 'broke' | 'unreadable'
export type Copied = 'idle' | 'copied' | 'failed'

/** The board's commit as the facts show it: the first seven characters, `dev` outside a build. */
export const commitOf = (raw: string | undefined): string => (raw ?? 'dev').slice(0, 7)

export function detailsOf(f: { address: string; time: string; digest: string; commit: string }): string {
  return [`address ${f.address}`, `time ${f.time}`, `digest ${f.digest}`, `board ${f.commit}`].join('\n')
}

/** Writes to the clipboard; a missing API (an insecure context has none) and a refusal both answer `false`. */
export async function copyText(clipboard: Pick<Clipboard, 'writeText'> | undefined, text: string): Promise<boolean> {
  try {
    await clipboard!.writeText(text)
    return true
  } catch {
    return false
  }
}

/** The minimal bar of an error page: `Lingtai / <project>` as plain links, with no search, report, health or menus. */
function ErrorBar({ project }: { project: string | undefined }) {
  return (
    <div className="bar">
      <Link className="brand" href={homePath(undefined)}>
        <span className="mark" aria-hidden="true" />
        Lingtai
      </Link>
      {project === undefined ? null : (
        <>
          <span className="sep" aria-hidden="true" />
          <Link className="navlink" href={homePath(project)}>
            {project}
          </Link>
        </>
      )}
    </div>
  )
}

export function BoundaryView({
  state,
  project,
  address,
  time,
  digest,
  commit,
  copied,
  onCopyDetails,
  onCopyDoctor,
  onReload,
  onTryAgain,
}: {
  state: BoundaryState
  project: string | undefined
  address: string
  time: string
  digest: string
  commit: string
  copied: Copied
  onCopyDetails: () => void
  onCopyDoctor: () => void
  onReload: () => void
  onTryAgain: () => void
}) {
  const asking = state === 'asking'
  const down = state === 'unreadable'
  const say = (label: string) => (copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Could not copy' : label)
  const facts = `${address} · ${time} · digest ${digest} · board ${commit}`
  return (
    <>
      <ErrorBar project={project} />
      <ErrorPage
        kind={down ? 503 : 500}
        title={down ? 'Lingtai cannot read its log' : 'This page broke'}
        explanation={
          down
            ? 'This page needs the log, and it did not answer. It asks again every 30 seconds.'
            : 'Something on this page threw before it could be drawn.'
        }
        secondary={
          <button type="button" className="btn" disabled={asking} onClick={down ? onCopyDoctor : onCopyDetails}>
            {down ? say('Copy lingtai doctor') : say('Copy details')}
          </button>
        }
        primary={
          <button type="button" className="btn pri" disabled={asking} onClick={down ? onTryAgain : onReload}>
            {down ? 'Try again' : 'Reload'}
          </button>
        }
        help={
          down ? (
            <p>
              Run <code>lingtai doctor</code> in a terminal: it says what is wrong with the log and the command that
              fixes it. This page re-renders on its own once the log answers.
            </p>
          ) : (
            <p>
              Reload draws the page again. If it breaks again, copy the details into a ticket: the digest names the
              error in the board&rsquo;s log (<code>~/.lingtai/board-prod.log</code> in production).
            </p>
          )
        }
        facts={facts}
      />
    </>
  )
}
