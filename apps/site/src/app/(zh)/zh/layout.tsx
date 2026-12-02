import type { Metadata } from 'next'

import { RememberedLang } from '../../lang-switch'
import { RootHtml, SITE_METADATA } from '../../root'

export const metadata: Metadata = SITE_METADATA

export default function ChineseLayout({ children }: { children: React.ReactNode }) {
  return (
    <RootHtml lang="zh">
      <RememberedLang />
      {children}
    </RootHtml>
  )
}
