#!/usr/bin/env node
import { takenBy } from '../lib/taken.ts'
import { waitArgs, waitTaken } from '../lib/wait.ts'

await takenBy(
  waitArgs(process.argv.slice(2)),
  'node taken.ts --project <name> --ticket <n> [--reason <text>]',
  waitTaken,
)
