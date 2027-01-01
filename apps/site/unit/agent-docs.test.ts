import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { headingId, repoRoot } from '@/lib/docs'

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

function ignoredFolders(text: string): Set<string> {
  const names = new Set(IGNORED)
  for (const line of text.split('\n')) {
    const name = /^\/?([\w.-]+)\/$/.exec(line.trim())?.[1]
    if (name) names.add(name)
  }
  return names
}

function agentDocs(root: string): Document[] {
  const out: Document[] = []
  const ignored = ignoredFolders(readFileSync(path.join(root, '.gitignore'), 'utf8'))
  const walk = (dir: string): void => {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!ignored.has(entry.name) && !existsSync(path.join(root, file, '.git'))) walk(file)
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
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line.replace(/^(?: {0,3}> ?)+/, ''))?.[1]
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
      .replace(/[`*~]/g, '')
    ids.add(headingId(plain, seen))
  }
  return ids
}

function linkErrors(doc: Document, read: Read): string[] {
  const errors: string[] = []
  for (const [index, source] of unfencedLines(doc.text).entries()) {
    const raw = source.replace(/(`+)[^`]*?\1/g, '')
    const links = [
      ...raw.matchAll(/!?\[[^\]]*\]\((<[^>]+>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g),
      ...raw.matchAll(/^ {0,3}\[[^\]]+\]:\s*(<[^>]+>|\S+)/g),
      ...raw.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g),
    ]
    for (const match of links) {
      const href = (/(?:href|src)\s*=/.test(match[0]) ? (match[1] ?? match[2] ?? match[3]) : match[1])?.replace(
        /^<|>$/g,
        '',
      )
      if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(href)) continue
      const [target, hash] = href.split('#', 2)
      let decoded: string
      let anchor: string | undefined
      try {
        decoded = decodeURIComponent((target ?? '').split('?')[0]!)
        anchor = hash ? decodeURIComponent(hash) : undefined
      } catch {
        errors.push(`${doc.file}:${index + 1}: ${href} has invalid percent encoding; correct the link`)
        continue
      }
      const file = target ? path.posix.normalize(path.posix.join(path.posix.dirname(doc.file), decoded)) : doc.file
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
      } else if (anchor && !anchors(body).has(anchor)) {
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
    for (const match of line.matchAll(/\bpnpm\s+(?:run\s+)?([a-z][\w:.-]*)/g)) {
      const name = match[1]!
      if (name !== 'install' && name !== 'exec' && !Object.hasOwn(scripts, name))
        errors.push(
          `${doc.file}:${index + 1}: pnpm ${name} is not in root package.json; add the script or correct the command`,
        )
    }
  }
  return errors
}

function readFirstErrors(doc: Document, read: Read): string[] {
  const lines = doc.text.split('\n')
  const heading = lines.findIndex((line) => /^## Read first\s*$/.test(line))
  if (heading < 0) return [`${doc.file}:1: Read first table is missing; add its heading and paths`]
  const errors: string[] = []
  let paths = 0
  let table = false
  for (let index = heading + 1; index < lines.length; index += 1) {
    const line = lines[index]!
    if (!table && !line.trim()) continue
    if (!table && !line.startsWith('|')) {
      if (/^#{1,6}\s/.test(line)) break
      continue
    }
    if (!/^\|.*\|\s*$/.test(line)) break
    table = true
    for (const match of line.matchAll(/`([^`]+)`/g)) {
      const file = match[1]!
      if (!file.includes('/') && !/\.[\w]+$/.test(file)) continue
      paths += 1
      if (read(file) === undefined)
        errors.push(`${doc.file}:${index + 1}: Read first path ${file} is missing; correct the path or add the target`)
    }
  }
  if (!paths) errors.push(`${doc.file}:${heading + 1}: Read first table has no paths; add its required files`)
  return errors
}

function requiredDocs(agent: Document[], read: Read): { docs: Document[]; errors: string[] } {
  const docs = [...agent]
  const errors: string[] = []
  if (!agent.some((doc) => doc.file === 'CLAUDE.md'))
    errors.push('CLAUDE.md:1: root CLAUDE.md is missing from the walk; restore the file')
  for (const file of ['CLAUDE.md', ...ROOT_DOCS, 'package.json']) {
    const text = file === 'CLAUDE.md' ? agent.find((doc) => doc.file === file)?.text : read(file)
    if (!text?.trim()) errors.push(`${file}:1: required file is missing or empty; restore its contents`)
    else if (file !== 'CLAUDE.md' && file !== 'package.json') docs.push({ file, text })
  }
  return { docs, errors }
}

function readFrom(root: string): Read {
  return (file) => {
    const resolved = path.resolve(root, file)
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return undefined
    if (!existsSync(resolved)) return undefined
    // A directory is a valid link target, but has no headings.
    return statSync(resolved).isDirectory() ? '' : readFileSync(resolved, 'utf8')
  }
}

describe('agent documentation', () => {
  it('keeps every CLAUDE.md short and its paths current', () => {
    const read = readFrom(repoRoot)
    const { docs, errors } = requiredDocs(agentDocs(repoRoot), read)
    errors.push(
      ...docs.flatMap((doc) => [
        ...(path.basename(doc.file) === 'CLAUDE.md' ? lengthErrors(doc) : []),
        ...linkErrors(doc, read),
      ]),
    )
    const root = docs.find((doc) => doc.file === 'CLAUDE.md')
    if (root) {
      errors.push(...readFirstErrors(root, read))
      const packageText = read('package.json')
      if (packageText?.trim()) {
        const packageJson = JSON.parse(packageText) as { scripts: Record<string, string> }
        errors.push(...scriptErrors(root, packageJson.scripts))
      }
    }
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

  it('uses plain root ignore folders and keeps the Read first table bounded', () => {
    const ignored = ignoredFolders('logs/\n/probe/\ndoc/**/*.png\n!kept/\n')
    expect(ignored.has('logs')).toBe(true)
    expect(ignored.has('probe')).toBe(true)
    expect(ignored.has('doc')).toBe(false)
    const read: Read = (file) => (file === 'doc/guide.md' ? '# Guide' : undefined)
    expect(
      readFirstErrors(
        {
          file: 'CLAUDE.md',
          text: '## Read first   \n\n| Area | Read |\n|---|---|\n| docs | `doc/guide.md` |\n\n## Later\n```\n`gone.md`\n```',
        },
        read,
      ),
    ).toEqual([])
    expect(
      readFirstErrors({ file: 'CLAUDE.md', text: '## Read first  \n| Area | Read |\n|---|---|' }, read)[0],
    ).toMatch(/CLAUDE.md:1:.*no paths; add/)
  })

  it('recognizes Markdown and HTML links without treating fenced text as links', () => {
    const read: Read = (file) => (file === 'README.md' ? '# Use `some_code`!\n' : undefined)
    expect(
      linkErrors({ file: 'AGENTS.md', text: '  [guide]: missing.md\n[x](missing.md "Bob\'s guide")' }, read),
    ).toHaveLength(2)
    expect(linkErrors({ file: 'README.md', text: '<img src=doc/missing.png>' }, read)[0]).toMatch(
      /README.md:1:.*raster/,
    )
    expect(linkErrors({ file: 'AGENTS.md', text: '> ```md\n> [x](missing.md)\n> ```' }, read)).toEqual([])
    expect(linkErrors({ file: 'AGENTS.md', text: '[ok](README.md#use-some_code)' }, read)).toEqual([])
    expect(linkErrors({ file: 'AGENTS.md', text: '[bad](README.md#use-somecode)' }, read)[0]).toMatch(/missing heading/)
    expect(linkErrors({ file: 'AGENTS.md', text: '[bad](bad%path)' }, read)[0]).toMatch(
      /AGENTS.md:1:.*invalid percent encoding; correct/,
    )
  })

  it('requires the root walk and nonempty root documents, and checks whole script names', () => {
    const read: Read = (file) => (file === 'AGENTS.md' ? '' : 'contents')
    expect(requiredDocs([], read).errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/CLAUDE.md:1:.*missing from the walk/),
        expect.stringMatching(/AGENTS.md:1:.*missing or empty/),
      ]),
    )
    expect(scriptErrors({ file: 'CLAUDE.md', text: 'pnpm test.bogus' }, { test: 'vitest' })[0]).toMatch(
      /pnpm test\.bogus.*add the script/,
    )
  })
})
