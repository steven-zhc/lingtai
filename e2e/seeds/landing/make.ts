#!/usr/bin/env node
// `node make.ts --project <name> --ticket <n>`.
import { landingArgs } from '../lib/args.ts'
import { begin, main, seedEnv, usage } from '../lib/main.ts'
import { landing } from '../lib/seeds.ts'

const LINE = 'node make.ts --project <name> --ticket <n>'
begin('landing', process.argv.slice(2))
const args = landingArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, LINE)
await main((_home, store) => landing(args, seedEnv(_home, store)), {
  seed: 'landing',
  project: args.project,
  merged: [],
  closed: [],
})
