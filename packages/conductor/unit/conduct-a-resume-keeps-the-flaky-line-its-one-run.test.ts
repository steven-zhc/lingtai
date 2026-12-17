/**
 * **Both resume paths hand `runAttempt` the owed `flaky` run** (#1830): an account-limit release and a person's
 * `RedoStep`, each after a fixer's question was answered. The answered visit carries no `lineRound`, so what
 * `conduct.ts` reads off the log at each site is the only thing that restores the flag. `runAttemptEffect` is
 * observed (and still run) here, so a site that stops restoring it fails this test; `run-attempt.test.ts` holds the
 * other half, that the flag the attempt is handed keeps the real verification ladder to one environment.
 *
 * Unit by [0060](../../../doc/decisions-archive/0060-the-gate-runs-unit-tests.md) §1.
 */
import type { Runtime } from '@lingtai/agent'
import { ticketStream, waitsOf } from '@lingtai/domain'
import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { liftAccountLimit } from '../src/account.ts'
import { resolveWaitHoldingEffect } from '../src/resolve-wait.ts'
import type { AttemptPortOptions } from '../src/run-attempt.ts'
import { fakeGitHub, fakePorts, JUDGED, memoryStore, once, project, PROJECT, runtime } from '../test/one-attempt.ts'

const handed: (AttemptPortOptions['from'] | undefined)[] = []

vi.mock('../src/run-attempt.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/run-attempt.ts')>()
  return {
    ...original,
    runAttemptEffect: (options: AttemptPortOptions) => (handed.push(options.from), original.runAttemptEffect(options)),
  }
})

beforeEach(() => {
  handed.length = 0
})

const WALL = "You've hit your session limit · resets 11pm (America/Chicago)"

/** The implementer meets the wall (`wall`) or crashes (otherwise) on every dispatch: it is the step that is cut off. */
const implementerThatStops = (wall: boolean): Runtime => ({
  ...runtime,
  run: (request) =>
    Effect.succeed(
      request.runId.includes(':review:') || request.runId.includes(':design:')
        ? { ...okay }
        : {
            exitCode: 1,
            turns: 2,
            durationMs: 1_000,
            costUsd: 0,
            failure: { kind: 'crash' as const, detail: wall ? WALL : 'the process was killed' },
            text: null,
            sessionId: 'sess-implement',
          },
    ),
})
const okay = {
  exitCode: 0,
  turns: 3,
  durationMs: 1234,
  costUsd: 0.42,
  failure: null,
  text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
  sessionId: 'sess-1',
}

const options = (store: ReturnType<typeof memoryStore>, rt: Runtime) => ({
  project,
  client: fakeGitHub([], JUDGED),
  runtime: rt,
  issue: 7,
  hookBinary: '/tmp/fake/lingtai-hook',
  prompt: 'fix {{issue}}',
  merge: false,
  home: '/tmp/fake-home',
  store,
  log: () => {},
})

const visit = (runId: string, lineRound?: unknown) =>
  ({
    type: 'StepStarted' as const,
    actor: 'conductor',
    data: { runId, step: 'implement', round: 1, ...(lineRound ? { lineRound } : {}) },
  }) as never

/** What the log says after a split round with a `flaky` line whose fixer asked, and was answered: no `lineRound` on the last visit. */
async function answeredAfterASplitRound(store: ReturnType<typeof memoryStore>, runId: string, split: boolean) {
  const at = (await store.read(runId)).length
  await store.append(runId, at, [
    ...(split
      ? [
          visit(runId, {
            role: 'code',
            lines: [
              { line: 12, cause: 'flaky', why: 'times out' },
              { line: 15, cause: 'code', why: 'wrong' },
            ],
          }),
        ]
      : []),
    visit(runId),
  ])
}

const runIdOf = (store: ReturnType<typeof memoryStore>) =>
  [...store.streams.keys()].find((id) => id.startsWith('pass-'))!

describe('a stop after an answered fixer question hands the resume the owed flaky run (#1830)', () => {
  it.each([true, false])(
    "an account's limit releases it, and the resume owes the run (split round: %s)",
    async (split) => {
      const store = memoryStore()
      await once(options(store, implementerThatStops(true)), fakePorts([], store))
      await answeredAfterASplitRound(store, runIdOf(store), split)

      await Effect.runPromise(liftAccountLimit(store, 'claude-code', 'a person'))
      await once(options(store, implementerThatStops(true)), fakePorts([], store))

      const from = handed.at(-1)
      expect(from?.step).toBe('implement')
      expect(from?.flakyOwed).toBe(split ? true : undefined)
    },
  )

  it.each([true, false])('a person asking for it again resumes it, owing the run (split round: %s)', async (split) => {
    const store = memoryStore()
    const first = await once(options(store, implementerThatStops(false)), fakePorts([], store, true))
    const runId = first.runId!
    await answeredAfterASplitRound(store, runId, split)

    const ticketId = ticketStream(PROJECT, 7)
    const wait = waitsOf(await store.read(ticketId)).at(-1)!
    expect(wait.reason).toMatchObject({ _tag: 'AgentCrashed', step: 'implement' })
    const resolved = await Effect.runPromise(
      resolveWaitHoldingEffect(
        {
          ticketId,
          issue: 7,
          waitId: wait.waitId,
          resolution: { _tag: 'RedoStep', onSha: '', ref: null },
          by: 'human:steven',
          client: { refSha: async () => 'b'.repeat(40) },
          store,
        },
        ticketId,
      ),
    )
    expect(resolved).toMatchObject({ ok: true })
    await once(
      { ...options(store, implementerThatStops(false)), continuing: { runId } },
      fakePorts([], store, true, { at: 'b'.repeat(40), implementerCommits: false }),
    )

    const from = handed.at(-1)
    expect(from?.step).toBe('implement')
    expect(from?.flakyOwed).toBe(split ? true : undefined)
  })
})
