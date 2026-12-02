/**
 * Lists every translation under `doc/zh/` against its English file (ADR 0112 §22). Run: `pnpm docs:zh`.
 * One line per file: current, behind, missing, `malformed <reason>` or orphaned. It reads and reports and
 * always exits 0: a translation that is behind is a fact about a page, never a failure.
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { docRoot, gitBlob, isBilingual, published, slugOf, translationOf } from '../apps/site/src/lib/docs.ts'

async function zhFiles(dir = ''): Promise<string[]> {
  const found: string[] = []
  for (const entry of await readdir(path.join(docRoot, 'zh', dir), { withFileTypes: true }).catch(() => [])) {
    const rel = dir === '' ? entry.name : `${dir}/${entry.name}`
    if (entry.isDirectory()) found.push(...(await zhFiles(rel)))
    else if (entry.name.endsWith('.md') && rel !== 'README.md') found.push(rel)
  }
  return found
}

const listed = (await published()).filter((file) => isBilingual(slugOf(file)))
const everything = [...new Set([...listed, ...(await zhFiles())])].sort()

for (const file of everything) {
  const label = `doc/zh/${file}`
  if (!listed.includes(file)) {
    console.log(`orphaned   ${label}`)
    continue
  }
  const result = await translationOf(file)
  if (result.state === 'missing') console.log(`missing    ${label}`)
  else if (result.state === 'malformed') console.log(`malformed  ${label}  ${result.reason}`)
  else if (result.current) console.log(`current    ${label}`)
  else {
    const now = gitBlob(await readFile(path.join(docRoot, file)))
    console.log(`behind     ${label}  recorded ${result.blob}  now ${now}`)
  }
}
