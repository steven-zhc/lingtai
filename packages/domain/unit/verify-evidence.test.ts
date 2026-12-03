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
          steps: [step(5, 'check:  the title\n = "Merged"', 'got "Open", want = "Merged"', '/a/b.png')],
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
        step: 'check: the title = "Merged"',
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

  it('reads nothing from a text that is not one', () => {
    expect(readEvidenceOfRed('the build failed: exit 1')).toEqual([])
  })
})
