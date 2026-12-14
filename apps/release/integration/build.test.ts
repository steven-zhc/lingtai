import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { EXAMPLE_TEMPLATE } from '../../../packages/recipe/src/example-template.ts'
import { probeSeaBuild } from '../../cli/src/sea-build.ts'
import { platformName } from '../../cli/src/version.ts'
import { WRITE_SEED_SKILL } from '../../cli/src/write-seed-skill.ts'
import { buildBinary } from '../src/binary.ts'
import { strayPaths } from '../src/board-output.ts'
import { buildRelease, layout, nativeFiles } from '../src/build.ts'

/**
 * `pnpm build`, built and then run (#183).
 *
 * A build that produces files nobody started is not proven, so the board here
 * is started the way it ships: `node lingtai.cjs board`, a CommonJS file
 * reaching an ESM `server.js` through `import()`. Asserting that the path
 * exists would pass on a bundle whose `import()` esbuild had rewritten into a
 * `require()` that throws `ERR_REQUIRE_ESM`.
 *
 * Built twice, because "reproducible" is a comparison and one build has nothing
 * to compare with.
 *
 * Then the binary (#185), run the same way: a binary nobody executed is not a
 * binary that works, and CI runs this file on each of the four platforms. It
 * needs a Node whose `--build-sea` actually works — not just a version at or
 * above 25.5, since Homebrew's own 26.7.0 ships with that compiled out (#212)
 * — so `probeSeaBuild` decides, and those tests are skipped and say what this
 * Node said when it cannot.
 *
 * Then `install.sh` over that binary, packed as a tag publishes it (#184): the
 * installed copy is the one that has to serve the board, after the shim has
 * moved forward and back.
 */
const work = mkdtempSync(join(tmpdir(), 'lingtai-release-'))
const first = join(work, 'first')
const second = join(work, 'second')
const boards: ChildProcess[] = []
const sea = probeSeaBuild()
/**
 * Skip only on a *measured* incapacity — `disabled` or `unsupported`, the two
 * strings #212 found on real Node builds. `failed` is the probe's own
 * trouble (a spawn error, the 30s timeout, a full or unwritable `tmpdir`),
 * indistinguishable from a transient fault rather than this Node's actual
 * capability — skipping on it would let a loaded runner silently drop these
 * four tests and still exit 0. Let those run; `buildBinary` then fails for
 * the same real reason, which is a red the job notices rather than a skip it
 * does not.
 */
const seaIncapable = !sea.can && sea.why !== 'failed'
const seaSkipReason = sea.can ? '' : sea.said

beforeAll(async () => {
  // The URL is in `.env.local` beside the build and nowhere else, as it is in a
  // checkout that ran `pnpm build`: the bundle — and the binary — have to find
  // the file themselves. Refused at once: the setup page renders without the
  // log, and nothing here may reach the operator's or the test database.
  writeFileSync(join(work, '.env.local'), 'LINGTAI_DATABASE_URL=postgres://127.0.0.1:1/none\n')
  await buildRelease({ out: first })
  await buildRelease({ out: second })
})

afterAll(() => {
  for (const board of boards) board.kill()
  rmSync(work, { recursive: true, force: true })
})

describe('pnpm build', () => {
  it('writes the CLI and everything a pass reads beside it', () => {
    expect(readdirSync(first).sort()).toEqual([
      'apps',
      'board',
      'lingtai.cjs',
      'node_modules',
      'package.json',
      'packages',
      'prompts',
      'vendor',
    ])
    expect(existsSync(join(first, 'board', 'apps', 'board', 'server.js'))).toBe(true)
    const hook = join(first, 'packages', 'hook', 'bin', 'lingtai-hook')
    expect(existsSync(hook)).toBe(true)
    expect(spawnSync(hook, [], { encoding: 'utf8' }).status).toBe(2)
    expect(existsSync(join(first, WRITE_SEED_SKILL))).toBe(true)
    expect(existsSync(join(first, EXAMPLE_TEMPLATE))).toBe(true)
    expect(existsSync(join(first, 'prompts', 'ticket.md'))).toBe(true)
    expect(readFileSync(join(first, 'board', 'prompts', 'ticket.md'))).toEqual(
      readFileSync(join(first, 'prompts', 'ticket.md')),
    )

    const pkg = JSON.parse(readFileSync(join(first, 'package.json'), 'utf8'))
    expect(pkg.private).toBeUndefined()
    expect(pkg.bin).toEqual({ lingtai: 'lingtai.cjs' })
  })

  // A sandboxed run's worktree is under the read-denied `~/.lingtai`. A Bun program compiled with `.env`
  // autoload starts with an empty `process.env` when a directory above its working directory cannot be
  // listed, so the hook saw no socket and refused every call of every sandboxed run on macOS.
  it.runIf(process.platform === 'darwin')(
    'reads its own variables when a directory above its working directory cannot be listed',
    () => {
      const hook = join(first, 'packages', 'hook', 'bin', 'lingtai-hook')
      const above = join(realpathSync(work), 'denied')
      const cwd = join(above, 'worktree')
      mkdirSync(cwd, { recursive: true })
      const profile = `(version 1)\n(allow default)\n(deny file-read-data (literal "${above}"))\n`
      const ran = spawnSync('sandbox-exec', ['-p', profile, hook], {
        cwd,
        input: '',
        encoding: 'utf8',
        env: { PATH: process.env['PATH'], LINGTAI_HOOK_SOCKET: join(work, 'absent.sock'), LINGTAI_HOOK_RUN_ID: 'r' },
      })
      expect(ran.status).toBe(2)
      expect(ran.stderr).not.toContain('are not set')
      expect(ran.stderr).toContain('absent.sock')
    },
  )

  it('leaves no native file in the board, so it is the same on every platform', () => {
    expect(nativeFiles(join(first, 'board'))).toEqual([])
  })

  it('leaves no source, test or .DS_Store of the board in it', () => {
    expect(strayPaths(layout(join(first, 'board')))).toEqual([])
  })

  it('gives the same layout on a second build', () => {
    expect(layout(second)).toEqual(layout(first))
  })

  it('serves a page from the built board, started by the bundled CLI', async () => {
    await servesAPage(process.execPath, [join(first, 'lingtai.cjs')])
  })

  it('lists the events it was built with, offline', () => {
    const run = spawnSync(process.execPath, [join(first, 'lingtai.cjs'), 'events', '--json'], {
      cwd: work,
      env: { ...childEnv(), HOME: '/nonexistent' },
      encoding: 'utf8',
    })
    expect(run.status, run.stderr).toBe(0)
    const committed = JSON.parse(readFileSync(join(import.meta.dirname, '../../../doc/events.json'), 'utf8'))
    const { version: _v, command: _c, ...rest } = JSON.parse(run.stdout)
    expect(rest).toEqual(committed)
  })

  it('starts a pass from the bundled CLI without refusing its runtime assets', async () => {
    await startsEmptyPass(process.execPath, [join(first, 'lingtai.cjs')])
  })
})

describe(`pnpm binary${seaIncapable ? ` (skipped: ${seaSkipReason})` : ''}`, () => {
  it.runIf(!seaIncapable)('builds one executable beside the board, which reports its version and platform', () => {
    const binary = buildBinary({ dist: first })
    expect(binary).toBe(join(first, 'lingtai'))

    const version = spawnSync(binary, ['version'], { cwd: work, env: childEnv(), encoding: 'utf8' })
    expect(version.status, version.stderr).toBe(0)
    const workspace = JSON.parse(readFileSync(join(import.meta.dirname, '../../../package.json'), 'utf8'))
    expect(version.stdout).toContain(`lingtai ${workspace.version} ${platformName()} (binary,`)
  })

  it.runIf(!seaIncapable)('serves a page from the built board, started by the binary', async () => {
    await servesAPage(join(first, 'lingtai'), [])
  })

  // The signature is ours, not `--build-sea`'s: Node's builder removes the one
  // the copied Node shipped with and writes none (`src/node_sea_bin.cc`), and a
  // stock Apple Silicon kernel kills that file at exec — SIGKILL, nothing on
  // stderr. Asserted as the signature and not as the kill, because the kill is
  // the machine's policy rather than the file's: GitHub's macOS runners exec the
  // unsigned file, and while this test asserted the SIGKILL it failed there on
  // every run. Drop the signing step in `buildBinary` and the first assertion
  // fails on any Mac; the second says it is that step, so nobody "fixes" it
  // elsewhere.
  it.runIf(!seaIncapable && process.platform === 'darwin')('is signed, and only because buildBinary signs it', () => {
    const signed = join(first, 'lingtai')
    if (!existsSync(signed)) buildBinary({ dist: first })
    const verified = codesignVerify(signed)
    expect(verified.status, verified.stderr).toBe(0)

    const unsigned = codesignVerify(buildBinary({ dist: first, output: join(work, 'unsigned'), sign: false }))
    expect(unsigned.status).not.toBe(0)
    expect(unsigned.stderr).toMatch(/not signed at all/)
  })

  // The hook is signed by `buildAttemptAssets`, asserted as the signature and not as the run: `:97` runs it and gets
  // 2 on runners a stock Mac would kill it on. Verifying alone cannot prove the step ran, since bun >= 1.4.5's own
  // linker signature verifies; that one reads `flags=0x20002(adhoc,linker-signed)`, ours reads `flags=0x2(adhoc)`.
  it.runIf(process.platform === 'darwin')('signs the hook ad hoc, and only because buildAttemptAssets does', () => {
    const hook = join(first, 'packages', 'hook', 'bin', 'lingtai-hook')
    const verified = codesignVerify(hook)
    expect(verified.status, verified.stderr).toBe(0)
    const detail = spawnSync('codesign', ['-dv', hook], { encoding: 'utf8' })
    expect(detail.stderr).toMatch(/flags=0x2\(adhoc\)/)
  })
})

describe(`install.sh over the binary${seaIncapable ? ` (skipped: ${seaSkipReason})` : ''}`, () => {
  it.runIf(!seaIncapable)(
    'installs it, and after an upgrade and a rollback the older directory still serves the board',
    async () => {
      const workspace = JSON.parse(readFileSync(join(import.meta.dirname, '../../../package.json'), 'utf8'))
      const version: string = workspace.version
      const platform = platformName()
      if (!existsSync(join(first, 'lingtai'))) buildBinary({ dist: first })

      // As `.github/workflows/release.yml` packs and sums them.
      const releases = join(work, 'releases')
      const publish = (v: string, lingtaiDir: string) => {
        const dir = join(releases, `v${v}`)
        mkdirSync(dir, { recursive: true })
        tar(
          join(dir, `lingtai-${platform}.tar.gz`),
          lingtaiDir,
          ...(existsSync(join(lingtaiDir, 'packages'))
            ? ['lingtai', 'node_modules', 'packages', 'prompts']
            : ['lingtai']),
        )
        tar(join(dir, 'board.tar.gz'), first, 'board')
        const sum = (name: string) =>
          `${createHash('sha256')
            .update(readFileSync(join(dir, name)))
            .digest('hex')}  ${name}`
        writeFileSync(join(dir, 'SHA256SUMS'), `${sum(`lingtai-${platform}.tar.gz`)}\n${sum('board.tar.gz')}\n`)
      }
      publish(version, first)
      // A newer release to upgrade to: the binary cannot be rebuilt at another
      // version here, so it is a script that says one.
      const [major, minor, patch] = version.split(/[.-]/).map(Number)
      const newer = `${major}.${minor}.${patch! + 1}`
      const fake = join(work, 'fake-newer')
      mkdirSync(fake, { recursive: true })
      writeFileSync(join(fake, 'lingtai'), `#!/bin/sh\necho "lingtai ${newer} ${platform} (script)"\n`)
      chmodSync(join(fake, 'lingtai'), 0o755)
      publish(newer, fake)

      const user = join(work, 'user')
      const env: NodeJS.ProcessEnv = { ...childEnv(), HOME: user, LINGTAI_RELEASES_URL: `file://${releases}` }
      delete env['LINGTAI_HOME']
      delete env['LINGTAI_BIN_DIR']
      const installer = join(import.meta.dirname, '..', '..', 'site', 'public', 'install.sh')
      const install = (v: string) => {
        const ran = spawnSync('sh', [installer], { env: { ...env, LINGTAI_VERSION: v }, cwd: work, encoding: 'utf8' })
        expect(ran.status, `${ran.stdout}${ran.stderr}`).toBe(0)
      }
      const shim = join(user, '.local', 'bin', 'lingtai')
      const says = () => spawnSync(shim, ['version'], { env, cwd: work, encoding: 'utf8' }).stdout.trim()

      install(version)
      expect(says()).toContain(`lingtai ${version} ${platform} (binary,`)
      expect(existsSync(join(user, '.lingtai', 'versions', version, 'packages', 'hook', 'bin', 'lingtai-hook'))).toBe(
        true,
      )
      expect(existsSync(join(user, '.lingtai', 'versions', version, 'prompts', 'ticket.md'))).toBe(true)
      expect(existsSync(join(user, '.lingtai', 'versions', version, 'board', 'prompts', 'ticket.md'))).toBe(true)
      // From the installed directory, with no node_modules above it, loading Playwright works (#1719).
      // `verify run` loads Playwright and then checks for Chromium, and says so on stderr either way. Chromium is
      // pointed at an empty directory, so a loaded Playwright is what ends in the Chromium refusal, and a missing
      // one ends in the Playwright refusal. `doctor` cannot say: a fresh HOME skips its chromium row.
      const cases = join(work, 'cases.md')
      writeFileSync(cases, '# a page\n## UC1: the page\n- do: open /\n- check: the heading = "x"\n')
      const empty = join(work, 'no-browsers')
      mkdirSync(empty, { recursive: true })
      const verify = spawnSync(shim, ['verify', 'run', cases, '--base', 'http://127.0.0.1:9'], {
        env: { ...env, PLAYWRIGHT_BROWSERS_PATH: empty, PLAYWRIGHT_DOWNLOAD_HOST: 'http://127.0.0.1:9' },
        cwd: work,
        encoding: 'utf8',
      })
      const said = `${verify.stdout}${verify.stderr}`
      expect(said).not.toContain('needs Playwright')
      // Chromium is missing, so verify tries the download (refused at once by the dead host) and names the command.
      // Playwright's download child is the binary itself in a SEA: had it started Lingtai's CLI, the output would be
      // the unknown-command refusal instead (#1720).
      expect(said, said).toContain('lingtai verify install')
      expect(said, said).not.toContain('unknown command')
      install(newer)
      expect(says()).toContain(`lingtai ${newer} `)

      // The older binary, run by its own path, moves the shim back to the newest below.
      const old = join(user, '.lingtai', 'versions', version, 'lingtai')
      const back = spawnSync(old, ['rollback'], { env, cwd: work, encoding: 'utf8' })
      expect(back.status, `${back.stdout}${back.stderr}`).toBe(0)
      expect(says()).toContain(`lingtai ${version} ${platform} (binary,`)
      await startsEmptyPass(old, [])

      // Installed, `.env.local` is looked for one directory above the binary.
      writeFileSync(
        join(user, '.lingtai', 'versions', '.env.local'),
        'LINGTAI_DATABASE_URL=postgres://127.0.0.1:1/none\n',
      )
      await servesAPage(shim, [], env)
    },
  )
})

function tar(out: string, dir: string, ...entries: string[]): void {
  const ran = spawnSync('tar', ['-czf', out, '-C', dir, ...entries], {
    encoding: 'utf8',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  expect(ran.status, ran.stderr).toBe(0)
}

/** The conductor checks the hook and ticket template before it counts projects. */
async function startsEmptyPass(command: string, args: string[]): Promise<void> {
  const home = mkdtempSync(join(work, 'pass-home-'))
  writeFileSync(join(home, 'config.yml'), 'database:\n  store: sqlite\n')
  const env = { ...childEnv(), LINGTAI_HOME: home }
  const child = spawn(command, [...args, 'start', '--verbose'], {
    cwd: work,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no startup turn:\n${output}`)), 15_000)
      const collect = (chunk: Buffer) => {
        output += chunk.toString()
        if (!output.includes('turn (startup):')) return
        clearTimeout(timer)
        resolve()
      }
      child.stdout?.on('data', collect)
      child.stderr?.on('data', collect)
      child.once('exit', (code, signal) => {
        clearTimeout(timer)
        reject(new Error(`daemon exited ${code ?? signal}:\n${output}`))
      })
    })
    expect(output).toContain('turn (startup): 0 project(s), 0 run(s)')
    expect(output).not.toContain('refused')
  } finally {
    child.kill()
    rmSync(home, { recursive: true, force: true })
  }
}

/**
 * Start `lingtai board` from a build and fetch a page and its stylesheet.
 */
async function servesAPage(command: string, args: string[], env: NodeJS.ProcessEnv = childEnv()): Promise<void> {
  const port = await freePort()

  // `--no-open`: `lingtai board start` opens a browser (#187), and a gate that
  // opened two tabs every run would be its own bug report.
  const board = spawn(command, [...args, 'board', '--port', String(port), '--no-open'], {
    cwd: work,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  boards.push(board)
  let output = ''
  board.stdout?.on('data', (chunk) => (output += chunk))
  board.stderr?.on('data', (chunk) => (output += chunk))

  try {
    const page = await fetchWhenUp(board, `http://127.0.0.1:${port}/setup/github-app`, () => output)
    expect(page.status, output).toBe(200)
    const html = await page.text()
    expect(html).toContain('<title>Lingtai</title>')

    // Next leaves `.next/static` out of standalone; a page whose stylesheet
    // 404s is a board that answers and does not render.
    const stylesheet = html.match(/\/_next\/static\/[^"]+\.css/)?.[0]
    expect(stylesheet).toBeDefined()
    expect((await fetch(`http://127.0.0.1:${port}${stylesheet}`)).status).toBe(200)
    // Nothing between the person and the board's own lines.
    expect(output).not.toContain('ExperimentalWarning')
  } finally {
    board.kill()
  }
}

function codesignVerify(file: string): { status: number | null; stderr: string } {
  const result = spawnSync('codesign', ['--verify', '--strict', file], { encoding: 'utf8' })
  return { status: result.status, stderr: result.stderr }
}

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LINGTAI_HOME: join(work, 'home') }
  delete env['LINGTAI_DATABASE_URL']
  delete env['NODE_ENV']
  for (const name of Object.keys(env)) if (name.startsWith('VITEST')) delete env[name]
  return env
}

async function fetchWhenUp(board: ChildProcess, url: string, output: () => string): Promise<Response> {
  const deadline = Date.now() + 60_000
  for (;;) {
    try {
      return await fetch(url)
    } catch (err) {
      // Killed by a signal — as an unsigned binary is at exec on Apple Silicon —
      // `exitCode` stays null and only `signalCode` says so.
      if (board.exitCode !== null || board.signalCode !== null) {
        throw new Error(`the board exited ${board.exitCode ?? board.signalCode}:\n${output()}`)
      }
      if (Date.now() > deadline) throw new Error(`the board never answered ${url}:\n${output()}`, { cause: err })
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })
}
