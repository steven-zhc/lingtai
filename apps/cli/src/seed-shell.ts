/**
 * What the verify machine hands the seed loop (#1698, ADR 0132 §12): the shell a `given:` line's commands run in, and
 * the files its seeds are read from.
 *
 * **The shell is Lingtai run again as a one-shot srt (`lingtai __seed-shell`), one process per command**, under settings Lingtai writes beside `seeds.log`
 * (`seed-sandbox.json`), and not `Sandbox.wrap`: srt reads `allowLocalBinding` from the configuration it was
 * initialised with, one instance serves every pass of a process, and that instance's allowlist carries the built-in
 * hosts, which this shell must not reach (`@lingtai/sandbox`'s `seedShellSettings`). Nothing here loads
 * `@lingtai/sandbox/live` except `sandboxHere`, which is the host check the sandbox package keeps for exactly this:
 * it builds no layer, so it resets nobody's srt.
 */
import { readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isSea } from 'node:sea'

import { seedShellSettings } from '@lingtai/sandbox'
import { readHost } from '@lingtai/sandbox/host'
import { seedShellArgv, seedShellEnv } from '@lingtai/sandbox/seed-shell'
import { type SeedShell, SEED_OUTPUT_TAIL, SeedFailed, SeedFilesError, paramExports } from '@lingtai/verify'
import { type GroupHooks, runGrouped } from '@lingtai/verify/environment'
import { Effect } from 'effect'

/** What the shell needs of the run: where it writes, what it may reach, what it is given, and where it is recorded. */
export interface SeedShellContext {
  readonly worktree: string
  /** `{run:dir}`. */
  readonly runDir: string
  readonly ports: Readonly<Record<string, { port: number; tcp: boolean }>>
  /** `RunningEnvironment.processEnv`: the carried names and the environment's `env`, expanded. */
  readonly processEnv: Readonly<Record<string, string>>
  /** Where `seed-sandbox.json` is written: the run's `verify/<n>/`. */
  readonly logDir: string
  /** The environment's own group records, so a seed's group is reconciled as `setup`'s is. */
  readonly hooks: GroupHooks
}

/**
 * How this process is started again as the one-shot srt (`seed-shell-child.ts`): a release's standalone executable is
 * Lingtai itself and takes the arguments directly, and from a checkout it is `node` and the entry file. A release has
 * no `@anthropic-ai/sandbox-runtime/dist/cli.js` to hand to `node`, and its executable is not `node`.
 */
export const selfArgv = (): [string, ...string[]] =>
  isSea() ? [process.execPath] : [process.execPath, process.argv[1] ?? 'lingtai']

/** How much of a command's stdout is kept to read its answer from: its last line is what is wanted. */
const STDOUT_TAIL = 4 * SEED_OUTPUT_TAIL

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The shell of one run: its settings written, each command a fresh srt. */
export const makeSeedShell = (ctx: SeedShellContext): Effect.Effect<SeedShell, SeedFailed> =>
  Effect.gen(function* () {
    const host = yield* readHost.pipe(Effect.mapError((e) => new SeedFailed({ message: e.reason })))
    const real = (p: string): Effect.Effect<string> =>
      Effect.tryPromise({ try: () => realpath(p), catch: (e) => e }).pipe(Effect.orElseSucceed(() => p))
    const inputs = {
      worktree: yield* real(ctx.worktree),
      runDir: ctx.runDir,
      runDirReal: yield* real(ctx.runDir),
      ports: ctx.ports,
    }
    // A `{run:dir}` inside a directory srt makes writable for every run is refused, so the shell is not started wide.
    const settings = yield* Effect.try({
      try: () => seedShellSettings(host, inputs),
      catch: (e) => new SeedFailed({ message: messageOf(e) }),
    })
    const settingsPath = join(ctx.logDir, 'seed-sandbox.json')
    yield* Effect.tryPromise({
      try: () => writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`),
      catch: (e) => new SeedFailed({ message: `the seed sandbox's settings could not be written: ${messageOf(e)}` }),
    })
    const env = seedShellEnv(ctx.processEnv, ctx.runDir)
    return (command, options) => {
      // Both streams go to the log through `onOutput`; the answer is read from stdout alone, so a warning on stderr
      // after the JSON line cannot hide it.
      let stdout = ''
      return runGrouped(
        'seed',
        // The params are set by Lingtai, as one exported line before the command: the command is never rewritten.
        seedShellArgv({ self: selfArgv(), settingsPath, command: `${paramExports(options.params ?? {})}${command}` }),
        { cwd: options.cwd, env },
        options.timeoutMs,
        ctx.hooks,
        ctx.runDir,
        (chunk, stream) => {
          options.onOutput(chunk)
          if (stream === 'stdout') stdout = (stdout + chunk).slice(-STDOUT_TAIL)
        },
      ).pipe(
        Effect.flatMap((ran) =>
          ran.kind === 'refused'
            ? Effect.fail(new SeedFailed({ message: ran.message }))
            : Effect.succeed({ exitCode: ran.exitCode, timedOut: ran.timedOut, stdout }),
        ),
      )
    }
  })

/**
 * Whether this host can sandbox, asked before the first command and never silently answered yes: a host that cannot
 * is an environment failure with the sandbox's own sentence, and the shell is not run unsandboxed.
 */
export const sandboxHere: Effect.Effect<void, { message: string }> = Effect.tryPromise({
  try: () => import('@lingtai/sandbox/live'),
  catch: (e) => ({ message: `the sandbox runtime could not be loaded: ${messageOf(e)}` }),
}).pipe(Effect.flatMap((live) => live.hostCanSandboxHere.pipe(Effect.mapError((e) => ({ message: e.reason })))))

/** The seeds' directory, read from disk: `null` where it is absent, an error for any other failure. */
export const diskSeedFiles = {
  list: (dir: string): Effect.Effect<readonly string[] | null, SeedFilesError> =>
    Effect.tryPromise({
      try: () => readdir(dir, { withFileTypes: true }),
      catch: (e) => e as NodeJS.ErrnoException,
    }).pipe(
      Effect.map((entries): readonly string[] | null =>
        entries.filter((e) => e.isDirectory()).map((e) => join(dir, e.name)),
      ),
      Effect.catch((e) =>
        e.code === 'ENOENT' ? Effect.succeed(null) : Effect.fail(new SeedFilesError({ message: messageOf(e) })),
      ),
    ),
  read: (file: string): Effect.Effect<string | null, SeedFilesError> =>
    Effect.tryPromise({ try: () => readFile(file, 'utf8'), catch: (e) => e as NodeJS.ErrnoException }).pipe(
      Effect.map((text): string | null => text),
      Effect.catch((e) =>
        e.code === 'ENOENT' ? Effect.succeed(null) : Effect.fail(new SeedFilesError({ message: messageOf(e) })),
      ),
    ),
}
