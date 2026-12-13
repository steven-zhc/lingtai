#!/usr/bin/env node
// `node make.ts --project <name>`, run from this directory under the environment the recipe declares.
// No conductor function records a step on its own, so the two attempts' `StepStarted`/`StepEnded` are appended here.
import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'

import { attemptStream, parsePayload, ticketStream, type EventType } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'

import { projectArgs } from '../lib/args.ts'
import { begin, main, recipeIn, usage } from '../lib/main.ts'
import { project } from '../lib/seeds.ts'
import { PASSED_ISSUE, RED_EVIDENCE, RED_ISSUE, longWorktree } from './shape.ts'

const BASE = '0'.repeat(40)
const HEAD = '1'.repeat(40)

type Action = Record<string, unknown>
const act = (yields: string, plugin: string, name: string, evidence: string, result: Record<string, unknown>): Action => ({
  plugin,
  name,
  onSha: HEAD,
  evidence,
  yields,
  result,
})
const accepted = { _tag: 'Completed', assessment: { verdict: 'accepted', findings: [] } }
const refused = { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } }

const ev = <T extends EventType>(type: T, data: unknown) => ({ type, actor: 'conductor', data: parsePayload(type, data) })

/** A step that began and ended: one `StepStarted`, one `StepEnded` carrying its actions. */
const step = (runId: string, name: string, actions: Action[]) => [
  ev('StepStarted', { runId, step: name, round: 0 }),
  ev('StepEnded', { runId, outcome: { step: name, round: 0, actions } }),
]

const attempt = (home: string, projectName: string, issue: string, red: boolean) => {
  const runId = attemptStream(randomUUID())
  const worktree = longWorktree(home, projectName, issue)
  const events = [
    ev('RunStarted', {
      ticketId: ticketStream(projectName, issue),
      runtime: 'claude-code',
      model: 'claude-opus-5',
      promptVersion: 'ticket@3',
      baseSha: BASE,
      configHash: 'seed',
      worktree,
      invocation: null,
    }),
    ...step(runId, 'admit', [act('worktree', 'worktree', 'cut', worktree, { _tag: 'Completed', head: BASE })]),
    ...step(runId, 'prepared', [act('nothing', 'run', 'prepare', 'ready', { _tag: 'Completed' })]),
    ...step(runId, 'implement', [
      act('commit', 'agent', 'implement', 'committed', { _tag: 'Completed', head: HEAD, question: null }),
    ]),
    ...step(runId, 'build', [
      act('verdict', 'run', 'test', red ? RED_EVIDENCE : 'green', red ? refused : accepted),
    ]),
    ...(red
      ? []
      : [
          ...step(runId, 'review', [act('verdict', 'agent', 'cold', 'no findings', accepted)]),
          // The pass reached `proposed` and is held there: a step begun and not ended.
          ev('StepStarted', { runId, step: 'proposed', round: 0 }),
        ]),
  ]
  return { runId, events }
}

const run = (home: string, store: EventStore, projectName: string) =>
  Effect.gen(function* () {
    yield* project({ project: projectName }, { store, recipe: recipeIn(home) })
    for (const [issue, red] of [
      [PASSED_ISSUE, false],
      [RED_ISSUE, true],
    ] as const) {
      const { runId, events } = attempt(home, projectName, issue, red)
      yield* Effect.tryPromise({
        try: async () => {
          await store.append(ticketStream(projectName, issue), 0, [
            ev('TicketClaimed', {
              runId,
              worker: 'conductor:seed',
              title: red ? 'A ticket whose build went red' : 'A ticket waiting at proposed',
              kind: 'feature',
            }),
          ])
          await store.append(runId, 0, events)
        },
        catch: (e) => (e instanceof Error ? e : new Error(String(e))),
      })
    }
  })

begin('attempts-past-admit', process.argv.slice(2))
const args = projectArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, 'node make.ts --project <name>')
await main((home, store) => run(home, store, args.project), {
  seed: 'attempts-past-admit',
  project: args.project,
  merged: [],
  closed: [],
})
