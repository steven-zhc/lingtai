import { afterEach, describe, expect, it, vi } from 'vitest'

import { PAGES, branches, loans, main } from '../make.ts'

afterEach(() => vi.unstubAllGlobals())

describe('evals/pages/make', () => {
  it('prints the same text twice, with Date and Math.random made to throw', () => {
    const boom = (): never => {
      throw new Error('clock or random used')
    }
    vi.stubGlobal(
      'Date',
      class {
        constructor() {
          boom()
        }
        static now(): never {
          return boom()
        }
      },
    )
    vi.spyOn(Math, 'random').mockImplementation(boom)
    for (const make of [loans, branches]) {
      const first = make()
      expect(make()).toBe(first)
      expect(first.endsWith('</html>\n')).toBe(true)
      expect(first).not.toContain('\r')
      expect(first).not.toMatch(/\n\n/)
    }
  })

  it('exits 2 and lists both names for no name, an unknown one, or more than one', () => {
    for (const args of [[], ['nope'], ['loans', 'x'], ['toString']]) {
      const r = main(args)
      expect(r.code, args.join(' ')).toBe(2)
      expect(r.out).toBe('')
      expect(r.err).toContain('loans')
      expect(r.err).toContain('branches')
    }
  })

  it('prints the page it is given', () => {
    for (const name of ['loans', 'branches'] as const) {
      expect(main([name])).toEqual({ code: 0, out: PAGES[name](), err: '' })
    }
  })
})
