#!/usr/bin/env node
import { prTakenArgs } from '../lib/args.ts'
import { prHistoryTaken, takenBy } from '../lib/taken.ts'

await takenBy(
  prTakenArgs(process.argv.slice(2)),
  'node taken.ts --project <name> [--merged "<n> ..."] [--closed "<n> ..."]',
  prHistoryTaken,
)
