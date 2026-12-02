import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import {
  chapterOf,
  chapterTitle,
  DOCS_PUBLIC,
  entriesOf,
  GITHUB_BLOB,
  HTML_DOCS,
  SECTIONS,
  statuses,
  unpublished,
} from '@/lib/docs'
import { localise, sectionWords, t, type Lang } from '@/lib/lang'

import { Bar, Foot, LangNotice } from '../chrome'

export const docsIndexMetadata = (lang: Lang): Metadata => ({
  title: 'Documentation',
  description: 'Every document in the repository, rendered from the repository.',
  alternates: {
    canonical: localise(lang, '/docs/'),
    languages: { en: '/docs/', 'zh-CN': '/zh/docs/' },
  },
})

/**
 * The index, generated from what is in `doc/` — never a list maintained here.
 *
 * A hand-kept index is the smallest possible version of the drift this whole
 * pipeline refuses: a new ADR lands and the page that is supposed to list every
 * decision quietly lists all but one. This reads the directory, takes each
 * file's own `#` heading and first paragraph, and takes the decisions' statuses
 * out of `doc/README.md`, which is where this repository keeps them.
 */
export async function DocsIndex({ lang }: { lang: Lang }) {
  const words = t(lang)
  if (!DOCS_PUBLIC) notFound()

  const sections = await Promise.all(SECTIONS.map(async (section) => ({ section, entries: await entriesOf(section) })))
  const status = await statuses()
  const missing = await unpublished()

  return (
    <>
      <Bar lang={lang} here="/docs/" />
      <main>
        <div className="wrap">
          <section style={{ paddingBottom: 12 }}>
            <LangNotice lang={lang} kind="pending" english="/docs/" />
            <p className="kicker">{words.documentation}</p>
            <h1 style={{ fontSize: 34 }}>{words.docsTitle}</h1>
            <p className="lede">
              {words.docsLedeBefore}
              <code>doc/</code>
              {words.docsLedeMid}
              <code>main</code>
              {words.docsLedeAfter}
            </p>
            <p style={{ marginTop: 18 }}>
              <Link className="way-in" href={localise(lang, '/docs/tutorial/')}>
                {words.startTutorial}
              </Link>
            </p>
          </section>

          <div className="doc-section">
            <h2>{words.architectureHeading}</h2>
            <p style={{ color: 'var(--ink-2)', marginTop: 6 }}>{words.architectureNote}</p>
            <ul className="doc-list">
              {HTML_DOCS.map((doc) => (
                <li key={doc.file}>
                  <a href={`/doc/${doc.file}`}>
                    <span className="t">{doc.label}</span>
                    <span className="s">doc/{doc.file}</span>
                    <span className="l">{doc.note}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {sections.map(({ section, entries }) => (
            <div className="doc-section" key={section.id} id={section.id}>
              <h2>{sectionWords(lang, section.id)?.label ?? section.label}</h2>
              <p style={{ color: 'var(--ink-2)', marginTop: 6 }}>
                {sectionWords(lang, section.id)?.note ?? section.note}
              </p>
              <ul className="doc-list">
                {entries.map((entry) => {
                  const state = status.get(entry.slug)
                  return (
                    <li key={entry.slug}>
                      <Link href={localise(lang, `/docs/${entry.slug}/`)}>
                        <span className="t">
                          {section.id === 'book' ? chapterTitle(chapterOf(entry.source), entry.title) : entry.title}
                        </span>
                        {state !== undefined && state !== 'accepted' && <span className="s">{state}</span>}
                        {/* When, for the one list whose shape is a sequence:
                            the decision's own date, not one kept here. A guide
                            has no such date — the first one in `operating.md` is
                            the day a section moved — so only decisions show it. */}
                        {section.id === 'decisions' && entry.decided !== null && (
                          <span className="s">{entry.decided}</span>
                        )}
                        <span className="s">doc/{entry.source}</span>
                        {entry.lede !== '' && <span className="l">{entry.lede}</span>}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}

          {missing.length > 0 && (
            <div className="doc-section">
              <h2>{words.missingHeading}</h2>
              <p style={{ color: 'var(--ink-2)', marginTop: 6 }}>
                {words.missingBefore}
                <code>doc/</code>
                {words.missingAfter}
              </p>
              <ul className="doc-list">
                {missing.map((file) => (
                  <li key={file}>
                    <a href={`${GITHUB_BLOB}doc/${file}`}>
                      <span className="t">doc/{file}</span>
                      <span className="s">{words.onGithub}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </main>
      <Foot lang={lang} />
    </>
  )
}
