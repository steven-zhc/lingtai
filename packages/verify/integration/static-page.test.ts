/**
 * A two-step script against a static HTML file, in a real Chromium, with a fake model that picks the ref with
 * a regex over the snapshot. CI has no Claude credentials and this must not spend money. What it adds to the
 * unit half is that the adapter's `ariaSnapshot({ mode: 'ai' })` / `getByRef` calls match the installed Playwright.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/`.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { type Model, exitCodeOf, fsResultWriter, parseScript, prepareResultsDir, runScript } from '../src/index.ts'
import { launchBrowser } from '../src/playwright.ts'

const pw = await import('playwright')
const chromiumInstalled = existsSync(pw.chromium.executablePath())

const SCRIPT = `# a static page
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
            const m = /link "Next"[^\n]*\[ref=(e\d+)\]/.exec(q.prompt)
            return m === null ? null : { ref: m[1], action: 'click', reason: '' }
          })()
        : (() => {
            const m = /heading "([^"]*)"[^\n]*\[ref=(e\d+)\]/.exec(q.prompt)
            return m === null
              ? { found: false, value: '', ref: null, reason: 'no heading' }
              : { found: true, value: m[1], ref: m[2], reason: '' }
          })()
      return { answer, costUsd: 0, failure: null }
    }),
}

describe.skipIf(!chromiumInstalled)('verify run against a static page', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verify-static-'))
    // text-transform: the value must be read from textContent, as 022 found.
    await writeFile(
      join(dir, 'index.html'),
      '<!doctype html><title>one</title><style>h1{text-transform:uppercase}</style><h1>Merged</h1><a href="next.html">Next</a>',
    )
    await writeFile(join(dir, 'next.html'), '<!doctype html><title>two</title><h1>Done</h1>')
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('passes, with a step per line, a screenshot per step and a trace per use case', async () => {
    const parsed = parseScript(SCRIPT)
    if (!parsed.ok) throw new Error('bad script')
    const out = await mkdtemp(join(tmpdir(), 'verify-out-'))
    try {
      const summary = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const results = yield* prepareResultsDir(out)
            const browser = yield* launchBrowser()
            return yield* runScript(parsed.useCases, {
              browser,
              model: regexModel,
              spent: () => Effect.void,
              write: fsResultWriter(results, 'static.md'),
              base: pathToFileURL(dir).href,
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
      expect(files.filter((f) => f.endsWith('-attachment.png'))).toHaveLength(4)
      expect(files.filter((f) => f.endsWith('-attachment.zip'))).toHaveLength(1)
      const resultFile = files.find((f) => f.endsWith('-result.json'))!
      const result = JSON.parse(await readFile(join(out, 'allure-results', resultFile), 'utf8')) as { steps: unknown[] }
      expect(result.steps).toHaveLength(4)
    } finally {
      await rm(out, { recursive: true, force: true })
    }
  }, 120_000)

  it('a wrong expectation is red, and does not stop the second check', async () => {
    const parsed = parseScript(SCRIPT.replace('= "Merged"', '= "Closed"'))
    if (!parsed.ok) throw new Error('bad script')
    const summary = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          return yield* runScript(parsed.useCases, {
            browser,
            model: regexModel,
            spent: () => Effect.void,
            write: () => Effect.void,
            base: pathToFileURL(dir).href,
            signal: new AbortController().signal,
            runStamp: 'it2',
          })
        }),
      ),
    )
    expect(summary.results[0]!.steps.map((s) => s.status)).toEqual(['passed', 'failed', 'passed', 'passed'])
    expect(exitCodeOf(summary)).toBe(1)
  }, 120_000)

  describe('check: style', () => {
    /** The "model" for a locate prompt: the element whose accessible name is in the description. */
    const locateModel: Model = {
      ask: (q) =>
        Effect.sync(() => {
          const description = (/Describe: (.*)/.exec(q.prompt)?.[1] ?? '').toLowerCase()
          for (const m of q.prompt.matchAll(/"([^"]*)"[^\n]*\[ref=(e\d+)\]/g)) {
            if (description.includes(m[1]!.toLowerCase())) {
              return { answer: { found: true, ref: m[2], reason: '' }, costUsd: 0, failure: null }
            }
          }
          return { answer: { found: false, ref: null, reason: 'no such element' }, costUsd: 0, failure: null }
        }),
    }

    const runStyle = async (line: string) => {
      const parsed = parseScript(`## style\n- do: open /style.html\n- check: ${line}\n`)
      if (!parsed.ok) throw new Error(`bad script: ${JSON.stringify(parsed.refusals)}`)
      const summary = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const browser = yield* launchBrowser()
            return yield* runScript(parsed.useCases, {
              browser,
              model: locateModel,
              spent: () => Effect.void,
              write: () => Effect.void,
              base: pathToFileURL(dir).href,
              signal: new AbortController().signal,
              runStamp: 'style',
            })
          }),
        ),
      )
      return summary.results[0]!.steps[1]!
    }

    beforeAll(async () => {
      await writeFile(
        join(dir, 'style.html'),
        `<!doctype html><style>
:root{--accent:#0b5;--gap:16px}
h1{color:var(--accent);font-weight:bold;margin:0;padding-left:1rem}
.card{width:200px;margin:8px;font:14px sans-serif}
.spill{white-space:nowrap;overflow:hidden}
</style>
<h1>Title</h1>
<div class="card fits" role="group" aria-label="fitting card">short</div>
<div class="card spill" role="group" aria-label="spilling card">a line of text far too long to fit in two hundred pixels</div>`,
      )
    })

    it.each([
      ['a colour, as a hex against rgb()', 'style color of the Title = #0b5'],
      ['a colour, as a variable', 'style color of the Title = var(--accent)'],
      ['a font weight, as a keyword', 'style font-weight of the Title = bold'],
      ['a length, in rem against px', 'style padding-left of the Title = 1rem'],
      ['a zero, with and without a unit', 'style margin-top of the Title = 0px'],
      ['a variable length', 'style margin-left of the fitting card = 8px'],
      ['a card that fits', 'style overflow of the fitting card = none'],
    ])('passes: %s', async (_name, line) => {
      expect(await runStyle(line)).toMatchObject({ status: 'passed', message: null })
    })

    it.each([
      ['a colour', 'style color of the Title = #f00', 'rgb(0, 187, 85)'],
      ['a font weight', 'style font-weight of the Title = normal', '700'],
      ['a length', 'style padding-left of the Title = 2rem', '16px'],
      ['a variable that is not defined', 'style color of the Title = var(--missing)', '--missing is not defined'],
      ['a value that is not valid', 'style font-weight of the Title = bold-ish', 'not a valid font-weight'],
      ['text spilling out of its card', 'style overflow of the spilling card = none', 'overflows its own box'],
    ])('fails: %s', async (_name, line, message) => {
      const step = await runStyle(line)
      expect(step.status).toBe('failed')
      expect(step.message).toContain(message)
    })
  })
})
