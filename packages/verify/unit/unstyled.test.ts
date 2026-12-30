import { describe, expect, it } from 'vitest'

import { replacesDocument, responseOutcome, styleRecorder, unstyledOf } from '../src/stylesheets.ts'

const O = 'http://app.test'
const css = (p: string) => `${O}/${p}`
const failed = (first: string) => ({ first, outcome: 'failed' as const })
const ok = (first: string) => ({ first, outcome: 'ok' as const })

describe('responseOutcome', () => {
  it.each([
    [404, 'text/html', 'failed', undefined],
    [200, 'text/html; charset=utf-8', 'failed', undefined],
    [200, 'TEXT/CSS ; charset=utf-8', 'ok', undefined],
    [200, undefined, 'ok', undefined],
    [200, '', 'ok', undefined],
    [304, undefined, 'ok', undefined],
    [302, undefined, 'pending', '/x'],
    [300, 'text/html', 'failed', undefined],
    [300, 'text/html', 'failed', '/x'],
    [301, undefined, 'pending', '/x'],
    [303, undefined, 'pending', '/x'],
    [307, undefined, 'pending', '/x'],
    [308, undefined, 'pending', '/x'],
    [302, undefined, 'ok', undefined],
    [500, 'text/css', 'failed', undefined],
  ] as const)('%s %s is %s', (status, type, want, location) =>
    expect(responseOutcome(status, type, location)).toBe(want),
  )
})

describe('replacesDocument', () => {
  it.each([
    [200, {}, true],
    [404, {}, true],
    [304, {}, true],
    [204, {}, false],
    [205, {}, false],
    [302, { location: '/x' }, false],
    [300, {}, true],
    [300, { location: '/x' }, true],
    [301, { location: '/x' }, false],
    [303, { location: '/x' }, false],
    [307, { location: '/x' }, false],
    [308, { location: '/x' }, false],
    [301, {}, true],
    [200, { 'content-disposition': 'attachment; filename=a.zip' }, false],
    [200, { 'content-disposition': 'inline' }, true],
  ] as const)('%s %j replaces: %s', (status, headers, want) => expect(replacesDocument(status, headers)).toBe(want))
})

describe('unstyledOf', () => {
  it('names a failed own stylesheet', () =>
    expect(unstyledOf([failed(css('a.css'))], [css('a.css')], O)).toEqual({ url: css('a.css'), own: true }))
  it('is null when everything loaded or nothing was requested', () => {
    expect(unstyledOf([ok(css('a.css'))], [css('a.css')], O)).toBeNull()
    expect(unstyledOf([], [css('a.css')], O)).toBeNull()
  })
  it('a later success clears a failure, a later failure does not hide', () => {
    expect(unstyledOf([failed(css('a.css')), ok(css('a.css'))], [css('a.css')], O)).toBeNull()
    expect(unstyledOf([ok(css('a.css')), failed(css('a.css'))], [css('a.css')], O)?.url).toBe(css('a.css'))
  })
  it('a request still in flight is not a failure', () =>
    expect(unstyledOf([{ first: css('a.css'), outcome: 'pending' }], [css('a.css')], O)).toBeNull())
  it('ignores a failed request the document does not use', () =>
    expect(unstyledOf([failed(css('b.css'))], [css('a.css')], O)).toBeNull())
  it('another server comes first, then the page order', () => {
    const other = 'http://cdn.test/x.css'
    expect(unstyledOf([failed(css('a.css')), failed(other)], [css('a.css'), other], O)).toEqual({
      url: other,
      own: false,
    })
    expect(unstyledOf([failed(css('b.css')), failed(css('a.css'))], [css('a.css'), css('b.css')], O)?.url).toBe(
      css('a.css'),
    )
  })
  it('drops the fragment of a use', () =>
    expect(unstyledOf([failed(css('a.css'))], [`${css('a.css')}#x`], O)?.url).toBe(css('a.css')))
})

describe('styleRecorder', () => {
  const rec = () => styleRecorder<string, object>()
  it('keeps one page apart from another', () => {
    const r = rec()
    const q = {}
    r.request('A', q, css('a.css'), null)
    r.failed(q)
    expect(r.requests('B')).toEqual([])
    expect(r.requests('A')).toEqual([failed(css('a.css'))])
  })
  it('a navigation response drops what the document before had', () => {
    const r = rec()
    const q = {}
    r.request('A', q, css('a.css'), null)
    r.failed(q)
    r.navigated('A')
    expect(r.requests('A')).toEqual([])
  })
  it('a same-document change raises nothing', () => {
    const r = rec()
    const q = {}
    r.request('A', q, css('a.css'), null)
    r.failed(q)
    expect(r.document('A')).toBe(0)
    expect(r.requests('A')).toHaveLength(1)
  })
  it('a redirect chain counts under the first address and settles on the last hop', () => {
    const r = rec()
    const a = {}
    const b = {}
    r.request('A', a, css('old.css'), null)
    r.response(a, 302, undefined)
    r.request('A', b, css('new.css'), a)
    r.response(b, 200, 'text/css')
    expect(r.requests('A')).toContainEqual(ok(css('old.css')))
    expect(unstyledOf(r.requests('A'), [css('old.css')], O)).toBeNull()
  })
  it('a response after the redirect hop of a missing file is a failure under the first address', () => {
    const r = rec()
    const a = {}
    const b = {}
    r.request('A', a, css('old.css'), null)
    r.response(a, 301, undefined)
    r.request('A', b, css('gone.css'), a)
    r.response(b, 404, 'text/html')
    expect(unstyledOf(r.requests('A'), [css('old.css')], O)?.url).toBe(css('old.css'))
  })
})
