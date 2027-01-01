import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { repoRoot, slugify } from '@/lib/docs'

type Document = { file: string; text: string }
type Read = (file: string) => string | undefined

const FRONT_PAGES = new Set(['README.md', 'README.zh-CN.md'])
const ROOT_DOCS = ['AGENTS.md', 'CONTRIBUTING.md', ...FRONT_PAGES]
const IGNORED = new Set([
  '.cache',
  '.git',
  '.next',
  '.output',
  '.turbo',
  '.venv',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'target',
])

function agentDocs(root: string): Document[] {
  const out: Document[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!IGNORED.has(entry.name) && !existsSync(path.join(root, file, '.git'))) walk(file)
      } else if (entry.isFile() && entry.name === 'CLAUDE.md') {
        out.push({ file, text: readFileSync(path.join(root, file), 'utf8') })
      }
    }
  }
  walk('')
  return out
}

function unfencedLines(text: string): string[] {
  let fence: { mark: string; size: number } | undefined
  return text.split('\n').map((line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = { mark: marker[0]!, size: marker.length }
      else if (marker[0] === fence.mark && marker.length >= fence.size) fence = undefined
      return ''
    }
    if (fence) return ''
    return line
  })
}

function anchors(text: string): Set<string> {
  const seen = new Map<string, number>()
  const ids = new Set<string>()
  for (const line of unfencedLines(text)) {
    const label = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1]
    if (!label) continue
    const plain = label
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/[*_~]/g, '')
    const base = slugify(plain)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    ids.add(count ? `${base}-${count}` : base)
  }
  return ids
}

function linkErrors(doc: Document, read: Read): string[] {
  const errors: string[] = []
  for (const [index, source] of unfencedLines(doc.text).entries()) {
    const raw = source.replace(/(`+)[^`]*?\1/g, '')
    const links = [
      ...raw.matchAll(/!?\[[^\]]*\]\((<[^>]+>|[^)\s]+)(?:\s+['"][^'"]*['"])?\)/g),
      ...raw.matchAll(/^\[[^\]]+\]:\s*(<[^>]+>|\S+)/g),
      ...raw.matchAll(/\b(?:href|src)\s*=\s*(['"])(.*?)\1/g),
    ]
    for (const match of links) {
      const href = (match[2] && /\b(?:href|src)\s*=/.test(match[0]) ? match[2] : match[1])?.replace(/^<|>$/g, '')
      if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(href)) continue
      const [target, hash] = href.split('#', 2)
      const file = target
        ? path.posix.normalize(path.posix.join(path.posix.dirname(doc.file), decodeURIComponent(target.split('?')[0]!)))
        : doc.file
      const line = index + 1
      if (FRONT_PAGES.has(doc.file) && file.startsWith('doc/') && /\.(?:png|jpe?g|gif|webp)$/i.test(file)) {
        errors.push(
          `${doc.file}:${line}: raster image ${href} is under doc/; use an uploaded image URL or a tracked SVG`,
        )
        continue
      }
      const body = read(file)
      if (body === undefined) {
        errors.push(`${doc.file}:${line}: ${href} names missing ${file}; correct the link or add the target`)
      } else if (hash && !anchors(body).has(decodeURIComponent(hash))) {
        errors.push(
          `${doc.file}:${line}: ${href} names a missing heading in ${file}; update the anchor or add the heading`,
        )
      }
    }
  }
  return errors
}

function lengthErrors(doc: Document): string[] {
  const lines = doc.text.replace(/\n$/, '').split('\n').length
  return lines > 200 ? [`${doc.file}:201: ${lines} lines exceed 200; shorten this CLAUDE.md`] : []
}

function scriptErrors(doc: Document, scripts: Record<string, string>): string[] {
  const errors: string[] = []
  for (const [index, line] of doc.text.split('\n').entries()) {
    for (const match of line.matchAll(/\bpnpm\s+(?:run\s+)?([a-z][\w:-]*)/g)) {
      const name = match[1]!
      if (name !== 'install' && name !== 'exec' && !(name in scripts))
        errors.push(
          `${doc.file}:${index + 1}: pnpm ${name} is not in root package.json; add the script or correct the command`,
        )
    }
  }
  return errors
}

function readFrom(root: string): Read {
  return (file) => {
    const resolved = path.resolve(root, file)
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return undefined
    if (!existsSync(resolved)) return undefined
    try {
      return readFileSync(resolved, 'utf8')
    } catch {
      // A directory is a valid link target, but has no headings.
      return ''
    }
  }
}

describe('agent documentation', () => {
  it('keeps every CLAUDE.md short and its paths current', () => {
    const read = readFrom(repoRoot)
    const docs = [...agentDocs(repoRoot), ...ROOT_DOCS.map((file) => ({ file, text: read(file)! }))]
    const errors = docs.flatMap((doc) => [
      ...(path.basename(doc.file) === 'CLAUDE.md' ? lengthErrors(doc) : []),
      ...linkErrors(doc, read),
    ])
    const root = docs.find((doc) => doc.file === 'CLAUDE.md')!
    const table = root.text.split('\n').slice(root.text.split('\n').findIndex((line) => line === '## Read first'))
    for (const [index, line] of table.entries()) {
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        const file = match[1]!
        if (file.includes('/') || /\.[\w]+$/.test(file)) {
          if (read(file) === undefined)
            errors.push(
              `CLAUDE.md:${root.text.split('\n').length - table.length + index + 1}: Read first path ${file} is missing; correct the path or add the target`,
            )
        }
      }
    }
    const packageJson = JSON.parse(read('package.json')!) as { scripts: Record<string, string> }
    errors.push(...scriptErrors(root, packageJson.scripts))
    expect(errors).toEqual([])
  })

  it('reports broken examples with their source line and repair', () => {
    const read: Read = (file) => ({ 'README.md': '# One\n## Repeat\n## Repeat\n## 中文标题\n', folder: '' })[file]
    expect(linkErrors({ file: 'CLAUDE.md', text: '[lost](gone.md)' }, read)[0]).toMatch(
      /CLAUDE.md:1:.*missing gone.md; correct/,
    )
    expect(linkErrors({ file: 'CLAUDE.md', text: '[lost](README.md#absent)' }, read)[0]).toMatch(
      /CLAUDE.md:1:.*missing heading.*update/,
    )
    expect(
      linkErrors({ file: 'CLAUDE.md', text: '[two](README.md#repeat-1) [中文](README.md#中文标题)' }, read),
    ).toEqual([])
    expect(linkErrors({ file: 'README.md', text: '[self](#one)\n[other]: README.md#中文标题' }, read)).toEqual([])
    expect(
      linkErrors({ file: 'CLAUDE.md', text: '```md\n[lost](gone.md)\n```\n<a href="folder">ok</a>' }, read),
    ).toEqual([])
    expect(lengthErrors({ file: 'CLAUDE.md', text: Array(201).fill('line').join('\n') })[0]).toMatch(
      /CLAUDE.md:201:.*shorten/,
    )
    expect(scriptErrors({ file: 'CLAUDE.md', text: 'pnpm unknown' }, {})[0]).toMatch(/CLAUDE.md:1:.*add the script/)
    expect(linkErrors({ file: 'README.md', text: '![shot](doc/img/shot.png)' }, read)[0]).toMatch(
      /README.md:1:.*raster.*uploaded image/,
    )
  })
})
