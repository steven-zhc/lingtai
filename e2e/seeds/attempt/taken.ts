#!/usr/bin/env node
import { attemptTaken, takenBy } from '../lib/taken.ts'
import { attemptWithResults } from './results-arg.ts'

await takenBy(
  attemptWithResults(process.argv.slice(2)),
  'node taken.ts --project <name> --ticket <n> (--until <step> | --red <step>) [--evidence <e>] [--worktree <path>] [--results yes]',
  attemptTaken,
)
