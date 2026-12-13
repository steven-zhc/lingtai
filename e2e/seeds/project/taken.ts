#!/usr/bin/env node
import { projectArgs } from '../lib/args.ts'
import { projectTaken, takenBy } from '../lib/taken.ts'

await takenBy(projectArgs(process.argv.slice(2)), 'node taken.ts --project <name>', projectTaken)
