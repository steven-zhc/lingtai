import { Effect } from 'effect'

import { NotThere } from '../lib/answer.ts'
import { readClaim, toError } from '../lib/seeds.ts'
import { attemptTaken, type TakenEnv } from '../lib/taken.ts'
import type { AttemptWithResults } from './results-arg.ts'
import { RESULTS_DIR } from './results.ts'

export type ResultsTakenEnv = TakenEnv & {
  /** Whether the run's `verify/0-1/allure-results/` is on disk; left out, only what the log says is checked. */
  readonly hasResults?: (project: string, runId: string, rounds: boolean) => boolean
}

/** `attemptTaken`, and then what `--results` adds: the build logged a `verify` action exactly when asked, and the files are there. */
export const attemptTakenWithResults = (a: AttemptWithResults, env: ResultsTakenEnv) =>
  Effect.gen(function* () {
    const lines = yield* attemptTaken(a, env)
    const claim = yield* readClaim(a.project, a.ticket, env.store)
    if (claim === null) return lines
    const rows = yield* Effect.tryPromise({ try: () => env.store.read(claim.runId), catch: toError })
    const build = rows
      .filter((r) => r.type === 'StepEnded')
      .map((r) => (r.data as { outcome: { step: string; actions: { plugin?: string }[] } }).outcome)
      .find((o) => o.step === 'build')
    const said = `${a.project}#${a.ticket}'s attempt is there`
    if (build === undefined && a.results === 'yes') {
      return yield* Effect.fail(new NotThere(`${said}, but it never reached build, so no verify action was logged`))
    }
    if (build !== undefined) {
      const logged = build.actions.some((x) => x.plugin === 'verify')
      if (logged !== (a.results === 'yes')) {
        return yield* Effect.fail(new NotThere(`${said}, but the build ${logged ? 'logged' : 'did not log'} a verify action`))
      }
    }
    if (a.results === 'yes' && env.hasResults !== undefined && !env.hasResults(a.project, claim.runId, a.rounds === 'yes')) {
      return yield* Effect.fail(new NotThere(`${said}, but the run has no whole ${a.rounds === 'yes' ? 'verify/0-1, 1-1 and 2-1' : `${RESULTS_DIR}/allure-results`} and commit on disk`))
    }
    return lines
  })

