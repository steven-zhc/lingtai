import { spawn } from 'node:child_process'
/**
 * The Claude Code adapter.
 *
 * `claude -p` in the worktree, with the hook wiring the conductor rendered
 * outside it, and `--output-format stream-json` so the receipt is parsed rather
 * than scraped. That last choice is the direct answer to a measured failure: the
 * old loop wrote cost records into a `.jsonl` that also contained raw `pnpm
 * build` output, so 9,555 of its 42,147 lines were not JSON and the file would
 * not parse. A receipt you cannot read is not a receipt.
 *
 * **The receipt is the last line rather than the only one** (`#109`). `json`
 * emitted one object when the process ended, so nothing existed to watch and
 * everything the agent said about its own work was read for `result` and thrown
 * away. `stream-json` emits the same object last, preceded by every message as
 * it happens — and `parseResult` is what keeps the accounting identical across
 * that change: it takes the line that says `type: "result"` and no other, so a
 * stream cut off before that line has no receipt at all rather than a receipt
 * made of an assistant message.
 *
 * **The session id is supplied, not observed.** `claude --session-id <uuid>`
 * takes one, so the conductor derives it deterministically from the run id.
 * design.md assumed the binding would be learned from the `SessionStart` hook
 * and stored; deriving it means there is nothing to store and nothing to lose —
 * given a run id, its transcript is computable forever.
 *
 * **Every ending produces an event.** Timeout, crash, non-zero exit and clean
 * completion each map to a kind. The old loop's failures produced no log line,
 * no comment and no label, and that silence is what `RunFailed` exists to end.
 *
 * Seven kinds now rather than four: `crash` used to absorb every ending that
 * was not a clean result, so a quota, a segfault and a bad flag were one word
 * and six tickets burned in ninety-two seconds looked like six crashes
 * ([0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md)). What told
 * them apart was never the message — it is `neverStarted`'s three facts. `#89`
 * took one more off the same word: a run the runtime stopped at the recipe's
 * `turns` is `out-of-turns`, which is a finding about the ticket. `#369` took a
 * seventh: a run the runtime stopped retrying to fit `--json-schema` is
 * `no-structured-answer`, which is Lingtai's own, not the ticket's.
 */
import { createHash } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'

import type { RunFailureKind, TokenCounts, Usage } from '@lingtai/domain'
import { Effect } from 'effect'

import { claudeCodeAuth, runtimeVersionEffect } from './auth.ts'
import { sandboxedLaunch, type SandboxPorts, type SandboxedLaunch } from './claude-sandbox.ts'
import { operatorCodexDenies } from './codex-sandbox.ts'
import { userPermissionsAt } from './codex.ts'
import { observedCall } from './hook-socket.ts'
import { NO_RUN_LOG } from './run-log.ts'
import type { AuthStatus, Invocable, RunOutcome, RunRequest, Runtime, RuntimeCapabilities, Spawned } from './runtime.ts'
import { neverStarted } from './runtime.ts'
import { repair } from './schema-fit.ts'

export const CLAUDE_CODE_CAPABILITIES: RuntimeCapabilities = {
  id: 'claude-code',
  acceptsOutputSchema: true,
  hooks: [
    // The intersection both runtimes have.
    'SessionStart',
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'Stop',
    // Claude Code's extras. Bonus signal: `PreCompact` reveals a work item that
    // was scoped too large, `Notification` lights the board up instead of the
    // run burning to the wall clock.
    'SessionEnd',
    'PreCompact',
    'Notification',
  ],
  canFailClosed: true,
  // Codex can rewrite a call; Claude Code refuses or allows.
  canRewriteToolCall: false,
  /**
   * All three. `wall` is the `setTimeout` in `run`; `turns` is `--max-turns`
   * and `usd` is `--max-budget-usd`, both in `argsFor`, both applied by the
   * binary itself and answered with a receipt (`#370`).
   */
  enforces: ['turns', 'wall', 'usd'],
}

/**
 * A stable UUID for a run.
 *
 * Deterministic so the binding between a run and its Claude Code transcript
 * needs no event field: given a run id, the session id is computable. Shaped as
 * a v4 UUID because `--session-id` requires a valid one.
 */
export function sessionIdFor(runId: string): string {
  const h = createHash('sha256').update(`lingtai:session:${runId}`).digest('hex')
  const bytes = h.slice(0, 32).split('')
  // Version and variant nibbles, so it parses as a UUID rather than 32 hex.
  bytes[12] = '4'
  bytes[16] = '8'
  const s = bytes.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`
}

/**
 * The last line of the stream: the receipt.
 *
 * Every field here is read off the object `--output-format stream-json` prints
 * with `type: "result"`, which is the same object `--output-format json`
 * printed alone. `subtype` is one of `success`, `error_during_execution`,
 * `error_max_turns`, `error_max_budget_usd`,
 * `error_max_structured_output_retries` — read out of the shipped bundle on
 * 2026-09-08 (0031 §2). **Three members are branched on** — `error_max_turns`,
 * `error_max_budget_usd` (`#370`) and
 * `error_max_structured_output_retries` (`#369`), and nothing else: the rest is
 * classified by `neverStarted`'s three checkable facts, and the prose is kept
 * whole as evidence. 0031 refused to classify on English prose; these are
 * members of a closed set the runtime prints, and each is the runtime's answer
 * to a flag this adapter passed it — `--max-turns` (`#89`),
 * `--max-budget-usd` (`#370`) and `--json-schema` (`#369`).
 */
interface ClaudeResult {
  /** Absent on the single object `--output-format json` prints; `"result"` in a stream. */
  type?: string
  is_error?: boolean
  num_turns?: number
  duration_ms?: number
  total_cost_usd?: number
  session_id?: string
  subtype?: string
  result?: string
  /**
   * Per-model spend, keyed by the runtime's own model id — measured on a real
   * receipt (`claude -p "reply ok" --output-format json`, 2.1.285):
   * `{"claude-sonnet-5":{"inputTokens":2,"outputTokens":19,
   * "cacheReadInputTokens":24352,"cacheCreationInputTokens":39338,
   * "costUSD":0.1624164,…}}`. A call can bill more than one model, and each
   * entry's tokens can only be priced at that model's own rate — reducing every
   * key under the model the recipe asked for would price a smaller model's
   * tokens at a larger one's rates.
   */
  modelUsage?: Record<string, ClaudeModelUsage>
  /**
   * The object a `--json-schema` answer parsed to — present only where that
   * flag was sent and the forced tool call completed, absent otherwise
   * (`#369`). This is the binary's own parse, handed back on the receipt
   * rather than recovered from `result` a second time.
   */
  structured_output?: unknown
  /** Tool calls the permission rules refused; each names its tool (#1643). */
  permission_denials?: { tool_name?: string }[]
}

/** One model's line in `modelUsage`. Extra fields the receipt carries are not read. */
interface ClaudeModelUsage {
  inputTokens?: number
  outputTokens?: number
  cacheReadInputTokens?: number
  cacheCreationInputTokens?: number
}

/**
 * `modelUsage`, read into the shared shape (0110 §3) — one `Usage` entry per
 * model the call billed, `model` filled from the receipt's own key.
 *
 * Claude Code does not report reasoning tokens separately from output, so
 * `reasoning` is never set here: the table in 0110 §3 lists it as "not
 * reported separately" for this runtime, and the whole of `outputTokens` is
 * already billed correctly at the output rate.
 *
 * `undefined` where the receipt carried no `modelUsage` at all, or where every
 * entry it did carry recognised none of the four fields — which must read as
 * *this runtime did not say* rather than an empty bill, the same inversion
 * `codexUsage`'s `hasTokens` guard exists to refuse.
 */
export function usageFromModelUsage(modelUsage: Record<string, ClaudeModelUsage> | undefined): Usage | undefined {
  if (!modelUsage) return undefined
  const entries = Object.entries(modelUsage)
    .map(([model, u]) => {
      const tokens: TokenCounts = {}
      if (u.inputTokens !== undefined) tokens.fresh = u.inputTokens
      if (u.cacheReadInputTokens !== undefined) tokens.cacheRead = u.cacheReadInputTokens
      if (u.cacheCreationInputTokens !== undefined) tokens.cacheWrite = u.cacheCreationInputTokens
      if (u.outputTokens !== undefined) tokens.output = u.outputTokens
      return { model, tokens }
    })
    .filter((entry) => Object.values(entry.tokens).some((value) => value !== undefined))
  return entries.length > 0 ? entries : undefined
}

/**
 * What stands in for the prompt in a recorded argv.
 *
 * Codex's `codex exec <prompt>` carries the whole document in argv, and the
 * whole document is already on the run's stream as `RunPrompted` (#88).
 * Recording it twice would put KBs in front of the fields somebody opened
 * `RunStarted` to read, and the two copies could then disagree. Claude Code
 * reads its prompt on stdin, so its argv has nothing to elide.
 */
export const PROMPT_ELIDED = '<prompt: recorded as RunPrompted>'

/**
 * Forces a Claude Code subagent (`Agent`) into the foreground, so the turn
 * that launched it cannot end before it does (`#492`).
 *
 * Set by `spawnEnvFor`, after the recipe's own env and the hook's wiring have
 * already been merged into `request.env` upstream — so nothing a recipe says
 * can turn this back off. #482's implement run handed a 398-line, 16-test
 * file to a background subagent and ended its turn; ten minutes later Claude
 * Code killed the subagent and the run finished with no commits at all.
 */
const DISABLE_BACKGROUND_TASKS = 'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS'

/**
 * `request.env`, with background tasks forced off.
 *
 * Pure so a unit test can pin it without spawning a process — `Spawned`
 * carries only `command` and `args`, never the env, because the env holds the
 * recipe's secrets and widening `Spawned` to test through it would put those
 * secrets on the run's own stream.
 */
export function spawnEnvFor(env: Record<string, string>): Record<string, string> {
  return { ...env, [DISABLE_BACKGROUND_TASKS]: '1' }
}

/**
 * argv, in one place.
 *
 * `run` and `invocation` make the same call, so what the log says was run and
 * what was run are the same list. The prompt is not in it: `-p` with no
 * argument reads it from stdin (#1629), which has no per-argument size limit.
 */
function argsFor(
  request: Invocable,
  extraArgs: readonly string[],
  permissionMode: PermissionMode,
  readDir?: string,
): string[] {
  return [
    '-p',
    // Parsed, not scraped, and arriving as it happens. See the module header.
    '--output-format',
    'stream-json',
    // Not optional and not a preference: `--print` with
    // `--output-format=stream-json` refuses to start without it —
    // *"When using --print, --output-format=stream-json requires --verbose"*,
    // 2.1.263, which is a failure at spawn rather than a quieter stream.
    '--verbose',
    // `--include-partial-messages` is the other half of the pair and is
    // deliberately not here. It repeats each message as token deltas *and*
    // whole, which multiplies the largest thing in the run log to say the same
    // sentences twice; a line per message is already something to watch, and
    // 0034 §7's cap is the budget this would spend.
    //
    // Outside the worktree: an agent that can edit its own hook
    // configuration has no hook configuration.
    '--settings',
    request.settingsPath,
    // Lingtai refuses no tool call (ADR 0016 §6) and the hook does not stand
    // in for this permission layer: nothing Lingtai installs runs before a
    // tool use. Without this a run is not merely stricter, it is
    // impossible: `-p` is non-interactive, so every Write, Edit and most
    // Bash calls come back as "you haven't granted it yet" and there is no
    // prompt to grant anything. One real run spent 45 turns and $3.35
    // reading the repository, designing the change, and then reporting that
    // it could not write a single file. The permission layer refused all of
    // it, and nothing was left to refuse once it stepped aside.
    //
    // It does loosen the tools, and nothing stands behind it: a call outside
    // the worktree is not stopped by lingtai-hook. Containment is the
    // filtered environment and the disposable worktree (see ADR 0007
    // and the recipe's `sandbox` block), and the hook only makes the record fail closed.
    '--permission-mode',
    permissionMode,
    '--session-id',
    sessionIdFor(request.runId),
    // The recipe's turn bound, applied by the binary (`#89`). For weeks this
    // was carried on the request and passed nowhere, and `#84` ran 172 against
    // a declared 150.
    //
    // **The flag is real and hidden.** 2.1.267 defines it with `.hideHelp()` —
    // *"Maximum number of agentic turns in non-interactive mode … (only works
    // with --print)"*, read out of the binary with `strings` on 2026-09-12 —
    // so `claude --help` does not list it, and two earlier attempts took that
    // absence as absence from the CLI. Delegated rather than counted off the
    // stream: the binary counts turns the way its receipt's `num_turns` does,
    // and it stops by *ending the session*, so the run still prints a receipt
    // with its cost. A SIGTERM from here would record exactly the runs that
    // overspent as costing nothing.
    // Absent when the recipe chose `turns: unbounded` (#547): a choice to have
    // no turn ceiling, and the flag is omitted rather than invented.
    ...(request.limits.turns === undefined ? [] : ['--max-turns', String(request.limits.turns)]),
    // The dollar twin of `--max-turns`, applied the same way: the binary
    // stops the session itself and still prints a receipt, this time with
    // `subtype: "error_max_budget_usd"` (`#370`). Absent unless the recipe
    // declared `runtime.limits.run.usd` — there is no default to fall back to.
    ...(request.limits.usd === undefined ? [] : ['--max-budget-usd', String(request.limits.usd)]),
    ...(request.model ? ['--model', request.model] : []),
    // A forced tool call, measured against 2.1.285: every run that carried
    // this flag answered `stop_reason: "tool_use"`, so the prose the prompt
    // asks for is not a thing the model can produce instead (`#369`).
    ...(request.outputSchema ? ['--json-schema', JSON.stringify(request.outputSchema)] : []),
    // The one place a run's reach widens (#1643): a single directory it may read, named by the caller.
    ...(readDir === undefined ? [] : ['--add-dir', readDir]),
    // A run that is only a model call (#1724): `--tools ""` takes every built-in tool out of the model's list, and
    // `--strict-mcp-config` with no `--mcp-config` leaves it no MCP server; the setting sources are the ones a
    // tool-free run reads (#1628), so no user-level hook or server configuration reaches it.
    ...(request.noTools === true ? ['--tools', '', '--strict-mcp-config', '--setting-sources', 'project,local'] : []),
    ...extraArgs,
  ]
}

/**
 * Which permission layer the run gets.
 *
 * `bypassPermissions` is the default and is the paragraph above: for a run
 * agent the guard *is* the gate, and a second permission layer in front of the
 * hook only hides the first.
 *
 * `default` is the third kind of agent
 * ([0033](../../../doc/decisions-archive/0033-the-third-kind-of-agent.md) §1), which has
 * no worktree, no hook and no gates and must therefore have no tools either.
 * Under `-p` there is nothing to grant a permission with — the paragraph above
 * measured that: every Write, Edit and most Bash calls come back as *"you
 * haven't granted it yet"* and there is no prompt to answer. What ruins a run
 * agent is exactly what contains a reader.
 */
export type PermissionMode = 'bypassPermissions' | 'default'

export interface ClaudeCodeOptions {
  /** The `claude` executable. Overridable so a test can use a stand-in. */
  binary?: string
  /** Extra arguments, for a project that needs one. Never used to add tools. */
  extraArgs?: readonly string[]
  /** Defaults to `bypassPermissions`. See `PermissionMode`. */
  permissionMode?: PermissionMode
  /**
   * One absolute directory the run may read (`--add-dir`). The allow rule that scopes `Read` to it is the
   * caller's settings file; this only adds the directory to the working set.
   */
  readDir?: string
  /** Replaces `node:child_process`'s `spawn`: `pnpm test` runs no process. */
  spawn?: typeof spawn
  /** Replaces `process.kill`, so a test can stand in for a group that outlives the CLI. */
  signal?: (pid: number, signal: NodeJS.Signals | 0) => void
  /** Replaces the token, directory and settings reads of a sandboxed run (#1150). */
  sandbox?: SandboxPorts
}

const PROBE_MS = 100

/** How long after the SIGKILL the group gets to show it is gone, before the run stops waiting. */
const KILL_GRACE_MS = 100

/** What a closed Claude Code process said, for `claudeClose` to read. */
export interface ClaudeClosed {
  exitCode: number | null
  stderr: string
  stdout: string
}

/**
 * How a run ended, decided from the receipt and the exit — `null` for one that
 * answered cleanly.
 *
 * Pure and exported for `codexClose`'s own reason (`codex.ts`): the close
 * handler used to make this decision inline, where no unit test could reach it
 * — `pnpm test` runs no process. **Two members of `subtype` are branched on
 * now, not one**, and the second is `#369`'s: `error_max_turns` is the runtime
 * answering `--max-turns` (`#89`), and `error_max_structured_output_retries` is
 * the runtime answering `--json-schema` the same way — a forced tool call it
 * could not complete after retrying, rather than a judgement about the diff.
 * Everything else is still classified by `neverStarted`'s three checkable
 * facts, exactly as it always was.
 */
export function claudeClose(
  parsed: ClaudeResult | null,
  closed: ClaudeClosed,
  limits: { turns?: number; usd?: number },
): { kind: RunFailureKind; detail: string } | null {
  const turns = parsed?.num_turns ?? 0
  const costUsd = parsed?.total_cost_usd ?? null
  const cost = costUsd === null ? 'cost unrecorded' : `$${costUsd.toFixed(2)}`

  if (parsed?.subtype === 'error_max_turns') {
    return {
      kind: 'out-of-turns',
      detail: `${turns} turns, and the recipe allows ${limits.turns ?? 'no limit'} · ${cost}`,
    }
  }

  // The dollar twin of the branch above, and here for the same reason it is:
  // `--max-budget-usd` reaching its ceiling is a bound applied, not the runtime
  // falling over (`#370` — `error_max_budget_usd` was pinned to `crash` before
  // it). Inline in `run` until `#369` made this decision a pure function; it
  // belongs beside its twin rather than beside the spawn.
  if (parsed?.subtype === 'error_max_budget_usd') {
    return {
      kind: 'out-of-usd',
      detail: `${cost}, and the recipe allows $${limits.usd} · ${turns} turns`,
    }
  }

  if (parsed?.subtype === 'error_max_structured_output_retries') {
    return {
      kind: 'no-structured-answer',
      detail: `the runtime could not make its answer fit the schema after retrying · ${turns} turns · ${cost}`,
    }
  }

  if (parsed && closed.exitCode === 0 && parsed.is_error !== true) return null

  return {
    kind:
      parsed &&
      neverStarted({
        turns,
        costUsd,
        isError: parsed.is_error === true || (closed.exitCode !== null && closed.exitCode !== 0),
      })
        ? 'never-started'
        : 'crash',
    detail:
      parsed?.result?.slice(0, 500) ??
      ((closed.stderr.trim() || closed.stdout.trim()).slice(-500) || `exited ${closed.exitCode}`),
  }
}

export function createClaudeCodeRuntime(options: ClaudeCodeOptions = {}): Runtime {
  const binary = options.binary ?? 'claude'
  const permissionMode: PermissionMode = options.permissionMode ?? 'bypassPermissions'
  const spawnChild = options.spawn ?? spawn

  return {
    capabilities: CLAUDE_CODE_CAPABILITIES,

    /** `claude auth status` — `auth.ts`, which loads nothing but `node:child_process`. */
    version(env: Record<string, string>, cwd?: string) {
      return runtimeVersionEffect(binary, spawnEnvFor(env), spawnChild, cwd)
    },
    checkAuth(env: Record<string, string>): Promise<AuthStatus> {
      return claudeCodeAuth(binary, env)
    },

    /** The same list `run` spawns. */
    invocation(request: Invocable): Spawned {
      return {
        command: binary,
        args: argsFor(request, options.extraArgs ?? [], permissionMode, options.readDir),
      }
    },

    run: (request: RunRequest) => claudeCodeRun(options, request),
  }
}

/**
 * One run, as an Effect (#1023). Interrupting it does what aborting
 * `request.signal` does, and the interruption completes only once the process
 * group is gone (`#587`): the cleanup below waits on `finish`.
 *
 * Every failure of the agent, a spawn failure included, is a `RunOutcome.failure`:
 * the error channel is `never`.
 */
export const claudeCodeRun = (options: ClaudeCodeOptions, request: RunRequest): Effect.Effect<RunOutcome> => {
  const binary = options.binary ?? 'claude'
  const args = argsFor(request, options.extraArgs ?? [], options.permissionMode ?? 'bypassPermissions', options.readDir)
  // Absent is today's run, untouched: the same command, the same filtered environment.
  const sandbox = request.sandbox
  if (sandbox === undefined) {
    return runChild(options, request, { command: binary, args, env: spawnEnvFor(request.env) })
  }
  const started = Date.now()
  return Effect.scoped(
    sandboxedLaunch(
      sandbox,
      {
        argv: [binary, ...args],
        env: request.env,
        settingsPath: request.settingsPath,
        // Read per run, at dispatch, through the profile this run's own `HOME` finds (#1155).
        operatorCodex: () =>
          operatorCodexDenies(
            (options.sandbox?.readCodexPermissions ?? userPermissionsAt)(request.env, request.cwd),
            { home: request.env.HOME, cwd: request.cwd },
            sandbox.codexNamed,
          ),
      },
      spawnEnvFor,
      (line) => (request.log ?? NO_RUN_LOG).note('sandbox', line),
      options.sandbox,
    ).pipe(
      Effect.matchEffect({
        // A refusal is a crash and never `never-started`: that stands the whole conductor down as an account
        // fact (0031), and this is about the host or the project, which a person has to read.
        onFailure: (refused) =>
          Effect.succeed<RunOutcome>({
            exitCode: null,
            turns: 0,
            durationMs: Date.now() - started,
            costUsd: null,
            text: null,
            failure: { kind: 'crash', detail: refused.sentence },
            sessionId: sessionIdFor(request.runId),
          }),
        onSuccess: (launch) => runChild(options, request, launch),
      }),
    ),
  )
}

const runChild = Effect.fn('agent.run')(function* (
  options: ClaudeCodeOptions,
  request: RunRequest,
  launch: SandboxedLaunch,
) {
  const spawnChild = options.spawn ?? spawn
  const sendSignal = options.signal ?? ((pid, sig) => process.kill(pid, sig))
  const sessionId = sessionIdFor(request.runId)
  const started = Date.now()
  // A run with no log writes to the one that is not there, so there is no
  // `?.` on the hot path (0034 §1).
  const trace = request.log ?? NO_RUN_LOG

  return yield* Effect.callback<RunOutcome>((resume) => {
    const child = spawnChild(launch.command, [...launch.args], {
      cwd: request.cwd,
      // Filtered, not inherited. The agent gets what the recipe allows plus
      // the hook's wiring and `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` set by
      // `spawnEnvFor` (`#492`), and nothing else — one of the three real
      // boundaries (doc/decisions-archive/0007).
      env: launch.env as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      // Its own process group
      // ([0030](../../../doc/decisions-archive/0030-shutting-down-safely.md) §3).
      //
      // Ctrl+C is delivered to the whole foreground group, so without this
      // the signal that begins a shutdown killed the agent in the same
      // instant — and every message about finishing the current ticket was
      // a lie the code told. Detaching is what makes the drain true rather
      // than reassuring.
      //
      // Not `unref`ed: this run is exactly what the conductor is waiting
      // for. What detaching costs is that a conductor which dies anyway
      // leaves the agent alive, which is why recovery kills the process a
      // claim names before it releases it (§5, `daemon/reconcile.ts`).
      detached: true,
    })

    // The prompt rides stdin, never argv (#1629): Linux refuses one argument
    // over 128 KB. The listener records and does nothing else — the outcome is
    // the child's own `error` and `close` below (a child that exited before
    // reading fails the write with EPIPE; a failed spawn errors stdin too).
    child.stdin.on('error', (err) => trace.note('stdin', err.message))
    // One call writes and closes; Node drains it while stdout is read.
    child.stdin.end(request.prompt)

    /**
     * The **end** of stdout, not all of it.
     *
     * Under `json` the whole output was one small object and holding it was
     * free. A stream is the transcript: every message, every tool call and
     * every tool result the agent read, which for one run is tens of
     * megabytes and would sit in this process's heap for the length of it.
     * What the ending needs is the last line, so that is what is kept —
     * bounded, and cut from the front, which never touches it.
     */
    let stdout = ''
    let stderr = ''
    let settled = false
    let onSettled: (() => void) | undefined

    // Whole lines only. A chunk boundary falls anywhere, and half a JSON
    // object traced as prose would be both unreadable and a lie about what
    // the agent said. What is left when the process dies mid-line is
    // dropped: it is the partial-stream case, and a fragment is not a fact.
    const watch = request.onMisfit !== undefined && request.outputSchema !== undefined
    const calls = new Map<string, unknown>()
    const stream = lineReader((line) => {
      if (watch) {
        const seen = misfitOf(line, calls)
        if (seen !== undefined) onMisfit(seen)
      }
      for (const [label, detail] of traceOf(line, { tools: request.traceTools === true })) {
        trace.note(label, detail)
      }
    })
    const errors = lineReader((line) => trace.note('stderr', line))

    // A chunk boundary can also fall inside a character. `c.toString()`
    // would turn the halves into two replacement characters, which under
    // `json` corrupted a receipt nobody read closely and now corrupts a
    // sentence somebody does. The decoder holds the first half back until
    // the second arrives.
    const outText = new StringDecoder('utf8')
    const errText = new StringDecoder('utf8')

    child.stdout.on('data', (c: Buffer) => {
      const text = outText.write(c)
      stdout = (stdout + text).slice(-RECEIPT_TAIL_CHARS)
      stream(text)
    })
    child.stderr.on('data', (c: Buffer) => {
      const text = errText.write(c)
      stderr += text
      errors(text)
    })

    let hard: NodeJS.Timeout | undefined
    let last: NodeJS.Timeout | undefined
    let probe: NodeJS.Timeout | undefined

    const finish = (outcome: RunOutcome) => {
      if (settled) return
      settled = true
      clearTimeout(wall)
      clearTimeout(hard)
      clearTimeout(last)
      clearInterval(probe)
      request.signal?.removeEventListener('abort', onAbort)
      resume(Effect.succeed(outcome))
      onSettled?.()
    }

    // Set when the run was killed: the outcome waits for the process group
    // to be gone, because a caller that resolves on SIGTERM can restore the
    // worktree (`#587`) while the agent is still writing to it.
    let killed: RunOutcome | undefined

    // Whether there is a group to signal and probe. Not on Windows, and not
    // before the spawn gave a pid; there `close` and the bound decide.
    const grouped = process.platform !== 'win32' && child.pid !== undefined

    // `true` once the group is known gone (`ESRCH`). Any other error is
    // swallowed, as codex's is: a throw must not escape the timer or the
    // abort handler that called this, and the probe or the bound decides.
    const signalGroup = (signal: NodeJS.Signals | 0): boolean => {
      try {
        // Claude Code is spawned detached. Its tools inherit this group;
        // signalling only the CLI leaves them running in the checkout.
        if (!grouped) {
          if (signal !== 0) child.kill(signal)
          return false
        }
        sendSignal(-child.pid!, signal)
        return false
      } catch (err) {
        return (err as NodeJS.ErrnoException).code === 'ESRCH'
      }
    }

    const stoppedWith = (failure: RunOutcome['failure']): RunOutcome => ({
      exitCode: null,
      turns: 0,
      durationMs: Date.now() - started,
      costUsd: null,
      text: null,
      failure,
      sessionId,
    })

    const kill = (stopped: RunOutcome) => {
      if (killed !== undefined || settled) return
      killed = stopped
      if (signalGroup('SIGTERM')) return finish(stopped)
      if (grouped) {
        probe = setInterval(() => {
          if (signalGroup(0)) finish(stopped)
        }, PROBE_MS)
      }
      // A SIGTERM the agent ignores must not become a hang. The event is the
      // point; a process that will not die is a detail for the next line.
      // None of these timers is `unref`ed: once the CLI has closed they are
      // all that keeps the process alive to send the SIGKILL and resolve,
      // and `finish` clears every one of them.
      hard = setTimeout(() => {
        if (signalGroup('SIGKILL')) return finish(stopped)
        // Not even SIGKILL ended the group (or produced a `close`): stop
        // waiting, and say so when something in it is still alive.
        last = setTimeout(() => {
          const survived = grouped && !signalGroup(0)
          if (survived) trace.note('kill', 'the process group was still alive after SIGKILL')
          finish(
            survived && stopped.failure !== null
              ? {
                  ...stopped,
                  failure: {
                    ...stopped.failure,
                    detail: `${stopped.failure.detail}; the process group was still alive after SIGKILL`,
                  },
                }
              : stopped,
          )
        }, KILL_GRACE_MS)
      }, 5_000)
    }

    function onMisfit(seen: Misfit) {
      if (killed !== undefined || settled) return
      const fixed =
        request.onMisfit === 'repair' ? repair(seen.input, request.outputSchema) : ({ repaired: false } as const)
      if (fixed.repaired) {
        trace.note('misfit', `${seen.id}: repaired`)
        return kill({ ...stoppedWith(null), structured: fixed.value })
      }
      trace.note('misfit', `${seen.id}: ${seen.detail}`)
      kill(stoppedWith({ kind: 'no-structured-answer', detail: seen.detail }))
    }

    const wall = setTimeout(
      () => kill(stoppedWith({ kind: 'timeout', detail: `no result within ${request.limits.wallMs}ms` })),
      request.limits.wallMs,
    )
    const onAbort = () => kill(stoppedWith({ kind: 'aborted', detail: 'the conductor aborted the run' }))
    request.signal?.addEventListener('abort', onAbort, { once: true })

    child.on('error', (err) =>
      finish({
        exitCode: null,
        turns: 0,
        durationMs: Date.now() - started,
        costUsd: null,
        text: null,
        // Includes "claude is not installed", which must be an event and not
        // a stack trace nobody sees.
        failure: { kind: 'crash', detail: err.message },
        sessionId,
      }),
    )

    child.on('close', (code) => {
      // `close` only shows the CLI is gone, not a tool in its group that
      // holds other stdio: for a grouped run the probe decides.
      if (killed !== undefined) return grouped ? undefined : finish(killed)
      const parsed = parseResult(stdout)
      const durationMs = parsed?.duration_ms ?? Date.now() - started
      const turns = parsed?.num_turns ?? 0
      const costUsd = parsed?.total_cost_usd ?? null
      const usage = usageFromModelUsage(parsed?.modelUsage)

      // The last line of the log is how it ended, in the runtime's own
      // words — `subtype` included, which only `claudeClose` reads out of
      // (below). A log kept because the run did not land opens on what it
      // was for and closes on this.
      trace.note(
        'receipt',
        parsed
          ? `${parsed.subtype ?? (parsed.is_error === true ? 'error' : 'result')} · ` +
              `${turns} turns · ${costUsd === null ? 'cost unrecorded' : `$${costUsd.toFixed(2)}`} · ` +
              `exit ${code}`
          : `no receipt on the stream · exit ${code}`,
      )

      // The decision, made once and pure — `claudeClose`. Before this it
      // was three branches inline here, where no unit test could reach any
      // of them (`pnpm test` runs no process).
      const failure = claudeClose(parsed, { exitCode: code, stderr, stdout }, request.limits)

      finish({
        exitCode: code,
        turns,
        durationMs,
        costUsd,
        text: parsed?.result ?? null,
        failure,
        sessionId,
        usage,
        // The tools the run asked for and was refused, by name: an answer given after a refused Read is
        // not an answer about the file (#1643).
        ...(Array.isArray(parsed?.permission_denials) && parsed.permission_denials.length > 0
          ? {
              deniedTools: parsed.permission_denials.map((d) =>
                typeof d?.tool_name === 'string' ? d.tool_name : 'unknown',
              ),
            }
          : {}),
        // Only on a clean answer, and only where the flag was sent: the
        // forced tool call's own argument, handed back on the receipt
        // (`#369`). A failed run has nothing here either way —
        // `parseFindings` reads `text` instead, as it always has.
        ...(failure === null && parsed?.structured_output !== undefined
          ? { structured: parsed.structured_output }
          : {}),
      })
    })

    // Interruption kills as an abort does, and waits for `finish`: the
    // group gone, or the bounded SIGKILL wait.
    return Effect.suspend(() => {
      onAbort()
      if (settled) return Effect.void
      return Effect.callback<void>((done) => {
        onSettled = () => done(Effect.void)
      })
    })
  })
})

/**
 * The receipt, if this line is one.
 *
 * **The `type` check is the whole of what `#109` changed about the
 * accounting.** Under a stream every line is a JSON object, so "the last object
 * in the output" would name an assistant message on any run that was killed
 * before it finished — and that message has no `num_turns` and no `is_error`,
 * which the close handler would have read as a clean run of zero turns. A
 * receipt is the object that says it is one.
 *
 * An object with no `type` at all is still taken, because that is what
 * `--output-format json` printed on its own and a stand-in in a test still
 * does. Nothing in a stream is typeless, so this cannot be the thing that
 * misreads one.
 */
function receiptIn(line: string): ClaudeResult | null {
  const t = line.trim()
  if (!t.startsWith('{')) return null
  let parsed: ClaudeResult
  try {
    parsed = JSON.parse(t) as ClaudeResult
  } catch {
    return null
  }
  return parsed.type === undefined || parsed.type === 'result' ? parsed : null
}

/**
 * The receipt in the output, wherever in it that is.
 *
 * A wrapper or a warning can put a line in front of the stream, and the old
 * loop's unparseable `.jsonl` is the reminder that assuming clean output is how
 * a receipt gets lost. Read backwards because the receipt is last, and because
 * a second attempt appending to the same buffer should be answered by its own
 * ending rather than the first one's.
 */
export function parseResult(stdout: string): ClaudeResult | null {
  const trimmed = stdout.trim()
  if (!trimmed) return null
  const whole = receiptIn(trimmed)
  if (whole) return whole
  for (const line of trimmed.split('\n').reverse()) {
    const found = receiptIn(line)
    if (found) return found
  }
  return null
}

/**
 * How much of the stream's end is kept for `parseResult`.
 *
 * The receipt is one line and the largest one seen is about four kilobytes —
 * `modelUsage` and `permission_denials` grow with the run. This is sixty-four
 * times that, and it is bounded memory rather than a judgement about content:
 * a run's stdout is now the transcript, and holding all of it to read the last
 * line of it would be tens of megabytes in the daemon's heap per run.
 */
export const RECEIPT_TAIL_CHARS = 262_144

/**
 * Where one traced line stops.
 *
 * The log is a file somebody reads (0034 §8), not the transcript — and the
 * transcript is not lost: `sessionIdFor` makes it computable from a run id
 * forever. Four thousand characters is a long paragraph of the agent's prose
 * and about as much as a person reads in one line of a `tail -f`; past that,
 * more of it in the file is not more of it read. Bounding the *line* is also
 * what keeps a single runaway one from spending the whole of 0034 §7's file
 * cap in one go.
 */
export const TRACE_LINE_CHARS = 4_000

/**
 * `…` and the count, so a clipped line says it was clipped.
 *
 * Exported for `codex.ts`, which bounds a traced line for the same reason and
 * against the same budget (0034 §7). A second copy of the number would be a
 * second file cap.
 */
export function clip(text: string): string {
  const t = text.trim()
  return t.length <= TRACE_LINE_CHARS
    ? t
    : `${t.slice(0, TRACE_LINE_CHARS)} … (${t.length - TRACE_LINE_CHARS} more characters; the transcript has all of it)`
}

/**
 * What one line of the stream is worth saying in the log.
 *
 * **The agent's own output and nothing else.** A tool call is already a line in
 * this file — the hook socket writes it with the verdict it got, which is more
 * than the stream knows — and writing it again would make the file say it
 * happened twice. Tool *results* are the volume in a stream and are the least
 * the agent's own: a file it read is a file, and it is still on disk.
 *
 * What is left is what `#109` was filed for: the prose and the reasoning, which
 * `--output-format json` read for `result` and threw away.
 *
 * A line that is not a stream event at all — a wrapper's warning, a truncated
 * object at the end of a killed run — is kept as `stdout` rather than dropped.
 * It is the only place it would have survived, and it is what a person opens
 * this file for when nothing else explains the ending.
 *
 * **`tools` is for an agent no hook is watching** (#153). A reviewer or a fixer
 * runs under unhooked settings, so nothing else writes its calls, and they are
 * taken from the stream instead — in the hook's own shape, from the same
 * `observedCall`, so a redacted command stays redacted. There is no verdict on
 * the line because there was no decision.
 */
export function traceOf(line: string, options: { tools?: boolean } = {}): readonly (readonly [string, string])[] {
  const t = line.trim()
  if (!t) return []
  if (!t.startsWith('{')) return [['stdout', clip(t)]]

  let event: {
    type?: string
    message?: {
      content?: readonly {
        type?: string
        text?: string
        thinking?: string
        name?: string
        input?: Record<string, unknown>
      }[]
    }
  }
  try {
    event = JSON.parse(t) as typeof event
  } catch {
    return [['stdout', clip(t)]]
  }

  if (event.type !== 'assistant') return []
  const said: (readonly [string, string])[] = []
  for (const block of event.message?.content ?? []) {
    if (block.type === 'text' && block.text?.trim()) said.push(['agent', clip(block.text)])
    // Its reasoning, which is often the only account of why it did the thing
    // the tool trace shows it doing.
    if (block.type === 'thinking' && block.thinking?.trim()) said.push(['think', clip(block.thinking)])
    if (options.tools && block.type === 'tool_use' && block.name) {
      const call = observedCall({ tool: block.name, input: block.input ?? {} })
      said.push([call.tool, call.target.replace(/\s*\r?\n\s*/g, ' ')])
    }
  }
  return said
}

export interface Misfit {
  readonly id: string
  /** The `StructuredOutput` call's input, as the stream gave it. */
  readonly input: unknown
  /** The command's own sentence, clipped. */
  readonly detail: string
}

/**
 * Reads one stream line for a refused answer (#1994). `calls` holds every `StructuredOutput`
 * call seen so far, by id; a `tool_result` for one of them with `is_error: true` is a misfit.
 * The id and the flag decide, never the sentence, which is the command's prose.
 */
export function misfitOf(line: string, calls: Map<string, unknown>): Misfit | undefined {
  const t = line.trim()
  if (!t.startsWith('{')) return undefined
  let event: { type?: string; message?: { content?: unknown } }
  try {
    event = JSON.parse(t) as typeof event
  } catch {
    return undefined
  }
  const content = event.message?.content
  if (!Array.isArray(content)) return undefined
  for (const block of content as Record<string, unknown>[]) {
    if (event.type === 'assistant' && block.type === 'tool_use' && block.name === 'StructuredOutput') {
      if (typeof block.id === 'string') calls.set(block.id, block.input)
    }
    if (
      event.type === 'user' &&
      block.type === 'tool_result' &&
      block.is_error === true &&
      typeof block.tool_use_id === 'string' &&
      calls.has(block.tool_use_id)
    ) {
      const c = block.content
      const text =
        typeof c === 'string'
          ? c
          : Array.isArray(c)
            ? c
                .map((b) =>
                  typeof b === 'object' && b !== null && typeof (b as { text?: unknown }).text === 'string'
                    ? (b as { text: string }).text
                    : '',
                )
                .join('')
            : ''
      return { id: block.tool_use_id, input: calls.get(block.tool_use_id), detail: text.slice(0, 500) }
    }
  }
  return undefined
}

/**
 * Chunks in, whole lines out.
 *
 * A `data` event is a chunk of a pipe and has nothing to do with where lines
 * end, so a naive `chunk.split("\n")` traces half an object as prose about
 * every eight kilobytes. What is still pending when the process dies stays
 * pending: an unterminated line is a fragment of a fact, and the partial-stream
 * case is exactly where a fragment would be read as the whole.
 *
 * Exported for `codex.ts`: `--json` is JSONL too, so a chunk boundary is the
 * same hazard one adapter along, and the fix is not worth writing twice.
 */
export function lineReader(onLine: (line: string) => void): (chunk: string) => void {
  let pending = ''
  return (chunk: string) => {
    pending += chunk
    let nl = pending.indexOf('\n')
    while (nl >= 0) {
      onLine(pending.slice(0, nl))
      pending = pending.slice(nl + 1)
      nl = pending.indexOf('\n')
    }
  }
}
