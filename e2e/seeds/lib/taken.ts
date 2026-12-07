// The independent read `taken-if:` prints into seeds.log: every project under LINGTAI_HOME that has a recipe.yml,
// and each one's PRs with their state and its draft. Exits 1 when `needPrs` and no PR has ended.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

import { main } from './main.ts'

export async function taken(needPrs: boolean): Promise<never> {
  return main((home, store) =>
    Effect.gen(function* () {
      const { listPrs, readDraft } = yield* Effect.promise(() => import('@lingtai/project'))
      const projects = readdirSync(home, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(join(home, d.name, 'recipe.yml')))
        .map((d) => d.name)
      if (projects.length === 0) return yield* Effect.fail(new Error(`no project under ${home}`))
      let ended = 0
      for (const p of projects) {
        const prs = yield* listPrs(p, store)
        console.log(`project ${p}`)
        for (const pr of prs) {
          console.log(`  PR ${pr.n}: ${pr.status}`)
          if (pr.status === 'merged' || pr.status === 'closed') ended++
        }
        const draft = yield* readDraft(p, store)
        console.log(`  draft: ${draft.map((t) => `#${t.ticket}`).join(', ') || '(empty)'}`)
      }
      if (needPrs && ended === 0) return yield* Effect.fail(new Error('no PR has ended'))
    }),
  )
}
