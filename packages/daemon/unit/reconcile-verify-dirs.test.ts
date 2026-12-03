import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { findOldVerifyDirsEffect, type VerifyDirFs } from '../src/reconcile.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 2)
const ago = (days: number) => NOW - days * DAY

type Node = { mtime: number; children?: Record<string, Node>; denied?: 'readdir' | 'lstat' }
const file = (days: number): Node => ({ mtime: ago(days) })
const dir = (days: number, children: Record<string, Node>): Node => ({ mtime: ago(days), children })

/** A fake tree: `lstat` and `readdir` over nested nodes, with no disk. */
function fake(root: Node): VerifyDirFs {
  const at = (path: string): Node | undefined => {
    let node: Node | undefined = root
    for (const part of path.split('/').filter((p) => p !== '')) node = node?.children?.[part]
    return node
  }
  const gone = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const denied = () => Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
  return {
    readdir: async (p) => {
      const node = at(p)
      if (node?.denied === 'readdir') throw denied()
      if (!node?.children) throw gone()
      return Object.entries(node.children).map(([name, n]) => ({ name, isDirectory: () => n.children !== undefined }))
    },
    lstat: async (p) => {
      const node = at(p)
      if (node?.denied === 'lstat') throw denied()
      if (!node) throw gone()
      return { mtimeMs: node.mtime }
    },
  }
}

const find = (tree: Node, dryRun = false) =>
  Effect.runPromise(findOldVerifyDirsEffect({ home: '/h', verifyFs: fake(tree), now: () => NOW, dryRun }))

describe('findOldVerifyDirsEffect', () => {
  const home = (runs: Record<string, Node>): Node => dir(0, { h: dir(0, { runs: dir(0, { proj: dir(0, runs) }) }) })
  const old = (days: number): Node => {
    const results = dir(days, { 'a-result.json': file(days) })
    return dir(days, {
      verify: dir(days, { '1-1': dir(days, { 'allure-results': results, 'environment.log': file(days) }) }),
    })
  }

  it('removes a verify/ directory untouched for 31 days and keeps one of 29', async () => {
    const found = await find(home({ 'pass-old': old(31), 'pass-new': old(29) }))
    expect(found.map((f) => [f.stream, f.path, f.action])).toEqual([
      ['pass-old', '/h/runs/proj/pass-old/verify', 'removed'],
    ])
  })

  it('is decided by the newest file under it, not by the directory', async () => {
    const tree = home({
      'pass-a': dir(40, {
        verify: dir(40, { '1-1': dir(40, { 'allure-results': dir(40, { 'x.png': file(2) }) }) }),
      }),
    })
    expect(await find(tree)).toEqual([])
  })

  it('reports and does not remove on a dry run', async () => {
    const found = await find(home({ 'pass-old': old(31) }), true)
    expect(found.map((f) => f.action)).toEqual(['reported'])
  })

  it('ignores a run with no verify/ and an absent runs/', async () => {
    expect(await find(home({ 'pass-x': dir(90, {}) }))).toEqual([])
    expect(await find(dir(0, {}))).toEqual([])
  })

  it('a runs/ that cannot be listed fails rather than finding none', async () => {
    const fs: VerifyDirFs = {
      readdir: async () => {
        throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      },
      lstat: async () => ({ mtimeMs: 0 }),
    }
    await expect(
      Effect.runPromise(findOldVerifyDirsEffect({ home: '/h', verifyFs: fs, now: () => NOW })),
    ).rejects.toBeDefined()
  })

  describe('a directory that cannot be read', () => {
    const tree = (how: 'readdir' | 'lstat', deep = false) =>
      home({
        'pass-old': old(31),
        'pass-denied': dir(40, {
          verify: dir(40, {
            ...(deep ? { 'old.log': file(40) } : {}),
            groups: { ...dir(40, {}), denied: how, children: how === 'readdir' ? {} : { x: file(40) } },
          }),
        }),
      })

    for (const how of ['readdir', 'lstat'] as const) {
      it(`has unknown age when ${how} fails EACCES: kept, reported, others still swept`, async () => {
        const found = await find(tree(how))
        expect(found.map((f) => [f.stream, f.action])).toEqual([
          ['pass-old', 'removed'],
          ['pass-denied', 'reported'],
        ])
        expect(found[1]?.actual).toMatch(/^age unknown: .*could not be read/)
      })
    }

    it('is not skipped: the rest of the tree being old does not make it old', async () => {
      const found = await find(tree('readdir', true))
      expect(found.find((f) => f.stream === 'pass-denied')?.action).toBe('reported')
    })

    it('is reported in a dry run too', async () => {
      const found = await find(tree('readdir'), true)
      expect(found.map((f) => f.action)).toEqual(['reported', 'reported'])
    })
  })
})
