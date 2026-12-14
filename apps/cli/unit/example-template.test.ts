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
})
