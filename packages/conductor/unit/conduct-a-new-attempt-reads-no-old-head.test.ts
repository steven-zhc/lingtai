/**
 * **A new attempt is a new run stream: the old run's reviewed head never reaches its first review** (#1534).
 *
 * The first attempt's review refuses, the recipe spends its one restart, and the ticket is released
 * `NewAttempt`. The next claim goes through `conduct.ts`'s own claim and continuation construction: it must be an
 * ordinary claim of a fresh run, never a continuation that rebuilds `from` out of the old run's events.
 *
 * Unit by 0060 §1: no process, no socket, no network.
 */
import { describe, expect, it } from 'vitest'

import {
  PROJECT,
  fakeGitHub,
  fakePorts,
  memoryStore,
  once,
  project,
  refusingRuntime,
  JUDGED,
} from '../test/one-attempt.ts'

const TICKET = `ticket-${PROJECT}-7`

describe('the claim after a NewAttempt release', () => {
  it('is a fresh run that walks from implement, not a continuation of the run that refused', async () => {
    const store = memoryStore()
    const options = {
      project,
      client: fakeGitHub([], JUDGED),
      runtime: refusingRuntime,
      issue: 7,
      hookBinary: '/tmp/fake/lingtai-hook',
      prompt: 'fix {{issue}}',
      merge: false,
      home: '/tmp/fake-home',
      store,
      log: () => {},
    }

    const first = await once(options, fakePorts([], store))
    if (first.ok === false) throw new Error(`stopped at ${first.stage}: ${first.detail}`)
    const oldRun = first.runId
    // The run read a diff whole and refused it at `review`: the head a continuation would have restored.
    const oldSteps = (await store.read(oldRun)).filter((e) => e.type === 'StepStarted')
    expect(oldSteps.map((e) => (e.data as { step: string }).step)).toContain('review')
    // What `startNewAttempt` appends: the release that names a new attempt, not a run to continue.
    const before = await store.read(TICKET)
    await store.append(TICKET, before.length, [
      {
        type: 'TicketReleased',
        actor: 'conductor',
        data: { runId: oldRun, reason: 'new attempt', cause: { _tag: 'NewAttempt', newAttempt: 1 } },
      },
    ])

    await once(options, fakePorts([], store))
    const ticket = await store.read(TICKET)
    // No continuation was built from the old run's events.
    expect(ticket.map((e) => e.type)).not.toContain('TicketContinued')
    const claims = ticket.filter((e) => e.type === 'TicketClaimed').map((e) => (e.data as { runId: string }).runId)
    expect(claims).toHaveLength(2)
    const newRun = claims[1]!
    expect(newRun).not.toBe(oldRun)
    // The new run walked the whole pass: it implemented, rather than resuming at the review.
    const started = (await store.read(newRun)).filter((e) => e.type === 'StepStarted')
    expect(started.map((e) => (e.data as { step: string }).step)).toContain('implement')
  })
})
