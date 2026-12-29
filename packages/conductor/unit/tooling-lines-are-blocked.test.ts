import { describe, expect, it } from 'vitest'

import { type AcceptanceMaterial, type Judged, blockToolingLines } from '../src/attempt-steps.ts'

type Answer = Extract<Judged, { lines: unknown }>

const shown = (line: number) => ({
  line,
  step: line === 3 ? 'given: loan a loan' : 'do: open /',
  useCase: 'u',
  caseKey: 'k',
  stepIndex: 0,
  seedLog: null,
  seedLogUnread: null,
})
const material = { environment: 'web', lines: [shown(3), shown(4), shown(5)] } as unknown as AcceptanceMaterial

const tooling = (line: number, part: 'seed' | 'translation' | 'runner') => ({
  line,
  cause: 'tooling' as const,
  why: 'w',
  tooling: { part, quote: 'boom', read: 'r', expected: 'e' },
})

describe('a tooling line is blocked from the judge answer, filing nothing (#1989)', () => {
  it('gives every tooling line of each part its record, with no ticket', () => {
    const answer: Answer = {
      lines: [
        tooling(3, 'seed'),
        tooling(4, 'translation'),
        tooling(5, 'runner'),
        { line: 6, cause: 'code', why: 'w' },
      ],
      named: 'n',
      why: 'y',
    }
    const out = blockToolingLines(answer, material)
    for (const l of out.lines.filter((x) => x.cause === 'tooling')) {
      expect(l.blocked).toBeDefined()
      expect('ticket' in l.blocked!).toBe(false)
      expect(l.blocked!.environment).toBe('web')
    }
    expect(out.lines[0]!.blocked).toMatchObject({ part: 'seed', seed: 'loan' })
    expect(out.lines[3]!.blocked).toBeUndefined()
  })

  it('throws on a tooling line the judge was not shown', () => {
    expect(() => blockToolingLines({ lines: [tooling(99, 'runner')], named: 'n', why: 'y' }, material)).toThrow(
      /not shown/,
    )
  })
})
