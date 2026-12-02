import type { Metadata } from 'next'

import { readBooks } from '@/lib/books'

import { HomePage } from '../home'

export const metadata: Metadata = {
  alternates: { canonical: '/', languages: { en: '/', 'zh-CN': '/zh/' } },
}

export default async function Home() {
  return <HomePage books={await readBooks()} lang="en" />
}
