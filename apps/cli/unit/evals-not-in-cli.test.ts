import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { modulesOf } from '../../../packages/domain/test/ts-modules.ts'

const ENTRY = resolve(import.meta.dirname, '../src/entry.ts')
const EVALS = resolve(import.meta.dirname, '../src/evals')

/** Every relative module reachable from the entry, followed through relative imports. */
function reachable(from: string): Set<string> {
  const seen = new Set<string>()
  const todo = [from]
  while (todo.length > 0) {
    const file = todo.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const { specifier } of modulesOf(file, readFileSync(file, 'utf8'))) {
      if (!specifier.startsWith('.')) continue
      const next = resolve(dirname(file), specifier)
      if (existsSync(next)) todo.push(next)
    }
  }
  return seen
}

describe('the evals are a developer entry (ADR 0133)', () => {
  it('is reached from nothing the lingtai command loads', () => {
    const inside = [...reachable(ENTRY)].filter((f) => f.startsWith(EVALS))
    expect(inside).toEqual([])
  })
})
