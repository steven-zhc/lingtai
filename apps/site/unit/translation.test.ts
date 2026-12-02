import { describe, expect, it } from 'vitest'

import { gitBlob, pageBodyOf, readTranslation, resolveHref, translationOf, headingsOf } from '../src/lib/docs'

const bytes = (text: string) => new TextEncoder().encode(text)

describe('gitBlob', () => {
  it('matches git hash-object', () => {
    expect(gitBlob(bytes('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
    expect(gitBlob(bytes('# a\r\nb\r\n'))).toBe('c9042dfd951e74e7340f320d4d12ff89ce550ab7')
    expect(gitBlob(Uint8Array.from([0xef, 0xbb, 0xbf, ...bytes('# a\n')]))).toBe(
      '63beb6c245359337310161b2614f51c04114b4da',
    )
  })
})

const front = (blob: string, file = 'x.md') => `---\nsource: doc/${file}\nblob: ${blob}\n---\n# 标题\n正文\n`

describe('translationOf', () => {
  const english = bytes('hello\n')
  const good = 'ce013625030ba8dba906f756967f9e9ca394464a'
  const reader = (files: Record<string, Uint8Array>) => async (p: string) => {
    const hit = files[p]
    if (hit === undefined) throw Object.assign(new Error('nope'), { code: 'ENOENT' })
    return hit
  }

  it('is current with a matching blob, and the front matter is stripped', async () => {
    const t = await translationOf('x.md', reader({ 'x.md': english, 'zh/x.md': bytes(front(good)) }))
    expect(t).toMatchObject({ state: 'found', current: true, title: '标题', body: '# 标题\n正文\n' })
  })

  it('is behind with a stale blob', async () => {
    const t = await translationOf('x.md', reader({ 'x.md': bytes('changed\n'), 'zh/x.md': bytes(front(good)) }))
    expect(t).toMatchObject({ state: 'found', current: false })
  })

  it('is missing without a file, malformed on a bad blob or source', async () => {
    expect(await translationOf('x.md', reader({ 'x.md': english }))).toEqual({ state: 'missing' })
    expect((await translationOf('x.md', reader({ 'x.md': english, 'zh/x.md': bytes(front('ABC')) }))).state).toBe(
      'malformed',
    )
    expect(readTranslation('x.md', front(good, 'y.md')).state).toBe('malformed')
    expect(readTranslation('x.md', '# no front matter').state).toBe('malformed')
  })

  it('is malformed with merge markers or a duplicated field around the blob', () => {
    const stale = '0'.repeat(40)
    const marked = `---\nsource: doc/x.md\n<<<<<<< HEAD\nblob: ${stale}\n=======\nblob: ${good}\n>>>>>>> main\n---\n# 标题\n`
    expect(readTranslation('x.md', marked).state).toBe('malformed')
    const twice = `---\nsource: doc/x.md\nblob: ${stale}\nblob: ${good}\n---\n# 标题\n`
    expect(readTranslation('x.md', twice).state).toBe('malformed')
  })

  it('accepts a BOM and CRLF front matter', () => {
    expect(readTranslation('x.md', `﻿${front(good).replace(/\n/g, '\r\n')}`).state).toBe('found')
  })

  it('refuses a path that leaves doc/', async () => {
    expect((await translationOf('../x.md', reader({}))).state).toBe('malformed')
  })
})

describe('pageBodyOf', () => {
  const en = { body: 'English', title: 'T' }
  const found = (current: boolean) =>
    ({ state: 'found', source: 'doc/x.md', blob: 'b', body: '中文', title: '题', current }) as const
  it('serves the three states', () => {
    expect(pageBodyOf(en, found(true), true)).toMatchObject({ body: '中文', notice: 'none' })
    expect(pageBodyOf(en, found(false), true)).toMatchObject({ body: '中文', notice: 'behind' })
    expect(pageBodyOf(en, { state: 'missing' }, true)).toMatchObject({ body: 'English', notice: 'pending' })
    expect(pageBodyOf(en, { state: 'malformed', reason: 'r' }, true).notice).toBe('pending')
    expect(pageBodyOf(en, found(true), false).notice).toBe('english-only')
  })
})

describe('resolveHref from a Chinese page', () => {
  const published = (file: string) => file === 'concepts.md'
  it('sends chapters to /zh/docs, images to /img/docs, the rest to GitHub', () => {
    expect(resolveHref('tutorial.md', 'concepts.md#a', published, 'zh')).toBe('/zh/docs/concepts/#a')
    expect(resolveHref('tutorial.md', 'img/x.svg', published, 'zh')).toBe('/img/docs/x.svg')
    expect(resolveHref('tutorial.md', 'other.md', published, 'zh')).toMatch(/^https:\/\/github\.com\/.*doc\/other\.md$/)
    expect(resolveHref('tutorial.md', 'concepts.md', published)).toBe('/docs/concepts/')
  })
})

describe('headingsOf', () => {
  it('numbers a heading that slugifies to nothing', () => {
    expect(headingsOf('## 🎉\n## 🎉\n## 概念').map((h) => h.id)).toEqual(['section', 'section-1', '概念'])
  })
})

describe('unpublished', () => {
  it('lists nothing under doc/zh/', async () => {
    const { unpublished } = await import('../src/lib/docs')
    expect((await unpublished()).filter((file) => file.startsWith('zh/'))).toEqual([])
  })
})
