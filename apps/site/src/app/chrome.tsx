import Link from 'next/link'
import { Fragment } from 'react'

import { localise, t, type Lang } from '@/lib/lang'

import { EnglishLink, LangSwitch } from './lang-switch'

export const REPO = 'https://github.com/steven-zhc/lingtai'
export const SITE_URL = 'https://lingtai.hczhang.com'

/**
 * Where `install.sh` is fetched from.
 *
 * The site serves its own `public/install.sh`. The script fetches artifacts
 * straight from GitHub Releases, as does `lingtai upgrade`.
 */
export const INSTALL_URL = `${SITE_URL}/install.sh`

/**
 * The bar, and it is the board's bar.
 *
 * `.bar`, `.brand`, `.mark`, `.sep` and `.chip` are all defined in the
 * product's stylesheet. Reusing the classes rather than the look is what makes
 * "the site extends the product's palette" a fact the build enforces instead of
 * an intention somebody has to keep.
 */
/** The public docs, in the order the Docs menu lists them. A rule is drawn after `rule`. Words are `menu_<slug>` and `menu_<slug>_note` in the dictionaries. */
export const DOCS_MENU: { slug: string; label: string; note?: string; rule?: boolean }[] = [
  { slug: 'fit', label: "Who it's for", note: 'Lingtai, or an agent on its own' },
  { slug: 'install', label: 'Install', note: 'Five minutes, before the tutorial' },
  { slug: 'tutorial', label: 'Tutorial', note: 'One ticket, start to finish' },
  { slug: 'concepts', label: 'Concepts', note: 'The steps of an attempt' },
  { slug: 'requirements', label: 'Requirements', note: 'What it needs' },
  { slug: 'safety', label: 'What an agent can touch', note: 'Before you run it', rule: true },
  { slug: 'recipe', label: 'Recipe' },
  { slug: 'cli', label: 'CLI' },
  { slug: 'plugins', label: 'Plugins' },
  { slug: 'events', label: 'Events' },
  { slug: 'from-symphony', label: 'Coming from Symphony' },
]

/**
 * The items are plain anchors, not `Link`: `<details>` keeps its `open` in the
 * DOM, so a client navigation between docs pages would leave the menu open over
 * the page just reached. A full load comes back closed, and no script is needed.
 */
export function Bar({ lang, here }: { lang: Lang; here: string | null }) {
  const words = t(lang) as Record<string, string>
  return (
    <header className="bar">
      <Link href={localise(lang, '/')} className="brand">
        <span className="mark" aria-hidden />
        Lingtai
      </Link>
      <details className="docs-menu">
        <summary>{words.docs}</summary>
        <div className="docs-menu-list">
          {DOCS_MENU.map((d) => {
            const key = `menu_${d.slug.replaceAll('-', '_')}`
            const note = d.note === undefined ? undefined : words[`${key}_note`]
            return (
              <Fragment key={d.slug}>
                <a href={localise(lang, `/docs/${d.slug}/`)}>
                  {words[key]}
                  {note !== undefined && <small>{note}</small>}
                </a>
                {d.rule === true && <hr />}
              </Fragment>
            )
          })}
        </div>
      </details>
      <span className="spacer" />
      {here !== null && <LangSwitch lang={lang} here={here} />}
      <a href={REPO}>{words.github}</a>
    </header>
  )
}

export function Foot({ lang }: { lang: Lang }) {
  const words = t(lang)
  return (
    <footer className="foot">
      <div className="wrap foot-layout">
        <p>
          <b>{words.footRunsBold}</b>
          {words.footRunsBefore}
          <code>lingtai init</code>
          {words.footRunsAfter}
        </p>
        <p>
          <b>{words.footOpenBold}</b>
          {words.footOpenBefore}
          <a className="link" href={REPO}>
            {words.github}
          </a>
          {words.footOpenAfter}
        </p>
      </div>
    </footer>
  )
}

/**
 * The one line a `/zh/` page carries while it has no translation: the page is
 * the English one, and a reader is told so rather than left to wonder. A page
 * ADR 0112 §22 means to translate says it is not translated *yet* and links to
 * its English twin; a page that will stay English says so plainly. An English
 * page carries none.
 */
export function LangNotice({
  lang,
  kind,
  english,
}: {
  lang: Lang
  kind: 'pending' | 'english-only' | 'behind'
  english: string | null
}) {
  if (lang === 'en') return null
  const words = t(lang)
  return (
    <p className="lang-note" lang="zh-CN">
      {kind === 'pending' ? words.notTranslated : kind === 'behind' ? words.behind : words.englishOnly}
      {kind !== 'english-only' && english !== null && (
        <>
          {' '}
          <EnglishLink href={english}>{words.englishPage}</EnglishLink>
        </>
      )}
    </p>
  )
}
