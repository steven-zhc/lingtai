/**
 * `playwright-core` beside the CLI (#1719): `dist/node_modules/playwright-core/`.
 *
 * `lingtai verify` loads it with a `createRequire` rooted at the running file, so an installed
 * binary finds it in `versions/<v>/node_modules/`. It is plain JavaScript with no dependencies of
 * its own, so one copy serves every platform.
 */
import { cpSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/** A refusal, or nothing: the found version must be the one `packages/verify` pins. Pure. */
export function checkPlaywrightCore(pinned: string | undefined, found: string): string | undefined {
  if (pinned === undefined) return 'packages/verify/package.json does not depend on playwright-core'
  if (pinned !== found) {
    return `playwright-core is ${found} but packages/verify pins ${pinned}; reinstall so they agree`
  }
  return undefined
}

/** Locate the package, check its version, refuse on a mismatch. Run before `dist/` is emptied. */
export function readPlaywrightCore(root: string): { dir: string } {
  const verify = join(root, 'packages', 'verify', 'package.json')
  const pinned = (JSON.parse(readFileSync(verify, 'utf8')) as { dependencies?: Record<string, string> }).dependencies?.[
    'playwright-core'
  ]
  const manifest = createRequire(verify).resolve('playwright-core/package.json')
  const found = (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version
  const refusal = checkPlaywrightCore(pinned, found)
  if (refusal) throw new Error(`playwright-core: ${refusal} (${dirname(manifest)})`)
  return { dir: dirname(manifest) }
}

export function copyPlaywrightCore({ dir }: { dir: string }, out: string): void {
  const dest = join(out, 'node_modules', 'playwright-core')
  mkdirSync(dest, { recursive: true })
  cpSync(dir, dest, { recursive: true })
}
