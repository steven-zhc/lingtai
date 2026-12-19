#!/usr/bin/env node
// `node make.ts --project <name> [--merged "<n> ..."] [--closed "<n> ..."]`, run from this directory.
import { prTakenArgs } from '../lib/args.ts'
import { begin, main, seedEnv, usage } from '../lib/main.ts'
import { prHistory } from '../lib/seeds.ts'

begin('pr-history', process.argv.slice(2))
const args = prTakenArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, 'node make.ts --project <name> [--merged "<n> ..."] [--closed "<n> ..."]')
await main((home, store) => prHistory(args, seedEnv(home, store)), {
  seed: 'pr-history',
  project: args.project,
  merged: args.merged,
  closed: args.closed,
})
