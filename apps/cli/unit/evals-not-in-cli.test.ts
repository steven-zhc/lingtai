import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { modulesOf } from '../../../packages/domain/test/ts-modules.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ENTRY = resolve(import.meta.dirname, '../src/entry.ts')
const RUNNER = resolve(import.meta.dirname, '../src/evals')
const EVALS = resolve(ROOT, 'evals')

type Exports = string | { [condition: string]: Exports } | null | undefined

/** Every workspace package by name: its directory and `exports` map, read from its package.json. */
function workspace(): Map<string, { dir: string; exports: Record<string, Exports> }> {
  const found = new Map<string, { dir: string; exports: Record<string, Exports> }>()
  const manifests = [resolve(ROOT, 'evals', 'package.json')]
  for (const group of ['packages', 'apps']) {
    for (const entry of readdirSync(resolve(ROOT, group), { withFileTypes: true })) {
      if (entry.isDirectory()) manifests.push(resolve(ROOT, group, entry.name, 'package.json'))
    }
  }
  for (const manifest of manifests) {
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string; exports?: Exports; main?: string }
    if (pkg.name === undefined) continue
    const exports =
      typeof pkg.exports === 'string'
        ? { '.': pkg.exports }
        : ((pkg.exports ?? { '.': pkg.main }) as Record<string, Exports>)
    found.set(pkg.name, { dir: dirname(manifest), exports })
  }
  return found
}

const PACKAGES = workspace()

const fileOf = (target: Exports): string | null => {
  if (typeof target === 'string') return target
  if (target === null || target === undefined) return null
  for (const v of Object.values(target)) {
    const f = fileOf(v)
    if (f !== null) return f
  }
  return null
}

/** The file a specifier names from `from`: a relative path, or a workspace package's export. Other packages: null. */
function resolveSpecifier(from: string, specifier: string): string | null {
  if (specifier.startsWith('.')) return resolve(dirname(from), specifier)
  const parts = specifier.split('/')
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!
  const pkg = PACKAGES.get(name)
  if (pkg === undefined) return null
  const sub = `.${specifier.slice(name.length)}`
  const target = fileOf(pkg.exports[sub])
  return target === null ? null : resolve(pkg.dir, target)
}

/** Every module reachable from the entry, followed through relative imports and through workspace packages' exports. */
function reachable(from: string): Set<string> {
  const seen = new Set<string>()
  const todo = [from]
  while (todo.length > 0) {
    const file = todo.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    if (!/\.m?tsx?$/.test(file)) continue
    for (const { specifier } of modulesOf(file, readFileSync(file, 'utf8'))) {
      const next = resolveSpecifier(file, specifier)
      if (next !== null && existsSync(next)) todo.push(next)
    }
  }
  return seen
}

/** The eval folders of `evals/`: each one with an `entry.ts`. */
const evalEntries = readdirSync(EVALS, { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(resolve(EVALS, e.name, 'entry.ts')))
  .map((e) => resolve(EVALS, e.name, 'entry.ts'))

describe('the evals are a developer entry (ADR 0133)', () => {
  it('follows a workspace package into its own imports', () => {
    expect([...reachable(ENTRY)].some((f) => f.includes('/packages/verify/src/'))).toBe(true)
  })

  it('resolves the evals package, so that its specifiers are followed and not skipped', () => {
    expect(resolveSpecifier(resolve(RUNNER, 'run.ts'), '@lingtai/evals/define')).toBe(resolve(EVALS, 'define.ts'))
  })

  it('is reached from nothing the lingtai command loads: not the runner, and not evals/', () => {
    const all = [...reachable(ENTRY)]
    expect(all.filter((f) => f.startsWith(RUNNER))).toEqual([])
    expect(all.filter((f) => f.startsWith(`${EVALS}/`))).toEqual([])
  })

  it('has at least the layout eval, and none of its entries reaches the runner', () => {
    expect(evalEntries.length).toBeGreaterThan(0)
    for (const entry of evalEntries) {
      expect(
        [...reachable(entry)].filter((f) => f.startsWith(RUNNER)),
        entry,
      ).toEqual([])
    }
  })
})
