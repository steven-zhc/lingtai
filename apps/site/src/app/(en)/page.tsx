import type { Metadata } from 'next'

import { readBooks } from '@/lib/books'

import { HomePage } from '../home'
import { RememberedLang } from '../lang-switch'

export const metadata: Metadata = {
  alternates: { canonical: '/', languages: { en: '/', 'zh-CN': '/zh/' } },
}

export default async function Home() {
  return (
    <>
      <RememberedLang />
      <HomePage books={await readBooks()} lang="en" />
    </>
  )
}
