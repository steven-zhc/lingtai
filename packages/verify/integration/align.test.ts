/**
 * `check: align` against a static page, in a real Chromium (#1988): a full-width heading with padding and a logo. The
 * heading's box and the logo share a left edge, and the heading's text does not; a person sees the text. The model is a
 * stub that names the elements by their snapshot lines, so the test measures and does not judge.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/align.test.ts`.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { type Model, parseCases, runCases } from '../src/index.ts'
import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '../src/playwright.ts'

const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))

const refOf = (prompt: string, line: RegExp): string | null => {
  const m = new RegExp(`${line.source}[^\\n]*\\[ref=([a-z0-9]+)\\]`).exec(prompt)
  return m === null ? null : m[1]!
}

/** The "model": A is the heading, B is the logo. */
const stubModel: Model = {
  ask: (q) =>
    Effect.sync(() => ({
      answer: { a: refOf(q.prompt, /heading "Title"/), b: refOf(q.prompt, /img "Logo"/), reason: '' },
      costUsd: 0,
      failure: null,
    })),
}

// The logo is at x = 16. The heading is full width, its box starting at 16 and its text 24 px further in (crooked); or its
// box starting at 0 with padding 16 (straight, the text at 16).
const page = (margin: number, padding: number): string =>
  `<!doctype html><title>t</title><style>body{margin:0}img{display:block;margin-left:16px;width:40px;height:40px}` +
  `h1{margin:0 0 0 ${margin}px;padding-left:${padding}px;font-size:20px}</style>` +
  `<img alt="Logo" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"><h1>Title</h1>`

const CASES = '## a\n- do: open /index.html\n- check: align left of the title and the logo'

describe.skipIf(!chromiumInstalled)('check: align, against what a person sees', () => {
  let dir = ''
  let server: Server | undefined
  let base = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verify-align-'))
    // Boxes share a left edge (16) and the text is at 40: crooked.
    await writeFile(join(dir, 'crooked.html'), page(16, 24))
    // Boxes differ (0 and 16) and the text is at 16: straight.
    await writeFile(join(dir, 'straight.html'), page(0, 16))
    // Wrappers that paint nothing, around text 24 px in from a logo-aligned box: the text is at 40, so these are crooked.
    const wrapped = (inner: string): string => page(16, 0).replace('<h1>Title</h1>', `<h1>${inner}</h1>`)
    await writeFile(join(dir, 'block.html'), wrapped('<span style="display:block;padding-left:24px">Title</span>'))
    await writeFile(
      join(dir, 'hidden.html'),
      wrapped('<div style="visibility:hidden;padding-left:24px"><span style="visibility:visible">Title</span></div>'),
    )
    await writeFile(
      join(dir, 'contents.html'),
      wrapped(
        '<div style="display:contents;background:#ccc"><span style="display:block;padding-left:24px">Title</span></div>',
      ),
    )
    const root = dir
    server = createServer((req, res) => {
      readFile(join(root, (req.url ?? '/').split('?')[0]!.replace(/^\//, '')))
        .then((body) => {
          res.writeHead(200, { 'content-type': 'text/html' })
          res.end(body)
        })
        .catch(() => {
          res.writeHead(404)
          res.end()
        })
    })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    if (server !== undefined) await new Promise<void>((resolve) => server!.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })

  const stepOf = async (file: string) => {
    const parsed = parseCases(CASES.replace('index.html', file))
    if (!parsed.ok) throw new Error('bad cases')
    const summary = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          return yield* runCases(parsed.useCases, {
            browser,
            model: stubModel,
            spent: () => Effect.void,
            stash: () => Effect.succeed({ source: 'x.png', path: '/x.png' }),
            write: () => Effect.void,
            base,
            signal: new AbortController().signal,
            runStamp: 'align',
          })
        }),
      ),
    )
    return summary.results[0]!.steps[1]!
  }

  it('is red when the heading’s text is out of line, though its box shares the logo’s left edge', async () => {
    const step = await stepOf('crooked.html')
    expect(step.status).toBe('failed')
    expect(step.message).toBe('left of "the title" is 40, left of "the logo" is 16')
  }, 120_000)

  it('passes when the text is in line, though the boxes are not', async () => {
    const step = await stepOf('straight.html')
    expect(step).toMatchObject({ status: 'passed', message: null })
  }, 120_000)

  it.each(['block', 'hidden', 'contents'])(
    'is red for text inside a %s wrapper that paints nothing',
    async (name) => {
      const step = await stepOf(`${name}.html`)
      expect(step.status).toBe('failed')
      expect(step.message).toBe('left of "the title" is 40, left of "the logo" is 16')
    },
    120_000,
  )
})
