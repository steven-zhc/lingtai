#!/usr/bin/env node
import { waitArgs } from '../lib/args.ts'
import { takenBy, waitTaken } from '../lib/taken.ts'

await takenBy(
  waitArgs(process.argv.slice(2)),
  'node taken.ts --project <name> --ticket <n> [--reason <text>]',
  waitTaken,
)
