import type { Metadata } from 'next'

import { DocPage, docMetadata, docStaticParams } from '../../../../docs/doc-page'

/**
 * One document, at the route its path in `doc/` gives it.
 *
 * `doc/decisions-archive/0022-the-seams.md` is `/docs/decisions-archive/0022-the-seams/`. The
 * route is derived from the file rather than assigned here, so a new ADR is a
 * new page with no second thing to add. The body is `DocPage` in `docs/doc-page.tsx`,
 * which `/zh/docs/…` renders too.
 */
/** Exactly the English route's slugs: one list, two languages. */
export const generateStaticParams = docStaticParams

// Next reads this one statically, so it is written out here and not re-exported.
export const dynamicParams = false

type Params = { params: Promise<{ slug: string[] }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return docMetadata((await params).slug.join('/'), 'zh')
}

export default async function Doc({ params }: Params) {
  const slug = (await params).slug.join('/')
  return <DocPage slug={slug} lang="zh" />
}
