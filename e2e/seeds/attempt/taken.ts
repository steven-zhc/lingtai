#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { main, usage } from '../lib/main.ts'
import { attemptWithResults } from './results-arg.ts'
import { RESULTS_DIR } from './results.ts'
import { attemptTakenWithResults } from './results-taken.ts'

const LINE =
  'node taken.ts --project <name> --ticket <n> (--until <step> | --red <step>) [--evidence <e>] [--worktree <path>] [--results yes]'

const parsed = attemptWithResults(process.argv.slice(2))
if ('refused' in parsed) usage(parsed.refused, LINE, 'taken-if')
else {
  await main(
    (home, store) =>
      attemptTakenWithResults(parsed, {
        store,
        hasRecipe: (p) => existsSync(join(home, p, 'recipe.yml')),
        hasResults: (p, runId) => existsSync(join(home, 'runs', p, runId, RESULTS_DIR, 'allure-results')),
      }),
    undefined,
    'taken-if',
  )
}
