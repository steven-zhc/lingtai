#!/usr/bin/env node
// `node make.ts --project <name> --ticket <n> (--until <step> | --red <step>) [--evidence <e>] [--worktree <path>]`.
import { begin, main, seedEnv, usage } from '../lib/main.ts'
import { attemptWithResults } from './results-arg.ts'
import { attemptWithResultsSeed } from './results.ts'

const LINE =
  'node make.ts --project <name> --ticket <n> (--until <step> | --red <build|review>) [--evidence <e>] [--worktree <path>] [--results yes] [--rounds yes]'
begin('attempt', process.argv.slice(2))
const args = attemptWithResults(process.argv.slice(2))
if ('refused' in args) usage(args.refused, LINE)
await main((home, store) => attemptWithResultsSeed({ ...args, home }, seedEnv(home, store)), {
  seed: 'attempt',
  project: args.project,
  merged: [],
  closed: [],
})
