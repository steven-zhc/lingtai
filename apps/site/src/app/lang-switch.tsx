'use client'

import { useEffect, type ReactNode } from 'react'

import { LANG_KEY, t, twinOf, type Lang } from '@/lib/lang'

/**
 * The header's switch: a plain link to the same page in the other language.
 *
 * It works with scripts off. On click it also writes the language it is going
 * to — `en` as well as `zh`, since a reader who switched back to English must
 * not be sent to `/zh/` again by what they chose before. Storage may be
 * disabled, so the write is a best effort and never blocks the navigation.
 */
export function LangSwitch({ lang, here }: { lang: Lang; here: string }) {
  const target: Lang = lang === 'en' ? 'zh' : 'en'
  return (
    <a
      href={twinOf(lang, here)}
      hrefLang={target === 'zh' ? 'zh-CN' : 'en'}
      lang={target === 'zh' ? 'zh-CN' : 'en'}
      aria-label={t(lang).switchLabel}
      data-lang-switch={target}
      onClick={() => {
        try {
          localStorage.setItem(LANG_KEY, target)
        } catch {
          // Storage disabled: the choice is simply not remembered.
        }
      }}
    >
      {t(lang).switchTo}
    </a>
  )
}

/**
 * A link to an English page that remembers the choice: followed from a `/zh/`
 * page, a plain link to `/` would be sent straight back by `RememberedLang`
 * while `zh` is stored. Same best-effort write as the header's switch.
 */
export function EnglishLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      hrefLang="en"
      lang="en"
      onClick={() => {
        try {
          localStorage.setItem(LANG_KEY, 'en')
        } catch {
          // Storage disabled: the choice is simply not remembered.
        }
      }}
    >
      {children}
    </a>
  )
}

/**
 * Rendered by the English front page `/` and nowhere else: a reader who chose
 * Chinese last time is sent to `/zh/`. Nothing else redirects, and nothing reads
 * the browser's language — a first visit is English.
 */
export function RememberedLang() {
  useEffect(() => {
    try {
      if (localStorage.getItem(LANG_KEY) === 'zh') location.replace('/zh/')
    } catch {
      // Storage disabled: stay on the English page.
    }
  }, [])
  return null
}
