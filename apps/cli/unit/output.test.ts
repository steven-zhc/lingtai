import { paintOn } from '@lingtai/env/colour'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  jsonDocument,
  keyValues,
  printJson,
  printJsonError,
  renderNextBlock,
  section,
  symbol,
  table,
  thing,
  things,
  width,
} from '../src/output.ts'
import { refusal } from '../src/prompt.ts'

const ESC = String.fromCharCode(27)
const saved = { ...process.env }

beforeEach(() => {
  for (const name of ['NO_COLOR', 'FORCE_COLOR', 'TERM']) delete process.env[name]
})
afterEach(() => {
  for (const name of ['NO_COLOR', 'FORCE_COLOR', 'TERM']) {
    if (saved[name] === undefined) delete process.env[name]
    else process.env[name] = saved[name]
  }
})

describe('plain mode', () => {
  it('has no escape under NO_COLOR, even when forced', () => {
    process.env['NO_COLOR'] = '1'
    process.env['FORCE_COLOR'] = '1'
    expect(section('Heading', [symbol.pass(), symbol.fail(), symbol.signal()])).not.toContain(ESC)
  })

  it('has none off a TTY without FORCE_COLOR', () => {
    expect(symbol.pass()).toBe('✓')
    expect(keyValues([['a', 'b']]).join('')).not.toContain(ESC)
  })

  it('colours under FORCE_COLOR', () => {
    process.env['FORCE_COLOR'] = '1'
    expect(symbol.fail()).toContain(ESC)
  })
})

describe('layout', () => {
  it('indents a section under its heading', () => {
    expect(section('Title', ['one', '', 'two'])).toBe('Title\n  one\n\n  two')
  })

  it('aligns key/values', () => {
    expect(
      keyValues([
        ['a', '1'],
        ['long', '2'],
      ]),
    ).toEqual(['a     1', 'long  2'])
  })

  const rows = [
    ['#612', 'running'],
    ['#6', 'landed'],
  ]

  it('aligns a table', () => {
    expect(table(['id', 'state'], rows)).toEqual(['id    state', '#612  running', '#6    landed'])
  })

  it('still aligns under colour, measuring visible width', () => {
    process.env['FORCE_COLOR'] = '1'
    const lines = table(['id', 'state'], rows)
    expect(lines.some((l) => l.includes(ESC))).toBe(true)
    expect(width(lines[0] ?? '')).toBe('id    state'.length)
    const starts = lines.map((l) => {
      const plainLine = l.replace(new RegExp(`${ESC}\\[[0-9;]*m`, 'g'), '')
      return plainLine.search(/(state|running|landed)/)
    })
    expect(new Set(starts).size).toBe(1)
  })

  it('falls back to a key/value block per row when narrower than the table', () => {
    expect(table(['id', 'state'], rows, { columns: 8 })).toEqual([
      'id     #612',
      'state  running',
      '',
      'id     #6',
      'state  landed',
    ])
  })

  it('measures terminal columns, not code points', () => {
    expect(width('中')).toBe(2)
    expect(width('ab')).toBe(2)
    expect(width('e\u0301')).toBe(1)
    expect(width('🚀')).toBe(2)
    expect(width('🫠')).toBe(2)
    expect(width('🇯🇵')).toBe(2)
    expect(
      table(
        ['a', 'b'],
        [
          ['中', 'x'],
          ['ab', 'y'],
        ],
      ),
    ).toEqual(['a   b', '中  x', 'ab  y'])
  })

  it('never truncates a redirected stream', () => {
    expect(table(['id', 'state'], rows, { columns: undefined })).toHaveLength(3)
  })
})

describe('--json', () => {
  it('is one line with the schema version first', () => {
    expect(jsonDocument('x', { a: 1 })).toBe('{"version":1,"command":"x","a":1}')
  })

  it('writes to the stream given and nowhere else, without colour', () => {
    process.env['FORCE_COLOR'] = '1'
    const written: string[] = []
    printJson('x', { ok: true }, { write: (t) => written.push(t) })
    expect(written).toEqual(['{"version":1,"command":"x","ok":true}\n'])
    const code = printJsonError('x', 'boom', 'it broke', { write: (t) => written.push(t) })
    expect(code).toBe(1)
    expect(JSON.parse(written[1] ?? '')).toEqual({
      version: 1,
      command: 'x',
      error: { code: 'boom', message: 'it broke' },
    })
  })
})

describe('prompt refusals', () => {
  it('name the flag off a TTY and under --json', () => {
    expect(refusal('--name', { stdinIsTTY: false, stdoutIsTTY: true, json: false })).toContain('--name')
    expect(refusal('--name', { stdinIsTTY: true, stdoutIsTTY: true, json: true })).toContain('--name')
    expect(refusal('--name', { stdinIsTTY: true, stdoutIsTTY: true, json: false })).toBeNull()
  })
})

describe('the NEXT block (0121 §1, #756)', () => {
  it('draws the badge in the label column, numbered steps, and a blank column after the first', () => {
    const before = process.env['NO_COLOR']
    process.env['NO_COLOR'] = '1'
    try {
      expect(
        renderNextBlock([
          { command: 'lingtai board', for: 'the board, leave it running' },
          { command: 'lingtai start', for: 'takes it' },
        ]),
      ).toEqual(['   [next] 1 lingtai board — the board, leave it running', '          2 lingtai start — takes it'])
    } finally {
      if (before === undefined) delete process.env['NO_COLOR']
      else process.env['NO_COLOR'] = before
    }
  })
})

describe('a list of things (0121 §1)', () => {
  const seeds = [
    { name: 'alpha', sentence: 'the first', facts: [['needs', 'x'] as const, ['a-long-key', 'y'] as const] },
    { name: 'beta', sentence: 'the second', facts: [['k', 'v'] as const] },
  ]

  it('draws name, sentence and an aligned block, a blank line between things, alignment per thing', () => {
    expect(things(seeds)).toEqual([
      'alpha',
      '  the first',
      '  needs       x',
      '  a-long-key  y',
      '',
      'beta',
      '  the second',
      '  k  v',
    ])
  })

  it('colours the name in accent and the keys muted, under FORCE_COLOR', () => {
    process.env['FORCE_COLOR'] = '1'
    const lines = thing(seeds[1]!)
    expect(lines[0]).toBe(`${ESC}[36mbeta${ESC}[0m`)
    expect(lines[2]).toBe(`  ${ESC}[2mk${ESC}[0m  v`)
  })

  it('is the same text without a single escape under NO_COLOR', () => {
    process.env['NO_COLOR'] = '1'
    process.env['FORCE_COLOR'] = '1'
    const lines = things(seeds)
    expect(lines.join('\n')).not.toContain(ESC)
    expect(lines[0]).toBe('alpha')
  })

  it('draws a failed thing with ✗ before its name and the reason as its first fact', () => {
    expect(thing({ name: 'e2e/seeds/broken', facts: [['refused', 'no frontmatter']], failed: true })).toEqual([
      '✗ e2e/seeds/broken',
      '  refused  no frontmatter',
    ])
    process.env['FORCE_COLOR'] = '1'
    expect(thing({ name: 'b', facts: [], failed: true })[0]).toBe(`${ESC}[1;31m✗${ESC}[0m ${ESC}[36mb${ESC}[0m`)
  })

  it('is empty for an empty list, and a thing with no sentence or facts is its name alone', () => {
    expect(things([])).toEqual([])
    expect(thing({ name: 'lone', facts: [] })).toEqual(['lone'])
  })

  it('measures with width, so a wide character does not skew the keys', () => {
    expect(
      thing({
        name: 'n',
        facts: [
          ['一二', '1'],
          ['a', '2'],
        ],
      }),
    ).toEqual(['n', '  一二  1', '  a     2'])
  })

  it('follows the ink it is given rather than stdout: a stderr that is not a terminal stays plain', () => {
    process.env['FORCE_COLOR'] = ''
    const stderr = { isTTY: false }
    expect(things(seeds, paintOn(stderr)).join('\n')).not.toContain(ESC)
  })
})
