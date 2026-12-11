import { describe, expect, it } from 'vitest'

import { strayPaths, turbopackWarnings } from '../src/board-output.ts'

// What `next build` printed on 89acbb3, abridged to two of its fourteen.
const WARNED = `   Creating an optimized production build ...
Turbopack build encountered 14 warnings:
./apps/board/src/lib/acceptance-read.ts:55:14
Warning: Dynamic filesystem access causes tracing of the whole project

Static analysis determined that this filesystem access causes the whole project to be traced and included in the output.

./packages/env/src/lock.ts:377:17
Warning: Dynamic filesystem access causes tracing of the whole project

 ✓ Compiled successfully in 9.1s
`

const CLEAN = `   Creating an optimized production build ...
 ✓ Compiled successfully in 9.1s
Route (app)
┌ ƒ /
└ ƒ /report
`

describe('turbopackWarnings', () => {
  it('quotes the block from its headline on', () => {
    const block = turbopackWarnings(WARNED)
    expect(block).toMatch(/^Turbopack build encountered 14 warnings:/)
    expect(block).toContain('acceptance-read.ts:55:14')
    expect(block).toContain('lock.ts:377:17')
    expect(block).not.toContain('Creating an optimized')
  })

  it('reads one warning as well as many', () => {
    expect(turbopackWarnings('Turbopack build encountered 1 warning:\n./a.ts:1:1')).toContain('a.ts')
  })

  it('says nothing of a clean build', () => {
    expect(turbopackWarnings(CLEAN)).toBeUndefined()
  })

  it('sees through colour codes', () => {
    const coloured = WARNED.replace(
      'Turbopack build encountered 14 warnings:',
      '\x1b[33mTurbopack build\x1b[0m encountered \x1b[1m14\x1b[22m warnings:',
    )
    expect(turbopackWarnings(coloured)).toContain('encountered 14 warnings:')
  })
})

describe('strayPaths', () => {
  it('names the four directories', () => {
    const paths = ['apps/board/src', 'apps/board/unit', 'apps/board/integration', 'apps/board/test']
    expect(strayPaths(paths)).toEqual(paths)
  })

  it('leaves the src and test of a package in node_modules', () => {
    expect(
      strayPaths([
        'node_modules/.pnpm/zod@4/node_modules/zod/src',
        'node_modules/.pnpm/zod@4/node_modules/zod/test',
        'node_modules/zod/src',
        'apps/board/node_modules/x/test',
      ]),
    ).toEqual([])
  })

  it('names a .DS_Store at any depth', () => {
    expect(strayPaths(['.DS_Store', 'apps/.DS_Store', 'node_modules/a/b/.DS_Store'])).toEqual([
      '.DS_Store',
      'apps/.DS_Store',
      'node_modules/a/b/.DS_Store',
    ])
  })

  it('keeps what runs', () => {
    expect(
      strayPaths([
        'apps/board/server.js',
        'apps/board/public',
        'apps/board/public/a.svg',
        'apps/board/.next',
        'apps/board/.next/server/app.js',
        'apps/board/package.json',
        'apps/board/srcs',
        'apps/board/src.ts',
        'apps/board/tests',
      ]),
    ).toEqual([])
  })

  it('names a path once when it is inside another', () => {
    expect(strayPaths(['apps/board/src', 'apps/board/src/lib', 'apps/board/src/.DS_Store'])).toEqual(['apps/board/src'])
  })
})
