#!/usr/bin/env node
// `node make.ts --project <name>`, run from this directory under the environment the recipe declares.
import { projectArgs } from '../lib/args.ts'
import { begin, main, recipeIn, usage } from '../lib/main.ts'
import { project } from '../lib/seeds.ts'

begin('project', process.argv.slice(2))
const args = projectArgs(process.argv.slice(2))
if ('refused' in args) usage(args.refused, 'node make.ts --project <name>')
await main((home, store) => project(args, { store, recipe: recipeIn(home) }), {
  seed: 'project',
  project: args.project,
  merged: [],
  closed: [],
})
