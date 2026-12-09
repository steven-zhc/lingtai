import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

// The site resolves a translation's relative links from the ENGLISH file's location
// (`doc-page.tsx`: "relative paths resolve as if it sat there"), so a link in doc/zh/<p>
// must point at a file that exists when read from doc/<p>. #1723 left one written for the
// Chinese file's own depth.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : [],
  )

describe('a translation links to files that exist from the English location', () => {
  it('every relative link into tickets/ resolves', () => {
    const zh = join(root, 'doc/zh')
    const bad: string[] = []
    for (const file of walk(zh)) {
      const rel = file.slice(zh.length + 1)
      const body = readFileSync(file, 'utf8')
      for (const m of body.matchAll(/\]\((\.\.\/[^)#\s]*tickets\/[^)#\s]*)/g)) {
        if (!existsSync(resolve(root, 'doc', dirname(rel), m[1]!))) bad.push(`${rel}: ${m[1]}`)
      }
    }
    expect(bad).toEqual([])
  })
})
