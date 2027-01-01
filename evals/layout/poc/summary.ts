/**
 * The summary alone, from a saved run: to read its prompt, or to try it on the real model without an exam.
 *
 *     node evals/layout/poc/summary.ts <run.json> [<the run in use>.json]          prints the prompt; free
 *     node evals/layout/poc/summary.ts <run.json> [<the run in use>.json] --ask    one real call, under one cent
 */
import { readFile } from 'node:fs/promises'

import { Effect } from 'effect'

import { realModel } from '../../../apps/cli/src/evals/run.ts'
import { decide } from '../../adopt.ts'
import type { RunResult } from '../../define.ts'
import { SUMMARY_MODEL, factsOf, readSummary, summaryAsk } from '../../summary.ts'
import entry from '../entry.ts'
import grader from '../grader.ts'

const files = process.argv.slice(2).filter((a) => a !== '--ask')
const [now, was = null] = await Promise.all(files.map(async (f) => JSON.parse(await readFile(f, 'utf8')) as RunResult))
if (now === undefined) throw new Error('no saved run was named')
const d = decide(now, was, entry.runtime.model)
if (d.recommend === 'unknown') throw new Error(`no summary is asked for here: ${d.why}`)
const ask = summaryAsk(
  d,
  factsOf(now, was, d, [], (id) => grader.items[id]?.short ?? id),
)
console.log(ask.prompt)

if (process.argv.includes('--ask')) {
  const got = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const model = yield* realModel('summary')
        const { signal } = new AbortController()
        const callId = `evals-summary-alone-${Date.now()}`
        return yield* model.ask({ ...ask, model: SUMMARY_MODEL, signal, callId, misfit: 'end' })
      }),
    ),
  )
  console.log('\n---\n')
  console.log(readSummary(d, got.answer) ?? got)
  console.log(JSON.stringify({ costUsd: got.costUsd, usage: got.usage, failure: got.failure }))
}
