import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
/**
 * Two-step cases against a static HTML file, in a real Chromium, with a fake model that picks the ref with
 * a regex over the snapshot. CI has no Claude credentials and this must not spend money. What it adds to the
 * unit half is that the adapter's `ariaSnapshot({ mode: 'ai' })` / `getByRef` calls match the installed Playwright.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/`.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { type Model, exitCodeOf, fsResultWriter, parseCases, prepareResultsDir, runCases } from '../src/index.ts'
import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '../src/playwright.ts'

// Through the one door, so PLAYWRIGHT_BROWSERS_PATH is set before Playwright's registry is fixed (#1720).
const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))

const CASES = `# a static page
## UC1: the page, then the next one
- do: open /index.html
- check: the heading = "Merged"
- do: click the Next link
- check: the heading = "Done"
`

/** The "model": the first heading, or the link named in the instruction. */
const regexModel: Model = {
  ask: (q) =>
    Effect.sync(() => {
      const act = q.prompt.includes('Instruction:')
      const answer = act
        ? (() => {
            const m = /link "Next"[^\n]*\[ref=([a-z0-9]+)\]/.exec(q.prompt)
            return m === null ? null : { ref: m[1], action: 'click', reason: '' }
          })()
        : (() => {
            const m = /heading "([^"]*)"[^\n]*\[ref=([a-z0-9]+)\]/.exec(q.prompt)
            return m === null
              ? { found: false, value: '', ref: null, reason: 'no heading' }
              : { found: true, value: m[1], ref: m[2], reason: '' }
          })()
      return { answer, costUsd: 0, failure: null }
    }),
}

describe.skipIf(!chromiumInstalled)('verify run against a static page', () => {
  let dir = ''
  let server: Server | undefined
  let base = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verify-static-'))
    // text-transform: the value must be read from textContent, as 022 found.
    await writeFile(
      join(dir, 'index.html'),
      '<!doctype html><title>one</title><style>h1{text-transform:uppercase}</style><h1>Merged</h1><a href="next.html">Next</a>',
    )
    await writeFile(join(dir, 'next.html'), '<!doctype html><title>two</title><h1>Done</h1>')
    // Served over HTTP: a path-absolute `open /index.html` is on the base's origin, and a file: URL has none.
    const root = dir
    server = createServer((req, res) => {
      const name = (req.url ?? '/').split('?')[0]!.replace(/^\//, '')
      readFile(join(root, name === '' ? 'index.html' : name)).then(
        (body) => {
          res.writeHead(200, { 'content-type': 'text/html' })
          res.end(body)
        },
        () => {
          res.writeHead(404)
          res.end()
        },
      )
    })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    if (server !== undefined) await new Promise<void>((resolve) => server!.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })

  it('passes, with a step per line, a screenshot per step and a trace per use case', async () => {
    const parsed = parseCases(CASES)
    if (!parsed.ok) throw new Error('bad cases')
    const out = await mkdtemp(join(tmpdir(), 'verify-out-'))
    try {
      const summary = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const results = yield* prepareResultsDir(out)
            const browser = yield* launchBrowser()
            return yield* runCases(parsed.useCases, {
              browser,
              model: regexModel,
              spent: () => Effect.void,
              stash: () => Effect.succeed({ source: 'x.png', path: '/x.png' }),
              write: fsResultWriter(results, 'static.md'),
              base: base,
              signal: new AbortController().signal,
              runStamp: 'it',
            })
          }),
        ),
      )
      expect(summary.results[0]!.steps.map((s) => [s.status, s.message])).toEqual([
        ['passed', null],
        ['passed', null],
        ['passed', null],
        ['passed', null],
      ])
      expect(exitCodeOf(summary)).toBe(0)

      const files = await readdir(join(out, 'allure-results'))
      expect(files.filter((f) => f.endsWith('-result.json'))).toHaveLength(1)
      expect(files.filter((f) => f.endsWith('-attachment.png'))).toHaveLength(5) // four steps, plus the click's `before` picture (#2003)
      expect(files.filter((f) => f.endsWith('-attachment.zip'))).toHaveLength(1)
      const resultFile = files.find((f) => f.endsWith('-result.json'))!
      const result = JSON.parse(await readFile(join(out, 'allure-results', resultFile), 'utf8')) as { steps: unknown[] }
      expect(result.steps).toHaveLength(4)
    } finally {
      await rm(out, { recursive: true, force: true })
    }
  }, 120_000)

  it('a wrong expectation is red, and does not stop the second check', async () => {
    const parsed = parseCases(CASES.replace('= "Merged"', '= "Closed"'))
    if (!parsed.ok) throw new Error('bad cases')
    const summary = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          return yield* runCases(parsed.useCases, {
            browser,
            model: regexModel,
            spent: () => Effect.void,
            stash: () => Effect.succeed({ source: 'x.png', path: '/x.png' }),
            write: () => Effect.void,
            base: base,
            signal: new AbortController().signal,
            runStamp: 'it2',
          })
        }),
      ),
    )
    expect(summary.results[0]!.steps.map((s) => s.status)).toEqual(['passed', 'failed', 'passed', 'passed'])
    expect(exitCodeOf(summary)).toBe(1)
  }, 120_000)
})
