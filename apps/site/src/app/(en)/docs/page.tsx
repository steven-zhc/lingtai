import { notFound } from 'next/navigation'

import { DOCS_PUBLIC } from '@/lib/docs'

import { DocsIndex, docsIndexMetadata } from '../../docs/docs-index'

export const metadata = docsIndexMetadata('en')

export default async function Docs() {
  if (!DOCS_PUBLIC) notFound()
  return <DocsIndex lang="en" />
}
