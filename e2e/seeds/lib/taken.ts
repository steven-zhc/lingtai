// The independent read `taken-if:` prints into seeds.log. `taken-if:` cannot see the `given:` sentence, so it reads
// what `make.ts` was asked for (the intents under `{home}/.seeds/`) and checks the log against each: the intent must
// have finished, the project must have its recipe.yml, and every PR it named must stand in the state it named.
// It fails when no command of this seed was run, so a seed nobody ran, or one that failed, is not taken.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

import { type Intent, intentDir, lastAttempt, main } from './main.ts'

const intentsOf = (home: string, seed: string): Intent[] => {
  const dir = intentDir(home)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Intent)
    .filter((i) => i.seed === seed)
}

export async function taken(seed: string): Promise<never> {
  return main((home, store) =>
    Effect.gen(function* () {
      const { listPrs, readDraft, readProjectEffect } = yield* Effect.promise(() => import('@lingtai/project'))
      const intents = intentsOf(home, seed)
      if (intents.length === 0) return yield* Effect.fail(new Error(`no ${seed} command was run under ${home}`))
      const last = lastAttempt(home, seed)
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
