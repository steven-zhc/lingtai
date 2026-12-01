'use client'

/**
 * The boundary for a page that threw (#1573). In production Next strips the error's message and passes only `digest`,
 * so the boundary cannot tell a log failure from any other throw by reading the error: it asks the log route — once per
 * caught error, and never on a page that rendered — and draws the 500 variant, or the 503 one when the route says the
 * log cannot be read, which then asks again every 30 s. A route that cannot be reached is *cannot tell*: the 500.
 * What it draws is `error-view.tsx`. Imports no server module (#230).
 */
import { usePathname, useRouter } from 'next/navigation'
import { startTransition, useEffect, useState } from 'react'

import { projectNamed } from '../lib/address.ts'
import { askLog, watchLog } from './error-ask.ts'
import { BoundaryView, commitOf, detailsOf, type BoundaryState, type Copied } from './error-view.tsx'

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter()
  const pathname = usePathname()
  const [state, setState] = useState<BoundaryState>('asking')
  const [copied, setCopied] = useState<Copied>('idle')
  // Captured once, at mount: the address and the time the page broke, not the ones of the last render.
  const [seen] = useState(() => ({
    address: typeof location === 'undefined' ? '' : location.pathname + location.search,
    time: new Date().toISOString(),
  }))
  const digest = error.digest ?? 'none'
  const commit = commitOf(process.env['LINGTAI_BOARD_COMMIT'])

  // The page re-renders from the server, then the boundary lets go of the error; a page that throws again remounts it.
  const refresh = () =>
    startTransition(() => {
      router.refresh()
      reset()
    })

  useEffect(() => {
    setState('asking')
    return watchLog({
      ask: () => askLog(fetch),
      onFirst: setState,
      onRecovered: () => refresh(),
    })
  }, [digest, router, reset])

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(
      () => setCopied('copied'),
      () => setCopied('failed'),
    )
  }
  return (
    <BoundaryView
      state={state}
      project={projectNamed(pathname)}
      address={seen.address}
      time={seen.time}
      digest={digest}
      commit={commit}
      copied={copied}
      onCopyDetails={() => copy(detailsOf({ ...seen, digest, commit }))}
      onCopyDoctor={() => copy('lingtai doctor')}
      onReload={() => location.reload()}
      onTryAgain={refresh}
    />
  )
}
