#!/usr/bin/env node
// `node make.ts --project <name> [--merged <n>]... [--closed <n>]...`, run from this directory.
import { argsOf } from '../lib/args.ts'
import { begin, main, recipeIn, usage } from '../lib/main.ts'
import { prHistory } from '../lib/seeds.ts'

begin('pr-history', process.argv.slice(2))
const args = argsOf(process.argv.slice(2))
if ('refused' in args) usage(args.refused, 'node make.ts --project <name> [--merged <n>]... [--closed <n>]...')
await main((home, store) => prHistory(args, { store, recipe: recipeIn(home) }), {
  seed: 'pr-history',
  project: args.project,
  merged: args.merged ?? [],
  closed: args.closed ?? [],
})
