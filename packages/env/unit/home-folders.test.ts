/**
 * `HOME_FOLDERS` is the list of the folders Lingtai makes directly under its
 * home, and a project's recipe lives at `<home>/<name>/recipe.yml` beside them
 * (#1929). A folder added under the home without joining the list silently
 * reopens the hole, so this reads the source and fails, naming the file, the
 * line and the folder, when one is built that the list does not carry.
 *
 * **What it finds:** `join(<stateDir(…) | stateDir | host.stateDir | home>, '<literal>'`
 * in `apps/*\/src` and `packages/*\/src`. A literal with a dot is a file, which is
 * out of scope for the list, so it is skipped.
 *
 * **Its limit, said plainly:** a path built from a variable not named `home` or
 * `stateDir`, or built with a template string, is not seen. The pattern is not
 * made cleverer to catch those; a folder built that way joins the list by hand.
 *
 * **One direction only:** every folder found must be listed, but not every
 * listed folder must be found — `removed` has no builder until #1933.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

import { HOME_FOLDERS, repoRoot } from '../src/index.ts'

const FOLDER = /\bjoin\(\s*(?:stateDir\([^()]*\)|(?:host\.)?stateDir|home)\s*,\s*'([^'./]+)'/g

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(path)
  }
  return out
}

function srcDirs(root: string): string[] {
  return ['apps', 'packages'].flatMap((group) =>
    readdirSync(join(root, group), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => join(root, group, e.name, 'src'))
      .filter((dir) => {
        try {
          return readdirSync(dir).length > 0
        } catch {
          return false
        }
      }),
  )
}

describe('HOME_FOLDERS is held to the folders the code builds (#1929)', () => {
  it('carries each of the ticket’s folders', () => {
    for (const name of [
      'env',
      'repos',
      'worktrees',
      'runs',
      'cache',
      'locks',
      'logs',
      'versions',
      'chats',
      'removed',
    ]) {
      expect(Object.keys(HOME_FOLDERS)).toContain(name)
    }
  })

  it('names every folder the source builds directly under the home', () => {
    const root = repoRoot()
    const found: { folder: string; at: string }[] = []
    for (const file of srcDirs(root).flatMap(sourceFiles)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(FOLDER)) {
        const line = text.slice(0, match.index).split('\n').length
        found.push({ folder: match[1]!, at: `${relative(root, file)}:${line}` })
      }
    }
    // The scan must be looking at something, or an unmatched pattern would pass for green.
    expect(found.length).toBeGreaterThan(5)
    const missing = found
      .filter(({ folder }) => !Object.hasOwn(HOME_FOLDERS, folder))
      .map(
        ({ folder, at }) => `${at} builds <home>/${folder}, which is not in HOME_FOLDERS (packages/env/src/index.ts)`,
      )
    expect(missing).toEqual([])
  })
})
