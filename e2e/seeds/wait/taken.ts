#!/usr/bin/env node
import { takenBy, waitTaken } from '../lib/taken.ts'
import { waitArgs } from '../lib/wait.ts'

await takenBy(
  waitArgs(process.argv.slice(2)),
  'node taken.ts --project <name> --ticket <n> [--reason <text>]',
  waitTaken,
)
