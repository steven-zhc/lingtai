#!/usr/bin/env node
// `node make.ts --project <name> --ticket <n> [--reason <text>]`, run from this directory.
import { join } from 'node:path'

import { begin, main, seedEnv, usage } from '../lib/main.ts'
import { wait, waitArgs } from './wait.ts'

const LINE = 'node make.ts --project <name> --ticket <n> [--reason <text>]'
begin('wait', process.argv.slice(2))
const args = waitArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, LINE)
await main((home, store) => wait(args, seedEnv(home, store), join(home, args.project, 'repo')), {
  seed: 'wait',
  project: args.project,
  merged: [],
  closed: [],
})
