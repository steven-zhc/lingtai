/**
 * What an error boundary asks the log, as a function with no React in it so a test can drive it with fake timers (#1573).
 *
 * `askLog` reads the route's answer: `readable` and `unreadable` are the route's own words, and anything else —
 * a rejected fetch, a non-200, a body that is not the answer — is `unknown`, which is never read as *unreadable*.
 * `watchLog` asks once; on `unreadable` it asks again 30 s after each answer came back (one timer, re-armed only
 * then, so two asks are never in flight), and says `readable` once the log answers.
 */
export type LogAnswer = 'readable' | 'unreadable' | 'unknown'

export const RETRY_MS = 30_000

export async function askLog(fetchFn: typeof fetch): Promise<LogAnswer> {
  try {
    const res = await fetchFn('/api/log', { cache: 'no-store' })
    if (!res.ok) return 'unknown'
    const body = (await res.json()) as { readable?: unknown }
    return body.readable === true ? 'readable' : body.readable === false ? 'unreadable' : 'unknown'
  } catch {
    return 'unknown'
  }
}

export type Watch = {
  ask: () => Promise<LogAnswer>
  /** The first answer: `broke` (the log reads, or cannot be told) or `unreadable`. */
  onFirst: (state: 'broke' | 'unreadable') => void
  /** A later answer said the log reads again. */
  onRecovered: () => void
}

/** Starts asking; the returned function stops it (an unmount, or a new error). */
export function watchLog({ ask, onFirst, onRecovered }: Watch): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const retry = () => {
    timer = setTimeout(async () => {
      const answer = await ask()
      if (stopped) return
      if (answer === 'readable') onRecovered()
      else retry()
    }, RETRY_MS)
  }
  void ask().then((answer) => {
    if (stopped) return
    if (answer === 'unreadable') {
      onFirst('unreadable')
      retry()
    } else onFirst('broke')
  })
  return () => {
    stopped = true
    if (timer !== undefined) clearTimeout(timer)
  }
}
