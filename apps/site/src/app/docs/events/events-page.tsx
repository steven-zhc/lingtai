import type { Metadata } from 'next'
import Link from 'next/link'

import { DOCS_PUBLIC, treeOf } from '@/lib/docs'
import { readEvents } from '@/lib/events'
import { localise, t, type Lang } from '@/lib/lang'

import { Bar, Foot, LangNotice } from '../../chrome'
import { DocTree } from '../doctree'
import { EventsBody } from './events-body'

export const eventsMetadata = (lang: Lang): Metadata => ({
  title: 'Events',
  description: 'The ten steps of an attempt and the events each writes, linked to the code that appends them.',
  alternates: {
    canonical: localise(lang, '/docs/events/'),
    languages: { en: '/docs/events/', 'zh-CN': '/zh/docs/events/' },
  },
})

export async function EventsPage({ lang }: { lang: Lang }) {
  const doc = await readEvents()
  const tree = await treeOf()
  return (
    <>
      <Bar lang={lang} here="/docs/events/" />
      <main>
        <div className="wrap doc-wrap">
          <section style={{ paddingTop: 32 }}>
            {/* /docs/ is a 404 while DOCS_PUBLIC is false, so the way back is a link only when it exists. */}
            <p className="kicker">
              {DOCS_PUBLIC ? (
                <Link href={localise(lang, '/docs/')}>{t(lang).documentation}</Link>
              ) : (
                t(lang).documentation
              )}
            </p>
            <LangNotice lang={lang} kind="english-only" english={null} />
            <div className="doc-layout">
              <DocTree groups={tree} current="events" lang={lang} />
              <EventsBody doc={doc} />
            </div>
          </section>
        </div>
      </main>
      <Foot lang={lang} />
    </>
  )
}
