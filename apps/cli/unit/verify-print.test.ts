import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { linesFor, plainPrint, printOf } from '../src/verify-print.ts'

const KEYS = ['NO_COLOR', 'FORCE_COLOR', 'TERM'] as const
const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {}

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k]
    delete process.env[k]
  }
})
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

const ESC = '\u001b'

describe('verify-print', () => {
  it('is the identity for a world that sets no print', () => {
    const p = printOf({})
    expect(p).toBe(plainPrint)
    expect(p.err.fail('x')).toBe('x')
    expect(p.err.gutter('a\nb')).toBe('a\nb')
    expect(p.out.closing('open: http://x', true)).toBe('open: http://x')
    expect(p.out.layout).toBe(false)
    expect(p.out.ink.pass('x')).toBe('x')
  })

  it('draws the same layout on a pipe, with no escape codes', () => {
    const l = linesFor({ isTTY: false })
    expect(l.layout).toBe(true)
    expect(l.pass('took')).toBe('took')
    expect(l.gutter('$ node ./serve.ts dev\nboom')).toBe('│  $ node ./serve.ts dev\n│  boom')
    expect(l.closing('the whole log: /tmp/x', true)).toBe('\nthe whole log: /tmp/x')
  })

  it('gives identical strings under NO_COLOR on a terminal and on a pipe', () => {
    process.env['NO_COLOR'] = '1'
    const draw = (l: ReturnType<typeof linesFor>): string[] => [
      l.gutter('one\ntwo'),
      l.closing('results: /tmp/x', true),
      l.fail('x'),
      l.ink.pass('y'),
    ]
    expect(draw(linesFor({ isTTY: true }))).toEqual(draw(linesFor({ isTTY: false })))
  })

  it('keeps the layout and drops the colour under NO_COLOR', () => {
    process.env['NO_COLOR'] = '1'
    const l = linesFor({ isTTY: true })
    expect(l.fail('did not take')).toBe('did not take')
    const g = l.gutter('one\ntwo')
    expect(g).not.toContain(ESC)
    expect(g.split('\n')).toHaveLength(2)
    expect(g.split('\n')[1]).toMatch(/^.  two$/)
    expect(l.closing('open: http://x', true)).toBe('\nopen: http://x')
  })

  it('colours with colour.ts and dims the child under the gutter on a terminal', () => {
    process.env['FORCE_COLOR'] = '1'
    const l = linesFor({ isTTY: true })
    expect(l.pass('took')).toBe(`${ESC}[32mtook${ESC}[0m`)
    expect(l.fail('failed')).toBe(`${ESC}[1;31mfailed${ESC}[0m`)
    const [first, second] = l.gutter('$ cmd\nout', { undimmed: true }).split('\n')
    expect(first).toMatch(/ {2}\$ cmd$/)
    expect(second).toContain(`${ESC}[2mout${ESC}[0m`)
    expect(l.closing('open: http://x')).toBe(`${ESC}[2mopen${ESC}[0m: http://x`)
  })

  it('leaves a child line that carries its own escapes undimmed', () => {
    process.env['FORCE_COLOR'] = '1'
    const l = linesFor({ isTTY: true })
    const own = `${ESC}[32m✓ Ready${ESC}[0m`
    const out = l.gutter(own)
    expect(out.endsWith(`  ${own}`)).toBe(true)
    expect(out).not.toContain(`${ESC}[2m${own}`)
  })

  it('colours a pipe under FORCE_COLOR, because coloured() decides alone', () => {
    process.env['FORCE_COLOR'] = '1'
    const l = linesFor({ isTTY: false })
    expect(l.fail('environment failure')).toBe(`${ESC}[1;31menvironment failure${ESC}[0m`)
    expect(l.ink.accent('x')).toBe(`${ESC}[36mx${ESC}[0m`)
  })

  it('colours a terminal stderr whatever stdout is', () => {
    process.env['FORCE_COLOR'] = '1'
    const err = linesFor({ isTTY: true })
    expect(err.fail('environment failure')).toBe(`${ESC}[1;31menvironment failure${ESC}[0m`)
  })
})
