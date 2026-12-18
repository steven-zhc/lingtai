#!/usr/bin/env node
import { landingArgs } from '../lib/args.ts'
import { landingTaken, takenBy } from '../lib/taken.ts'

await takenBy(landingArgs(process.argv.slice(2)), 'node taken.ts --project <name> --ticket <n>', landingTaken)
