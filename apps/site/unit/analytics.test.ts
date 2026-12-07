import { afterEach, describe, expect, it } from 'vitest'

import { clickEvent, EVENTS, hold, REPO_URL, setSink, startAnalytics, track, trackingRefused } from '@/lib/analytics'

import { onRequest, upstreamOf } from '../functions/ingest/[[path]]'

afterEach(() => setSink(null))

describe('clickEvent', () => {
  it('ignores a link to an issue of the repository', () => {
    expect(clickEvent({ href: `${REPO_URL}/issues/12`, langSwitch: null }, 'en', '/')).toBeNull()
  })
  it('names the repository link, with the page it was clicked on', () => {
    expect(clickEvent({ href: REPO_URL, langSwitch: null }, 'en', '/docs/tutorial/')).toEqual({
      name: 'github_clicked',
      props: { page: '/docs/tutorial/' },
    })
  })
  it('names the language switch with the language left and chosen', () => {
    expect(clickEvent({ href: '/zh/?lang=zh', langSwitch: 'zh' }, 'en', '/')).toEqual({
      name: 'language_switched',
      props: { from: 'en', to: 'zh' },
    })
  })
})

describe('track', () => {
  it('does nothing without a sink', () => {
    expect(() => track(EVENTS.installCommandCopied, { lang: 'en' })).not.toThrow()
  })
  it('hands the name and properties to the sink', () => {
    const seen: unknown[] = []
    setSink((name, props) => seen.push([name, props]))
    track(EVENTS.docReadToEnd, { slug: 'tutorial', lang: 'zh' })
    expect(seen).toEqual([['doc_read_to_end', { slug: 'tutorial', lang: 'zh' }]])
  })
  it('holds the four names', () => {
    expect(Object.values(EVENTS).sort()).toEqual([
      'doc_read_to_end',
      'github_clicked',
      'install_command_copied',
      'language_switched',
    ])
  })
})

describe('events before PostHog has loaded', () => {
  it('are held and delivered in order once the sink arrives', () => {
    const seen: unknown[] = []
    hold()
    track(EVENTS.installCommandCopied, { lang: 'en' })
    track(EVENTS.docReadToEnd, { slug: 's', lang: 'en' })
    expect(seen).toEqual([])
    setSink((name, props) => seen.push([name, props]))
    expect(seen).toEqual([
      ['install_command_copied', { lang: 'en' }],
      ['doc_read_to_end', { slug: 's', lang: 'en' }],
    ])
  })
  it('are dropped when PostHog fails to load', () => {
    const seen: unknown[] = []
    hold()
    track(EVENTS.installCommandCopied)
    setSink(null)
    setSink((name) => seen.push(name))
    expect(seen).toEqual([])
  })
  it('are not held, and PostHog is never loaded, when the key is empty', () => {
    const seen: unknown[] = []
    let loaded = 0
    const load = () => {
      loaded += 1
      return Promise.resolve(null)
    }
    expect(startAnalytics('', false, load)).toBeNull()
    expect(startAnalytics('', false, null)).toBeNull()
    track(EVENTS.installCommandCopied)
    setSink((name) => seen.push(name))
    expect(loaded).toBe(0)
    expect(seen).toEqual([])
  })
  it('are not held, and PostHog is never loaded, when the browser refuses tracking', () => {
    let loaded = 0
    const load = () => {
      loaded += 1
      return Promise.resolve(null)
    }
    expect(startAnalytics('phc_x', true, load)).toBeNull()
    expect(loaded).toBe(0)
  })
  it('hold and load when there is a key', async () => {
    const seen: unknown[] = []
    const loading = startAnalytics('phc_x', false, () => Promise.resolve('ph'))
    track(EVENTS.installCommandCopied)
    setSink((name) => seen.push(name))
    expect(await loading).toBe('ph')
    expect(seen).toEqual(['install_command_copied'])
  })
})

describe('trackingRefused', () => {
  it('honours DNT and GPC', () => {
    expect(trackingRefused({ doNotTrack: '1' })).toBe(true)
    expect(trackingRefused({ globalPrivacyControl: true })).toBe(true)
    expect(trackingRefused({}, { doNotTrack: 'yes' })).toBe(true)
    expect(trackingRefused({ doNotTrack: '0' })).toBe(false)
    expect(trackingRefused({ doNotTrack: null })).toBe(false)
  })
})

describe('upstreamOf', () => {
  it('sends static assets to the assets host', () => {
    expect(upstreamOf(new URL('https://lingtai.hczhang.com/ingest/static/array.js')).href).toBe(
      'https://us-assets.i.posthog.com/static/array.js',
    )
  })
  it('sends everything else to the API host and keeps the query', () => {
    expect(upstreamOf(new URL('https://lingtai.hczhang.com/ingest/e/?ip=0&v=1')).href).toBe(
      'https://us.i.posthog.com/e/?ip=0&v=1',
    )
  })
})

describe('onRequest', () => {
  it('forwards the visitor address and drops the cookie', async () => {
    const real = globalThis.fetch
    let seen: Headers | undefined
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      seen = new Headers(init?.headers)
      return new Response('ok')
    }) as typeof fetch
    try {
      await onRequest({
        request: new Request('https://lingtai.hczhang.com/ingest/decide/', {
          headers: { 'cf-connecting-ip': '1.2.3.4', cookie: 'a=b' },
        }),
      })
    } finally {
      globalThis.fetch = real
    }
    expect(seen?.get('x-forwarded-for')).toBe('1.2.3.4')
    expect(seen?.get('cookie')).toBeNull()
    expect(seen?.get('host')).toBe('us.i.posthog.com')
  })
})
