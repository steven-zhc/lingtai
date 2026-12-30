/**
 * The twenty layout cases in `evals/layout/cases` hold to the form (#1997): each `case.json` reads through
 * `readCases` (so its step goes through `parseStep`), the counts hold, and every page is self-contained.
 * What no unit can say is whether a label is true as Chromium draws it: `--dry` in
 * `integration/evals-layout.test.ts` does, and the operator runs it before the first paid run.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { readCases } from '../src/evals/layout.ts'

const dir = fileURLToPath(new URL('../../../evals/layout/cases', import.meta.url))
const { cases, refused } = await Effect.runPromise(readCases(dir))
const page = (name: string): string => readFileSync(`${dir}/${name}/page.html`, 'utf8')

/** The case form has no field for "hidden", so the pages whose element is hidden are listed here. */
const HIDDEN: Record<string, string> = {
  'hidden-element': '<button id="save" style="display:none">Save</button>',
}
const MISSING = ['missing-element']

describe('evals/layout/cases', () => {
  it('reads twenty cases and refuses none', () => {
    expect(refused).toEqual([])
    expect(cases).toHaveLength(20)
  })

  it('has nine to eleven faulty pages and six held out', () => {
    const fails = cases.filter((c) => c.expect === 'fail').length
    expect(fails).toBeGreaterThanOrEqual(9)
    expect(fails).toBeLessThanOrEqual(11)
    expect(cases.filter((c) => c.heldOut)).toHaveLength(6)
  })

  it('has at least four built from a board component', () => {
    const from = cases.flatMap((c) => (c.from === undefined ? [] : [c.from]))
    expect(from.length).toBeGreaterThanOrEqual(4)
    for (const f of from) expect(f.startsWith('apps/board/src/app/')).toBe(true)
  })

  it('says in one sentence what is right or wrong', () => {
    for (const c of cases) {
      expect(c.why.trim(), c.name).not.toBe('')
      expect(/\.\s/.test(c.why), c.name).toBe(false)
    }
  })

  it('names, in each page, every element a label quotes', () => {
    for (const c of cases) {
      const html = page(c.name)
      for (const label of [c.a, c.b]) {
        if (label === null || label === undefined) continue
        for (const m of label.matchAll(/"([^"]*)"/g)) expect(html, `${c.name}: ${label}`).toContain(m[1]!)
      }
    }
  })

  it('styles each hidden element hidden in its page, and accounts for every null label', () => {
    for (const [name, tag] of Object.entries(HIDDEN)) {
      const c = cases.find((x) => x.name === name)!
      expect(page(name)).toContain(tag)
      expect(tag).toContain('display:none')
      expect(c.a === null || c.b === null, name).toBe(true)
      expect(c.absent, name).toBeDefined()
    }
    for (const c of cases) {
      if (c.a === null || c.b === null) expect(Object.keys(HIDDEN).concat(MISSING), c.name).toContain(c.name)
    }
  })

  it('loads nothing: no link, import or script src, and every src and url() is data', () => {
    for (const c of cases) {
      const html = page(c.name)
      expect(html, c.name).not.toMatch(/<link\b|@import|<script[^>]*\ssrc=/i)
      for (const m of html.matchAll(/\bsrc="([^"]*)"/g)) expect(m[1], c.name).toMatch(/^data:/)
      for (const m of html.matchAll(/url\(\s*['"]?([^'")]*)/g)) expect(m[1], c.name).toMatch(/^data:/)
    }
  })
})
