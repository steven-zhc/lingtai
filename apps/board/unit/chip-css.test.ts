import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { rulesOf } from '../test/css-rules.ts'

// #1980: the attempt chips stay 26×22px; the Use cases chip is as wide as its label, and its chosen text
// is `--surface`. The colour was lost by rule order, so the chosen rule must come after `.chip.usecases`.
const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')
const rules = rulesOf(css)
const sel = (s: string) => s.replace(/\s+/g, ' ').trim()
const find = (selector: string) => rules.filter((r) => sel(r.selector) === selector)

describe('.chip', () => {
  it('keeps the attempt chip at 26×22px', () => {
    const body = find('.chip').find((r) => /width/.test(r.body))!.body
    expect(body).toMatch(/width:\s*26px/)
    expect(body).toMatch(/height:\s*22px/)
  })
  it('gives the Use cases chip its own width and one line', () => {
    const body = find('.chip.usecases')[0]!.body
    expect(body).toMatch(/width:\s*auto/)
    expect(body).toMatch(/white-space:\s*nowrap/)
  })
  it('colours the chosen Use cases chip --surface, after the --accent-ink rule', () => {
    const at = css.indexOf('.chip.usecases {')
    const chosen = css.indexOf(".chip.usecases[aria-current='page']")
    expect(at).toBeGreaterThan(-1)
    expect(chosen).toBeGreaterThan(at)
    expect(find(".chip.usecases[aria-current='page']")[0]!.body).toMatch(/color:\s*var\(--surface\)/)
  })
})
