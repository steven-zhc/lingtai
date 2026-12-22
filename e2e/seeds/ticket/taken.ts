#!/usr/bin/env node
import { ticketArgs } from '../lib/args.ts'
import { takenBy, ticketTaken } from '../lib/taken.ts'

await takenBy(
  ticketArgs(process.argv.slice(2)),
  'node taken.ts --project <name> --number <n> [--title <t>]',
  ticketTaken,
)
