#!/usr/bin/env node
import { attemptArgs } from '../lib/args.ts'
import { attemptTaken, takenBy } from '../lib/taken.ts'

await takenBy(
  attemptArgs(process.argv.slice(2)),
  'node taken.ts --project <name> --ticket <n> (--until <step> | --red <step>) [--evidence <e>] [--worktree <path>] [--results yes]',
  attemptTaken,
)
