/**
 * The coverage call beside the form check (#1885): which claims of the ticket's `## Use cases` no step checks. The
 * fake runtime routes by the schema's identity, so a coverage request never lands in the form check's queue.
 */
import type { RunOutcome, RunRequest, Runtime } from '@lingtai/agent'
import { ANSWER_SCHEMAS, useCasesOf } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { makeAcceptanceAction, readCoverage, type AcceptancePortDeps, type WhoWrote } from '../src/acceptance-action.ts'
import type { ActionContext } from '../src/action.ts'
import type { AgentPortDeps } from '../src/agent-action.ts'
import type { KeptAnswer } from '../src/file-action.ts'

const HEAD = 'b'.repeat(40)
const CLAIM = 'is listed after the copies on loan'
const BODY = [
  'A summary.',
  '',
  '## Use cases',
  '',
  '### An available copy',
  `A copy that is Available ${CLAIM}, is not red, and shows no due date.`,
  '',
  '## Done when',
  '- [ ] it works',
].join('\n')
const FIRST = ['# 58: a title', '', '## it shows', 'do: open /x', 'check: the heading = "Hi"', ''].join('\n')
const SECOND = ['# 58: a title', '', '## it shows', 'do: open /x', 'check: the list = "Loaned"', ''].join('\n')
const GOOD = FIRST

const plain = (text: string | null): RunOutcome => ({
  exitCode: 0,
  turns: 1,
  durationMs: 10,
  costUsd: 0.1,
  text,
  failure: null,
  sessionId: 's',
})
const structured = (s: unknown): RunOutcome => ({ ...plain(null), structured: s })
const translateAll = (prompt: string) => ({
  refused: [],
  steps: (/Translate lines ([\d, ]+)/.exec(prompt)?.[1] ?? '')
    .split(',')
    .map((n) => Number(n.trim()))
    .filter((n) => n > 0)
    .map((line) => ({ line, step: 'do: open /x' })),
})
const uncoveredAnswer = { useCases: [{ title: 'An available copy', claims: [{ claim: CLAIM, lines: [] }] }] }
const coveredAnswer = { useCases: [{ title: 'An available copy', claims: [{ claim: CLAIM, lines: [5] }] }] }

function fake(agentReplies: readonly (RunOutcome | unknown)[], coverReplies: readonly RunOutcome[]) {
  const agentSeen: RunRequest[] = []
  const covers: RunRequest[] = []
  const checks: RunRequest[] = []
  const runtime: Runtime = {
    capabilities: {
      id: 'claude-code',
      hooks: [],
      canFailClosed: true,
      canRewriteToolCall: false,
      enforces: ['turns', 'wall'],
    },
    run: (request) => {
      if (request.outputSchema === ANSWER_SCHEMAS.coverage()) {
        covers.push(request)
        return Effect.succeed(coverReplies[covers.length - 1] ?? structured({ useCases: [] }))
      }
      if (request.outputSchema === ANSWER_SCHEMAS.casesCheck()) {
        checks.push(request)
        return Effect.succeed(structured(translateAll(request.prompt)))
      }
      agentSeen.push(request)
      const next = agentReplies[agentSeen.length - 1]
      return Effect.succeed(
        typeof next === 'object' && next !== null && 'exitCode' in next ? (next as RunOutcome) : structured(next),
      )
    },
  }
  return { runtime, agentSeen, covers, checks }
}

function over(
  runtime: Runtime,
  body: string,
  who: WhoWrote = { _tag: 'nobody' },
  roundChange?: AcceptancePortDeps['roundChange'],
) {
  const kept: { path: string; document: string; message?: string }[] = []
  const agent: AgentPortDeps = {
    runtime,
    issue: () => Effect.succeed({ ref: '58', title: 'a title', body }),
    diff: () => Effect.succeed(''),
    restore: () => Effect.succeed({ untouched: true as const }),
    settingsPath: '/tmp/settings.json',
    limits: { turns: 40, wallMs: 60_000, diffBytes: 400_000 },
  }
  const action = makeAcceptanceAction({ name: 'the cases' }, agent, {
    keep: (spec) => Effect.sync((): KeptAnswer => (kept.push(spec), { at: spec.path, head: HEAD })),
    whoWrote: () => Effect.succeed(who),
    read: (path) => Effect.succeed(path.endsWith('.steps.json') ? '[]\n' : GOOD),
    ...(roundChange === undefined ? {} : { roundChange }),
    brief: null,
    seeds: 'e2e/seeds',
    seedFiles: { list: () => Effect.succeed(null), read: () => Effect.succeed(null) },
    checkModel: 'haiku',
    workdir: () => Effect.succeed('/tmp/cases-dir'),
    cases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    example: () => Effect.succeed(''),
    template: () => Effect.succeed('THE TEMPLATE'),
  })
  return { action, kept }
}

const context = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} } as unknown as ActionContext
const reviewing = {
  ...context,
  round: 1,
  again: { why: 'verify red', asked: null, printed: { step: 'build', detail: 'line 5 red' }, verifyRed: true },
} as unknown as ActionContext

const change = {
  answer: 'change',
  why: '',
  edits: [{ line: 5, now: 'check: the list = "Loaned"', quote: `A copy that is Available ${CLAIM}` }],
}
const stand = { answer: 'stand', why: 'it is fine', edits: [] }

describe('the extractor', () => {
  it('reads the section, ends at the next ## or an answer marker, and is null without an entry', () => {
    expect(useCasesOf(BODY)).toEqual([
      { title: 'An available copy', text: `A copy that is Available ${CLAIM}, is not red, and shows no due date.` },
    ])
    expect(
      useCasesOf(`${BODY.split('## Done')[0]}<!-- lingtai:answer k -->\n### x\ny\n<!-- /lingtai:answer -->`),
    ).toHaveLength(1)
    expect(useCasesOf('## Use cases\nno entries here\n')).toBeNull()
    expect(useCasesOf('### An available copy\nx')).toBeNull()
  })
})

describe('coverage after a red (#1885)', () => {
  it('sends an unchecked claim back once, and a stand commits the first edits with the note', async () => {
    const { runtime, agentSeen, covers } = fake([change, stand], [structured(uncoveredAnswer)])
    const { action, kept } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(covers).toHaveLength(1)
    expect(agentSeen).toHaveLength(2)
    expect(agentSeen[1]!.prompt).toContain(CLAIM)
    expect(agentSeen[1]!.prompt).toContain('stand')
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
    expect(kept[0]!.document).toBe(SECOND)
    expect(result.evidence).toContain(`use case "An available copy": "${CLAIM}" has no step`)
    expect(result.reviewed?.answer).toEqual({ _tag: 'change', edits: [expect.objectContaining({ line: 5 })] })
  })

  it('a coverage answer that cannot run still commits the edits and says so', async () => {
    const { runtime } = fake([change], [{ ...plain(null), failure: { kind: 'crash', detail: 'boom' } } as RunOutcome])
    const { action, kept } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
    expect(result.evidence).toContain('the coverage check could not run')
  })

  it('a claim covered only by a line that is not a step is still uncovered', async () => {
    const { runtime, covers } = fake(
      [change, stand],
      [structured({ useCases: [{ title: 'An available copy', claims: [{ claim: CLAIM, lines: [1] }] }] })],
    )
    const { action } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(covers).toHaveLength(1)
    expect(result.evidence).toContain('has no step')
  })

  it('a covered claim is no send-back', async () => {
    const { runtime, agentSeen } = fake([change], [structured(coveredAnswer)])
    const { action } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(agentSeen).toHaveLength(1)
    expect(result.evidence).not.toContain('has no step')
  })

  it('makes no call where the ticket has no use cases', async () => {
    const { runtime, covers } = fake([change], [])
    const { action } = over(runtime, 'the ticket body, in full')
    await Effect.runPromise(action.run(reviewing))
    expect(covers).toHaveLength(0)
  })
})

describe('coverage on a first writing (#1885)', () => {
  it('sends the unchecked claim back, and a refused second answer commits the first with the note', async () => {
    const { runtime, agentSeen } = fake([plain(FIRST), plain('not cases at all')], [structured(uncoveredAnswer)])
    const { action, kept } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(context))
    expect(agentSeen).toHaveLength(2)
    expect(agentSeen[1]!.prompt).toContain(CLAIM)
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
    expect(kept[0]!.document).toBe(FIRST.trimEnd())
    expect(result.evidence).toContain(`has no step`)
  })

  it('a passing second answer is committed, and coverage reports on it without a third answer', async () => {
    const { runtime, agentSeen, covers } = fake(
      [plain(FIRST), plain(SECOND)],
      [structured(uncoveredAnswer), structured(uncoveredAnswer)],
    )
    const { action, kept } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(context))
    expect(agentSeen).toHaveLength(2)
    expect(covers).toHaveLength(2)
    expect(kept[0]!.document).toBe(SECOND.trimEnd())
    expect(result.evidence).toContain('coverage sent back 1 claim')
    expect(result.evidence).toContain('has no step')
  })

  it('makes no call where the ticket has no use cases', async () => {
    const { runtime, covers } = fake([plain(FIRST)], [])
    const { action } = over(runtime, 'the ticket body, in full')
    const result = await Effect.runPromise(action.run(context))
    expect(covers).toHaveLength(0)
    expect(result.verdict).toBe('passed')
  })
})

describe('what coverage did not assess is not covered (#1885)', () => {
  const useCases = [{ title: 'An available copy', text: `A copy that is Available ${CLAIM}.` }]
  it('an empty answer, an omitted use case or a use case with no readable claim cannot be read', () => {
    expect(readCoverage({ useCases: [] }, useCases, new Set())).toBeNull()
    expect(readCoverage({ useCases: [{ title: 'Another', claims: [] }] }, useCases, new Set())).toBeNull()
    expect(readCoverage({ useCases: [{ title: 'An available copy', claims: [] }] }, useCases, new Set())).toBeNull()
  })

  it('an empty answer is said in the evidence, and the cases are still committed', async () => {
    const { runtime } = fake([change], [structured({ useCases: [] })])
    const { action, kept } = over(runtime, BODY)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
    expect(result.evidence).toContain('the coverage check could not run')
  })
})

describe('a coverage note outlives the commit (#1885)', () => {
  it('is written into the round commit, and a recovered commit says it again', async () => {
    const { runtime } = fake([change, stand], [structured(uncoveredAnswer)])
    const { action, kept } = over(runtime, BODY)
    await Effect.runPromise(action.run(reviewing))
    expect(kept[0]!.message).toContain('lingtai-cases-coverage: ')
    expect(kept[0]!.message).toContain('has no step')

    const note = `use case "An available copy": "${CLAIM}" has no step`
    const again = fake([], [])
    const recovered = over(again.runtime, BODY, { _tag: 'nobody' }, () =>
      Effect.succeed({ edits: [{ line: 5, now: 'x', quote: 'y' }], note }),
    )
    const result = await Effect.runPromise(recovered.action.run(reviewing))
    expect(result.verdict).toBe('passed')
    expect(result.evidence).toContain(note)
  })
})

describe('a cancelled run commits nothing (#1885)', () => {
  it('an aborted coverage outcome is an interrupt, not an advisory failure', async () => {
    const aborted = { ...plain(null), failure: { kind: 'aborted', detail: 'the conductor aborted the run' } }
    const { runtime } = fake([change], [aborted as RunOutcome])
    const { action, kept } = over(runtime, BODY)
    const exit = await Effect.runPromiseExit(action.run(reviewing))
    expect(exit._tag).toBe('Failure')
    expect(kept).toHaveLength(0)
  })

  it('a signal that fired during the second answer commits nothing, though the first passed', async () => {
    const controller = new AbortController()
    const { runtime } = fake([change, stand], [structured(uncoveredAnswer)])
    let answers = 0
    const wrapped: Runtime = {
      ...runtime,
      run: (request) =>
        Effect.tap(runtime.run(request), () =>
          Effect.sync(() => {
            if (request.outputSchema === ANSWER_SCHEMAS.casesReview() && ++answers === 2) controller.abort()
          }),
        ),
    }
    const { action, kept } = over(wrapped, BODY)
    const exit = await Effect.runPromiseExit(action.run({ ...reviewing, signal: controller.signal } as ActionContext))
    expect(exit._tag).toBe('Failure')
    expect(kept).toHaveLength(0)
  })
})
