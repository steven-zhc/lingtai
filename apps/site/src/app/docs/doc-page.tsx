import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import {
  decidedOn,
  decisionsByNumber,
  type BookRow,
  chapterTitle,
  GITHUB_BLOB,
  headingsOf,
  isBilingual,
  ledeOf,
  neighboursOf,
  pageBodyOf,
  readDoc,
  servable,
  translationOf,
  treeOf,
  slugOf,
  statuses,
  statusParts,
  type StatusPart,
} from '@/lib/docs'
import { localise, t, type Lang } from '@/lib/lang'

import { ReadToEnd } from '../analytics'
import { Bar, Foot, LangNotice } from '../chrome'
import { Contents, Status } from './contents'
import { DocTree } from './doctree'
import { Document } from './document'

/**
 * One document, at the route its path in `doc/` gives it.
 *
 * `doc/decisions-archive/0022-the-seams.md` is `/docs/decisions-archive/0022-the-seams/`. The
 * route is derived from the file rather than assigned here, so a new ADR is a
 * new page with no second thing to add.
 */

/**
 * What the repository says about a decision, for the decision's own page.
 *
 * Only for a decision: `doc/README.md`'s third column means "status" in the
 * decisions table and "what came of it" in the experiments one, and a page that
 * printed the second under the first would be inventing a claim neither table
 * makes. Empty for everything else, and then nothing renders.
 */
async function decisionStatus(slug: string, lang: Lang): Promise<StatusPart[]> {
  if (!slug.startsWith('decisions/')) return []
  const [status, numbers] = await Promise.all([statuses(), decisionsByNumber()])
  const said = status.get(slug)
  if (said === undefined || said === '') return []
  return statusParts(said, (number) => {
    const target = numbers.get(number)
    return target === undefined || target === slug ? null : localise(lang, `/docs/${target}/`)
  })
}

/** One page of the docs, in `lang`. The English route and its `/zh/` twin both render this; `lang` is the only thing that differs. */
export async function DocPage({ slug, lang }: { slug: string; lang: Lang }) {
  const [doc, files] = await Promise.all([readDoc(slug), servable()])
  if (doc === null || !files.includes(doc.source)) notFound()

  // The English route never reads `doc/zh/`, so a bad translation cannot fail an English build.
  const bilingual = isBilingual(slug)
  const shown =
    lang === 'zh'
      ? pageBodyOf(doc, bilingual ? await translationOf(doc.source) : { state: 'missing' }, bilingual)
      : { body: doc.body, title: doc.title, notice: 'none' as const, translated: false }
  const headings = headingsOf(shown.body)
  const parts = await decisionStatus(slug, lang)
  const tree = await treeOf()
  const served = new Set(files.map((file) => slugOf(file)))
  const book = tree.find((group) => group.id === 'book')?.entries ?? []
  const labelOf = (row: BookRow | null) => {
    const entry = row === null ? undefined : book.find((each) => each.slug === slugOf(row.file))
    return row === null || entry === undefined ? null : { slug: entry.slug, label: chapterTitle(entry.n, entry.title) }
  }
  const near = neighboursOf(slug, served)
  const chapters = book.some((entry) => entry.slug === slug)
    ? { previous: labelOf(near.previous), next: labelOf(near.next) }
    : null
  const decided = slug.startsWith('decisions/') ? decidedOn(doc.body) : null

  return (
    <>
      <Bar lang={lang} here={`/docs/${slug}/`} />
      <main>
        <div className="wrap doc-wrap">
          <section style={{ paddingTop: 32 }}>
            <p className="kicker">
              <Link href={localise(lang, '/docs/')}>{t(lang).documentation}</Link>
            </p>
            {/* The contents is second in the source and first in the column
                order below 1080px: a reader on a phone gets the sections before
                the scroll, and a reader with the page read to them gets the
                document before the list of ways into it. */}
            <div className="doc-layout">
              <DocTree groups={tree} current={slug} lang={lang} />
              <article>
                {shown.notice !== 'none' && <LangNotice lang={lang} kind={shown.notice} english={`/docs/${slug}/`} />}
                <Status decided={decided} parts={parts} />
                {/* `source` stays the English file even for a translation: relative paths resolve as if it sat there. */}
                <Document slug={doc.slug} source={doc.source} body={shown.body} published={files} lang={lang} />
                <ReadToEnd slug={slug} lang={lang} />
                {slug !== 'tutorial' && (
                  <p className="source">
                    {t(lang).renderedBefore}
                    <a href={`${GITHUB_BLOB}doc/${shown.translated ? `zh/${doc.source}` : doc.source}`}>
                      <code>doc/{shown.translated ? `zh/${doc.source}` : doc.source}</code>
                    </a>
                    {t(lang).renderedAfter}
                  </p>
                )}
                {chapters !== null && (
                  <nav
                    className="source"
                    aria-label={t(lang).chapters}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}
                  >
                    <span>
                      {chapters.previous !== null && (
                        <Link href={localise(lang, `/docs/${chapters.previous.slug}/`)}>
                          ← {chapters.previous.label}
                        </Link>
                      )}
                    </span>
                    <span>
                      {chapters.next !== null && (
                        <Link href={localise(lang, `/docs/${chapters.next.slug}/`)}>{chapters.next.label} →</Link>
                      )}
                    </span>
                  </nav>
                )}
              </article>
              <Contents headings={headings} lang={lang} />
            </div>
          </section>
        </div>
      </main>
      <Foot lang={lang} />
    </>
  )
}

/**
 * Every page the export writes — which is every file a section takes, and
 * nothing else. Both languages build this same list, so `/zh/docs/` follows
 * `/docs/` exactly.
 *
 * A static export has no fallback: a slug that is not in this list is not built
 * and does not exist. That is the property worth having. `fileOf` would happily
 * read anything under `doc/`, and a route reading arbitrary paths off disk at
 * build time is how a file nobody meant to publish gets published.
 */
export async function docStaticParams() {
  // Next's static exporter rejects an empty list for a dynamic route, and
  // `servable()` is never empty while the tutorial is public; the inert slug
  // only matters if `PUBLIC_SLUGS` is ever emptied.
  const files = await servable()
  if (files.length === 0) return [{ slug: ['__hidden'] }]
  // `slugOf` and not a `.md` stripped here: a directory's `index.md` is the
  // directory (`plugins/index.md` → `/docs/plugins/`), and a second answer to
  // *what route is this file* would build the page at one path and link to it
  // at the other.
  return files.map((file) => ({ slug: slugOf(file).split('/') }))
}

/** A page's metadata: its own canonical in its language, and the pair under `languages`. */
export async function docMetadata(slug: string, lang: Lang): Promise<Metadata> {
  if (!(await servable()).some((f) => slugOf(f) === slug)) return {}
  const doc = await readDoc(slug)
  if (doc === null) return {}
  const bilingual = isBilingual(slug)
  const shown = lang === 'zh' && bilingual ? pageBodyOf(doc, await translationOf(doc.source), bilingual) : doc
  return {
    title: shown.title,
    description: ledeOf(shown.body).slice(0, 200),
    alternates: {
      canonical: localise(lang, `/docs/${slug}/`),
      languages: { en: `/docs/${slug}/`, 'zh-CN': localise('zh', `/docs/${slug}/`) },
    },
  }
}
