/**
 * `pnpm evals` with a model that answers from a script: no call is made and nothing is spent. Only for trying the
 * flow (`flow.sh`, beside this). The browser, the cases, the grading, the files and git are the real ones.
 *
 * The script: the prompt as it is takes "Queue" for "Queued" and finds a logo where there is none, two times in
 * three. The prompt with the line `flow.sh` adds does neither, and misses one logo once.
 */
import type { Model } from '@lingtai/verify'
import { Effect } from 'effect'

import { evalsMain, realDeps } from '../../../apps/cli/src/evals/run.ts'
import { Fault } from '../../define.ts'
import { SUMMARY_MODEL } from '../../summary.ts'
import entry, { snapshotOf } from '../entry.ts'
import type { Expected } from '../grader.ts'

const ADDED = 'A name must match in full'

/** What the scripted model gets wrong: the case, the runs of it, and the answer's change. */
const slips = (
  changed: boolean,
): Record<string, { runs: number[]; slip: (ref: (label: string) => string) => object }> =>
  changed
    ? { 'align-bar-middle': { runs: [1], slip: () => ({ a: null, reason: 'I see no logo' }) } }
    : {
        'align-headings-near-names': {
          runs: [1, 3],
          slip: (ref) => ({ a: ref('heading "Queue"'), reason: 'The heading' }),
        },
        'align-missing-element': {
          runs: [2, 3],
          slip: (ref) => ({ b: ref('heading "Board"'), reason: 'Nearest to a logo' }),
        },
      }

const SUMMARIES = {
  explain:
    '（这段理由是脚本写的）还没有在用的版本可比，所以要求一道都不错。`align/headings-near-names` 把 “Queue” 当成了 “Queued”，`align/missing-element` 在没有 logo 的页面上给了标题，都错在元素这一项。先让提示词说清楚名字要完全一样。',
  advise:
    '（这段理由是脚本写的）名字相近的标题，和页面上没有的元素，在用的那版常常认错，这次都认对了。花费和时间差不多。`align/bar-middle` 有一遍说找不到 logo，再考三遍都对，算波动，可以留意。',
}

const signal = new AbortController().signal
const deps = realDeps(signal)
const { cases } = await Effect.runPromise(
  (await import('../../../apps/cli/src/evals/cases.ts')).readCases(entry, `${deps.evalsDir}/layout/cases`),
)

const model: Model = {
  ask: (q) =>
    Effect.gen(function* () {
      const answered = (answer: unknown, costUsd: number) => ({ answer, costUsd, failure: null })
      if (q.model === SUMMARY_MODEL) {
        const advise = 'recommend' in (q.schema['properties'] as object)
        return answered(advise ? { reason: SUMMARIES.advise, recommend: 'adopt' } : { reason: SUMMARIES.explain }, 0.01)
      }
      // `verify:evals-layout-<run>-<scenario>-<case>-<n>:<use case's line>:<step's line>:<try>`
      const [, stamp, , , tries] = q.callId.split(':')
      const [, name, n] = /^evals-layout-\d{4}-\d\d-\d\d-\d{4}-(.*)-(\d)$/.exec(stamp!)!
      const c = cases.find((x) => x.name.replaceAll('/', '-') === name)!
      const right = entry.dryAnswer(c.expected as Expected, { input: c.input, prompt: q.prompt })
      if (right instanceof Fault) return { answer: null, costUsd: 0, failure: right.message }
      const ref = (label: string) =>
        /\[ref=(\w+)\]/.exec(
          snapshotOf(q.prompt)
            .split('\n')
            .find((l) => l.trim().startsWith(`- ${label}`))!,
        )![1]!
      const slip = slips(q.prompt.includes(ADDED))[name!]
      yield* Effect.sleep(20)
      const wrong = slip !== undefined && tries === '1' && slip.runs.includes(Number(n))
      return answered(wrong ? { ...(right as object), ...slip.slip(ref) } : right, 0.0005)
    }),
}

process.exitCode = await Effect.runPromise(
  evalsMain(process.argv.slice(2), {
    ...deps,
    makeModel: () => Effect.succeed(model),
    // A run is named by its minute: the flow moves the clock on rather than wait for the next one.
    now: () => new Date(Date.now() + Number(process.env['SCRIPTED_MINUTES'] ?? 0) * 60_000),
  }),
)
