/**
 * Which tab a case is in (ADR 0132 §2): the page it started on, until a `tab` step moves to the newest tab that page
 * opened, and back to the first on the next `open`. Written against the least a tab must answer, so the rule is
 * tested without a browser; `playwright.ts` hands it real pages.
 */
export interface Tab {
  isClosed(): boolean
  close(): Promise<void>
}

export interface Tabs<T extends Tab> {
  current(): T
  /** A tab the case's page opened. */
  opened(tab: T): void
  /** True once if a tab was opened since the last call (or `reset`): the step that opened it carries the case there. */
  takeOpened(): boolean
  /** Moves to the newest tab still open; null when none was opened since the last `reset`. `from === to` is a no-op. */
  switchToNewest(): { from: T; to: T } | null
  /** An `open`: closes every opened tab and returns to the first. */
  reset(): Promise<T>
}

export function makeTabs<T extends Tab>(first: T): Tabs<T> {
  let current = first
  let list: T[] = []
  let fresh = false
  return {
    current: () => current,
    opened: (tab) => {
      list.push(tab)
      fresh = true
    },
    takeOpened: () => {
      const was = fresh
      fresh = false
      return was
    },
    switchToNewest: () => {
      const to = [...list].reverse().find((t) => !t.isClosed())
      if (to === undefined) return null
      const from = current
      current = to
      return { from, to }
    },
    reset: () => {
      const open = list.filter((t) => !t.isClosed())
      list = []
      fresh = false
      current = first
      return Promise.all(open.map((t) => t.close().catch(() => undefined))).then(() => first)
    },
  }
}
