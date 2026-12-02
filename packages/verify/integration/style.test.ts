/// <reference lib="dom" />
/**
 * `check: style` and `overflow … = none` against a static HTML file, in a real Chromium (#1642). A fake model
 * finds the element by the quoted name in the description, so nothing is spent. What this adds to the unit half
 * is what only a browser knows: that `bold` comes back as `700`, `0` as `0px`, `#0a7` and `var(--accent)` as the
 * same `rgb(…)`, and that a clipped box and a fitting one are told apart.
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

/** The "model": the ref of the line that carries the name quoted in the description. */
const byName: Model = {
  ask: (q) =>
    Effect.sync(() => {
      const name = /Describe: .*?"([^"]+)"/.exec(q.prompt)?.[1] ?? ''
      const m = new RegExp(`"${name}"[^\\n]*\\[ref=(e\\d+)\\]`).exec(q.prompt)
      const answer =
        m === null ? { found: false, ref: null, reason: 'no such element' } : { found: true, ref: m[1], reason: '' }
      return { answer, costUsd: 0, failure: null }
    }),
}

const PAGE = `<!doctype html><title>style</title>
<style>
  :root { --accent: #0a7; }
  h1 { color: #0a7; font-weight: 700; margin: 0 0 4px; width: 200px; }
  h2 { color: rgb(255, 0, 0); font-weight: 400; margin: 10px 0 0; width: 200px; }
  .card { width: 100px; height: 24px; overflow: hidden; margin: 0; font-size: 16px; }
  .clipped { white-space: nowrap; margin: 0; }
  .fits { margin: 0; }
  .scoped { --accent: #123456; color: var(--accent); }
  .badvar { color: red; --accent: 20px; margin: 0; }
  .bordered { border-top: 5px solid red; margin: 0; }
  .plain { margin: 0; }
  .zero { width: 0; height: 0; overflow: visible; }
  .spill { width: 100px; height: 30px; margin: 0; }
  .half { width: 50%; margin: 0; }
</style>
<h1>Good</h1><h2>Plain</h2>
<div class="card" role="group" aria-label="card"><h3 class="clipped">A very long heading that spills out of its card</h3></div>
<div class="card" role="group" aria-label="spare"><h3 class="fits">Short</h3></div>
<p class="scoped">Scoped</p>
<p class="badvar">Badvar</p>
<h4 class="bordered">Bordered</h4><h4 class="plain">Borderless</h4>
<div class="zero"><h5 class="spill">Spilling</h5></div>
<div style="width: 400px"><p class="half">Half</p></div>`

const CASES: ReadonlyArray<[label: string, property: string, name: string, expected: string, message: RegExp | null]> =
  [
    ['colour as hex', 'color', 'Good', '#0a7', null],
    [
      'colour: another colour',
      'color',
      'Plain',
      '#0a7',
      /^got "rgb\(255, 0, 0\)", want "#0a7" \(= "rgb\(0, 170, 119\)"\)$/,
    ],
    ['colour as var(--x)', 'color', 'Good', 'var(--accent)', null],
    ['colour as var(--x) on a page that does not match', 'color', 'Plain', 'var(--accent)', /^got "rgb\(255, 0, 0\)"/],
    ['colour against a variable scoped to the element', 'color', 'Scoped', 'var(--accent)', null],
    ['an undefined variable', 'color', 'Good', 'var(--nope)', /^--nope is not defined on e\d+$/],
    ['font weight as a keyword', 'font-weight', 'Good', 'bold', null],
    ['font weight that differs', 'font-weight', 'Plain', 'bold', /^got "400", want "bold" \(= "700"\)$/],
    ['a length', 'width', 'Good', '200px', null],
    ['a length that differs', 'width', 'Good', '100px', /^got "200px", want "100px"/],
    ['zero without a unit', 'margin-top', 'Good', '0', null],
    ['zero against a real length', 'margin-top', 'Plain', '0', /^got "10px", want "0" \(= "0px"\)$/],
    ['a value the property does not take', 'color', 'Good', 'wide', /^"wide" is not a value of color$/],
    ['overflow = hidden is a value', 'overflow', 'card', 'hidden', null],
    [
      'overflow = none: text clipped by its box',
      'overflow',
      'A very long heading that spills out of its card',
      'none',
      /overflows its own box: scroll \d+×\d+ > client 100×\d+$/,
    ],
    ['overflow = none: a fitting element', 'overflow', 'Short', 'none', null],
    ['overflow = none: a parent with a 0×0 box', 'overflow', 'Spilling', 'none', /overflows its parent by/],
    [
      'a value invalid after var() substitution',
      'color',
      'Badvar',
      'var(--accent)',
      /^"var\(--accent\)" is not a value of color$/,
    ],
    ['a real border width', 'border-top-width', 'Bordered', '5px', null],
    ['a border width on a borderless element', 'border-top-width', 'Borderless', '5px', /^got "0px", want "5px"/],
    ["a percentage of the element's own containing block", 'width', 'Half', '50%', null],
  ]

describe.skipIf(!chromiumInstalled)('check: style against a static page', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verify-style-'))
    await writeFile(join(dir, 'index.html'), PAGE)
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const runOne = (property: string, name: string, expected: string) => {
    const parsed = parseScript(
      `## uc\n- do: open /index.html\n- check: style ${property} of the "${name}" = ${expected}\n`,
    )
    if (!parsed.ok) throw new Error(`bad script: ${JSON.stringify(parsed.refusals)}`)
    return Effect.runPromise(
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
    ).then((s) => s.results[0]!.steps[1]!)
  }

  for (const [label, property, name, expected, message] of CASES) {
    it(`${label}: ${message === null ? 'passes' : 'fails'}`, async () => {
      const step = await runOne(property, name, expected)
      if (message === null) expect(step).toMatchObject({ status: 'passed', message: null })
      else {
        expect(step.status).toBe('failed')
        expect(step.message).toMatch(message)
      }
    }, 120_000)
  }

  it('every committed property name is one Chromium knows', async () => {
    const browser = await pw.chromium.launch()
    try {
      const page = await browser.newPage()
      const unknown = await page.evaluate(
        (names) => names.filter((n) => !CSS.supports(n, 'initial')),
        [...CSS_PROPERTIES],
      )
      expect(unknown).toEqual([])
    } finally {
      await browser.close()
    }
  }, 120_000)
})
