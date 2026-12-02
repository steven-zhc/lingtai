'use client'

import { useEffect, useState, type ReactNode } from 'react'

/**
 * Hides what it holds until `shown` is true, **without ever unmounting it**.
 *
 * Discussion is never inside a boundary (`standing.tsx`): an unsent question must
 * survive the ticket's first event. For a ticket the log has never touched it is
 * still drawn only once GitHub has said the issue exists, so its visibility
 * depends on an answer — and a `Suspense` around it for those tickets alone would
 * remount it when `untouched` turns false. This wrapper is always there instead,
 * and only its `hidden` attribute changes. A promise starts hidden, and never
 * suspends.
 */
export function Reveal({ shown, children }: { shown: boolean | Promise<boolean>; children: ReactNode }) {
  const [answered, setAnswered] = useState(false)
  useEffect(() => {
    if (typeof shown === 'boolean') return
    let live = true
    void shown.then((v) => {
      if (live) setAnswered(v)
    })
    return () => {
      live = false
    }
  }, [shown])
  const visible = typeof shown === 'boolean' ? shown : answered
  return <div hidden={!visible}>{children}</div>
}
