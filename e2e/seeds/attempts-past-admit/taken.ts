#!/usr/bin/env node
// Reads the log back: each ticket's claim names a pass- stream, and that stream's steps are the ones the sentence wants.
import { Effect } from 'effect'

import { ticketStream } from '@lingtai/domain'

import { attemptsOf, main } from '../lib/main.ts'
import { PASSED_ISSUE, RED_EVIDENCE, RED_ISSUE } from './shape.ts'

type Row = { type: string; data: any }
const fail = (m: string) => Effect.fail(new Error(m))

await main((home, store) =>
  Effect.gen(function* () {
    const attempts = attemptsOf(home, 'attempts-past-admit')
    const last = attempts[attempts.length - 1]
    if (last === undefined || !last.done || last.project === null) return yield* fail('make.ts did not finish; run it again')
    const p = last.project
    for (const issue of [PASSED_ISSUE, RED_ISSUE]) {
      const t = yield* Effect.promise(() => store.read(ticketStream(p, issue)) as Promise<Row[]>)
      const claim = t.find((e) => e.type === 'TicketClaimed')
      if (!claim) return yield* fail(`#${issue} has no TicketClaimed`)
      const rows = yield* Effect.promise(() => store.read(claim.data.runId) as Promise<Row[]>)
      const ended = rows.filter((e) => e.type === 'StepEnded').map((e) => e.data.outcome)
      const names = ended.map((o) => o.step as string)
      const started = rows.filter((e) => e.type === 'StepStarted').length
      const admit = ended.find((o) => o.step === 'admit')?.actions[0]?.evidence ?? ''
      console.log(`#${issue} ${claim.data.runId}: ended ${names.join(',')}; ${started} started`)
      if (admit.length < 100) return yield* fail(`#${issue}'s admit row names no long worktree path`)
      if (issue === PASSED_ISSUE) {
        const need = ['admit', 'prepared', 'implement', 'build', 'review']
        if (need.some((s, i) => names[i] !== s) || names.length !== need.length) return yield* fail(`#${issue} did not pass through review`)
        const bad = ended.some((o) => o.actions.some((a: any) => a.result?.assessment?.verdict === 'refused'))
        const at = rows[rows.length - 1]
        if (bad || at?.type !== 'StepStarted' || at.data.step !== 'proposed') return yield* fail(`#${issue} is not waiting at proposed`)
      } else {
        const build = ended.find((o) => o.step === 'build')?.actions[0]
        if (build?.result?.assessment?.verdict !== 'refused') return yield* fail(`#${issue}'s build is not red`)
        if (build.evidence !== RED_EVIDENCE || /\s/.test(build.evidence) || build.evidence.length !== 600) {
          return yield* fail(`#${issue}'s evidence is not 600 characters without a space`)
        }
      }
    }
  }),
)
