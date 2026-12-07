'use client'

import { useEffect } from 'react'

import { clickEvent, hold, setSink, sinkReady, track, trackingRefused, EVENTS } from '@/lib/analytics'
import type { Lang } from '@/lib/lang'

/**
 * Starts PostHog, once, from inside `RootHtml`.
 *
 * The key is inlined at build (`next.config.ts`'s `env`) as `''` when unset, so
 * the early return is a constant and the dynamic `import()` behind it is dropped:
 * a build without the key holds no PostHog code and makes no request.
 *
 * Nothing is stored in the browser (`cookieless_mode: 'always'`, with cookieless
 * server hash mode switched on in the PostHog project). The two clicks on
 * server-rendered links are caught by one listener on `document`, because
 * `Bar` and `Foot` are server components and cannot carry a handler.
 */
const KEY = process.env.LINGTAI_SITE_POSTHOG_KEY ?? ''

export function Analytics({ lang }: { lang: Lang }) {
  useEffect(() => {
    if (!KEY) return
    // posthog-js's cookieless mode captures even when the browser asks not to be
    // tracked, so the refusal is honoured here, before anything is loaded.
    if (trackingRefused(navigator, window)) return
    let cancelled = false
    // Listen and hold events now; the chunk may take a while and a click or a
    // copy before it arrives is still counted, once PostHog starts.
    hold()
    let settle: () => void = () => {}
    const loaded = new Promise<void>((resolve) => (settle = resolve))
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.('a')
      if (!anchor) return
      const hit = clickEvent(
        { href: anchor.getAttribute('href'), langSwitch: anchor.getAttribute('data-lang-switch') },
        lang,
        location.pathname,
      )
      if (hit === null) return
      track(hit.name, hit.props)
      // These two links unload the page. If PostHog has not started, the held
      // events would die with the document, so a plain click waits (at most
      // 1.5 s) for the chunk and then follows the link itself.
      const plain =
        event.button === 0 &&
        !event.defaultPrevented &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        (anchor.target === '' || anchor.target === '_self')
      if (!sinkReady() && plain) {
        event.preventDefault()
        const go = () => location.assign(anchor.href)
        void Promise.race([loaded, new Promise<void>((r) => setTimeout(r, 1500))]).then(() =>
          // Let the capture that just ran leave the page before it does.
          setTimeout(go, 50),
        )
      }
    }
    document.addEventListener('click', onClick)
    import('posthog-js')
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
        settle()
      })
      .catch(() => {
        setSink(null)
        settle()
      })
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
