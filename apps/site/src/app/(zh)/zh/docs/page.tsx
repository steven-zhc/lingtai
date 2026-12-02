import { notFound } from 'next/navigation'

import { DOCS_PUBLIC } from '@/lib/docs'

import { DocsIndex, docsIndexMetadata } from '../../../docs/docs-index'

export const metadata = docsIndexMetadata('zh')

/** `/zh/docs/` follows `/docs/`: built, and kept by the prune, only when the English one is. */
export default async function Docs() {
  if (!DOCS_PUBLIC) notFound()
  return <DocsIndex lang="zh" />
}
