/**
 * **An unreadable judge answer is asked for once more, and a readable one never is** (#1674, 0108 §6).
 *
 * Unit by [0060](../../../doc/decisions-archive/0060-the-gate-runs-unit-tests.md) §1: a fake runtime and the memory store.
 * `JUDGED_BY_AN_AGENT` has `newAttempts: 0`, so a `WrongApproach` answer is read and then held at once, which keeps
 * each pass to one judgement.
 */
import { readFileSync } from 'node:fs'

import type { RunOutcome, Runtime } from '@lingtai/agent'
import type { JudgeReply, RouteDecision, RouteOffer, RunSpent } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  JUDGED_BY_AN_AGENT,
  fakeGitHub,
  fakePorts,
  memoryStore,
  once,
  project,
  refusingRuntime,
  runtime,
  streams,
} from '../test/one-attempt.ts'

const SECOND = 'the second answer, and only it'
const VALID = `{"cause": {"_tag": "WrongApproach", "why": "restart it"}, "summary": "${SECOND}"}`
/** #1608's recorded text (`../test/judge-answer-1608.txt`): a sound `UndecidedQuestion` that does not read. */
const RECORDED_1608 = readFileSync(new URL('../test/judge-answer-1608.txt', import.meta.url), 'utf8').trim()
const ONE_ANSWER_QUESTION = JSON.stringify({
  cause: {
    _tag: 'UndecidedQuestion',
    questions: [{ id: 'q', text: 'which?', answers: [{ id: 'a', text: 'A' }], recommended: 'a' }],
  },
  summary: 's',
})

type Answer = { text?: string | null; failure?: { kind: 'no-structured-answer'; detail: string } }

/** A pass whose findings judge answers `answers` in turn; returns what ran and what was written. */
const judged = async (answers: Answer[]) => {
  const store = memoryStore()
  const ran: string[] = []
  const prompts: string[] = []
  const judging: typeof refusingRuntime = {
    ...refusingRuntime,
    run: (request) =>
      Effect.gen(function* () {
        ran.push(request.runId)
        if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
        prompts.push(request.prompt)
        const answer = answers[Math.min(prompts.length - 1, answers.length - 1)]!
        const base = yield* refusingRuntime.run(request)
        return {
          ...base,
          text: answer.text ?? null,
          ...(answer.failure ? { failure: answer.failure } : {}),
        } as RunOutcome
      }),
  }
  const comments: string[] = []
  const github = fakeGitHub([], JUDGED_BY_AN_AGENT)
  const client = {
    ...github,
    comment: async (n: number, body: string) => {
      comments.push(body)
      return github.comment(n, body)
    },
  } as typeof github
  const result = await once(
    {
      project,
      client,
      runtime: judging,
      issue: 7,
      hookBinary: '/tmp/fake/lingtai-hook',
      prompt: 'fix {{issue}}',
      merge: false,
      home: '/tmp/fake-home',
      store,
    },
    fakePorts([], store),
  )
  const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
  const judgeSpent = run.filter((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Judge')
  const routed = run
    .filter((e) => e.type === 'ProposalRouted')
    .map((e) => e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision })
  return { store, comments, result, judgeRuns: ran.filter((id) => id.includes(':judge:')), prompts, judgeSpent, routed }
}

describe('a judge whose answer cannot be read is asked once more', () => {
  it("ends with the second answer when the first is #1608's recorded text", async () => {
    const out = await judged([{ text: RECORDED_1608 }, { text: VALID }])
    expect(out.judgeRuns).toHaveLength(2)
    expect(out.judgeRuns[1]).toBe(`${out.judgeRuns[0]}:reask`)
    expect(out.judgeSpent).toHaveLength(2)
    // The second ask carries the first prompt, then the judge's own words and why they were not read.
    expect(out.prompts[1]!.startsWith(out.prompts[0]!)).toBe(true)
    expect(out.prompts[1]).toContain('Your previous answer could not be read')
    expect(out.prompts[1]).toContain(RECORDED_1608.slice(0, 200))
    // The second answer's cause is the one routed: `WrongApproach` meets `newAttempts: 0`.
    // The second answer is the judgement: its own summary is on the route, and the first was not held as unreadable.
    expect(JSON.stringify(out.routed)).toContain(SECOND)
    expect(JSON.stringify(out.routed)).not.toContain('not readable')
  })

  it('holds the attempt for a person after exactly two runs when both are unreadable', async () => {
    const out = await judged([{ text: 'no json here' }, { text: RECORDED_1608 }])
    expect(out.judgeRuns).toHaveLength(2)
    expect(out.judgeSpent).toHaveLength(2)
    expect(out.result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  it('does not offer to merge anyway, and holds with no signoff, when both answers are unreadable (#1675)', async () => {
    const out = await judged([{ text: 'no json here' }, { text: RECORDED_1608 }])
    expect(out.result).toMatchObject({ ok: 'held', step: 'proposed' })
    const events = JSON.stringify([...streams(out.store)], (_k, v) => (typeof v === 'bigint' ? String(v) : v))
    expect(events).not.toContain('anyway?')
    expect(events).not.toContain('conductor:judge')
    // What the person is told on the issue: which judge, why, and both answers, whole, in a code block.
    const body = out.comments.find((c) => c.includes('waiting on you'))!
    expect(body).not.toContain('anyway?')
    expect(body).toContain('judge')
    expect(body).toContain('not valid JSON')
    expect(body).toContain('position 1005')
    expect(body).toContain('first answer:\nno json here')
    expect(body).toContain(`second answer:\n${RECORDED_1608.slice(0, 300)}`)
    const fence = body.match(/\n(`{3,})\n/)![1]!
    expect(body.endsWith(`\n${fence}`)).toBe(true)
    expect(body.indexOf(fence)).toBeLessThan(body.indexOf('first answer:'))
  })

  it('shows the judge text unchanged inside a fence longer than any backticks in it, and says where it was cut', async () => {
    const ticks = '```json\n{"cause": "a ```` b"}\n```'
    const long = `${ticks}${'x'.repeat(2_500)}`
    const out = await judged([{ text: ticks }, { text: long }])
    const body = out.comments.find((c) => c.includes('waiting on you'))!
    expect(body).toContain(`first answer:\n${ticks}\n\nsecond answer:\n${long.slice(0, 2_000)} (cut)`)
    expect(body).not.toContain(long.slice(0, 2_001))
    const fence = body.match(/\n(`{3,})\n/)![1]!
    expect(fence.length).toBeGreaterThan(4)
  })

  it('does not ask again for a refused, readable answer (a question with one answer)', async () => {
    const out = await judged([{ text: ONE_ANSWER_QUESTION }, { text: VALID }])
    expect(out.judgeRuns).toHaveLength(1)
    expect(out.judgeSpent).toHaveLength(1)
    expect(out.result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  it('asks once more after a first run that failed `no-structured-answer`', async () => {
    const out = await judged([
      { failure: { kind: 'no-structured-answer', detail: 'the runtime could not make its answer fit the schema' } },
      { text: VALID },
    ])
    expect(out.judgeRuns).toHaveLength(2)
    expect(out.judgeRuns[1]).toBe(`${out.judgeRuns[0]}:reask`)
    expect(out.prompts[1]).toContain('the runtime could not make its answer fit the schema')
    expect(JSON.stringify(out.routed)).toContain(SECOND)
    expect(JSON.stringify(out.routed)).not.toContain('could not be read')
  })

  it('goes to a person, after two runs, when both fail `no-structured-answer`', async () => {
    const failure = { kind: 'no-structured-answer' as const, detail: 'no fit' }
    const out = await judged([{ failure }, { failure }])
    expect(out.judgeRuns).toHaveLength(2)
    expect(out.result).toMatchObject({ ok: 'held', step: 'proposed' })
  })
})

const CONFLICT_RECIPE = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: cold reviewer
      agent: claude-code
      prompt: look for races
  proposed:
    - name: the conflict, by an agent
      judge: claude-code
      when: conflict
    - name: the dispute, by an agent
      judge: claude-code
      when: fixer-disagrees
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 1, conflictResolutions: 1 }, ticket: { newAttempts: 0 } }
`

const answered = (text: string) =>
  Effect.succeed({ exitCode: 0, turns: 1, durationMs: 10, costUsd: 0.1, failure: null, text, sessionId: 'sess' })

describe('a route judge whose answer cannot be read is asked once more', () => {
  it('is run again with a `:reask` runId, and the second answer is the route', async () => {
    const judgeRuns: string[] = []
    let fixes = 0
    const judging: Runtime = {
      ...runtime,
      run: (request) => {
        if (request.runId.includes(':judge:')) {
          judgeRuns.push(request.runId)
          return answered(
            judgeRuns.length === 1
              ? '{"next": "implement", "why": "the sea'
              : '{"next": "implement", "why": "the objection does not hold"}',
          )
        }
        if (request.runId.includes(':fix:')) {
          fixes += 1
          return fixes === 1
            ? answered(
                `\`\`\`outcome\n${JSON.stringify({ outcome: 'Disputed', findings: [{ index: 1, why: 'no' }] })}\n\`\`\``,
              )
            : runtime.run(request)
        }
        if (!request.runId.includes(':review:')) return runtime.run(request)
        return answered(
          JSON.stringify({
            findings: [
              { file: 'a.ts', line: 1, claim: 'a stray name', failureScenario: 'reads oddly', severity: 'minor' },
            ],
          }),
        )
      },
    }
    const store = memoryStore()
    await once(
      {
        project,
        client: fakeGitHub([], CONFLICT_RECIPE),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts([], store, true, {
        at: 'a'.repeat(40),
        implementerCommits: true,
        conflicts: { paths: ['src/fix.ts'], baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40) },
        inTree: { conflicts: ['src/fix.ts'], ancestor: true },
      }),
    )
    expect(judgeRuns.length).toBeGreaterThanOrEqual(2)
    expect(judgeRuns[1]).toBe(`${judgeRuns[0]}:reask`)
    // The second answer is the one routed: its own reason is on the route, and the first was not held as unreadable.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = JSON.stringify(run.filter((e) => e.type === 'ProposalRouted').map((e) => e.data))
    expect(routed).toContain('the objection does not hold')
    expect(routed).not.toContain('not readable')
  })
})
