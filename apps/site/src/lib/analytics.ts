/**
 * The seam every analytics call goes through. A call site imports this file and
 * never `posthog-js`, so a build without the key carries no PostHog code and a
 * test can record what would have been sent without a network.
 */
import type { Lang } from './lang'

export const EVENTS = {
  installCommandCopied: 'install_command_copied',
  languageSwitched: 'language_switched',
  docReadToEnd: 'doc_read_to_end',
  githubClicked: 'github_clicked',
} as const

export type EventName = (typeof EVENTS)[keyof typeof EVENTS]
export type Props = Record<string, string>
export type Sink = (name: EventName, props: Props) => void

/** The repository the header and footer link to; kept equal to `REPO` in `app/chrome.tsx`. */
export const REPO_URL = 'https://github.com/steven-zhc/lingtai'

let sink: Sink | null = null
/** Events that happened while PostHog was loading; `null` when nothing is loading. */
let held: Array<[EventName, Props]> | null = null
const HELD_MAX = 50

/** PostHog's chunk is on its way: keep events until `setSink` hands them over. */
export function hold(): void {
  if (sink === null && held === null) held = []
}

/**
 * The loader sets this once PostHog has started; a test sets a recorder. `null`
 * turns it off and drops whatever was held (PostHog will not start).
 */
export function setSink(next: Sink | null): void {
  sink = next
  const pending = held
  held = null
  if (next === null || pending === null) return
  for (const [name, props] of pending) track(name, props)
}

/**
 * The loader's guard: with no key, or a browser that asks not to be tracked,
 * `load` is never called and nothing is held; otherwise events are held and
 * `load`'s promise is returned. `load` is `null` when the build has no key.
 */
export function startAnalytics<T>(key: string, refused: boolean, load: (() => Promise<T>) | null): Promise<T> | null {
  if (!key || refused || load === null) return null
  hold()
  return load()
}

/** True when the browser asks not to be tracked (DNT or Global Privacy Control). */
export function trackingRefused(
  nav: {
    doNotTrack?: string | null
    msDoNotTrack?: string | null
    globalPrivacyControl?: boolean
  },
  win: object = {},
): boolean {
  const yes = (v: string | null | undefined) => v === '1' || v === 'yes'
  return (
    nav.globalPrivacyControl === true ||
    yes(nav.doNotTrack) ||
    yes(nav.msDoNotTrack) ||
    yes((win as { doNotTrack?: string | null }).doNotTrack)
  )
}

/** Send one event. With no sink: held while PostHog loads, otherwise (no key) dropped. */
export function track(name: EventName, props: Props = {}): void {
  if (sink === null) {
    if (held !== null && held.length < HELD_MAX) held.push([name, props])
    return
  }
  try {
    sink(name, props)
  } catch {
    // Analytics never breaks a page.
  }
}

/** What a click on an anchor means, from the attributes alone. */
export function clickEvent(
  anchor: { href: string | null; langSwitch: string | null },
  lang: Lang,
  pathname: string,
): { name: EventName; props: Props } | null {
  if (anchor.langSwitch === 'en' || anchor.langSwitch === 'zh') {
    return { name: EVENTS.languageSwitched, props: { from: lang, to: anchor.langSwitch } }
  }
  if (anchor.href === REPO_URL) {
    return { name: EVENTS.githubClicked, props: { page: pathname } }
  }
  return null
}
