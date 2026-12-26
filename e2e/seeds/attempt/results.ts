import { join } from 'node:path'

import { parsePayload } from '@lingtai/domain'

import { HEAD, attemptEvents } from '../lib/attempt.ts'

/** Where the `results` fixture's files go, under the run's directory: round 0 (the build's), execution 1. */
export const RESULTS_DIR = join('verify', '0-1')

type Events = ReturnType<typeof attemptEvents>

/**
 * `--results yes` (#1961): the attempt's events with a `verify` action on the build step's outcome. It is the log's own
 * proof that acceptance ran on this commit, which makes the board's Use cases chip appear and the results read as this
 * commit's. Red with the build when the build is red; a green build with red use cases is a real state too.
 */
export const withResults = (events: Events): Events =>
  events.map((e) => {
    const data = e.data as { outcome?: { step?: string; actions: Record<string, unknown>[] } }
    if (e.type !== 'StepEnded' || data.outcome?.step !== 'build') return e
    const first = data.outcome.actions[0] as { evidence: string; result: unknown }
    const verify = {
      plugin: 'verify',
      name: 'acceptance',
      onSha: HEAD,
      evidence: first.evidence,
      yields: 'verdict',
      result: first.result,
    }
    const next = { ...data, outcome: { ...data.outcome, actions: [...data.outcome.actions, verify] } }
    return { ...e, data: parsePayload('StepEnded', next) } as (typeof events)[number]
  })
