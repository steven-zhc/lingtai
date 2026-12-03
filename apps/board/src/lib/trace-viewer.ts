import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/**
 * Playwright's own trace viewer, served from the installed `playwright-core` (#1650).
 *
 * `playwright-core` exports no path to it, so it is found from `require.resolve('playwright-core/package.json')` and
 * never imported. A path is served only when it is in the listing of the viewer directory and its `assets/` — being on
 * the list is the traversal guard.
 */
export const MISSING = 'the trace viewer needs playwright-core, which this board does not have installed'

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  webmanifest: 'application/manifest+json',
}

/** The viewer's directory, or null when `playwright-core` cannot be resolved. */
export type ResolveViewer = () => string | null

export const resolveViewer: ResolveViewer = () => {
  try {
    const pkg = createRequire(import.meta.url).resolve('playwright-core/package.json')
    return join(dirname(pkg), 'lib', 'vite', 'traceViewer')
  } catch {
    return null
  }
}

/** What the viewer's files are read through; a test hands in a fake. */
export interface ViewerFs {
  readdir(path: string): Promise<readonly { name: string; isFile(): boolean }[]>
  readFile(path: string): Promise<Uint8Array>
}

const realFs: ViewerFs = { readdir: (p) => readdir(p, { withFileTypes: true }), readFile: (p) => readFile(p) }

const absent = (err: unknown): null => {
  const code = (err as { code?: unknown } | null)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') return null
  throw err
}

const text = (body: string, status: number): Response =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })

/**
 * `/trace` is what Next makes of `/trace/`, and a page at `/trace` would resolve the viewer's relative `./x` to `/x`
 * and register a worker whose `/trace/` scope does not hold it. So it goes to `/trace/index.html`, query kept.
 */
export function redirectToViewer(url: string): Response {
  return new Response(null, { status: 307, headers: { Location: `/trace/index.html${new URL(url).search}` } })
}

/** What the viewer directory holds, as `index.html` and `assets/x.js`; null when the viewer is not there. */
async function listing(fs: ViewerFs, root: string): Promise<Set<string> | null> {
  const top = await fs.readdir(root).catch(absent)
  if (top === null || !top.some((e) => e.isFile() && e.name === 'index.html')) return null
  const found = new Set(top.filter((e) => e.isFile()).map((e) => e.name))
  const assets = await fs.readdir(join(root, 'assets')).catch(absent)
  for (const e of assets ?? []) if (e.isFile()) found.add(`assets/${e.name}`)
  return found
}

export async function serveViewerFile(
  segments: readonly string[],
  resolve: ResolveViewer = resolveViewer,
  fs: ViewerFs = realFs,
) {
  const root = resolve()
  const files = root === null ? null : await listing(fs, root)
  if (root === null || files === null) return text(MISSING, 404)
  const name = segments.join('/')
  const type = TYPES[name.slice(name.lastIndexOf('.') + 1)]
  if (!files.has(name) || type === undefined) return text('not found', 404)
  const body = await fs.readFile(join(root, name)).catch(absent)
  if (body === null) return text('not found', 404)
  // `no-cache`: a `playwright-core` upgrade must not hide behind a stale `sw.bundle.js`.
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': type, 'Cache-Control': 'no-cache' } })
}
