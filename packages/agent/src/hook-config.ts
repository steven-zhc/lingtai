import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

import { attemptStream } from '@lingtai/domain'
import { stateDir } from '@lingtai/env'
/**
 * The hook wiring, rendered by the conductor **outside the worktree**.
 *
 * That location is the point. `settings.json` inside the repository would be a
 * file the agent can edit, and an agent that can edit its own hook configuration
 * has no hook configuration. Claude Code takes `--settings <path>`, so the file
 * lives beside the socket in Lingtai's own state directory, and the worktree
 * never contains it.
 *
 * What is rendered is the five hooks both runtimes have plus Claude Code's extra
 * four, all pointing at the same binary. The adapter contract is the
 * intersection (doc/decisions-archive/0007-dual-runtime.md); the extras are bonus signal
 * and the system works without them.
 */
import { Data, Effect, type Scope } from 'effect'

/**
 * The four both runtimes have, then Claude Code's extras.
 *
 * `PreToolUse` was here and is not any more. Lingtai refuses no tool call
 * (ADR 0016 §6), so it had no job left — and it was the only hook on the hot
 * path, one round trip per tool call against a 20ms budget of which process
 * startup alone was 17ms ([ADR 0011](../../../doc/decisions-archive/0011-hook-latency-is-runtime-startup.md)).
 * Dropping it removes the hot path rather than optimising it.
 */
export const INTERSECTION_HOOKS = ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'Stop'] as const

export const CLAUDE_ONLY_HOOKS = ['SessionEnd', 'PreCompact', 'Notification'] as const

export interface HookWiring {
  /** `--settings` for `claude -p`. Outside the worktree, always. */
  settingsPath: string
  socketPath: string
  /** Environment the runtime child needs so the hook can find the conductor. */
  env: Record<string, string>
}

/** macOS caps `sun_path` at 104 bytes; Linux at 108. Neither reports why. */
export const SUN_PATH_MAX = 104

/**
 * Where a run's hook socket lives.
 *
 * **Not under `home`.** The first version put it there and `listen` failed with
 * a bare `EINVAL: invalid argument` — the path was 106 bytes, and nothing in the
 * error said so. Shortening the *name* was not enough either: the limit is on
 * the whole path, and `home` can be arbitrarily deep.
 *
 * So a socket goes in the temp directory, which is what ephemeral runtime state
 * is for — `home` holds mirrors and worktrees, which are durable and want to be
 * somewhere predictable. The name is a digest of the home *and* the run id, so
 * two conductors with different state directories cannot collide.
 */
export function socketPathFor(runId: string, home = stateDir()): string {
  const short = createHash('sha256').update(`${home}\u0000${runId}`).digest('hex').slice(0, 12)
  const path = join(tmpdir(), 'lingtai', `${short}.sock`)

  if (Buffer.byteLength(path) >= SUN_PATH_MAX) {
    // Say which limit and how far over. `EINVAL` on its own costs an hour.
    throw new Error(
      `the hook socket path is ${Buffer.byteLength(path)} bytes and the limit is ${SUN_PATH_MAX}: ${path}. ` +
        'Set TMPDIR to something shorter.',
    )
  }
  return path
}

export function settingsPathFor(runId: string, home = stateDir()): string {
  return join(home, 'runs', runId, 'settings.json')
}

export interface RenderOptions {
  runId: string
  /** Absolute path to the compiled `lingtai-hook`. */
  hookBinary: string
  home?: string
  /** Claude Code's extras. Off for a runtime that does not have them. */
  includeClaudeOnly?: boolean
  /**
   * The run is sandboxed (#1150): Claude Code's own sandbox cannot nest inside srt, and a managed repository's
   * `.claude/settings.json` may turn it on, so the `--settings` file — which outranks the project's — turns it off.
   * Absent is today's file, byte for byte.
   */
  sandboxed?: boolean
}

/**
 * Claude Code's settings shape: a matcher per hook with a list of commands.
 *
 * `matcher: "*"` is deliberate — a matcher that lists tools is a list that will
 * fall behind the runtime's.
 */
export function renderSettings(options: RenderOptions): unknown {
  // Absolute, and checked rather than trusted, because a relative path here
  // fails *silently*. The caller verifies the binary exists by resolving it
  // against its own cwd; Claude Code spawns it resolved against the worktree. A
  // relative path can therefore pass the existence check and then not be found —
  // and a hook command that is not found exits 127, which the runtime treats as
  // a non-blocking error and carries on. The result is a run that records
  // nothing and looks exactly like a run that recorded everything. Refusing
  // here costs nothing and removes the whole class.
  const command = options.hookBinary
  if (!isAbsolute(command)) {
    throw new Error(`lingtai-hook path must be absolute, got: ${command}`)
  }
  const entry = () => [{ matcher: '*', hooks: [{ type: 'command', command }] }]

  const hooks: Record<string, unknown> = {}
  for (const name of INTERSECTION_HOOKS) hooks[name] = entry()
  if (options.includeClaudeOnly !== false) {
    for (const name of CLAUDE_ONLY_HOOKS) hooks[name] = entry()
  }
  return { hooks, ...(options.sandboxed === true ? { sandbox: { enabled: false } } : {}) }
}

/**
 * Settings for an agent that is a *step inside* a run rather than a run.
 *
 * A fix round is not one of those: it is the run's own next round, and is wired like the first dispatch (#1346).
 *
 * **The settings and the environment `writeHookWiring` returns are one thing,
 * and using half of them fails closed.** The settings say "run the hook on every
 * prompt"; the environment is where the hook learns which socket to reach and
 * whose run it belongs to. Hand an agent the first without the second and the
 * hook refuses its first prompt — correctly, by design — and the agent's entire
 * output is that refusal.
 *
 * That is what happened to the cold reviewer: the conductor gave the `agent`
 * gate `wiring.settingsPath` alongside an `ActionContext.env` built from
 * `env.values` alone, so **every review since the gate was configured produced
 * the hook's refusal instead of findings**, and the gate correctly reported that
 * it could not read them. Three layers behaved exactly as designed and the thing
 * measured was never the diff.
 *
 * The reviewer gets its own file with no hooks in it, for the reason
 * `discuss.ts` writes its own: **the hook carries the lifecycle of a run, and a
 * reviewer is not a run** — it is one gate inside one. Wiring it to the
 * implementer's socket would put a second agent's tool calls on that run's
 * stream under the implementer's id; giving it an id of its own would open a
 * stream nobody reads.
 *
 * The object is empty on purpose. It is not a place to restrict tools — the
 * guard is deleted ([0016](../../../doc/decisions-archive/0016-the-settled-model.md) §6)
 * and the managed repository's own `.claude/settings.json` is the level that
 * decides what a run may do. This file exists to say *no hook*, and nothing else.
 */
export const writeHookWiringEffect = Effect.fn('agent.wire')(function* (options: RenderOptions) {
  const fail = (err: unknown) => new AgentHostFailed({ operation: 'wire', detail: (err as Error).message })
  const home = options.home ?? stateDir()
  const settingsPath = settingsPathFor(options.runId, home)
  // `socketPathFor` and `renderSettings` throw their sentences; here they are the failure.
  const socketPath = yield* Effect.try({ try: () => socketPathFor(options.runId, home), catch: fail })
  const rendered = yield* Effect.try({ try: () => renderSettings(options), catch: fail })

  yield* Effect.tryPromise({ try: () => mkdir(dirname(settingsPath), { recursive: true }), catch: fail })
  yield* Effect.tryPromise({
    try: () => writeFile(settingsPath, `${JSON.stringify(rendered, null, 2)}\n`, { mode: 0o600 }),
    catch: fail,
  })

  const wiring: HookWiring = {
    settingsPath,
    socketPath,
    // `LINGTAI_`-prefixed since `#63`, both ends. These are Lingtai's own names
    // — set here, read by the compiled hook — and the rule that every such name
    // carries the prefix is what makes "is this ours?" answerable without
    // knowing the history. They were `ESC_*`, from before the project was
    // renamed, and the guard test could not see them because it only read
    // `packages/env`. It reads every `src/` now.
    env: {
      LINGTAI_HOOK_SOCKET: socketPath,
      LINGTAI_HOOK_RUN_ID: options.runId,
    },
  }
  return wiring
})

/** Where the smoke test runs: the worktree, and the run's own sandbox when it has one. */
export interface SmokeWhere {
  readonly cwd: string
  /** The run's own sandbox wrap, absent when the run is not sandboxed. A failure is a sentence. */
  readonly wrap?:
    | ((input: {
        readonly command: readonly string[]
        readonly env: Record<string, string>
      }) => Effect.Effect<
        { readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> },
        { readonly message: string },
        Scope.Scope
      >)
    | undefined
}

/** One spawn: the argv, its whole environment, where it runs and what it is given. */
export type SmokeSpawn = (
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  stdin: string,
) => Effect.Effect<{ code: number | null; stderr: string }, Error>

export const liveSmokeSpawn: SmokeSpawn = (argv, env, cwd, stdin) =>
  Effect.tryPromise({
    try: () =>
      new Promise<{ code: number | null; stderr: string }>((resolve) => {
        const [bin = '', ...args] = argv
        const child = spawn(bin, args, { env: { ...env } as NodeJS.ProcessEnv, cwd, stdio: ['pipe', 'pipe', 'pipe'] })
        let stderr = ''
        child.stderr.on('data', (c) => (stderr += c.toString()))
        child.on('close', (code) => resolve({ code, stderr }))
        child.on('error', (err) => resolve({ code: null, stderr: err.message }))
        child.stdin.end(stdin)
      }),
    catch: (err) => err as Error,
  })

const clip = (text: string, n = 400): string => {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

/**
 * Proves the hook fails closed when the conductor is not there.
 *
 * [ADR 0016](../../../doc/decisions-archive/0016-the-settled-model.md) §6 listed this
 * for deletion along with the guard. That was wrong, and the correction is
 * recorded rather than made quietly: the guard is gone, but the hook still
 * carries every lifecycle event a run produces, and the failure this catches
 * has simply changed shape. It is no longer "a tool call went unmediated"; it
 * is **"a run produced no events and nothing said so"** — which in a system
 * whose whole claim is that the log is the answer is the worse of the two.
 *
 * The old loop refused to start when `test-guard.sh` failed, and that instinct
 * was right for the same reason it is right here. This runs the real binary
 * against a socket path that does not exist, **where the agent's hook will run**
 * (`where`: the worktree as `cwd`, and the run's sandbox when it has one), and
 * requires exit 2 **and** the path it was handed in stderr. Exit 2 alone is not
 * enough: *"LINGTAI_HOOK_SOCKET … are not set"* is also exit 2, and a hook that
 * read nothing passes that test while it blocks every run (#1479). The conductor
 * calls it before dispatching anything.
 */
export const smokeTestFailClosedEffect = Effect.fn('agent.smokeTest')(function* (
  hookBinary: string,
  where: SmokeWhere,
  spawnIt: SmokeSpawn = liveSmokeSpawn,
) {
  const failed = (err: unknown) => new AgentHostFailed({ operation: 'smokeTest', detail: (err as Error).message })
  // The directory a real socket lives in, so a sandbox that allows connects there is the one exercised.
  const nowhere = yield* Effect.try({ try: () => socketPathFor(`smoke-${Date.now()}`), catch: failed })
  const env = { LINGTAI_HOOK_SOCKET: nowhere, LINGTAI_HOOK_RUN_ID: attemptStream('smoke') }
  const stdin = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } })

  const { code, stderr } = yield* Effect.scoped(
    Effect.gen(function* () {
      if (where.wrap === undefined) {
        return yield* spawnIt([hookBinary], { ...process.env, ...env }, where.cwd, stdin)
      }
      const wrapped = yield* where
        .wrap({ command: [hookBinary], env })
        .pipe(Effect.mapError((e) => new AgentHostFailed({ operation: 'smokeTest', detail: e.message })))
      return yield* spawnIt(wrapped.argv, wrapped.env, where.cwd, stdin)
    }),
  ).pipe(Effect.mapError((e) => (e instanceof AgentHostFailed ? e : failed(e))))

  if (code === 2 && stderr.includes(nowhere)) {
    return { ok: true, detail: `denied with exit 2 when the socket was absent: ${stderr.trim()}` }
  }
  if (code === 2) {
    return {
      ok: false,
      detail:
        'the hook failed closed but read nothing: it exited 2 without naming the socket it was handed, so ' +
        'LINGTAI_HOOK_SOCKET and LINGTAI_HOOK_RUN_ID did not reach it. It said: ' +
        clip(stderr),
    }
  }
  return {
    ok: false,
    detail:
      `lingtai-hook exited ${code} with no conductor listening — it must exit 2. ` +
      'A recorder that fails open silently is worse than one that stops: the run ' +
      'continues and produces no events, and in a system whose whole claim is that ' +
      `the log is the answer, that is the failure with no symptom. It said: ${clip(stderr)}`,
  }
})

/**
 * Anything the host could not do for a run, in a channel a caller can see.
 *
 * The mirror of `@lingtai/repo`'s `RepoFailed`, and for the same reason
 * ([0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md)): the
 * conversion is worth something because the type says a call can fail, not
 * because it returns an `Effect`.
 */
export class AgentHostFailed extends Data.TaggedError('AgentHostFailed')<{
  /** `wire`, `smokeTest`, `serve` — what was being attempted. */
  readonly operation: string
  readonly detail: string
}> {}

/** The unhooked settings file for an agent that is a step inside a run (see the note above `renderSettings`). */
export const writeUnhookedSettingsEffect = Effect.fn('agent.unhookedSettings')(function* (
  runId: string,
  label: string,
  home: string = stateDir(),
  sandboxed = false,
  denyTools: readonly string[] = [],
) {
  const path = join(dirname(settingsPathFor(runId, home)), `${runId}.${label}.settings.json`)
  const fail = (err: unknown) => new AgentHostFailed({ operation: 'unhooked-settings', detail: (err as Error).message })
  yield* Effect.tryPromise({ try: () => mkdir(dirname(path), { recursive: true }), catch: fail })
  yield* Effect.tryPromise({
    try: () =>
      writeFile(
        path,
        // A whole-tool `permissions.deny` is enforced even under `bypassPermissions` (the tool leaves the model's list).
        `${JSON.stringify(
          {
            ...(sandboxed ? { sandbox: { enabled: false } } : {}),
            ...(denyTools.length > 0 ? { permissions: { deny: [...denyTools] } } : {}),
          },
          null,
          2,
        )}\n`,
        { mode: 0o600 },
      ),
    catch: fail,
  })
  return path
})
