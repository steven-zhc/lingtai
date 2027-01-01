/**
 * The twenty layout cases in `evals/layout/cases` hold to the form (#1997): each `case.json` reads through
 * `readCases` (so its step goes through `parseStep`, and it is in its own scenario's folder), the counts hold, and every page is self-contained.
 * What no unit can say is whether a label is true as Chromium draws it: `--dry` in
 * `integration/evals-layout.test.ts` does, and the operator runs it before the first paid run.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import entry from '../../../evals/layout/entry.ts'
import type { Expected } from '../../../evals/layout/grader.ts'
import { readCases } from '../src/evals/cases.ts'

const dir = fileURLToPath(new URL('../../../evals/layout/cases', import.meta.url))
const read = await Effect.runPromise(readCases(entry, dir))
const { refused } = read
/** With what the eval itself does not keep: the place a page was modelled on. */
const cases = read.cases.map((c) => ({
  ...c,
  ...(c.expected as Expected),
  from: (JSON.parse(readFileSync(`${dir}/${c.name}/case.json`, 'utf8')) as { from?: string }).from,
}))
const page = (name: string): string => readFileSync(`${dir}/${name}/page.html`, 'utf8')

/** The case form has no field for "hidden", so the pages whose element is hidden are listed here. */
const HIDDEN: Record<string, string> = {
  'align/hidden-element': '<button id="save" style="display:none">Save</button>',
}
const MISSING = ['align/missing-element']

/**
 * What a page copied from a board component must still carry of it: the component's own classes, roles and nesting.
 * A `from` that names a file is a claim the page is that file's markup, and the claim is held to this list, not to the prefix.
 */
const STRUCTURE: Record<string, readonly string[]> = {
  'apps/board/src/app/bar.tsx': [
    '<div class="bar">',
    'class="brand"',
    'class="mark" role="img"',
    '<nav class="topnav">',
    'class="search"',
    'class="keys"',
    'class="pacts"',
    'class="navlink"',
    'class="vsep"',
  ],
  'apps/board/src/app/footer.tsx': [
    '<footer class="footer"',
    'class="spend"',
    'role="meter"',
    'class="seg rep"',
    'class="seg est"',
    'class="figures"',
    'class="of"',
    'class="currency"',
    'class="tip"',
    'class="home-at mono"',
  ],
  'apps/board/src/app/object-title.tsx': [
    'class="ot ot--',
    '<h1 class="ot-title">',
    'data-rank="state" class="sstate"',
    'data-rank="subject"',
    'class="ot-meta"',
  ],
  'apps/board/src/app/report/panels.tsx': [
    'class="rp-panel wide"',
    '<h2 class="sec-h">',
    '<nav class="rp-seg" aria-label="order">',
    'class="rp-tablewrap"',
    '<table class="rp-table">',
    '<thead>',
    '<th class="num">fix rounds</th>',
    '<td class="t">',
    'class="why"',
    'class="rp-more"',
    'class="num"',
  ],
}
/** What a page copied from a component must not carry: sections and controls the component does not have. */
const INVENTED: Record<string, readonly string[]> = {
  'apps/board/src/app/report/panels.tsx': ['>Waiting<', '>Held<', '>Hold<', 'class="hold"', 'class="history"'],
}
/** A page copied from a component is that component among much else: a short page is a sketch. */
const MIN_COPIED_PAGE = 2000

describe('evals/layout/cases', () => {
  it('reads twenty cases and refuses none', () => {
    expect(refused).toEqual([])
    expect(cases).toHaveLength(20)
  })

  it('has nine to eleven faulty pages and six held out', () => {
    const fails = cases.filter((c) => c.result === 'fail').length
    expect(fails).toBeGreaterThanOrEqual(9)
    expect(fails).toBeLessThanOrEqual(11)
    expect(cases.filter((c) => c.heldOut)).toHaveLength(6)
  })

  it('has at least four built from a board component', () => {
    const from = cases.flatMap((c) => (c.from === undefined ? [] : [c.from]))
    expect(from.length).toBeGreaterThanOrEqual(4)
    for (const f of from) expect(f.startsWith('apps/board/src/app/')).toBe(true)
  })

  it("keeps, in each page that names a board component, that component's own structure and its styles", () => {
    for (const c of cases) {
      if (c.from === undefined) continue
      const html = page(c.name)
      const wanted = STRUCTURE[c.from]
      expect(wanted, `${c.name}: no structure is listed for ${c.from}`).toBeDefined()
      for (const piece of wanted!) expect(html, `${c.name}: ${piece}`).toContain(piece)
      for (const piece of INVENTED[c.from] ?? []) expect(html, `${c.name}: invented ${piece}`).not.toContain(piece)
      expect(html.length, c.name).toBeGreaterThanOrEqual(MIN_COPIED_PAGE)
      expect(html, c.name).toMatch(/<style>[\s\S]*:root\{[^}]*--fs-md:/)
    }
    expect(new Set(cases.flatMap((c) => (c.from === undefined ? [] : [c.from])))).toEqual(
      new Set(Object.keys(STRUCTURE)),
    )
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
      // What a name is made of: the text with its tags taken out (so `<span>Running</span> <span>Add` reads `Running Add`), and every attribute value (`alt`, `aria-label`).
      const words = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ')
      const attrs = [...html.matchAll(/="([^"]*)"/g)].map((m) => m[1]!).join('\n')
      for (const label of [c.a, c.b]) {
        if (label === null || label === undefined) continue
        for (const m of label.matchAll(/"([^"]*)"/g)) {
          expect(words + '\n' + attrs, `${c.name}: ${label}`).toContain(m[1]!)
        }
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
