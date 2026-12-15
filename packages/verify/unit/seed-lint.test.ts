import { describe, expect, it } from 'vitest'

import { namesAParam, paramExports, runnableParts, seedLint, singleQuotedParams } from '../src/seed-lint.ts'

describe('runnableParts', () => {
  it('is each fenced block, of either fence, and the taken-if command — never the prose', () => {
    const body = 'Run `{param:x}` like so:\n\n```sh\na\nb\n```\n\nthen\n\n~~~\nc\n~~~\n'
    expect(runnableParts(body, 'check')).toEqual(['a\nb', 'c', 'check'])
  })
  it('keeps an unclosed fence to the end, and a longer fence closes only on its own length', () => {
    expect(runnableParts('````\n```\ninner\n```\n````\n', null)).toEqual(['```\ninner\n```'])
    expect(runnableParts('```\nopen\n', null)).toEqual(['open\n'])
  })
})

describe('singleQuotedParams', () => {
  it('finds a declared param inside single quotes, as the shell reads them', () => {
    expect(singleQuotedParams(`grep -F '>$book</a>'`, ['book'])).toEqual(['book'])
    expect(singleQuotedParams(`echo '\${book}'`, ['book'])).toEqual(['book'])
  })
  it('is not fooled by a quote inside double quotes, an escaped quote, or an undeclared name', () => {
    expect(singleQuotedParams(`grep -F ">'$book'</a>"`, ['book'])).toEqual([])
    expect(singleQuotedParams(`echo \\'$book`, ['book'])).toEqual([])
    expect(singleQuotedParams(`awk '{print $1, $code}'`, ['book'])).toEqual([])
    expect(singleQuotedParams(`echo 'it'\\''s' "$book"`, ['book'])).toEqual([])
  })
})

describe('namesAParam', () => {
  it('is $name or ${name} of a declared param, and not a longer name that starts with it', () => {
    expect(namesAParam('taken --order "$order"', ['order'])).toBe(true)
    expect(namesAParam('taken --order ${order}', ['order'])).toBe(true)
    expect(namesAParam('taken --order "$orders"', ['order'])).toBe(false)
    expect(namesAParam('taken-blind', ['order'])).toBe(false)
  })
})

describe('seedLint', () => {
  it('is empty for a seed that writes its params as "$name"', () => {
    expect(seedLint('```sh\nmake --book "$book"\n```\n', 'taken --book "$book"', ['book'])).toEqual([])
  })
  it('says each problem with what to write instead', () => {
    expect(seedLint("```sh\nmake {param:book}\ngrep '$book'\n```\n", null, ['book'])).toEqual([
      '{param:book} is in a command: params are not written into the text, they are set as environment variables — write "$book"',
      '$book is inside single quotes, where the shell does not expand it: write "$book"',
    ])
  })
})

describe('paramExports', () => {
  it('is one export line of single-quoted words, whatever a value holds, and nothing when there are none', () => {
    expect(paramExports({ book: 'it\'s "$HOME" `x`', n: '' })).toBe(`export book='it'\\''s "$HOME" \`x\`' n=''; `)
    expect(paramExports({})).toBe('')
  })
})
