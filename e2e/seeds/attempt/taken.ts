#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { main, usage } from '../lib/main.ts'
import { attemptWithResults } from './results-arg.ts'
import { resultsWritten } from './results.ts'
import { attemptTakenWithResults } from './results-taken.ts'

const LINE =
  'node taken.ts --project <name> --ticket <n> (--until <step> | --red <step>) [--evidence <e>] [--worktree <path>] [--results yes] [--rounds yes]'

const parsed = attemptWithResults(process.argv.slice(2))
if ('refused' in parsed) usage(parsed.refused, LINE, 'taken-if')
else {
  await main(
    (home, store) =>
      attemptTakenWithResults(parsed, {
        store,
        hasRecipe: (p) => existsSync(join(home, p, 'recipe.yml')),
        hasResults: (p, runId, rounds) => resultsWritten(home, p, runId, rounds),
      }),
    undefined,
    'taken-if',
  )
}
