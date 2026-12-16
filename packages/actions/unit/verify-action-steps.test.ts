/** `verify` at `build` runs the translation beside the cases, and never makes or writes one (0132 §7). */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import {
  makeVerifyAction,
  type VerifyCasesRead,
  type VerifyPortDeps,
  type VerifyRunSpec,
} from '../src/verify-action.ts'

const context = { runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2 } as unknown as ActionContext
const CASES = '# t\n\n## a\n- open the board\n- the Upcoming line does not say Overdue\n'

function build(steps: VerifyCasesRead) {
  const reads: string[] = []
  const ran: VerifyRunSpec[] = []
  const deps: VerifyPortDeps = {
    readCases: (path) => {
      reads.push(path)
      return Effect.succeed(path.endsWith('cases.steps.json') ? steps : { _tag: 'Text', text: CASES })
    },
    run: (spec) => {
      ran.push(spec)
      return Effect.succeed({ _tag: 'Read', useCases: [] })
    },
    brief: false,
    attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    issue: '1820',
  }
  return { action: makeVerifyAction({ name: 'verify', environment: 'web' }, deps), reads, ran }
}

describe('verify at build reads cases.steps.json', () => {
  it('hands the runner an untranslated step for a sentence with no entry, and only reads', async () => {
    const { action, reads, ran } = build({ _tag: 'Absent' })
    await Effect.runPromise(action.run(context))
    expect(reads).toEqual(['tickets/1820/cases.md', 'tickets/1820/cases.steps.json'])
    expect(ran[0]!.useCases[0]!.steps.map((s) => s.kind)).toEqual(['untranslated', 'untranslated'])
  })
  it('runs the entry of a sentence that has one', async () => {
    const entries = [
      {
        hash: 'x',
        sentence: 'open the board',
        step: 'do: open /board',
      },
    ]
    const { sentenceHash } = await import('@lingtai/verify')
    entries[0]!.hash = sentenceHash('open the board')
    const { action, ran } = build({ _tag: 'Text', text: JSON.stringify(entries) })
    await Effect.runPromise(action.run(context))
    expect(ran[0]!.useCases[0]!.steps.map((s) => s.kind)).toEqual(['open', 'untranslated'])
  })
  it('an unreadable steps file fails like cases that do not parse, and nothing runs', async () => {
    const { action, ran } = build({ _tag: 'Text', text: '{ not json' })
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('failed')
    expect(result.evidence).toContain('cases.steps.json')
    expect(ran).toEqual([])
  })
})
