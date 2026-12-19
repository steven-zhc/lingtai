/** The generic example `verify init` writes and the cases agent is shown (#1770): that it is there, not its words. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { EXAMPLE_TEMPLATE } from '@lingtai/recipe'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../../..')

describe('the example template', () => {
  const text = readFileSync(resolve(ROOT, EXAMPLE_TEMPLATE), 'utf8')

  it('holds the four step keywords', () => {
    for (const key of ['given:', 'do:', 'check:', 'look:']) expect(text).toContain(key)
  })

  it('names no route or fact that is true of Lingtai alone', () => {
    expect(text).not.toMatch(/\/p\/|task_view|daemon/)
  })

  it('does not say a `given:` makes one record, since a seed may make several', () => {
    expect(text).not.toMatch(/makes one\s+record/)
    expect(text).toMatch(/count/)
  })

  it('shows a named-thing check, a count of none and a page negative after a positive line', () => {
    const lines = text.split('\n').filter((l) => /^ {4}- Check that /.test(l))
    expect(lines.some((l) => /<an element named by its label or heading>/.test(l))).toBe(true)
    expect(lines.some((l) => /has 0 rows/.test(l))).toBe(true)
    const negative = lines.findIndex((l) => /the page does not say/.test(l))
    expect(negative).toBeGreaterThan(0)
    expect(lines.slice(0, negative).some((l) => /the page says/.test(l))).toBe(true)
    expect(text).not.toMatch(/or that it does not say/)
  })
})
