import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'

import { DOCS_PUBLIC, PUBLIC_SLUGS } from '../src/lib/docs.ts'

/**
 * Next's static exporter insists that a dynamic route has at least one static
 * parameter, and emits 404-shaped files for the docs index and the inert slug,
 * which a static host can serve with a misleading 200 status. When docs are
 * private, remove everything under `out/docs/` that is not a public page, and
 * the carried HTML drawings in `out/doc/`, so those URLs genuinely do not exist.
 */
if (!DOCS_PUBLIC) {
  const out = path.resolve(process.cwd(), 'out')
  // A directory entry is `tutorial`, `plugins`, or a sibling the exporter wrote
  // beside one (`tutorial.txt`); the route tree of `plugins/` is kept whole.
  const keep = (name: string) => PUBLIC_SLUGS.some((s) => name === s || name.startsWith(`${s}.`))
  // `/zh/docs/` follows `/docs/` exactly, so the same names are kept under it.
  const trees = ['docs', 'zh/docs'].map((tree) => path.join(out, tree))
  const removals = await Promise.all(
    trees.map(async (docs) => {
      const names = await readdir(docs).catch(() => [] as string[])
      return names.filter((n) => !keep(n)).map((n) => rm(path.join(docs, n), { recursive: true, force: true }))
    }),
  )
  await Promise.all([rm(path.join(out, 'doc'), { recursive: true, force: true }), ...removals.flat()])
  console.log(
    `docs: kept ${PUBLIC_SLUGS.join(', ')}; removed the rest of /docs, /zh/docs and /doc from the static export`,
  )
}
