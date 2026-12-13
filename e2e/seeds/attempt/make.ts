#!/usr/bin/env node
// `node make.ts --project <name> --ticket <n> (--until <step> | --red <step>) [--evidence <e>] [--worktree <path>]`.
import { attemptArgs } from '../lib/args.ts'
import { begin, main, recipeIn, usage } from '../lib/main.ts'
import { attempt } from '../lib/seeds.ts'

const LINE = 'node make.ts --project <name> --ticket <n> (--until <step> | --red <build|review>) [--evidence <e>] [--worktree <path>]'
begin('attempt', process.argv.slice(2))
const args = attemptArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, LINE)
await main((home, store) => attempt({ ...args, home }, { store, recipe: recipeIn(home) }), {
  seed: 'attempt',
  project: args.project,
  merged: [],
  closed: [],
})
