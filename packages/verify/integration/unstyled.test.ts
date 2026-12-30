/**
 * `Page.unstyled()` against a real Chromium (#2004). Written, not run in a pass: the integration half is out of reach there.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/unstyled.test.ts`.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '../src/playwright.ts'
import type { Page } from '../src/ports.ts'

const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))

// A body with text: `goto` settles only on a nonempty ARIA snapshot, and a head-only page has none.
const html = (body: string): string => `<!doctype html><title>t</title>${body}<p>page</p>`
const link = (href: string, extra = ''): string => `<link rel="stylesheet" href="${href}" ${extra}>`
const PAGES: Record<string, string> = {
  '/404.html': html(link('/missing.css')),
  '/htmlcss.html': html(link('/html.css')),
  '/empty.html': html(link('/empty.css')),
  '/dropped.html': html(link('/drop.css')),
  '/import.html': html(link('/imports-missing.css')),
  '/print.html': html(link('/missing.css', 'media="print"')),
  '/redirect.html': html(link('/redir.css')),
  '/ok.html': html(link('/ok.css')),
  '/nav-a.html': html(link('/nav.css')),
  // Its stylesheet is added after load and answers late: until it does, it is in flight and not a failure.
  '/nav-b.html': html(
    `<script>addEventListener('load',()=>{const l=document.createElement('link');l.rel='stylesheet';l.href='/nav.css';document.head.append(l)})</script>`,
  ),
  '/pop-opener.html': html(`${link('/pop.css')}<a href="/pop-child.html" target="_blank">open</a>`),
  '/pop-child.html': html(link('/pop.css')),
  '/alt.html': html(
    `<link id="t" rel="alternate stylesheet" title="dark" href="/missing.css"><script>document.getElementById('t').disabled=false</script>`,
  ),
  '/push.html': html(`${link('/missing.css')}<script>history.pushState({}, '', '/pushed')</script>`),
}

describe.skipIf(!chromiumInstalled)('Page.unstyled, against what Chromium reports', () => {
  let server: Server | undefined
  let base = ''
  // The same address answers differently each time it is asked, so only the document that asked decides the answer.
  const asked: Record<string, number> = {}
  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = (req.url ?? '/').split('?')[0]!
      const page = PAGES[path]
      if (page !== undefined) {
        res.writeHead(200, { 'content-type': 'text/html' })
        return void res.end(page)
      }
      if (path === '/html.css') {
        res.writeHead(200, { 'content-type': 'text/html' })
        return void res.end('<p>not css</p>')
      }
      if (path === '/empty.css' || path === '/ok.css' || path === '/real.css') {
        res.writeHead(200, { 'content-type': 'text/css' })
        return void res.end(path === '/empty.css' ? '' : 'body{margin:0}')
      }
      if (path === '/imports-missing.css') {
        res.writeHead(200, { 'content-type': 'text/css' })
        return void res.end('@import url("/missing.css");body{margin:0}')
      }
      if (path === '/redir.css') {
        res.writeHead(302, { location: '/real.css' })
        return void res.end()
      }
      if (path === '/nav.css' || path === '/pop.css') {
        const n = (asked[path] = (asked[path] ?? 0) + 1)
        if (path === '/nav.css' && n > 1)
          return void setTimeout(() => res.writeHead(200, { 'content-type': 'text/css' }).end(), 20_000)
        if (path === '/pop.css' && n === 1) {
          res.writeHead(200, { 'content-type': 'text/css' })
          return void res.end('body{margin:0}')
        }
        res.writeHead(404)
        return void res.end()
      }
      if (path === '/nocontent') {
        res.writeHead(204)
        return void res.end()
      }
      if (path === '/drop.css') return void req.socket.destroy()
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    if (server !== undefined) {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server!.close(() => resolve()))
    }
  })

  const run = <A>(body: (page: Page) => Effect.Effect<A, unknown>): Promise<A> =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          const out = yield* browser.useCase('unstyled', (page) => Effect.orDie(body(page)))
          return out.value
        }),
      ),
    )
  const open = (path: string) => (page: Page) => page.goto(`${base}${path}`).pipe(Effect.andThen(page.unstyled()))

  it.each([
    ['404', '/404.html', '/missing.css'],
    ['200 with text/html', '/htmlcss.html', '/html.css'],
    ['a dropped connection', '/dropped.html', '/drop.css'],
    ['a 404 brought in by @import', '/import.html', '/missing.css'],
  ])(
    'names a stylesheet that is %s',
    async (_n, path, css) => {
      expect(await run(open(path))).toEqual({ url: `${base}${css}`, own: true })
    },
    120_000,
  )

  it.each([
    ['an empty file', '/empty.html'],
    ['media="print"', '/print.html'],
    ['a stylesheet reached through a redirect', '/redirect.html'],
    ['a clean page', '/ok.html'],
  ])(
    'is null for %s',
    async (_n, path) => {
      expect(await run(open(path))).toBeNull()
    },
    120_000,
  )

  it('a same-document change of address is not a new document', async () => {
    expect((await run(open('/push.html')))?.url).toBe(`${base}/missing.css`)
  }, 120_000)

  it('names an enabled alternate stylesheet that did not load', async () => {
    expect(await run(open('/alt.html'))).toEqual({ url: `${base}/missing.css`, own: true })
  }, 120_000)

  it('a navigation answered with 204 leaves the document and its failure', async () => {
    const out = await run((page) =>
      page
        .goto(`${base}/404.html`)
        .pipe(Effect.andThen(page.goto(`${base}/nocontent`).pipe(Effect.ignore)), Effect.andThen(page.unstyled())),
    )
    expect(out).toEqual({ url: `${base}/missing.css`, own: true })
  }, 120_000)

  it('says nothing about a failure of the same address in the document before a navigation', async () => {
    // /nav.css fails for the first document; the second asks for it too and has no answer yet.
    const out = await run((page) =>
      page
        .goto(`${base}/nav-a.html`)
        .pipe(Effect.andThen(page.goto(`${base}/nav-b.html`)), Effect.andThen(page.unstyled())),
    )
    expect(out).toBeNull()
  }, 120_000)

  it('says nothing about a failure of the same address in a popup, until the tab step moves there', async () => {
    // /pop.css loads for the opener and fails for the popup.
    const [before, after] = await run((page) =>
      Effect.gen(function* () {
        yield* page.goto(`${base}/pop-opener.html`)
        const ref = /link[^\n]*\[ref=(e\d+)\]/.exec(yield* page.snapshot())?.[1]
        if (ref === undefined) return yield* Effect.die(new Error('no link in the snapshot'))
        yield* page.act(ref, 'click', '')
        const before = yield* page.unstyled()
        yield* page.act(null, 'tab', '')
        return [before, yield* page.unstyled()] as const
      }),
    )
    expect(before).toBeNull()
    expect(after).toEqual({ url: `${base}/pop.css`, own: true })
  }, 120_000)
})
