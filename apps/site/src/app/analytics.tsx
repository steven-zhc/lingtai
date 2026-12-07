'use client'

import { useEffect } from 'react'

import { clickEvent, setSink, startAnalytics, track, trackingRefused, EVENTS } from '@/lib/analytics'
import type { Lang } from '@/lib/lang'

/**
 * Starts PostHog, once, from inside `RootHtml`.
 *
 * The key is inlined at build (`next.config.ts`'s `env`) as `''` when unset, so
 * the loader is `null` and the dynamic `import()` is dropped: a build without
 * the key holds no PostHog code and makes no request (`startAnalytics`).
 *
 * Nothing is stored in the browser (`cookieless_mode: 'always'`, with cookieless
 * server hash mode switched on in the PostHog project). The two clicks on
 * server-rendered links are caught by one listener on `document`, because
 * `Bar` and `Foot` are server components and cannot carry a handler.
 */
const KEY = process.env.LINGTAI_SITE_POSTHOG_KEY ?? ''

export function Analytics({ lang }: { lang: Lang }) {
  useEffect(() => {
    // The ternary is a constant when the key is `''`, so the `import()` is dropped
    // from a build without it; `startAnalytics` holds the rest of the guard.
    const loading = startAnalytics(KEY, trackingRefused(navigator, window), KEY ? () => import('posthog-js') : null)
    if (loading === null) return
    let cancelled = false
    // Never delays a click: a link that leaves the page before PostHog has
    // started loses its event rather than waiting for the chunk.
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.('a')
      if (!anchor) return
      const hit = clickEvent(
        { href: anchor.getAttribute('href'), langSwitch: anchor.getAttribute('data-lang-switch') },
        lang,
        location.pathname,
      )
      if (hit !== null) track(hit.name, hit.props)
    }
    document.addEventListener('click', onClick)
    loading
      .then(({ default: posthog }) => {
        if (cancelled) return
        posthog.init(KEY, {
          api_host: '/ingest',
          ui_host: 'https://us.posthog.com',
          cookieless_mode: 'always',
          person_profiles: 'identified_only',
          respect_dnt: true,
          capture_pageview: 'history_change',
          capture_pageleave: true,
          capture_heatmaps: true,
          loaded: (ph) => ph.register({ lang }),
        })
        setSink((name, props) => posthog.capture(name, props))
      })
      .catch(() => setSink(null))
    return () => {
      cancelled = true
      document.removeEventListener('click', onClick)
      setSink(null)
    }
  }, [lang])
  return null
}

/** An empty marker after a chapter's last paragraph; when it scrolls into view the chapter was read to its end, once. */
export function ReadToEnd({ slug, lang }: { slug: string; lang: Lang }) {
  useEffect(() => {
    const node = document.getElementById('read-to-end')
    if (node === null || typeof IntersectionObserver === 'undefined') return
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        watcher.disconnect()
        track(EVENTS.docReadToEnd, { slug, lang })
      }
    })
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [slug, lang])
  return <span id="read-to-end" aria-hidden="true" />
}
