/**
 * How one `given:` line's shell command is spawned (0132 §12, #1698): Lingtai's own executable run again as a one-shot
 * srt, one process per command, with the settings file `seedShellSettings` builds (`seed-shell-child.ts` is what it
 * runs). Never `Sandbox.wrap`, whose srt instance is the process's and carries the built-in hosts; and never a file of
 * the `@anthropic-ai/sandbox-runtime` package, which a release does not ship (it bundles srt into `lingtai.cjs`) and
 * whose CLI a standalone executable could not run as a Node script anyway.
 *
 * Pure. A separate export, because the board imports this package's barrel.
 */

/** The first argument that makes `lingtai` a one-shot srt: `lingtai __seed-shell <settings.json> <script>`. */
export const SEED_SHELL_ARG = '__seed-shell'

/**
 * The first lines of every command's `-c` string. srt prepends `SANDBOX_RUNTIME`, `HTTP(S)_PROXY`,
 * `NO_PROXY`/`no_proxy` and `TMPDIR` to the child's environment itself (`sandbox-utils.js`), so an empty `no_proxy`
 * handed to srt does nothing: under `no_proxy=localhost,127.0.0.1` curl goes round the proxy and is blocked
 * (measured 2026-12-06). The clearing has to happen inside the command. `CLAUDE_CODE_TMPDIR` is how srt's `TMPDIR` is
 * made `{run:dir}`, and the shell does not need to see it. `NODE_USE_ENV_PROXY=1` is there because the only way out is
 * srt's proxy and Node's built-in `fetch` ignores `HTTP(S)_PROXY` without it (Node >= 24), so a Node seed's `fetch`
 * failed with `connect EPERM` while curl and Python worked (#1888). Older Node ignores it; a seed's own setting on its
 * command line still wins, since the prefix runs before the command.
 */
export const SEED_SHELL_PREFIX = 'export no_proxy= NO_PROXY= NODE_USE_ENV_PROXY=1; unset CLAUDE_CODE_TMPDIR'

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

/**
 * The argv that runs one command: `self` (how this process is started again) and then the one-shot srt's arguments.
 * `self` is `[the executable]` for a release's standalone binary and `[node, the entry file]` from a checkout.
 */
export const seedShellArgv = (input: {
  self: readonly [string, ...string[]]
  settingsPath: string
  command: string
}): [string, ...string[]] => [...input.self, SEED_SHELL_ARG, input.settingsPath, seedShellScript(input.command)]
