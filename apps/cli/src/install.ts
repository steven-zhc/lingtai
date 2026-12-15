/**
 * An installed copy: `lingtai version`, `upgrade`, `rollback` and `uninstall`
 * (#184, [0051](../../../doc/decisions-archive/0051-a-version-is-a-directory.md)).
 *
 *   ~/.lingtai/versions/<v>/
 *     lingtai              the binary (#185, 0050)
 *     board/               standalone, the same on every platform
 *   ~/.local/bin/lingtai   a symlink, and the only thing that ever moves
 *
 * **A version's directory is written once and never rewritten.** An upgrade
 * unpacks beside what is there and moves the shim; a rollback moves it back.
 * Nothing here removes a version a process may be running from — a daemon holds
 * the code it started with for hours, and it is told to stop through the log,
 * not through the binary, which is why the shim can move under it.
 *
 * **None of this needs the log.** A machine that has only just installed has no
 * database to name, and every other command loads `@lingtai/event-store`, which
 * throws without one — so `entry.ts` answers these four before that is
 * imported, and what does need the log (the drain, the App) is reached through
 * `World` and imported only when asked.
 *
 * **The one outbound request** a tool that sends nothing anywhere makes is the
 * question *which release is newest*, and it is asked by `lingtai upgrade` and
 * `lingtai doctor` — never by any other command.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'

// The one sentence anything operator-facing says about a machine whose log is a
// file — quoted, never restated (`SQLITE_MACHINE`, #215). The barrel and not a
// subpath, and it costs this module nothing: `entry.ts` imports `world.ts`
// beside this one, which has loaded it already. It reaches no store; what this
// file may not import is `@lingtai/event-store`, and it does not.
import { SQLITE_MACHINE } from '@lingtai/env'
import { paint } from '@lingtai/env/colour'
import { Cause, Effect } from 'effect'

import workspace from '../../../package.json' with { type: 'json' }
import { lift } from './exit.ts'
import { heading, keyValues, renderNextColon, section, symbol, table, under } from './output.ts'
import { platformName, versionFacts } from './version.ts'

export const INSTALL_COMMANDS = ['upgrade', 'rollback', 'uninstall'] as const

/** Where releases are asked about. `LINGTAI_RELEASES_API` points it at a mirror, or a test. */
export const RELEASES_API = 'https://api.github.com/repos/steven-zhc/lingtai/releases'

/** The four binaries `.github/workflows/release.yml` builds. Nothing else is built, so nothing else installs. */
export const PLATFORMS = ['macos-arm64', 'macos-x64', 'linux-x64', 'linux-arm64'] as const

/** One per platform, holding `lingtai`; the workflow's `pack` step names them. */
export function artifactName(platform: string): string {
  return `lingtai-${platform}.tar.gz`
}

/** `board/`, published once because it is the same on every platform. */
export const BOARD = 'board.tar.gz'

export const CHECKSUMS = 'SHA256SUMS'

// -------------------------------------------------------------- the world --

export interface Paths {
  /** `~/.lingtai`, or `LINGTAI_HOME`. */
  home: string
  versions: string
  /** `~/.local/bin/lingtai`, or `LINGTAI_BIN_DIR/lingtai`. */
  shim: string
}

export function installPaths(env: NodeJS.ProcessEnv = process.env): Paths {
  const user = env['HOME'] ?? homedir()
  const home = env['LINGTAI_HOME'] ?? join(user, '.lingtai')
  return {
    home,
    versions: join(home, 'versions'),
    shim: join(env['LINGTAI_BIN_DIR'] ?? join(user, '.local', 'bin'), 'lingtai'),
  }
}

/** What the drain decided: go on, with what to do once the shim has moved — or stop, with this exit code. */
export type Drained = { ok: true; after: Effect.Effect<void, unknown> } | { ok: false; code: number }

export interface AppFacts {
  slug: string
  owner: string
  organisation: boolean
  installations: number
  repositories: number
  /**
   * Where the private key was read from: a file, or a variable together with the
   * env files that set it — none where only the environment carries it.
   */
  key: { path: string } | { variable: string; files: string[] }
}

/** Everything these commands reach outside themselves. Replaceable, so a test needs no database, network or GitHub. */
export interface World {
  env: NodeJS.ProcessEnv
  /** The file this process was started from — `versions/<v>/lingtai` when installed. */
  self: string
  fetch: typeof fetch
  log: (line: string) => void
  /** One yes-or-no question. False when there is nobody to ask. */
  ask: (question: string) => Effect.Effect<boolean, unknown>
  /** Processes whose command line names one of `paths`, or whose working directory is under one, other than this one. */
  running: (paths: readonly string[]) => { pid: number; command: string }[]
  /**
   * Who holds the conductor lock — null where nothing does, and **asked whether
   * or not a log is configured**: the lock is a file under `~/.lingtai/locks/`
   * since #193, so it reads with no database at all. A daemon started from a
   * checkout names nothing under `~/.lingtai`, and still runs its agents there.
   *
   * A read that fails throws, and is never a null (`daemon/src/lock.ts`).
   */
  conducting: () => Effect.Effect<string | null, unknown>
  /** Drain whatever conducts before the shim moves. `despiteDoctor` waives a red doctor and nothing else. */
  drain: (reason: string, despiteDoctor: boolean) => Effect.Effect<Drained, unknown>
  /** The GitHub App this machine is configured with, asked before anything is removed. */
  app: () => Effect.Effect<AppFacts | null | { unread: string }, unknown>
  /**
   * **Where this machine's log is**, so an uninstall can say what it is about
   * to destroy and what it is leaving behind.
   *
   * This was `logConfigured(): boolean`, which meant *is Postgres configured* —
   * the same set of machines as *has a log* only until #179 landed a store that
   * is a file. On a machine that wrote `store: sqlite` it answered `false`, and
   * `uninstall` suppressed the one line it prints about the log rather than
   * warning that the `rmSync` two lines above was about to take it
   * ([#214](https://github.com/steven-zhc/lingtai/issues/214)). 0051's
   * §Uninstall argues that *what an uninstall cannot delete matters more than
   * what it can*; that was the reverse of it, in the one command where it costs
   * the log.
   */
  logWhere: () => LogLocation
}

/**
 * Where a machine's log lives, in the only three shapes that change what
 * `lingtai uninstall` must say.
 *
 * Not `Store`: which engine it is, is `storeChoice`'s answer and not this
 * command's question. What this command needs to know is whether the log is
 * **inside what is about to be removed**.
 */
export type LogLocation =
  /**
   * A server somewhere else. Removing `~/.lingtai` does not touch it.
   *
   * `named` is how that database can still be named **once the removal has
   * happened**, and it is carried rather than written into the sentence
   * because the two machines answer differently: a URL that was exported is
   * still exported afterwards, and a URL that was in the `config.yml` this
   * command deletes is not named by anything afterwards unless this line
   * quotes it ([#214](https://github.com/steven-zhc/lingtai/issues/214)). It
   * is a noun phrase — *LINGTAI_DATABASE_URL names*, *at postgresql://…* —
   * because the sentence around it is one sentence either way.
   */
  | { kind: 'elsewhere'; named: string }
  /**
   * A file under `~/.lingtai` **that is there**. It goes with the directory,
   * and there is no copy.
   *
   * `alsoElsewhere` is the machine that has both: one that recorded into this
   * file and has since been pointed at Postgres, usually by exporting
   * `LINGTAI_DATABASE_URL` (0056 §3). Both sentences are then true and neither
   * may be said in the other's words — the file is destroyed *and* a database
   * survives, and 0055 §3 is why the surviving one holds none of what the file
   * held ([#214](https://github.com/steven-zhc/lingtai/issues/214)).
   */
  | { kind: 'file'; path: string; alsoElsewhere: boolean }
  /** No log is there to say anything about: nothing configured, or a store chosen and never opened. */
  | { kind: 'none' }

// ------------------------------------------------------------- versions --

/**
 * `macos-arm64` and the rest — `lingtai version`'s own name for a platform —
 * or the sentence that refuses this machine by name.
 */
export function installPlatform(
  os: string = process.platform,
  arch: string = process.arch,
): string | { refused: string } {
  const o = os === 'darwin' || os === 'Darwin' ? 'darwin' : os === 'linux' || os === 'Linux' ? 'linux' : null
  const a =
    arch === 'arm64' || arch === 'aarch64'
      ? 'arm64'
      : arch === 'x64' || arch === 'x86_64' || arch === 'amd64'
        ? 'x64'
        : null
  if (o === null || a === null) {
    return {
      refused:
        `no Lingtai is built for ${os} ${arch} — only ${PLATFORMS.join(', ')}. ` +
        `Nothing was installed rather than something that will not run`,
    }
  }
  return platformName(o, a)
}

/**
 * Semver's order, without the build metadata nobody here writes: `1.0.0-rc.2` <
 * `1.0.0-rc.10` < `1.0.0` < `1.0.10`. A prerelease compares field by field, a
 * numeric field as a number and below any that is not, and fewer fields first.
 */
export function compareVersions(a: string, b: string): number {
  const split = (v: string): [string, string | undefined] => {
    const dash = v.indexOf('-')
    return dash === -1 ? [v, undefined] : [v.slice(0, dash), v.slice(dash + 1)]
  }
  const [coreA, preA] = split(a)
  const [coreB, preB] = split(b)
  const na = coreA.split('.').map(Number)
  const nb = coreB.split('.').map(Number)
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (na[i] ?? 0) - (nb[i] ?? 0)
    if (d !== 0) return d
  }
  if (preA === undefined || preB === undefined) return preA === preB ? 0 : preA === undefined ? 1 : -1
  const fa = preA.split('.')
  const fb = preB.split('.')
  for (let i = 0; i < Math.min(fa.length, fb.length); i++) {
    const x = fa[i]!
    const y = fb[i]!
    if (x === y) continue
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) return Number(x) - Number(y)
    if (xn !== yn) return xn ? -1 : 1
    return x < y ? -1 : 1
  }
  return fa.length - fb.length
}

/** The version directory this process runs from, or null for a checkout. */
export function installedVersion(self: string, paths: Paths): string | null {
  if (!existsSync(paths.versions)) return null
  const dir = dirname(realpath(self))
  return dirname(dir) === realpath(paths.versions) ? basename(dir) : null
}

/** Every complete version under `versions/`, oldest first. A `.partial` directory is not one. */
export function installedVersions(paths: Paths): string[] {
  if (!existsSync(paths.versions)) return []
  return readdirSync(paths.versions)
    .filter((name) => !name.startsWith('.') && existsSync(join(paths.versions, name, 'lingtai')))
    .sort(compareVersions)
}

/**
 * The version the shim points at: null where there is no shim, and a refusal
 * where there is one that is not Lingtai's to move.
 */
export function shimVersion(paths: Paths): string | null | { refused: string } {
  let stat
  try {
    stat = lstatSync(paths.shim)
  } catch {
    return null
  }
  if (!stat.isSymbolicLink()) {
    return {
      refused: `${paths.shim} is a file and not a link into ${paths.versions} — not Lingtai's to replace. Move it and run this again`,
    }
  }
  const target = resolve(dirname(paths.shim), readlinkSync(paths.shim))
  const dir = dirname(target)
  if (dirname(dir) !== paths.versions && (!existsSync(paths.versions) || dirname(dir) !== realpath(paths.versions))) {
    return {
      refused: `${paths.shim} resolves to ${target}, which is not under ${paths.versions} — not Lingtai's to replace. Move it and run this again`,
    }
  }
  return basename(dir)
}

/**
 * Point the shim at a version, atomically: a new link beside it, renamed over
 * it. A command started between the two sees one version or the other, never
 * no `lingtai`.
 */
export function pointShim(paths: Paths, version: string): void {
  mkdirSync(dirname(paths.shim), { recursive: true })
  const next = `${paths.shim}.${process.pid}.new`
  rmSync(next, { force: true })
  symlinkSync(join(paths.versions, version, 'lingtai'), next)
  renameSync(next, paths.shim)
}

/**
 * `<dir>/lingtai version`, and whether it said the version it is filed under —
 * `lingtai 1.0.1 macos-arm64 (binary, node v26.5.0)`, whose second word is it.
 */
export function versionRuns(dir: string, version: string): { ok: true } | { ok: false; said: string } {
  const ran = spawnSync(join(dir, 'lingtai'), ['version'], { encoding: 'utf8', timeout: 30_000 })
  const said = `${ran.stdout ?? ''}${ran.stderr ?? ''}${ran.error ? ran.error.message : ''}`.trim()
  const [word, named] = (ran.stdout ?? '').trim().split(/\s+/)
  return ran.status === 0 && word === 'lingtai' && named === version ? { ok: true } : { ok: false, said }
}

// --------------------------------------------------------------- releases --

export interface Release {
  version: string
  assets: { name: string; url: string }[]
}

/** The newest release, from the GitHub Releases API — the one outbound request. */
export const newestRelease = (
  world: Pick<World, 'fetch' | 'env' | 'self'>,
  timeoutMs = 30_000,
): Effect.Effect<Release, unknown> =>
  Effect.gen(function* () {
    const api = world.env['LINGTAI_RELEASES_API'] ?? RELEASES_API
    const res = yield* lift(() =>
      world.fetch(`${api}/latest`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': `lingtai/${workspace.version}` },
        signal: AbortSignal.timeout(timeoutMs),
      }),
    )
    if (!res.ok) return yield* Effect.fail(new Error(`${api}/latest answered ${res.status}`))
    const body = (yield* lift(() => res.json())) as {
      tag_name?: string
      assets?: { name: string; browser_download_url: string }[]
    }
    if (!body.tag_name) return yield* Effect.fail(new Error(`${api}/latest named no tag`))
    return {
      version: body.tag_name.replace(/^v/, ''),
      assets: (body.assets ?? []).map((a) => ({ name: a.name, url: a.browser_download_url })),
    }
  })

/**
 * A failure of any kind — typed or defect, an `Error` or whatever was thrown — settled into a value a person can
 * read; an interruption passes. What a `try { await … } catch` was. The outcome is tagged, so a rejection that is
 * not an `Error` (or is `null`) is still a failure and never a success.
 */
type Settled<A> = { ok: true; value: A } | { ok: false; error: Error }
const settle = <A>(self: Effect.Effect<A, unknown>): Effect.Effect<Settled<A>, unknown> =>
  Effect.matchCauseEffect(self, {
    onSuccess: (value) => Effect.succeed<Settled<A>>({ ok: true, value }),
    onFailure: (cause) => {
      if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause)
      const thrown = Cause.squash(cause)
      return Effect.succeed<Settled<A>>({
        ok: false,
        error: thrown instanceof Error ? thrown : new Error(String(thrown)),
      })
    },
  })

/** `<hex>  <name>` per line, as `shasum -a 256` and `sha256sum` both write. */
export function parseChecksums(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split('\n')) {
    const m = line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i)
    if (m) out.set(m[2]!, m[1]!.toLowerCase())
  }
  return out
}

const download = (world: Pick<World, 'fetch'>, url: string): Effect.Effect<Buffer, unknown> =>
  Effect.gen(function* () {
    const res = yield* lift(() => world.fetch(url, { signal: AbortSignal.timeout(600_000) }))
    if (!res.ok) return yield* Effect.fail(new Error(`${url} answered ${res.status}`))
    return Buffer.from(yield* lift(() => res.arrayBuffer()))
  })

/**
 * Fetch this platform's binary and the board, **check both against `SHA256SUMS`
 * before a byte of either is unpacked**, and unpack them into `versions/<v>/`.
 *
 * Into a `versions/.<v>.partial-*` of its own first, then renamed: a directory
 * named for a version is always a whole one, and two unpacks at once never
 * share a staging directory. One already there is left exactly as it is — a
 * process may be running from it, and an unpack that finds another got there
 * first uses that one.
 */
export const unpackRelease = (
  world: Pick<World, 'fetch' | 'log'>,
  paths: Paths,
  release: Release,
  platform: string,
): Effect.Effect<'unpacked' | 'present', unknown> =>
  Effect.gen(function* () {
    const dir = join(paths.versions, release.version)
    if (existsSync(join(dir, 'lingtai'))) return 'present'

    const names = [artifactName(platform), BOARD]
    const sums = release.assets.find((a) => a.name === CHECKSUMS)
    if (!sums)
      throw new Error(`release ${release.version} has no ${CHECKSUMS}, so nothing in it can be checked — not installed`)
    for (const name of names) {
      if (!release.assets.some((a) => a.name === name)) throw new Error(`release ${release.version} has no ${name}`)
    }

    world.log(paint.muted(`fetching ${names.join(' and ')}`))
    const expected = parseChecksums((yield* download(world, sums.url)).toString('utf8'))
    const fetched = new Map<string, Buffer>()
    for (const name of names) {
      const want = expected.get(name)
      if (!want) throw new Error(`${CHECKSUMS} for ${release.version} does not list ${name} — not installed`)
      const bytes = yield* download(world, release.assets.find((a) => a.name === name)!.url)
      const actual = createHash('sha256').update(bytes).digest('hex')
      if (actual !== want) {
        throw new Error(`${name} does not match its checksum — expected ${want}, got ${actual}. Nothing was unpacked`)
      }
      fetched.set(name, bytes)
    }

    mkdirSync(paths.versions, { recursive: true })
    const scratch = mkdtempSync(join(tmpdir(), 'lingtai-upgrade-'))
    const partial = mkdtempSync(join(paths.versions, `.${release.version}.partial-`))
    return yield* Effect.sync((): 'unpacked' | 'present' => {
      for (const [name, bytes] of fetched) {
        const tarball = join(scratch, name)
        writeFileSync(tarball, bytes)
        const tar = spawnSync('tar', ['-xzf', tarball, '-C', partial], { encoding: 'utf8' })
        if (tar.status !== 0) throw new Error(`tar could not unpack ${name}: ${tar.stderr.trim()}`)
      }
      const runs = versionRuns(partial, release.version)
      if (!runs.ok) {
        throw new Error(
          `the unpacked lingtai does not run here as ${release.version}, so it was not installed — it said: ${runs.said || 'nothing'}`,
        )
      }
      try {
        renameSync(partial, dir)
      } catch (err) {
        // Another unpack renamed its whole directory into place first.
        if (existsSync(join(dir, 'lingtai'))) return 'present'
        throw err
      }
      return 'unpacked'
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(partial, { recursive: true, force: true })
          rmSync(scratch, { recursive: true, force: true })
        }),
      ),
    )
  })

// --------------------------------------------------------------- commands --

function refuse(world: Pick<World, 'log'>, line: string, code = 1): number {
  world.log(`${symbol.fail()} ${line}`)
  return code
}

/** The line after a drain that stopped the upgrade: plain, since the drain has already said why. */
export const shimStillRuns = (pointed: string): string =>
  `the shim still runs ${pointed}. lingtai upgrade again picks up where this stopped`

/** The close of a successful upgrade: what is kept, then the one command to run (0121 §5). */
export const upgradedClose = (paths: Pick<ReturnType<typeof installPaths>, 'versions'>, pointed: string): string[] => [
  paint.muted(`${join(paths.versions, pointed)} is kept: lingtai rollback returns to it. Nothing was started`),
  renderNextColon('lingtai start'),
]

const STOPS_A_DAEMON = 'it stops a daemon after its attempt; run lingtai uninstall again after it'

/** The refusal when something runs from what would be removed: the sentence, the processes as a table, then the one command (0121 §5). */
export const runningRefusal = (
  running: readonly { pid: number | string; command: string }[],
  columns?: number,
): string[] => [
  `${symbol.fail()} not uninstalling — these are running from what would be removed:`,
  ...under(
    table(
      ['PID', 'COMMAND'],
      running.map((p) => [paint.muted(String(p.pid)), p.command]),
      { columns: columns === undefined ? undefined : columns - 2 },
    ),
  ),
  paint.muted(STOPS_A_DAEMON),
  renderNextColon('lingtai shutdown'),
]

/** The refusal when a daemon holds the conductor lock. */
export const lockHolderRefusal = (holder: string, home: string): string[] => [
  `${symbol.fail()} not uninstalling — ${holder} holds the conductor lock, and its worktrees, recipe and run logs are under ${home}`,
  paint.muted(STOPS_A_DAEMON),
  renderNextColon('lingtai shutdown'),
]

type AppLeft = AppFacts | null | { unread: string }
type LogWhere = ReturnType<World['logWhere']>

/** What is left after the removal, as one key/value block: the App, its key, the log. `keyKept` is read before the removal. */
export const leftBehind = (app: AppLeft, keyKept: boolean, where: LogWhere, home: string): string[] => {
  const pairs: [string, string][] = []
  if (app === null) {
    pairs.push(['app', 'none configured here'])
  } else if ('unread' in app) {
    pairs.push(['app', `could not be asked (${app.unread}) — it may still exist and be installed on your repositories`])
    pairs.push(['remove at', 'https://github.com/settings/apps'])
  } else {
    pairs.push([
      'app',
      `${app.slug} — still installed on ${app.repositories} ${app.repositories === 1 ? 'repository' : 'repositories'} ` +
        `(${app.installations} ${app.installations === 1 ? 'installation' : 'installations'})`,
    ])
    pairs.push([
      'remove at',
      app.organisation
        ? `https://github.com/organizations/${app.owner}/settings/apps/${app.slug}`
        : `https://github.com/settings/apps/${app.slug}`,
    ])
    pairs.push([
      'key',
      'path' in app.key
        ? keyKept
          ? `${app.key.path} — was not under ${home} and is still there`
          : 'gone and cannot be recovered — if you reinstall, create a new App'
        : keyKept
          ? `in ${app.key.variable}${app.key.files.length > 0 ? ` in ${app.key.files.join(', ')}` : ' in your environment'}, which nothing here removed`
          : `was in ${app.key.variable} in ${app.key.files.join(', ')}, which is gone — unless your shell exports ${app.key.variable} too, if you reinstall, create a new App`,
    ])
  }
  if (where.kind === 'elsewhere') {
    // `where.named` and not `LINGTAI_DATABASE_URL`: on a machine whose URL was
    // only in the `config.yml` the `rmSync` just took, that variable was never
    // set, and a line naming it would point at nothing (#214).
    pairs.push(['log', `${where.named} — not under ~/.lingtai, untouched; its tables are yours to drop`])
  } else if (where.kind === 'file') {
    pairs.push(['log', `${where.path} — removed, cannot be recovered`])
    // Never *the log is not under ~/.lingtai*: one was, and it is gone. What
    // survives is a different log rather than the same one elsewhere (0055 §3).
    if (where.alsoElsewhere) {
      pairs.push([
        'database',
        'the Postgres database this machine reads is untouched, and its tables are yours to drop',
      ])
    }
  }
  return [section('left behind', keyValues(pairs))]
}

/**
 * `lingtai upgrade`: the newest release, unpacked beside this one; the conductor
 * drained; then the shim moved.
 *
 * **Everything that can fail without stopping anything goes first** — the
 * question, the download, the checksum, and whether the new version runs at all
 * — so a refusal leaves the system as it was, 0042's order. The drain comes
 * before the switch, and the start is left to the person: this command has no
 * terminal to hold a daemon in.
 */
export const upgrade = (
  options: { despiteDoctor: boolean },
  world: World,
  /** The form of this process; a test passes `binary` because `isSea()` is false under vitest. */
  build: Pick<ReturnType<typeof versionFacts>, 'lingtai' | 'form'> = versionFacts(),
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    world.log(heading('upgrade'))
    const paths = installPaths(world.env)
    const current = installedVersion(world.self, paths)
    if (current === null && build.form === 'binary') {
      return refuse(
        world,
        `this lingtai runs from ${dirname(world.self)}, and LINGTAI_HOME names ${paths.versions} — upgrade moves the shim under that home, so unset LINGTAI_HOME or set it to the home this lingtai was installed under, and nothing was fetched`,
      )
    }
    if (current === null) {
      return refuse(
        world,
        `this lingtai is not under ${paths.versions} — a checkout upgrades with git pull and lingtai restart, and nothing was fetched`,
      )
    }
    const shim = shimVersion(paths)
    if (typeof shim === 'object' && shim !== null) return refuse(world, `not upgrading: ${shim.refused}`)

    const platform = installPlatform()
    if (typeof platform !== 'string') return refuse(world, `not upgrading: ${platform.refused}`)

    const asked = yield* settle(newestRelease(world))
    if (!asked.ok) {
      return refuse(
        world,
        `could not ask GitHub Releases which version is newest — ${asked.error.message}. Nothing changed`,
      )
    }
    const release = asked.value
    const pointed = shim ?? current
    if (compareVersions(release.version, pointed) <= 0) {
      world.log(
        `${symbol.pass()} ${paint.pass(`lingtai ${pointed} is current — the newest release is ${release.version}. Nothing changed`)}`,
      )
      return 0
    }

    const settled = yield* settle(unpackRelease(world, paths, release, platform))
    if (!settled.ok) return refuse(world, `not upgrading: ${settled.error.message}`)
    const unpacked = settled.value
    world.log(
      unpacked === 'present'
        ? paint.muted(
            `${release.version} is already unpacked in ${join(paths.versions, release.version)} — used as it is`,
          )
        : `unpacked ${release.version} into ${join(paths.versions, release.version)}, checksum verified`,
    )

    const drained = yield* world.drain(`upgrading ${pointed} to ${release.version}`, options.despiteDoctor)
    if (!drained.ok) {
      world.log(shimStillRuns(pointed))
      return drained.code
    }

    pointShim(paths, release.version)
    yield* drained.after
    world.log(`${symbol.pass()} ${paint.pass(`${paths.shim} now runs ${release.version} (was ${pointed})`)}`)
    for (const line of upgradedClose(paths, pointed)) world.log(line)
    return 0
  })

/** `lingtai rollback [<version>]`: the shim, pointed at an older directory. Nothing is fetched and nothing removed. */
export function rollback(options: { version?: string | undefined }, world: World): number {
  world.log(heading('rollback'))
  const paths = installPaths(world.env)
  const shim = shimVersion(paths)
  if (shim === null) return refuse(world, `there is no ${paths.shim} to move — nothing is installed here`)
  if (typeof shim === 'object') return refuse(world, `not rolling back: ${shim.refused}`)

  const versions = installedVersions(paths)
  const target = options.version ?? versions.filter((v) => compareVersions(v, shim) < 0).at(-1)
  if (target === undefined) {
    return refuse(
      world,
      `nothing older than ${shim} is under ${paths.versions} — installed: ${versions.join(', ') || 'none'}`,
    )
  }
  if (!versions.includes(target)) {
    return refuse(world, `${target} is not under ${paths.versions} — installed: ${versions.join(', ') || 'none'}`)
  }
  if (target === shim) {
    world.log(`${symbol.pass()} ${paint.pass(`${paths.shim} already runs ${target}. Nothing changed`)}`)
    return 0
  }
  const runs = versionRuns(join(paths.versions, target), target)
  if (!runs.ok) return refuse(world, `not rolling back: ${target} does not run — it said: ${runs.said || 'nothing'}`)

  pointShim(paths, target)
  for (const line of rolledBack(paths.shim, shim, target)) world.log(line)
  return 0
}

/** The lines `rollback` closes on: the `✓`, one true sentence, then the closing `next:` (0121 §1). */
export function rolledBack(shimPath: string, shim: string, target: string): string[] {
  return [
    `${symbol.pass()} ${paint.pass(`${shimPath} runs ${target} again (was ${shim})`)}`,
    paint.muted(`a daemon started from ${shim} keeps running it until it is stopped and started again`),
    '',
    renderNextColon('lingtai shutdown, then lingtai start'),
  ]
}

/**
 * `lingtai uninstall`: asks once, removes everything under `~/.lingtai` and the
 * shim, and then names what it could not remove.
 *
 * **What an uninstall cannot delete matters more than what it can.** The App is
 * asked about *before* anything goes, because its private key may be among what
 * goes, and after that nothing can ask GitHub anything as the App.
 */
export const uninstall = (
  options: { yes: boolean; nothingConducts: boolean; columns?: number | undefined },
  world: World,
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    world.log(heading('uninstall'))
    const paths = installPaths(world.env)
    const user = world.env['HOME'] ?? homedir()
    if (resolve(paths.home) === resolve(user) || resolve(paths.home) === sep) {
      return refuse(
        world,
        `not uninstalling: LINGTAI_HOME is ${paths.home}, and removing everything under it is not something to do by accident`,
      )
    }
    const shim = shimVersion(paths)
    const ownShim = typeof shim === 'string'
    if (!existsSync(paths.home) && !ownShim) {
      world.log(`${symbol.pass()} nothing is installed: there is no ${paths.home} and no ${paths.shim}`)
      return 0
    }

    // The rule the layout rests on: nothing is removed while a process runs from
    // it. A daemon started through the shim names the shim, not the directory, and
    // an agent in `worktrees/` may name neither but works in it — so the shim, and
    // anything under the home by command line or working directory, are looked for.
    const running = world.running([paths.home + sep, paths.shim])
    if (running.length > 0) {
      for (const line of runningRefusal(running, options.columns)) world.log(line)
      return 1
    }
    // A daemon from a checkout is none of those, and its agents' worktrees,
    // recipes and run logs are here all the same. The lock says it conducts —
    // and it is a file under `<home>/locks` (#193), so it is asked and answered
    // on a machine with no log configured at all. That is why there is no second
    // question below about a lock nobody could ask: this one is the question.
    let holder: string | null
    const asked = yield* settle(world.conducting())
    if (!asked.ok) {
      const err = asked.error
      // A read that failed is not a no (`daemon/src/lock.ts`), and nothing an
      // operator can set makes an unreadable file readable — so the remedy
      // offered is the one that works: fix the file, or answer for it.
      if (!options.nothingConducts) {
        return refuse(
          world,
          `not uninstalling: the conductor lock under ${join(paths.home, 'locks')} could not be read ` +
            `(${(err as Error).message}), so whether anything conducts went unanswered — a daemon's worktrees, ` +
            `recipe and run logs are under ${paths.home}. Make that readable, or --nothing-conducts answers for it, once you know`,
        )
      }
      holder = null
    } else holder = asked.value
    if (holder !== null) {
      for (const line of lockHolderRefusal(holder, paths.home)) world.log(line)
      return 1
    }
    // Whether the log this copy reads survives the removal — read before
    // anything goes, because on a machine whose store is a file the answer is
    // *no* and that has to be said before the question, not after the `rmSync`.
    const where = world.logWhere()

    const appAsked = yield* settle(world.app())
    const app = appAsked.ok ? appAsked.value : { unread: appAsked.error.message }

    const what = ownShim ? `everything under ${paths.home}, and ${paths.shim}` : `everything under ${paths.home}`
    // **Before the question, and before `--yes` can answer it.** On a machine
    // whose store is a file the log is inside `what`, and "this cannot be undone"
    // is a sentence about a directory unless somebody says which file it is.
    //
    // A machine reading Postgres with that file still sitting there gets the
    // warning too, and it is the one that most needs it: what the removal takes
    // is every event recorded before the switch, which the database it reads now
    // never held (#214).
    if (where.kind === 'file') {
      world.log(
        where.alsoElsewhere
          ? `The event log ${where.path} is under ${paths.home} and the removal takes it: this machine reads a ` +
              `Postgres database now, and every event in that file was recorded before it did. ${SQLITE_MACHINE}`
          : `The event log is ${where.path}, which is under ${paths.home}: removing it destroys every event this ` +
              `machine recorded, and it cannot be recovered. ${SQLITE_MACHINE}`,
      )
    }
    if (!options.yes && !(yield* world.ask(`Remove ${what}? This cannot be undone. [y/N] `))) {
      world.log('nothing was removed')
      return 1
    }

    // Decided before the removal, while the path it compares with still exists.
    const keyKept =
      app !== null &&
      !('unread' in app) &&
      ('path' in app.key ? !isUnder(app.key.path, paths.home) : !app.key.files.some((f) => isUnder(f, paths.home)))

    rmSync(paths.home, { recursive: true, force: true })
    if (ownShim) unlinkSync(paths.shim)
    world.log(`${symbol.pass()} Removed ${what}.`)
    for (const line of leftBehind(app, keyKept, where, paths.home)) world.log(line)
    return 0
  })

// ---------------------------------------------------------------- doctor --

/** What `releaseCheck` says of the installed version against GitHub's answer, or against its failure. */
export function releaseRow(
  current: string,
  newest: { version: string } | Error,
): { name: string; status: 'ok' | 'warn'; detail: string; title?: string; fix?: string } {
  const name = 'release: newest'
  if (newest instanceof Error) {
    return {
      name,
      status: 'warn',
      title: 'GitHub could not be reached to look for a newer release',
      fix: 'lingtai upgrade',
      detail: `running ${current}, and GitHub Releases could not be asked\n${newest.message}`,
    }
  }
  return compareVersions(newest.version, current) > 0
    ? {
        name,
        status: 'warn',
        title: 'a newer release is out',
        fix: 'lingtai upgrade',
        detail: `running ${current}, and ${newest.version} is out`,
      }
    : { name, status: 'ok', detail: `running ${current}, the newest release` }
}

/** `lingtai doctor`'s row: whether a newer release exists. Asked only of an installed copy. */
export const releaseCheck = (
  world: Pick<World, 'fetch' | 'env' | 'self'>,
  /** A binary's version is the one compiled into it, wherever the file sits; a test passes `binary`. */
  build: Pick<ReturnType<typeof versionFacts>, 'lingtai' | 'form'> = versionFacts(),
): Effect.Effect<
  { name: string; status: 'ok' | 'warn' | 'skip'; detail: string; title?: string; fix?: string },
  unknown
> =>
  Effect.gen(function* () {
    const paths = installPaths(world.env)
    const current = build.form === 'binary' ? build.lingtai : installedVersion(world.self, paths)
    if (current === null) {
      return {
        name: 'release: newest',
        status: 'skip',
        detail: 'a checkout, not an installed copy — git pull is its upgrade, and GitHub was not asked',
      }
    }
    const newest = yield* settle(newestRelease(world, 5_000))
    return newest.ok ? releaseRow(current, newest.value) : releaseRow(current, newest.error)
  })

// ------------------------------------------------------------------ live --

/**
 * `ps`, filtered to command lines naming one of `needles` or working
 * directories under one, without this process or the shell that started it.
 */
export function runningFrom(needles: readonly string[]): { pid: number; command: string }[] {
  const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
  if (ps.status !== 0) throw new Error(`ps could not list processes: ${ps.stderr.trim()}`)
  const dirs = needles.filter((n) => n.endsWith(sep)).flatMap((n) => [n, realpath(n) + sep])
  const cwds = workingDirectories()
  return ps.stdout
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.*)$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ pid: Number(m[1]), command: m[2]! }))
    .filter((p) => p.pid !== process.pid && p.pid !== process.ppid)
    .filter((p) => {
      const cwd = cwds.get(p.pid)
      return (
        needles.some((n) => p.command.includes(n)) || (cwd !== undefined && dirs.some((d) => (cwd + sep).startsWith(d)))
      )
    })
}

/** Every process's working directory this user may read: `/proc` on Linux, `lsof` elsewhere. */
function workingDirectories(): Map<number, string> {
  const out = new Map<number, string>()
  if (existsSync('/proc/self/cwd')) {
    for (const name of readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue
      try {
        out.set(Number(name), readlinkSync(`/proc/${name}/cwd`))
      } catch {
        // Gone, or not ours to read.
      }
    }
    return out
  }
  const lsof = spawnSync('lsof', ['-w', '-a', '-d', 'cwd', '-F', 'pn'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (lsof.error) throw new Error(`lsof could not list working directories: ${lsof.error.message}`)
  let pid = 0
  for (const line of lsof.stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid > 0) out.set(pid, line.slice(1))
  }
  return out
}

/**
 * The real path, through its longest existing prefix — so a file that is not
 * there compares with its directory as that directory really is (`/var` is
 * `/private/var` on macOS).
 */
function realpath(path: string): string {
  const full = resolve(path)
  try {
    return realpathSync(full)
  } catch {
    const up = dirname(full)
    return up === full ? full : join(realpath(up), basename(full))
  }
}

function isUnder(path: string, dir: string): boolean {
  const p = realpath(path)
  const d = realpath(dir)
  return p === d || p.startsWith(d + sep)
}
