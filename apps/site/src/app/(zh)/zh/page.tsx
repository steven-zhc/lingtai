import type { Metadata } from 'next'

import { readBooks } from '@/lib/books'
import { HOME_COPY } from '@/lib/home-copy'

import { HomePage } from '../../home'

export const metadata: Metadata = {
  alternates: { canonical: '/zh/', languages: { en: '/', 'zh-CN': '/zh/' } },
}

export default async function Home() {
  return <HomePage books={await readBooks()} lang="zh" copy={HOME_COPY.zh} />
}
