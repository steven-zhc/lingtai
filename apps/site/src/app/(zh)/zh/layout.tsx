import type { Metadata } from 'next'

import { RootHtml, SITE_METADATA } from '../../root'

export const metadata: Metadata = SITE_METADATA

export default function ChineseLayout({ children }: { children: React.ReactNode }) {
  return <RootHtml lang="zh">{children}</RootHtml>
}
