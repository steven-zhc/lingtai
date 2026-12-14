/**
 * `pnpm build` — the one publishable unit (#183, 0049).
 *
 *   dist/
 *     package.json    not private: this is the package, and nothing else is
 *     lingtai.cjs     the CLI, one CommonJS file, because a SEA's main is one
 *     board/          Next's standalone output; server.js is apps/board/server.js
 *       prompts/      the same ticket template again: the board's repoRoot() is board/ (#1481)
 *     prompts/        the ticket template read before a pass
 *     apps/cli/assets/skills/write-seed/  the skill `seed write` briefs its agent with (#1705)
 *     packages/hook/  the native hook required before a pass
 *     node_modules/playwright-core/  what `lingtai verify` loads, at the version packages/verify pins (#1719)
 *     vendor/         srt's apply-seccomp (Linux) and proxy-agent jar, pinned by hash (#1154)
 *
 * 0010 still governs development — the source runs unbuilt, and nothing here
 * changes how a checkout runs. This is for shipping, as `packages/hook`'s Bun
 * binary already was (0002).
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { build as esbuild } from 'esbuild'

import { EXAMPLE_TEMPLATE } from '../../../packages/recipe/src/example-template.ts'
import { WRITE_SEED_SKILL } from '../../cli/src/write-seed-skill.ts'
import { strayPaths, turbopackWarnings } from './board-output.ts'
import { copyPlaywrightCore, readPlaywrightCore } from './playwright-core.ts'
import { signAdHoc } from './sign.ts'
import { readVendor } from './vendor.ts'

/** `apps/release/src` → the repository root. */
const ROOT = resolve(import.meta.dirname, '../../..')

export interface BuildOptions {
  /** Emptied first, so a build never inherits a file from the one before. */
  out: string
  root?: string
}

export async function buildRelease({ out, root = ROOT }: BuildOptions): Promise<{ notes: string[] }> {
  // Checked before `out` is emptied, so a refusal leaves no half-built dist/.
  const vendor = readVendor(root, process.platform, process.arch)
  const playwrightCore = readPlaywrightCore(root)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  buildBoard(root, out)
  await bundleCli(root, out)
  copyPlaywrightCore(playwrightCore, out)
  buildAttemptAssets(root, out)
  writePackage(root, out)
  for (const file of vendor.files) {
    const dest = join(out, file.path)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, file.bytes, { mode: file.mode })
    chmodSync(dest, file.mode)
  }
  return { notes: vendor.note ? [vendor.note] : [] }
}

/** Build the platform-specific hook and copy the prompt beside the CLI. */
function buildAttemptAssets(root: string, out: string): void {
  const hook = join(out, 'packages', 'hook', 'bin', 'lingtai-hook')
  mkdirSync(join(out, 'packages', 'hook', 'bin'), { recursive: true })
  // `--no-compile-autoload-dotenv`: a compiled Bun program looks for `.env` from its working directory up, and
  // when a sandbox refuses to list one of those directories (a run's worktree is under the read-denied `~/.lingtai`)
  // it starts with an empty `process.env`, so the hook sees no socket and refuses every call. It reads no `.env`.
  const built = spawnSync(
    'bun',
    ['build', '--compile', '--minify', '--no-compile-autoload-dotenv', '--outfile', hook, 'src/lingtai-hook.ts'],
    {
      cwd: join(root, 'packages', 'hook'),
      encoding: 'utf8',
    },
  )
  if (built.status !== 0) {
    throw new Error(
      `hook build failed: ${built.error?.message ?? `exited ${built.status}`}\n${built.stdout}\n${built.stderr}`,
    )
  }
  // bun 1.3.x leaves a signature that does not cover the file, and macOS 27 kills it (#1739). Re-sign ad hoc and verify.
  if (process.platform === 'darwin') signAdHoc(hook)
  // The skill, at the relative path `seed write` reads it from under `repoRoot()`, which is `dist/` once bundled.
  mkdirSync(dirname(join(out, WRITE_SEED_SKILL)), { recursive: true })
  cpSync(join(root, WRITE_SEED_SKILL), join(out, WRITE_SEED_SKILL))
  // The generic example, likewise: `verify init` and the conductor read it from the same place under `repoRoot()`.
  mkdirSync(dirname(join(out, EXAMPLE_TEMPLATE)), { recursive: true })
  cpSync(join(root, EXAMPLE_TEMPLATE), join(out, EXAMPLE_TEMPLATE))
  mkdirSync(join(out, 'prompts'), { recursive: true })
  cpSync(join(root, 'prompts', 'ticket.md'), join(out, 'prompts', 'ticket.md'))
  // The board's `repoRoot()` is its own standalone root, so its preview reads the template there (#1481).
  mkdirSync(join(out, 'board', 'prompts'), { recursive: true })
  cpSync(join(root, 'prompts', 'ticket.md'), join(out, 'board', 'prompts', 'ticket.md'))
}

/**
 * The board, as `standalone` plus the two directories Next leaves out of it.
 *
 * Next copies neither `.next/static` nor `public` into the standalone tree — it
 * expects a CDN to serve them — so a board run from it answers every page and
 * 404s every stylesheet.
 */
function buildBoard(root: string, out: string): void {
  const app = join(root, 'apps', 'board')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // Read by `next build` alone, which writes it to `.next/BUILD_ID`; the
    // standalone server reads that file, so a run of the board never needs this.
    // A fixed id makes two builds of one commit one layout, which the random
    // default does not.
    LINGTAI_BUILD_ID: commit(root),
    // Collecting page data imports `@lingtai/event-store`, whose `db.ts` builds a
    // client at module scope and throws without a URL. Nothing connects during
    // the build, so it gets an address that answers nothing rather than the
    // operator's log, or a gate that has no URL at all.
    LINGTAI_DATABASE_URL: 'postgres://build.invalid:5432/lingtai',
  }
  // A build started under vitest must not build as a test: `NODE_ENV=test`
  // makes Next warn and build something else, and `VITEST` sends `@lingtai/env`
  // looking for the test database.
  delete env['NODE_ENV']
  for (const name of Object.keys(env)) if (name.startsWith('VITEST')) delete env[name]

  const built = spawnSync('pnpm', ['exec', 'next', 'build'], { cwd: app, env, encoding: 'utf8' })
  if (built.status !== 0) {
    throw new Error(`next build exited ${built.status}\n${built.stdout}\n${built.stderr}`)
  }
  // Before the copy: a build that warned traced the whole of `apps/board`, and
  // pruning that first would hide what this check exists to report.
  const warned = turbopackWarnings(`${built.stdout}\n${built.stderr}`)
  if (warned !== undefined) {
    throw new Error(`next build traced the whole project — Turbopack warned:\n${warned}`)
  }

  const board = join(out, 'board')
  // `verbatimSymlinks`: pnpm's tree is symlinks, and each is relative to where
  // it stands. Resolved, they would point back into this checkout.
  cpSync(join(app, '.next', 'standalone'), board, { recursive: true, verbatimSymlinks: true })
  cpSync(join(app, '.next', 'static'), join(board, 'apps', 'board', '.next', 'static'), { recursive: true })
  cpSync(join(app, 'public'), join(board, 'apps', 'board', 'public'), { recursive: true })
  pruneSharp(board)
  for (const path of strayPaths(layout(board))) rmSync(join(board, path), { recursive: true, force: true })

  const left = strayPaths(layout(board))
  if (left.length > 0) {
    throw new Error(`the board holds what does not run — still in it:\n${left.join('\n')}`)
  }

  const native = nativeFiles(board)
  if (native.length > 0) {
    throw new Error(`the board is not the same on every platform — native files in it:\n${native.join('\n')}`)
  }
}

/**
 * Remove `sharp` and its `@img/*` binaries, which Next's own server trace
 * names whether or not an image is ever optimised.
 *
 * `images.unoptimized` means the one module that requires sharp is never
 * reached. `outputFileTracingExcludes` was tried first and left the `.node`
 * file in place, so the output is pruned instead, and checked after.
 */
function pruneSharp(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    const store = dir.endsWith(join('node_modules', '.pnpm'))
    const inModules = dir.endsWith('node_modules')
    if (
      (store && (entry.name.startsWith('sharp@') || entry.name.startsWith('@img+'))) ||
      (inModules && (entry.name === 'sharp' || entry.name === '@img'))
    ) {
      rmSync(path, { recursive: true, force: true })
    } else if (entry.isDirectory()) {
      pruneSharp(path)
    }
  }
}

/** Every `.node` file under `dir`, relative to it. Symlinks are not followed. */
export function nativeFiles(dir: string): string[] {
  return layout(dir).filter((path) => path.endsWith('.node'))
}

/**
 * Every path under `dir`, sorted — what "the same layout" is measured by.
 * A symlink is listed and not entered, since it names something already listed.
 */
export function layout(dir: string, prefix = ''): string[] {
  const paths: string[] = []
  for (const name of readdirSync(dir).sort()) {
    const rel = prefix ? `${prefix}/${name}` : name
    paths.push(rel)
    const stat = lstatSync(join(dir, name))
    if (stat.isDirectory()) paths.push(...layout(join(dir, name), rel))
  }
  return paths
}

/**
 * The CLI, as one CommonJS file.
 *
 * Three things the source relies on that CJS does not have, each given back:
 * `import.meta.url`, `.filename` and `.dirname` are this file's own — or the
 * binary's, once it is one — which is what every module in it would have said
 * about itself had it not been bundled.
 */
async function bundleCli(root: string, out: string): Promise<void> {
  await esbuild({
    entryPoints: [join(root, 'apps', 'cli', 'src', 'entry.ts')],
    outfile: join(out, 'lingtai.cjs'),
    bundle: true,
    // Playwright cannot be bundled (it finds its browser and driver by path). The release ships
    // `playwright-core` in `node_modules/` beside the CLI, and `packages/verify` loads it with a `createRequire`.
    external: ['playwright', 'playwright-core'],
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    // Inside a SEA (#185) `__filename` is the path this file had on the machine
    // that built the binary, carried into it verbatim — so `board/` and
    // `prompts/` would be looked for in the build's checkout. The binary is
    // the file that is running, so there it is `process.execPath`.
    banner: {
      js: [
        'var __lingtai_filename = require("node:sea").isSea() ? process.execPath : __filename;',
        'var __lingtai_dirname = require("node:path").dirname(__lingtai_filename);',
        'var __import_meta_url = require("node:url").pathToFileURL(__lingtai_filename).href;',
      ].join('\n'),
    },
    define: {
      'import.meta.url': '__import_meta_url',
      'import.meta.filename': '__lingtai_filename',
      'import.meta.dirname': '__lingtai_dirname',
      // `@lingtai/env` uses this file's directory as the bundled root, so it
      // reads `prompts/` and `packages/hook/` beside the CLI.
      LINGTAI_BUNDLED: 'true',
    },
    legalComments: 'none',
    logLevel: 'error',
  })
}

function writePackage(root: string, out: string): void {
  const workspace = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    version: string
    description: string
    engines: Record<string, string>
  }
  const pkg = {
    name: 'lingtai',
    version: workspace.version,
    description: workspace.description,
    bin: { lingtai: 'lingtai.cjs' },
    engines: workspace.engines,
  }
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
}

/** The commit being built, or `dev` outside a checkout. */
function commit(root: string): string {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })
  return head.status === 0 ? head.stdout.trim() : 'dev'
}

if (process.argv[1] === import.meta.filename) {
  const at = process.argv.indexOf('--out')
  const out = resolve(at > 0 && process.argv[at + 1] ? process.argv[at + 1]! : join(ROOT, 'dist'))
  const { notes } = await buildRelease({ out })
  console.log(`built ${out}`)
  for (const note of notes) console.log(note)
}
