import { userInfo } from 'node:os'

import { requeue } from '@lingtai/conductor'
/**
 * `lingtai requeue`, against the real log.
 *
 * The claim worth testing is not that the command works — it is that it is the
 * *same decision* the board takes. `#130` exists because `requeue()` had one
 * caller, a button, and the day five items blocked against a harness bug the
 * only way to answer them from a terminal was a throwaway script. A second
 * vocabulary for one idea is what this file is here to make impossible: the
 * event the command appends is compared, field by field, with the event the
 * board's own call appends for the same input.
 *
 * Real events, throwaway project, as every database-touching test here does.
 */
import { projectStream, reduceTicket, type ToAppend, ticketStream } from '@lingtai/domain'
import { aClaim, aWait } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { eventStore, type EventStore } from '@lingtai/event-store'
import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'

import { startNewAttemptCommand } from '../src/start-new-attempt.ts'

const PROJECT = `esctest${crypto.randomUUID().slice(0, 6)}`

/** Blocked, answered from the terminal. */
const FROM_CLI = 123
/** Blocked, answered from the board — the same decision, for comparison. */
const FROM_BOARD = 124
/** Claimed, so there is nothing to hand back. */
const RUNNING = 125
/** Blocked, requeued with no note. */
const BLANK_NOTE = 126

const wi = (n: number) => ticketStream(PROJECT, n)
const run = (n: number) => `pass-${PROJECT}-${n}`

/** What the board's `requeueCard` records, which is the local account (0007). */
const ACTOR = `human:${userInfo().username}`
const NOTE = 'the agent gate refused every review; the block is the harness, not the diff'

let store: EventStore

const discovered = (n: number) => ({
  type: 'TicketDiscovered',
  actor: 'github',
  data: {
    project: PROJECT,
    source: 'github-issue' as const,
    externalRef: String(n),
    title: `a review that never ran (${n})`,
    kind: 'bug',
    labels: [],
  },
})

const toAppend = (events: ReturnType<typeof aClaim>): ToAppend => {
  const [e] = events
  return { type: e!.type, actor: e!.actor, data: e!.data }
}

const claimed = (n: number): ToAppend => toAppend(aClaim(makeStream(wi(n)), run(n), 'w'))

/** A check declared before the lane refused — `CheckRed`'s successor (#473). */
const blocked = (n: number): ToAppend =>
  toAppend(
    aWait(makeStream(wi(n)), {
      _tag: 'CheckRefused',
      run: { runId: run(n) },
      step: 'proposed',
      action: 'build',
      evidence: 'the agent gate returned a refusal instead of findings',
      findings: [],
    }),
  )

beforeAll(async () => {
  store = eventStore

  // Registered, because the command refuses a project it has never heard of
  // before it goes looking for a work item.
  await store.append(projectStream(PROJECT), 0, [
    {
      type: 'ProjectConfigured',
      actor: 'conductor',
      data: { project: PROJECT, owner: 'steven-zhc', base: 'develop', configHash: 'h', fromSha: 's' },
    },
  ])

  await store.append(wi(FROM_CLI), 0, [discovered(FROM_CLI), claimed(FROM_CLI), blocked(FROM_CLI)])
  await store.append(wi(FROM_BOARD), 0, [discovered(FROM_BOARD), claimed(FROM_BOARD), blocked(FROM_BOARD)])
  await store.append(wi(RUNNING), 0, [discovered(RUNNING), claimed(RUNNING)])
  await store.append(wi(BLANK_NOTE), 0, [discovered(BLANK_NOTE), claimed(BLANK_NOTE), blocked(BLANK_NOTE)])
}, 120_000)

describe('lingtai requeue', () => {
  it('puts a blocked item back in the queue, carrying the note', async () => {
    const said: string[] = []
    const code = await Effect.runPromise(
      startNewAttemptCommand({ project: PROJECT, issue: FROM_CLI, note: NOTE }, (l) => said.push(l)),
    )

    expect(code).toBe(0)
    expect(said.join('\n')).toContain('back in the queue')

    const events = await store.read(wi(FROM_CLI))
    // The resolution, then the release it asks for (`de6671a4`): the requeue arrives with both.
    const [resolved, released] = events.slice(-2)
    expect(resolved!.type).toBe('WaitResolved')
    expect(resolved!.data).toMatchObject({ by: ACTOR, resolution: { _tag: 'StartNewAttempt' }, note: NOTE })
    expect(released!.type).toBe('TicketReleased')
    expect(reduceTicket(events).lifecycle.status).toBe('backlog')
  })

  /**
   * `#130`'s last requirement, and the reason the command is a wrapper rather
   * than a second implementation. Whatever is appended here has to be the same
   * event the board appends — `requeueCard` calls `requeue()` with the local
   * account and the operator's note, which is exactly what is compared.
   *
   * Everything but the envelope's own bookkeeping: `seq`, `streamId` and `at`
   * differ between any two events and say nothing about who decided — and
   * neither does `data.waitId`, which names *which* wait was resolved rather
   * than how.
   */
  it('appends what the board appends, and nothing that says which side asked', async () => {
    const board = await requeue({
      project: PROJECT,
      issue: FROM_BOARD,
      by: ACTOR,
      note: NOTE,
      store,
    })
    expect(board.ok).toBe(true)

    const decided = async (n: number) => {
      // The resolution and the release that follows it: both are what a side appends.
      const events = (await store.read(wi(n))).slice(-2)
      return events.map((e) => {
        const { seq, streamId, at, data, ...rest } = e
        // Each side opened its own wait, so the wait id differs, and the release's run id is named for its issue.
        const { waitId, runId, cause, ...restData } = data as Record<string, unknown>
        const { waitId: causeWait, ...restCause } = (cause ?? {}) as Record<string, unknown>
        return { ...rest, data: { ...restData, ...(cause === undefined ? {} : { cause: restCause }) } }
      })
    }

    expect(await decided(FROM_CLI)).toEqual(await decided(FROM_BOARD))
  })

  it('refuses by naming the state the item is actually in', async () => {
    const said: string[] = []
    const code = await Effect.runPromise(
      startNewAttemptCommand({ project: PROJECT, issue: RUNNING, note: NOTE }, (l) => said.push(l)),
    )

    expect(code).toBe(1)
    // "not blocked" on its own sends nobody anywhere; the state it *is* in does.
    expect(said.join('\n')).toContain('claimed')
    expect(said.join('\n')).toContain(`#${RUNNING}`)
    expect((await store.read(wi(RUNNING))).some((e) => e.type === 'WaitResolved')).toBe(false)
  })

  /**
   * `--note` left off and `--note` with nothing after it arrive here the same
   * way, and neither is a reason to refuse (#424): a person who answered
   * through triage already said why, and the note is optional, not anonymous
   * — the actor is still `by`.
   */
  it('records an empty note as "", rather than inventing one', async () => {
    const said: string[] = []
    const code = await Effect.runPromise(
      startNewAttemptCommand({ project: PROJECT, issue: BLANK_NOTE, note: '  ' }, (l) => said.push(l)),
    )

    expect(code).toBe(0)
    expect(said.join('\n')).toContain('back in the queue')

    const events = await store.read(wi(BLANK_NOTE))
    const [resolved, released] = events.slice(-2)
    expect(resolved!.type).toBe('WaitResolved')
    expect(resolved!.data).toMatchObject({ by: ACTOR, resolution: { _tag: 'StartNewAttempt' }, note: '' })
    expect(released!.type).toBe('TicketReleased')
  })

  it('says so when the project was never added', async () => {
    const said: string[] = []
    const code = await Effect.runPromise(
      startNewAttemptCommand({ project: `${PROJECT}-typo`, issue: FROM_CLI, note: NOTE }, (l) => said.push(l)),
    )

    expect(code).toBe(1)
    expect(said.join('\n')).toContain('no project named')
  })
})
