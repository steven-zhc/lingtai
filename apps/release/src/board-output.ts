/**
 * What the release refuses to ship from `next build`, as pure functions over
 * its output and over the layout of what it wrote (#1738).
 */

// eslint-disable-next-line no-control-regex
const SGR = /\x1b\[[0-9;]*m/g
const HEADLINE = /Turbopack build encountered (\d+) warnings?:/

/**
 * The warning block Turbopack printed, from its headline to the end of the
 * output, or `undefined` when the build was clean. Colour codes are removed
 * first: a `FORCE_COLOR` in the caller's environment reaches Next, and a
 * coloured line would otherwise pass the gate silently.
 */
export function turbopackWarnings(output: string): string | undefined {
  const plain = output.replace(SGR, '')
  const match = HEADLINE.exec(plain)
  if (!match) return undefined
  return plain.slice(match.index).trim()
}

const STRAY_DIRECTORIES = new Set(['apps/board/src', 'apps/board/unit', 'apps/board/integration', 'apps/board/test'])

/**
 * The paths in a board layout that do not belong in the release: the four
 * directories of `apps/board` that Next traced in, and every `.DS_Store`.
 * Matched on the whole path, never a name, because `node_modules` is full of
 * packages with a `src/` or `test/` of their own that the server loads.
 * A path under another stray path is dropped, so each is named once.
 */
export function strayPaths(paths: readonly string[]): string[] {
  const stray = paths.filter(
    (path) => STRAY_DIRECTORIES.has(path) || path === '.DS_Store' || path.endsWith('/.DS_Store'),
  )
  const roots = stray.filter((path) => STRAY_DIRECTORIES.has(path))
  return stray.filter((path) => !roots.some((root) => path.startsWith(`${root}/`)))
}
