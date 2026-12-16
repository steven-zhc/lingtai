import { describe, expect, it } from 'vitest'

import { evidenceOfRed, readEvidenceOfRed } from '../src/verify-evidence.ts'

const step = (line: number, name: string, message: string | null, screenshot: string | null = null) => ({
  line,
  name,
  status: 'failed',
  message,
  screenshot,
})

describe('the refusal text and its reader', () => {
  it('reads back every failing line evidenceOfRed wrote, with its use case, line, message and screenshot', () => {
    const text = evidenceOfRed(
      'x.uc',
      [
        {
          name: 'The page says merged',
          line: 3,
          message: null,
          steps: [step(5, 'check: the title\n= "Merged"', 'got "Open", want = "Merged"', '/a/b.png')],
        },
        { name: 'It opens', line: 9, message: 'the browser died', steps: [] },
      ],
      true,
    )
    expect(readEvidenceOfRed(text)).toEqual([
      {
        useCase: 'The page says merged',
        useCaseLine: 3,
        stepLine: 5,
        step: 'check: the title\n= "Merged"',
        message: 'got "Open", want = "Merged"',
        screenshot: '/a/b.png',
      },
      {
        useCase: 'It opens',
        useCaseLine: 9,
        stepLine: 9,
        step: 'It opens',
        message: 'the browser died',
        screenshot: null,
      },
    ])
  })

  it('a failed given: carries the seed, the output, the log path, and the sentence about the seed (#1699)', () => {
    const message = 'the seed did not take: taken-if: test -f x exited 1\nno such file\nseeds.log: /r/seeds.log'
    const text = evidenceOfRed(
      'x.uc',
      [{ name: 'A signed-in page', line: 3, message: null, steps: [step(4, 'given: account —— a user', message)] }],
      false,
    )
    expect(text).toContain('given: account')
    expect(text).toContain('seeds.log: /r/seeds.log')
    expect(text.match(/is not the implementer's to change/g)).toHaveLength(1)
    expect(readEvidenceOfRed(text)).toEqual([
      {
        useCase: 'A signed-in page',
        useCaseLine: 3,
        stepLine: 4,
        step: 'given: account —— a user',
        message,
        screenshot: null,
      },
    ])
    const plain = evidenceOfRed(
      'x.uc',
      [{ name: 'a', line: 1, message: null, steps: [step(2, 'check: x', 'no')] }],
      false,
    )
    expect(plain).not.toContain('implementer')
  })

  it('reads a message that runs over several lines, and the lines after it', () => {
    const text = evidenceOfRed(
      'x.uc',
      [
        {
          name: 'A',
          line: 3,
          message: null,
          steps: [step(5, 'check: x = "Merged"', 'got "Open\nDraft", want = "Merged"')],
        },
        { name: 'B', line: 9, message: 'it\ndied', steps: [] },
      ],
      false,
    )
    expect(readEvidenceOfRed(text).map((l) => [l.useCase, l.stepLine, l.message])).toEqual([
      ['A', 5, 'got "Open\nDraft", want = "Merged"'],
      ['B', 9, 'it\ndied'],
    ])
  })

  it('keeps the whitespace inside a quoted span, which a translation is matched by (#1825)', () => {
    const text = evidenceOfRed(
      'x.uc',
      [{ name: 'A', line: 3, message: null, steps: [step(5, 'Type "a  b"', 'no')] }],
      false,
    )
    expect(readEvidenceOfRed(text).map((l) => l.step)).toEqual(['Type "a  b"'])
  })

  it('gives back every name it was given, line breaks and backslashes included (#1825)', () => {
    const names = [
      'Type "a\u2028b"',
      'Type "a\u2029b"',
      'Type "a\rb"',
      'Type "a\r\nb"',
      'Type "a\nb"',
      'Type "a\\nb"',
      'Type "a\\\nb"',
      'Type "\\u2028"',
      'Type "\\\\"',
      'Click \\"Save\\"',
    ]
    const text = evidenceOfRed(
      'x.uc',
      [{ name: 'A', line: 3, message: null, steps: names.map((n, i) => step(5 + i, n, 'no')) }],
      false,
    )
    expect(readEvidenceOfRed(text).map((l) => l.step)).toEqual(names)
  })

  it('reads nothing from a text that is not one', () => {
    expect(readEvidenceOfRed('the build failed: exit 1')).toEqual([])
  })
})
