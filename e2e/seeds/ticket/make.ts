#!/usr/bin/env node
// `node make.ts --project <name> --number <n> [--title <t>] [--kind <k>]`, run from this directory.
import { ticketArgs } from '../lib/args.ts'
import { begin, main, seedEnv, usage } from '../lib/main.ts'
import { ticket } from '../lib/seeds.ts'

const LINE = 'node make.ts --project <name> --number <n> [--title <t>] [--kind <k>]'
begin('ticket', process.argv.slice(2))
const args = ticketArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, LINE)
await main((home, store) => ticket(args, seedEnv(home, store)), {
  seed: 'ticket',
  project: args.project,
  merged: [],
  closed: [],
})
