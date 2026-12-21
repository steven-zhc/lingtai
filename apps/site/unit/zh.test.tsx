import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { Bar, Foot, LangNotice } from '@/app/chrome'
import { docStaticParams } from '@/app/docs/doc-page'
import { HomePage } from '@/app/home'
import { onArrival } from '@/app/lang-switch'
import { RootHtml, SITE_METADATA } from '@/app/root'
import { sitemapPages, withTwins } from '@/app/sitemap'
import { isBilingual, servable, slugOf } from '@/lib/docs'
import { HOME_COPY } from '@/lib/home-copy'
import { DICTIONARIES, englishPath, HTML_LANG, localise, twinOf } from '@/lib/lang'

import { generateStaticParams as englishParams } from '../src/app/(en)/docs/[...slug]/page'
import { generateStaticParams as chineseParams } from '../src/app/(zh)/zh/docs/[...slug]/page'

// `next/font` is a build-time transform; outside Next it is not a function.
vi.mock('next/font/google', () => {
  const font = () => ({ variable: 'font' })
  return { IBM_Plex_Sans: font, IBM_Plex_Mono: font }
})

describe('the two dictionaries', () => {
  it('have the same keys, and a missing one is named', () => {
    const en = Object.keys(DICTIONARIES.en)
    const zh = Object.keys(DICTIONARIES.zh)
    const missingFromZh = en.filter((k) => !zh.includes(k))
    const missingFromEn = zh.filter((k) => !en.includes(k))
    expect(missingFromZh, `missing from zh: ${missingFromZh.join(', ')}`).toEqual([])
    expect(missingFromEn, `missing from en: ${missingFromEn.join(', ')}`).toEqual([])
  })

  it('have no empty value except the ones that are punctuation', () => {
    for (const lang of ['en', 'zh'] as const)
      for (const [key, value] of Object.entries(DICTIONARIES[lang])) expect(value, `${lang}.${key}`).not.toBe('')
  })
})

describe('the /zh/ docs route', () => {
  it('builds exactly the English route’s slugs, and the English route’s are the servable files', async () => {
    expect(await chineseParams()).toEqual(await englishParams())
    expect(await englishParams()).toEqual((await servable()).map((f) => ({ slug: slugOf(f).split('/') })))
    expect(await docStaticParams()).toEqual(await englishParams())
  })
})

describe('localise', () => {
  it('prefixes the front page and the docs, and nothing else', () => {
    expect(localise('zh', '/')).toBe('/zh/')
    expect(localise('zh', '/docs/tutorial/')).toBe('/zh/docs/tutorial/')
    expect(localise('zh', '/docs/events/#x')).toBe('/zh/docs/events/#x')
    for (const same of ['/doc/architecture.html', '/img/docs/a.svg', '#a', 'https://github.com/x/y'])
      expect(localise('zh', same)).toBe(same)
    expect(localise('en', '/docs/tutorial/')).toBe('/docs/tutorial/')
  })

  it('reads back the other way', () => {
    expect(englishPath('/zh/')).toBe('/')
    expect(englishPath('/zh/docs/tutorial/')).toBe('/docs/tutorial/')
    expect(englishPath('/docs/tutorial/')).toBe('/docs/tutorial/')
    expect(twinOf('en', '/docs/tutorial/')).toBe('/zh/docs/tutorial/')
    expect(twinOf('zh', '/docs/tutorial/')).toBe('/docs/tutorial/')
  })
})

describe('the root', () => {
  it('writes the language each route is in', () => {
    expect(HTML_LANG).toEqual({ en: 'en', zh: 'zh-CN' })
    expect(renderToStaticMarkup(<RootHtml lang="zh">x</RootHtml>)).toContain('<html lang="zh-CN"')
    expect(renderToStaticMarkup(<RootHtml lang="en">x</RootHtml>)).toContain('<html lang="en"')
    expect(SITE_METADATA.title).toBeDefined()
  })
})

describe('the chrome in Chinese', () => {
  const bar = renderToStaticMarkup(<Bar lang="zh" here="/docs/tutorial/" />)
  it('says its words in Chinese and keeps every link inside /zh/', () => {
    expect(bar).toContain('文档')
    expect(bar).toMatch(/href="\/zh\/?"/)
    expect(bar).toContain('href="/zh/docs/tutorial/"')
    // Every link but the switch itself, which is the one that leaves.
    expect(bar.replace(/<a [^>]*data-lang-switch[^>]*>.*?<\/a>/, '')).not.toMatch(/href="\/docs\//)
    expect(renderToStaticMarkup(<Foot lang="zh" />)).toContain('Lingtai 运行在你自己的一台机器上')
  })

  it('switches to the English twin, and the English bar to the Chinese one', () => {
    expect(bar).toMatch(/<a href="\/docs\/tutorial\/\?lang=en"[^>]*>English<\/a>/)
    expect(renderToStaticMarkup(<Bar lang="en" here="/docs/tutorial/" />)).toMatch(
      /<a href="\/zh\/docs\/tutorial\/\?lang=zh"[^>]*>中文<\/a>/,
    )
  })

  it('draws no switch where there is no twin', () => {
    expect(renderToStaticMarkup(<Bar lang="en" here={null} />)).not.toContain('data-lang-switch')
    expect(renderToStaticMarkup(<Bar lang="zh" here={null} />)).not.toContain('data-lang-switch')
  })

  it('leaves the English chrome as it was', () => {
    const en = renderToStaticMarkup(<Bar lang="en" here="/" />)
    expect(en).toContain('href="/docs/tutorial/"')
    expect(en).toContain('Coming from Symphony')
  })
})

describe('the front page twin', () => {
  it('carries no not-translated line on the front page, under the Chinese chrome or the English one', () => {
    const zh = renderToStaticMarkup(<HomePage books={null} lang="zh" copy={HOME_COPY.zh} />)
    expect(zh).not.toContain('本页尚未翻译')
    expect(zh).not.toContain('lang-note')
    expect(zh).toContain('href="/zh/docs/tutorial/"')
    expect(renderToStaticMarkup(<HomePage books={null} lang="en" />)).not.toContain('本页尚未翻译')
  })

  it('keeps every body link to a docs page inside /zh/', () => {
    const zh = renderToStaticMarkup(<HomePage books={null} lang="zh" copy={HOME_COPY.zh} />)
    const docs = [...zh.matchAll(/href="(\/(?:zh\/)?docs\/[^"]*)"/g)].map((m) => m[1] ?? '')
    expect(docs.length).toBeGreaterThan(0)
    expect(docs.filter((h) => !h.startsWith('/zh/docs/'))).toEqual([])
    for (const slug of ['safety', 'team', 'tutorial', 'requirements']) expect(zh).toContain(`href="/zh/docs/${slug}/"`)
  })

  it('the English-page link carries the choice in the link, so any way of opening it records English', () => {
    const html = renderToStaticMarkup(<LangNotice lang="zh" kind="pending" english="/" />)
    expect(html).toContain('href="/?lang=en"')
    // Arriving through it stores `en` instead of redirecting, whatever was stored.
    expect(onArrival('/', '?lang=en', 'zh')).toEqual({ store: 'en' })
    expect(renderToStaticMarkup(<Bar lang="zh" here="/docs/tutorial/" />)).toContain('href="/docs/tutorial/?lang=en"')
  })
})

describe('what an English page does on arrival', () => {
  it('sends a stored zh from / only, and never when the link said en', () => {
    expect(onArrival('/', '', 'zh')).toEqual({ redirect: '/zh/' })
    expect(onArrival('/docs/tutorial/', '', 'zh')).toEqual({})
    expect(onArrival('/', '', null)).toEqual({})
    expect(onArrival('/zh/', '?lang=zh', null)).toEqual({ store: 'zh' })
    expect(onArrival('/zh/', '?lang=zh', 'en').redirect).toBeUndefined()
    expect(onArrival('/', '?lang=en', 'zh').redirect).toBeUndefined()
  })
})

describe('which line a /zh/ page shows', () => {
  it('is pending for the book and the three reference pages, English only for the rest', () => {
    for (const slug of [
      'tutorial',
      'safety',
      'agents',
      'requirements',
      'upgrading-to-0.16',
      'upgrading-to-0.17',
      'plugins',
      'plugins/run',
    ])
      expect(isBilingual(slug), slug).toBe(true)
    for (const slug of ['cli', 'events', 'tutorial-more', 'from-symphony', 'why'])
      expect(isBilingual(slug), slug).toBe(false)
  })

  it('says the right sentence', () => {
    expect(renderToStaticMarkup(<LangNotice lang="zh" kind="pending" english="/docs/tutorial/" />)).toContain(
      'href="/docs/tutorial/?lang=en"',
    )
    expect(renderToStaticMarkup(<LangNotice lang="zh" kind="english-only" english={null} />)).toContain(
      '本页只有英文版。',
    )
    expect(renderToStaticMarkup(<LangNotice lang="en" kind="pending" english={null} />)).toBe('')
  })
})

describe('the sitemap pairs', () => {
  it('lists each /zh/ page beside its English one, both ways', () => {
    const pairs = withTwins(sitemapPages(['tutorial.md', 'plugins/index.md'], true))
    const paths = pairs.map((p) => p.path)
    expect(paths).toEqual(
      expect.arrayContaining([
        '/',
        '/zh/',
        '/docs/tutorial/',
        '/zh/docs/tutorial/',
        '/zh/docs/plugins/',
        '/zh/docs/events/',
      ]),
    )
    for (const p of pairs) {
      expect(localise('zh', p.english)).toBe(p.chinese)
      expect([p.english, p.chinese]).toContain(p.path)
    }
    expect(new Set(paths).size).toBe(paths.length)
  })
})
