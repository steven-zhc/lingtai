// The independent read `taken-if:` prints into seeds.log. `taken-if:` cannot see the `given:` sentence, so it reads
// what `make.ts` was asked for (the intents under `{home}/.seeds/`) and checks the log against each: the intent must
// have finished, the project must have its recipe.yml, and every PR it named must stand in the state it named.
// It fails when no command of this seed was run, so a seed nobody ran, or one that failed, is not taken.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

import { type Intent, attemptsOf, main } from './main.ts'

/** Per project, its latest invocation: an earlier one's outcome says nothing of a later one's. */
type Named = Intent & { project: string }
const latestPerProject = (attempts: Intent[]): Named[] => {
  const by = new Map<string, Named>()
  for (const i of attempts) if (i.project !== null) by.set(i.project, i as Named)
  return [...by.values()]
}

export async function taken(seed: string): Promise<never> {
  return main((home, store) =>
    Effect.gen(function* () {
      const { listPrs, readDraft, readProjectEffect } = yield* Effect.promise(() => import('@lingtai/project'))
      const attempts = attemptsOf(home, seed)
      const intents = latestPerProject(attempts)
      if (attempts.length === 0) return yield* Effect.fail(new Error(`no ${seed} command was run under ${home}`))
      const unnamed = attempts.find((i) => i.project === null && !i.done)
      if (unnamed !== undefined) {
        return yield* Effect.fail(new Error(`a ${seed} command that named no project did not finish; run it again`))
      }
      const last = attempts[attempts.length - 1]
      if (last === undefined || !last.done) {
        return yield* Effect.fail(new Error(`the latest ${seed} command did not finish; run it again`))
      }
      for (const i of intents) {
        if (!i.done) return yield* Effect.fail(new Error(`${seed} for ${i.project} did not finish`))
        if (!existsSync(join(home, i.project, 'recipe.yml'))) {
          return yield* Effect.fail(new Error(`project ${i.project} has no recipe.yml under ${home}`))
        }
        const registered = yield* readProjectEffect(i.project, store)
        if (registered === null) return yield* Effect.fail(new Error(`project ${i.project} is not registered in the log`))
        const prs = yield* listPrs(i.project, store)
        console.log(`project ${i.project}`)
        for (const pr of prs) console.log(`  PR ${pr.n}: ${pr.status}`)
        const wanted = [
          ...i.merged.map((n) => [n, 'merged'] as const),
          ...i.closed.map((n) => [n, 'closed'] as const),
        ]
        for (const [n, status] of wanted) {
          const got = prs.find((pr) => pr.n === n)?.status
          if (got !== status) {
            return yield* Effect.fail(new Error(`${i.project} PR ${n} is ${got ?? 'absent'}, wanted ${status}`))
          }
        }
        const draft = yield* readDraft(i.project, store)
        console.log(`  draft: ${draft.map((t) => `#${t.ticket}`).join(', ') || '(empty)'}`)
      }
    }),
  )
}
