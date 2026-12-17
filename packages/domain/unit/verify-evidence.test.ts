import { describe, expect, it } from 'vitest'

import { caseKeyOf, caseKeysOf, evidenceOfRed, readEvidenceOfRed } from '../src/verify-evidence.ts'

const step = (line: number, name: string, message: string | null, screenshot: string | null = null) => ({
  line,
  name,
  status: 'failed',
  message,
  screenshot,
})

describe('the refusal text and its reader', () => {
  it('reads back every failing line evidenceOfRed wrote, with its use case, line, message and screenshot', () => {
    const merged = {
      name: 'The page says merged',
      line: 3,
      message: null,
      steps: [step(5, 'check: the title\n= "Merged"', 'got "Open", want = "Merged"', '/a/b.png')],
    }
    const opens = { name: 'It opens', line: 9, message: 'the browser died', steps: [] }
    const text = evidenceOfRed('x.uc', [merged, opens], true)
    expect(readEvidenceOfRed(text)).toEqual([
      {
        useCase: 'The page says merged',
        useCaseLine: 3,
        caseKey: caseKeyOf(merged),
        stepIndex: 0,
        stepLine: 5,
        step: 'check: the title\n= "Merged"',
        message: 'got "Open", want = "Merged"',
        screenshot: '/a/b.png',
      },
      {
        useCase: 'It opens',
        useCaseLine: 9,
        caseKey: caseKeyOf(opens),
        stepIndex: null,
        stepLine: 9,
        step: 'It opens',
        message: 'the browser died',
        screenshot: null,
      },
    ])
  })

  it('a failed given: carries the seed, the output, the log path, and the sentence about the seed (#1699)', () => {
    const message = 'the seed did not take: taken-if: test -f x exited 1\nno such file\nseeds.log: /r/seeds.log'
    const signedIn = {
      name: 'A signed-in page',
      line: 3,
      message: null,
      steps: [step(4, 'given: account —— a user', message)],
    }
    const text = evidenceOfRed('x.uc', [signedIn], false)
    expect(text).toContain('given: account')
    expect(text).toContain('seeds.log: /r/seeds.log')
    expect(text.match(/is not the implementer's to change/g)).toHaveLength(1)
    expect(readEvidenceOfRed(text)).toEqual([
      {
        useCase: 'A signed-in page',
        useCaseLine: 3,
        caseKey: caseKeyOf(signedIn),
        stepIndex: 0,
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

  it('names a case by its words and never by where it stands (#1826)', () => {
    const at = (line: number, ...names: string[]) => ({
      name: 'A card',
      line,
      message: null,
      steps: names.map((n, i) => step(line + 1 + i, n, null)),
    })
    // moving a case does not change it; changing a sentence, or the title, does
    expect(caseKeyOf(at(3, 'open', 'see'))).toBe(caseKeyOf(at(40, 'open', 'see')))
    expect(caseKeyOf(at(3, 'open', 'see'))).not.toBe(caseKeyOf(at(3, 'open', 'see more')))
    expect(caseKeyOf(at(3, 'open', 'see'))).not.toBe(caseKeyOf({ ...at(3, 'open', 'see'), name: 'Another card' }))
    // the key is in the text, and a text written without one reads as null
    const text = evidenceOfRed('x.uc', [{ ...at(3, 'open', 'see'), steps: [step(4, 'open', 'no')] }], false)
    expect(readEvidenceOfRed(text)[0]!.caseKey).toBe(
      caseKeyOf({ ...at(3, 'open', 'see'), steps: [step(4, 'open', 'no')] }),
    )
    expect(readEvidenceOfRed(text.replace(/ \[case [0-9a-z./]+(?: step \d+)?\]/, ''))[0]!.caseKey).toBeNull()
  })

  it('tells apart two cases that agree in every word, and the same sentence twice in one case (#1826)', () => {
    const at = (line: number, ...names: string[]) => ({
      name: 'A card',
      line,
      message: null,
      steps: names.map((n, i) =>
        i === names.length - 1 ? step(line + 1 + i, n, 'no') : { ...step(line + 1 + i, n, null), status: 'passed' },
      ),
    })
    const first = at(3, 'open', 'see saved')
    const second = at(9, 'open', 'see saved')
    // each is the nth of the two, by position in the file whatever order the run listed them in
    expect(caseKeysOf([first, second])).toEqual([`${caseKeyOf(first)}.0/2`, `${caseKeyOf(first)}.1/2`])
    expect(caseKeysOf([second, first])).toEqual([`${caseKeyOf(first)}.1/2`, `${caseKeyOf(first)}.0/2`])
    // a twin that is deleted, or whose words are changed, leaves the survivor a lone case: no key a twin held is its own
    expect(caseKeysOf([second])).toEqual([caseKeyOf(first)])
    expect(caseKeysOf([second])[0]).not.toBe(caseKeysOf([first, second])[0])
    expect(caseKeysOf([second])[0]).not.toBe(caseKeysOf([first, second])[1])
    // a case of other words has its own hash and takes no ordinal
    expect(caseKeysOf([first, at(20, 'open', 'see other')])[1]).toBe(caseKeyOf(at(20, 'open', 'see other')))
    // the key and the failing step's place are written, though only the second is listed, and read back
    const text = evidenceOfRed('x.uc', [{ ...second, caseKey: caseKeysOf([first, second])[1]! }], false)
    expect(readEvidenceOfRed(text).map((l) => [l.caseKey, l.stepIndex])).toEqual([[`${caseKeyOf(first)}.1/2`, 1]])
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

  it('reads a text recorded before the escapes as it was written, a literal escape staying literal', () => {
    // What the writer before the escapes left in the log: whitespace collapsed, backslashes untouched, no note.
    const old = [
      'x.uc:5  Type "a\\u2028b"  — no',
      '  use case: A (line 3)',
      'x.uc:6  Type "c\\nd"  — no',
      '  use case: A (line 3)',
      '',
      "The cases (x.uc) are the ticket's and are not to be changed.",
    ].join('\n')
    expect(readEvidenceOfRed(old).map((l) => l.step)).toEqual(['Type "a\\u2028b"', 'Type "c\\nd"'])
  })

  it('reads nothing from a text that is not one', () => {
    expect(readEvidenceOfRed('the build failed: exit 1')).toEqual([])
  })
})
