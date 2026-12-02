'use client'

import { usePathname } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'

import { LANG_KEY, t, twinOf, type Lang } from '@/lib/lang'

/**
 * The choice travels in the link, not in a click handler: a middle click or
 * "Open link in new tab" never runs `onClick`, so the English page they open
 * would find `zh` still stored and be sent back. A link to either language
 * carries `?lang=<target>`, and each layout's `RememberedLang` records it on
 * arrival — however the link was opened, and with scripts off the link is still
 * a plain link to the same page.
 */
export function withChoice(href: string, lang: Lang): string {
  return `${href}?${LANG_KEY_PARAM}=${lang}`
}

const LANG_KEY_PARAM = 'lang'

/** What an English page does on arrival: remember `en`, or send a stored `zh` to `/zh/`. */
export function onArrival(
  pathname: string,
  search: string,
  stored: string | null,
): { store?: Lang; redirect?: string } {
  const chosen = new URLSearchParams(search).get(LANG_KEY_PARAM)
  if (chosen === 'en' || chosen === 'zh') return { store: chosen }
  if (pathname === '/' && stored === 'zh') return { redirect: '/zh/' }
  return {}
}

/**
 * The header's switch: a plain link to the same page in the other language.
 * It carries the choice (`withChoice`) in both directions, so a reader who
 * switched is not sent back by what they chose before.
 */
export function LangSwitch({ lang, here }: { lang: Lang; here: string }) {
  const target: Lang = lang === 'en' ? 'zh' : 'en'
  return (
    <a
      href={withChoice(twinOf(lang, here), target)}
      hrefLang={target === 'zh' ? 'zh-CN' : 'en'}
      lang={target === 'zh' ? 'zh-CN' : 'en'}
      aria-label={t(lang).switchLabel}
      data-lang-switch={target}
    >
      {t(lang).switchTo}
    </a>
  )
}

/**
 * A link to an English page that records the choice: followed from a `/zh/`
 * page, a plain link to `/` would be sent straight back by `RememberedLang`
 * while `zh` is stored.
 */
export function EnglishLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={withChoice(href, 'en')} hrefLang="en" lang="en">
      {children}
    </a>
  )
}

/**
 * Rendered by the English layout. On arrival it records a choice the link
 * carried; on `/` alone, a reader who chose Chinese last time is sent to
 * `/zh/`. Nothing else redirects, and nothing reads the browser's language — a
 * first visit is English. Storage may be disabled: then nothing is remembered.
 *
 * It runs on every path change, not once per mount: the layout persists across
 * client navigation, so a brand click from a docs page back to `/` mounts
 * nothing, and a stored `zh` would otherwise go unread.
 */
export function RememberedLang() {
  const pathname = usePathname()
  useEffect(() => {
    try {
      const act = onArrival(location.pathname, location.search, localStorage.getItem(LANG_KEY))
      if (act.store !== undefined) localStorage.setItem(LANG_KEY, act.store)
      if (act.redirect !== undefined) location.replace(act.redirect)
    } catch {
      // Storage disabled: stay on the English page.
    }
  }, [pathname])
  return null
}
