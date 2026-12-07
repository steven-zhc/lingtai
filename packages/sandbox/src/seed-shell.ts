/**
 * How one `given:` line's shell command is spawned (0132 §12, #1698): srt's own CLI, one process per command, with
 * the settings file `seedShellSettings` builds. Never `Sandbox.wrap`, whose srt instance is the process's and carries
 * the built-in hosts; and never `@lingtai/sandbox/live`, which only `apps/cli/src` may load.
 *
 * Pure but for `srtCliPath`, which asks Node where the pinned package is. A separate export, because the board
 * imports this package's barrel and must not reach `node:module`.
 */
import { createRequire } from 'node:module'

/**
 * The first lines of every command's `-c` string. srt prepends `SANDBOX_RUNTIME`, `HTTP(S)_PROXY`,
 * `NO_PROXY`/`no_proxy` and `TMPDIR` to the child's environment itself (`sandbox-utils.js`), so an empty `no_proxy`
 * handed to srt does nothing: under `no_proxy=localhost,127.0.0.1` curl goes round the proxy and is blocked
 * (measured 2026-12-06). The clearing has to happen inside the command. `CLAUDE_CODE_TMPDIR` is how srt's `TMPDIR` is
 * made `{run:dir}`, and the shell does not need to see it.
 */
export const SEED_SHELL_PREFIX = 'export no_proxy= NO_PROXY=; unset CLAUDE_CODE_TMPDIR'

/** The `-c` string for one model-proposed command. */
export const seedShellScript = (command: string): string => `${SEED_SHELL_PREFIX}\n${command}`

/**
 * What the srt CLI process gets: the environment's own variables (`RunningEnvironment.processEnv`, the set `setup` and
 * `start` get) and `CLAUDE_CODE_TMPDIR`. Nothing of the conductor's — no `LINGTAI_*` name, no credential. srt's own
 * variables (`SANDBOX_RUNTIME`, `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, `TMPDIR`) are added inside, by srt.
 */
export const seedShellEnv = (processEnv: Readonly<Record<string, string>>, runDir: string): Record<string, string> => ({
  ...processEnv,
  CLAUDE_CODE_TMPDIR: runDir,
})

/** The argv that runs one command: `node <srt>/dist/cli.js -s <settings.json> -c <script>`. */
export const seedShellArgv = (input: {
  node: string
  cli: string
  settingsPath: string
  command: string
}): [string, string, string, string, string, string] => [
  input.node,
  input.cli,
  '-s',
  input.settingsPath,
  '-c',
  seedShellScript(input.command),
]

/** Where the pinned srt's CLI is, from this package. */
export const srtCliPath = (): string =>
  createRequire(import.meta.url).resolve('@anthropic-ai/sandbox-runtime/dist/cli.js')
