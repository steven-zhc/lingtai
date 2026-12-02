#!/usr/bin/env node
// Run as `<this file> <name> '<json>'` by `lingtai verify`, under the environment the recipe declares.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

import { RECIPE, homeOf, seedNames, seeds } from './seeds.ts'

const [name, json] = process.argv.slice(2)

const home = homeOf(process.env)
if (typeof home !== 'string') {
  console.error(home.refused)
  process.exit(2)
}
const seed = name === undefined ? undefined : seeds[name]
if (seed === undefined) {
  console.error(`no seed named ${name}; have ${seedNames().join(', ')}`)
  process.exit(2)
}

// After the checks: loading the store opens the log under LINGTAI_HOME.
const { eventStore } = await import('@lingtai/event-store')
const recipe = (project: string) =>
  Effect.try({
    try: () => {
      const dir = join(home, project)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'recipe.yml'), RECIPE)
    },
    catch: (e) => (e instanceof Error ? e : new Error(String(e))),
  })

const args = JSON.parse(json || '{}') as never
const exit = await Effect.runPromise(Effect.result(seed(args, { store: eventStore, recipe })))
if (exit._tag === 'Failure') {
  console.error(exit.failure.message)
  process.exit(1)
}
process.exit(0)
