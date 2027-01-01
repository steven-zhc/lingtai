import { readFileSync } from 'node:fs'

import { beforeAll, describe, expect, it } from 'vitest'

import { SITE_URL } from '@/app/chrome'
import { sitemapPages, withTwins } from '@/app/sitemap'
import { DOCS_PUBLIC, servable } from '@/lib/docs'
import { localise } from '@/lib/lang'

const ENGLISH = [`${SITE_URL}/docs/install/`, `${SITE_URL}/docs/tutorial/`, `${SITE_URL}/docs/cli/`]
const CHINESE = [`${SITE_URL}/zh/docs/install/`, `${SITE_URL}/zh/docs/tutorial/`, `${SITE_URL}/zh/docs/cli/`]

const ITEM = /^- \[([^\]]+)\]\(([^)]+)\):(.*)$/u
const HAS_TEXT = /[\p{L}\p{N}]/u

/** Every way the file can be wrong, as names; [] means valid. `undefined` is input that could not be read. */
function check(bytes: Uint8Array | undefined, publicUrls: ReadonlySet<string>): string[] {
  if (bytes === undefined) return ['unreadable']
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return ['malformed-utf8']
  }
  const errors: string[] = []
  if (text.includes('\r')) errors.push('crlf')
  if (!text.endsWith('\n')) errors.push('no-trailing-newline')

  const groups: Record<'English' | 'Chinese', string[]> = { English: [], Chinese: [] }
  let section: 'English' | 'Chinese' | null = null
  let sawTitle = false
  let summaries = 0
  for (const line of text.split(/\r?\n/u)) {
    if (line === '') continue
    if (line === '# Lingtai') sawTitle = true
    else if (line === '## English') section = 'English'
    else if (line === '## 中文') section = 'Chinese'
    else if (line.startsWith('> ')) {
      summaries++
      if (!HAS_TEXT.test(line.slice(2))) errors.push('empty-summary')
    } else {
      const m = ITEM.exec(line)
      if (m === null || section === null) errors.push(`stray-line: ${line}`)
      else {
        groups[section].push(m[2]!)
        if (!HAS_TEXT.test(m[3]!)) errors.push(`empty-description: ${m[2]}`)
      }
    }
  }
  if (!sawTitle) errors.push('missing-title')
  if (summaries !== 1) errors.push('summary-count')

  const all = [...groups.English, ...groups.Chinese]
  if (groups.English.join('\n') !== ENGLISH.join('\n')) errors.push('english-links')
  if (groups.Chinese.join('\n') !== CHINESE.join('\n')) errors.push('chinese-links')
  if (new Set(all).size !== all.length) errors.push('duplicate-link')
  for (const url of all) {
    if (!url.startsWith(`${SITE_URL}/`)) errors.push(`off-site: ${url}`)
    else if (!publicUrls.has(url)) errors.push(`not-public: ${url}`)
  }
  groups.English.forEach((url, i) => {
    const path = url.slice(SITE_URL.length)
    if (path.startsWith('/zh/')) errors.push(`zh-in-english: ${url}`)
    else if (groups.Chinese[i] !== undefined && groups.Chinese[i] !== SITE_URL + localise('zh', path))
      errors.push(`twin-mismatch: ${url}`)
  })
  return errors
}

const real = new Uint8Array(readFileSync(new URL('../public/llms.txt', import.meta.url)))
const realText = new TextDecoder().decode(real)
const encode = (s: string) => new TextEncoder().encode(s)

describe('llms.txt', () => {
  let urls: Set<string>
  beforeAll(async () => {
    urls = new Set(withTwins(sitemapPages(await servable(), DOCS_PUBLIC)).map((e) => SITE_URL + e.path))
  })

  it('is valid', () => {
    expect(check(real, urls)).toEqual([])
  })

  it('fails on unreadable input', () => {
    expect(check(undefined, urls)).toEqual(['unreadable'])
  })

  it('fails on malformed UTF-8', () => {
    const bad = real.slice()
    bad[bad.indexOf(0x4c)] = 0xff
    expect(check(bad, urls)).toEqual(['malformed-utf8'])
  })

  it('fails on CRLF and a missing trailing newline', () => {
    expect(check(encode(realText.replaceAll('\n', '\r\n')), urls)).toEqual(['crlf'])
    expect(check(encode(realText.trimEnd()), urls)).toEqual(['no-trailing-newline'])
  })

  it('fails on an empty summary', () => {
    const text = realText.replace(/^> .*$/mu, '> ...')
    expect(check(encode(text), urls)).toEqual(['empty-summary'])
  })

  it('fails on an empty description', () => {
    const text = realText.replace(/(docs\/cli\/\)):.*$/mu, '$1: .')
    expect(check(encode(text), urls)).toEqual([`empty-description: ${ENGLISH[2]}`])
  })

  it('fails on a missing link', () => {
    const text = realText.replace(/^- \[CLI\].*\n/mu, '')
    expect(check(encode(text), urls)).toEqual(['english-links'])
  })

  it('fails on an extra link', () => {
    const text = `${realText}- [Extra](${SITE_URL}/docs/install/): Extra page to use.\n`
    const got = check(encode(text), urls)
    expect(got).toContain('chinese-links')
    expect(got).toContain('duplicate-link')
  })

  it('fails on a duplicate', () => {
    const text = realText.replace(ENGLISH[1]!, ENGLISH[0]!)
    const got = check(encode(text), urls)
    expect(got).toContain('duplicate-link')
    expect(got).toContain('english-links')
  })

  it('fails on a Chinese link in the English list', () => {
    const text = realText.replace(ENGLISH[0]!, CHINESE[0]!)
    expect(check(encode(text), urls)).toContain(`zh-in-english: ${CHINESE[0]}`)
  })

  it('fails on a swapped pair even when both are public', () => {
    const text = realText.replace(CHINESE[0]!, 'TMP').replace(CHINESE[1]!, CHINESE[0]!).replace('TMP', CHINESE[1]!)
    const got = check(encode(text), urls)
    expect(got).toContain('chinese-links')
    expect(got).toContain(`twin-mismatch: ${ENGLISH[0]}`)
  })

  it('fails on an off-site URL', () => {
    const text = realText.replace(ENGLISH[0]!, 'https://example.com/docs/install/')
    expect(check(encode(text), urls)).toContain('off-site: https://example.com/docs/install/')
  })

  it('fails on a URL without its trailing slash, compared literally', () => {
    const text = realText.replace(ENGLISH[2]!, ENGLISH[2]!.slice(0, -1))
    const got = check(encode(text), urls)
    expect(got).toContain('english-links')
    expect(got).toContain(`not-public: ${ENGLISH[2]!.slice(0, -1)}`)
  })

  it('fails on a page absent from the public sitemap', () => {
    const hidden = new Set(urls)
    hidden.delete(ENGLISH[2]!)
    expect(check(real, hidden)).toEqual([`not-public: ${ENGLISH[2]}`])
  })

  it('fails on a stray line', () => {
    const got = check(encode(`${realText}[x](${SITE_URL}/)\n`), urls)
    expect(got).toEqual([`stray-line: [x](${SITE_URL}/)`])
  })
})
