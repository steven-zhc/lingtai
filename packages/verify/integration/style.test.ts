/**
 * `check: style` against a static page in a real Chromium, with a fake model that finds a heading by its name.
 * This is the one place the in-page half is exercised: the probe on the element itself, the `var()` detection,
 * Chromium's serialisation, and the property list against the installed Chromium.
 *
 * Run only this file: `pnpm exec vitest run --project integration packages/verify/integration/style.test.ts`.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { CSS_PROPERTIES } from '../src/css-properties.ts'
import { type Model, parseScript, runScript } from '../src/index.ts'
import { launchBrowser } from '../src/playwright.ts'

const pw = await import('playwright')
const chromiumInstalled = existsSync(pw.chromium.executablePath())

/** The "model": the heading whose name is the description, less a leading "the ". */
const byName: Model = {
  ask: (q) =>
    Effect.sync(() => {
      const d = /Describe: (?:the )?([^\n]*)/.exec(q.prompt)?.[1]?.trim() ?? ''
      const m = new RegExp(`heading "${d}"[^\\n]*\\[ref=(e\\d+)\\]`, 'i').exec(q.prompt)
      const answer =
        m === null ? { found: false, ref: null, reason: 'no such heading' } : { found: true, ref: m[1], reason: '' }
      return { answer, costUsd: 0, failure: null }
    }),
}

const PAGE = `<!doctype html><title>style</title>
<style>
  :root { --accent: #3b82f6 }
  h1, h2 { margin: 0 }
  #title { color: #3b82f6; font-weight: bold; padding: 1rem }
  #card { --accent: #ef4444; color: var(--accent); font-weight: 400; padding: 16px }
  #box { width: 300px }
  #fits { width: 200px }
  #clipped { width: 50px; white-space: nowrap; overflow: hidden }
  #hidden { display: none }
  #clamped { width: 100px; max-width: 100px }
  #frame { width: 100px; border: 10px solid; padding: 0; overflow: hidden }
  #wide { width: 110px; height: 10px }
</style>
<h1 id="title">Title</h1>
<h2 id="card">Card</h2>
<div id="box"><h3 id="fits">Fits</h3><h3 id="clipped">Clipped text that is far too long</h3></div>
<h3 id="hidden">Gone</h3>
<h3 id="inline" style="color: red">Inline</h3>
<h3 id="clamped">Clamped</h3>
<div id="frame"><h3 id="wide">Wide</h3></div>`

describe.skipIf(!chromiumInstalled)('check: style in a real Chromium', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verify-style-'))
    await writeFile(join(dir, 'index.html'), PAGE)
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  /** One use case with `lines`; the style steps' [status, message], the `open` left out. */
  const run = async (...lines: string[]) => {
    const parsed = parseScript(`## s\n- do: open /index.html\n${lines.map((l) => `- check: ${l}`).join('\n')}\n`)
    if (!parsed.ok) throw new Error(`bad script: ${JSON.stringify(parsed.refusals)}`)
    const summary = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const browser = yield* launchBrowser()
          return yield* runScript(parsed.useCases, {
            browser,
            model: byName,
            spent: () => Effect.void,
            stash: () => Effect.succeed({ source: 'x.png', path: '/x.png' }),
            write: () => Effect.void,
            base: pathToFileURL(dir).href,
            signal: new AbortController().signal,
            runStamp: 'style',
          })
        }),
      ),
    )
    return summary.results[0]!.steps.slice(1).map((s) => [s.status, s.message] as const)
  }
  const status = async (line: string) => (await run(line))[0]![0]

  it('a colour: #hex equals its rgb(), and a different colour fails with both values', async () => {
    expect(await status('style color of the Title = #3b82f6')).toBe('passed')
    expect(await status('style color of the Title = rgb(59, 130, 246)')).toBe('passed')
    const [failed] = await run('style color of the Title = #ef4444')
    expect(failed![0]).toBe('failed')
    expect(failed![1]).toContain('rgb(59, 130, 246)')
    expect(failed![1]).toContain('rgb(239, 68, 68)')
  })
  it('a font weight: bold equals 700, and 400 does not', async () => {
    expect(await status('style font-weight of the Title = 700')).toBe('passed')
    expect(await status('style font-weight of the Title = bold')).toBe('passed')
    expect(await status('style font-weight of the Title = 400')).toBe('failed')
  })
  it('a length: 1rem equals 16px, 0 equals 0px, and 8px does not', async () => {
    expect(await status('style padding-top of the Title = 1rem')).toBe('passed')
    expect(await status('style padding-top of the Title = 16px')).toBe('passed')
    expect(await status('style padding-top of the Title = 8px')).toBe('failed')
    expect(await status('style margin-top of the Title = 0')).toBe('passed')
    expect(await status('style margin-top of the Title = 0px')).toBe('passed')
  })
  it('var(--x): resolved on the element itself, so a card that overrides it is its own', async () => {
    expect(await status('style color of the Title = var(--accent)')).toBe('passed')
    expect(await status('style color of the Card = var(--accent)')).toBe('passed')
    // The card's --accent is red, the root's is blue.
    expect(await status('style color of the Card = #3b82f6')).toBe('failed')
  })
  it('a var(--x) the page does not define fails and names it', async () => {
    const [r] = await run('style color of the Title = var(--nope)')
    expect(r![0]).toBe('failed')
    expect(r![1]).toContain('--nope')
  })
  it('a value the browser rejects is broken, and the page is left as it was', async () => {
    expect(await status('style color of the Title = notacolour')).toBe('broken')
    expect(await status('style color of the Title = #3b82f6')).toBe('passed')
  })
  it('a value the browser rejects is broken even where the element already declares that property inline', async () => {
    expect(await status('style color of the Inline = notacolour')).toBe('broken')
    expect(await status('style color of the Inline = red')).toBe('passed')
    expect(await status('style color of the Inline = blue')).toBe('failed')
  })
  it('a size the element is clamped away from is not the size expected', async () => {
    expect(await status('style width of the Clamped = 100px')).toBe('passed')
    expect(await status('style width of the Clamped = 200px')).toBe('failed')
  })
  it('a colour in another space is the same colour', async () => {
    expect(await status('style color of the Inline = color(srgb 1 0 0)')).toBe('passed')
    expect(await status('style color of the Inline = oklch(0.627955 0.257683 29.2339)')).toBe('passed')
  })
  it('a child clipped by its parent border is overflow, though it is inside the border box', async () => {
    const [wide] = await run('style overflow of the Wide = none')
    expect(wide![0]).toBe('failed')
    expect(wide![1]).toContain('extends 10px past its parent right')
  })
  it('a length that depends on layout resolves like the rendered element', async () => {
    expect(await status('style width of the Fits = 200px')).toBe('passed')
    expect(await status('style width of the Fits = 50%')).toBe('failed')
  })
  it('a fitting element and a clipped one are told apart', async () => {
    expect(await status('style overflow of the Fits = none')).toBe('passed')
    const [clipped] = await run('style overflow of the Clipped = none')
    expect(clipped![0]).toBe('failed')
    expect(clipped![1]).toContain('overflows its own box')
    expect(await status('style overflow of the Clipped = hidden')).toBe('passed')
  })
  it('an element with no box does not fit', async () => {
    expect(await status('style overflow of the Gone = none')).toBe('failed')
  })

  it('every name in the committed list is a property of the installed Chromium', async () => {
    const browser = await pw.chromium.launch()
    try {
      const page = await browser.newPage()
      const unknown = await page.evaluate(
        (names) =>
          names.filter(
            (n) =>
              !(globalThis as unknown as { CSS: { supports(p: string, v: string): boolean } }).CSS.supports(
                n,
                'initial',
              ),
          ),
        [...CSS_PROPERTIES],
      )
      expect(unknown).toEqual([])
    } finally {
      await browser.close()
    }
  }, 60_000)
})
