/**
 * The one place a runtime is constructed.
 *
 * Before `#313` there were eight: five `createClaudeCodeRuntime()` calls in the
 * CLI, a written-out pair in `projects.ts`'s sign-in probe, and a ternary in
 * the old recipe proposal picking a preference by name. `runtime.agent: codex` was a field
 * the recipe carried, the log recorded and nothing read — so naming it did not
 * run Codex, it made `agentRefusal` refuse every pass. **A `RuntimeId` is
 * dispatchable now because it has a row here and for no other reason.**
 *
 * `Record<RuntimeId, …>` rather than a `Map` or an array, because a `RuntimeId`
 * added to the enum with no row is then a type error *at this table* rather than
 * an `undefined` at whichever call site reached for it first. That is the whole of
 * the third-runtime claim: one enum value, one row, and nothing else to find.
 */
import type { RuntimeId } from '@lingtai/domain'
import { codexTextConfig } from '@lingtai/env'

import { ANTIGRAVITY_PROFILE, COPILOT_PROFILE } from './acp-session.ts'
import { createAcpRuntime } from './acp.ts'
import { createClaudeCodeRuntime } from './claude-code.ts'
import { createCodexTextRuntime, type CodexTextOptions } from './codex-text.ts'
import { createCodexRuntime } from './codex.ts'
import type { Runtime } from './runtime.ts'

/**
 * What a caller may ask of *any* runtime.
 *
 * **Runtime-neutral, and each row translates.** `discuss.ts` used to pass
 * `permissionMode: "default"`, which is Claude Code's enum — Codex has no such
 * word, it has `-s read-only`. A table typed on `ClaudeCodeOptions` would make
 * every other row translate a vocabulary it does not share, and the third runtime
 * would inherit the problem. So the caller says what the agent is *for* and the
 * adapter says how: this is
 * [0054](../../../doc/decisions-archive/0054-a-role-keeps-its-permissions-when-its-agent-changes.md)
 * — *a role keeps its permissions when its agent changes* — one ticket early.
 */
export interface RuntimeOptions {
  /** The executable. Overridable so a test can use a stand-in. */
  binary?: string
  /** Explicit model-only API configuration; production reads @lingtai/env's two sources. */
  codexText?: CodexTextOptions
  /**
   * Whether this agent may act, or only read and answer.
   *
   * `full` by default. `none` is the third kind of agent
   * ([0033](../../../doc/decisions-archive/0033-the-third-kind-of-agent.md) §1) — no
   * worktree, no hook, no gates, and therefore **no tools at all**. Claude Code's
   * row turns it into `--permission-mode default` beside a settings file that
   * denies every tool by name; Codex uses the separately configured model-only
   * API route or refuses it by name (`ToolsCannotBeDenied`).
   *
   * `{ read }` is `none` plus one absolute directory the agent may read (#1643), and nothing else: only
   * the claude-code row can promise it, the others refuse by name. The caller's settings file carries the
   * allow rule that scopes `Read` to that directory.
   *
   * `discussion` (#1614, 0106 §6) is what a discussion asks for: no tools as far as the runtime can take
   * them away, inside the sandbox (0127) as the boundary. Claude Code is `none`; Codex runs the CLI
   * read-only (never `codex_text`); Copilot is told to reject every permission and not to need the hook.
   * `antigravity` refuses it.
   */
  tools?: 'full' | 'none' | { read: string } | 'discussion'
}

/**
 * A runtime asked for something it has no way to promise.
 *
 * Thrown rather than approximated (`#313`). `tools: "none"` is not a preference:
 * it is the containment the third kind of agent *is*, and a row that answered it
 * with the nearest flag it had would hand a caller an agent it believed was
 * tool-free. 0007's rule about a tier applies to this for the same reason — it
 * *"records `DispatchRefused` when the combination cannot meet the tier — it
 * never silently downgrades."*
 */
export class ToolsCannotBeDenied extends Error {
  override readonly name = 'ToolsCannotBeDenied'
  /**
   * Assigned in the body rather than declared as a constructor parameter
   * property, which is the one TypeScript feature this repository cannot use:
   * [0010](../../../doc/decisions-archive/0010-source-runs-unbuilt.md) runs the source
   * through Node's **strip-only** type removal, and a parameter property needs
   * a transform rather than an erasure — `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`,
   * at import, before any of this file runs.
   *
   * It is invisible to both gates: `tsc` and vitest each transform properly, so
   * `pnpm test` and `pnpm typecheck` were green on the commit that broke every
   * `lingtai` command.
   */
  readonly id: RuntimeId
  constructor(id: RuntimeId) {
    super(
      id === 'codex'
        ? `${id} cannot be given no tools with the current configuration: ` +
            'Codex CLI read-only retains shell and host-file reads. The separate model-only API route ' +
            'requires explicit approval, API credentials, model and conservative pricing in codex_text.'
        : `${id} cannot be given no tools: its ACP agent has no tool-free mode (experiment 019 E2).`,
    )
    this.id = id
  }
}

const toolless = (tools: RuntimeOptions['tools']): boolean =>
  tools === 'none' || tools === 'discussion' || isRead(tools)

const isRead = (tools: RuntimeOptions['tools']): tools is { read: string } =>
  typeof tools === 'object' && tools !== null

export const RUNTIMES: Record<RuntimeId, (options?: RuntimeOptions) => Runtime> = {
  copilot: (options = {}) => {
    // 019 E2: neither ACP agent can be given no tools, so `none` and `{ read }` throw and `DiscussAgent` (triage,
    // the PR summary) excludes it. A discussion asks for `discussion` instead (#1614): every permission rejected, the sandbox the boundary.
    if (options.tools === 'none' || isRead(options.tools)) throw new ToolsCannotBeDenied('copilot')
    return createAcpRuntime({
      profile: COPILOT_PROFILE,
      ...(options.tools === 'discussion' ? { discussion: true } : {}),
      ...(options.binary === undefined ? {} : { binary: options.binary }),
    })
  },
  antigravity: (options = {}) => {
    // 019 E2: no tool-free mode either.
    if (toolless(options.tools)) throw new ToolsCannotBeDenied('antigravity')
    return createAcpRuntime({
      profile: ANTIGRAVITY_PROFILE,
      ...(options.binary === undefined ? {} : { binary: options.binary }),
    })
  },
  'claude-code': (options = {}) =>
    createClaudeCodeRuntime({
      ...(options.binary === undefined ? {} : { binary: options.binary }),
      permissionMode: toolless(options.tools) ? 'default' : 'bypassPermissions',
      ...(isRead(options.tools) ? { readDir: options.tools.read } : {}),
      // #1628: a tool-free run reads only its `--settings` file and its prompt. Without
      // this the operator's user-level hooks can rewrite the prompt (a 105 KB brief
      // reached the model as a 2 KB preview). `full` is left alone.
      ...(toolless(options.tools) ? { extraArgs: ['--setting-sources', 'project,local', '--strict-mcp-config'] } : {}),
    }),
  codex: (options = {}) => {
    /**
     * **`read-only` is not `tools: "none"`, and this row says so** (`#313`).
     *
     * It translated the one to the other, which looked like the Codex half of
     * 0054 and was the loss of a whole layer: `answerDiscussion` hands its
     * runtime a settings file whose docstring is *"Every tool, denied"* — Bash,
     * Read, Write, Glob, Grep, WebFetch, Task — and Codex reads no Claude Code
     * settings file. `codexHookArgs` looks for a `hooks` key, finds none and
     * returns `[]`, so nothing reported that the list had been dropped.
     *
     * What `-s read-only` buys is a *write* boundary. Measured: a Codex agent in
     * an empty directory under `-s read-only` was asked to `ls /Users/steven` and
     * printed it. Two of the three stated layers are gone and the third (the
     * empty working directory) is one `cd` from irrelevant.
     *
     * Nothing else in the binary closes it: the `[permissions]` filesystem table
     * did not restrict reads under `-s` when tried, and `enabled_tools` /
     * `disabled_tools` are MCP server keys and not the built-in shell.
     * The model-only Responses path below never launches this binary.
     *
     * `tools: 'discussion'` is the mode that accepts this: the run is always inside the sandbox
     * (0127), which is the boundary, so the CLI is run read-only and `codex_text` is never read.
     * Under srt `codex.ts` replaces `read-only` with `danger-full-access`; unwrapped never happens.
     */
    if (options.tools === 'discussion') {
      return createCodexRuntime({
        ...(options.binary === undefined ? {} : { binary: options.binary }),
        sandbox: 'read-only',
      })
    }
    // The text route has no Read and the CLI route reads the whole host: neither can be scoped to a directory.
    if (isRead(options.tools)) throw new ToolsCannotBeDenied('codex')
    if (options.tools === 'none') {
      let configured: CodexTextOptions | undefined = options.codexText
      if (!configured) {
        try {
          const config = codexTextConfig()
          if (config) configured = { config }
        } catch {
          throw new ToolsCannotBeDenied('codex')
        }
      }
      if (!configured) throw new ToolsCannotBeDenied('codex')
      const { apiKey, model, maxOutputTokens, maxUsd, inputUsdPerMillion, outputUsdPerMillion } = configured.config
      if (
        !apiKey ||
        !model ||
        !Number.isSafeInteger(maxOutputTokens) ||
        maxOutputTokens <= 0 ||
        [maxUsd, inputUsdPerMillion, outputUsdPerMillion].some((value) => !Number.isFinite(value) || value <= 0)
      ) {
        throw new ToolsCannotBeDenied('codex')
      }
      return createCodexTextRuntime(configured)
    }
    return createCodexRuntime({
      ...(options.binary === undefined ? {} : { binary: options.binary }),
      sandbox: 'workspace-write',
    })
  },
}

/**
 * The runtime the recipe named.
 *
 * Total over `RuntimeId`, so there is no `undefined` branch for a caller to
 * invent a fallback in — a fallback is how `runtime.agent` came to be a field
 * that changed nothing.
 *
 * **Total over ids and not over options**: `ToolsCannotBeDenied` is thrown where
 * the runtime named cannot keep the promise the options asked for. A caller that
 * asks for `tools: "none"` has to say what it does when the answer is no — for triage
 * and the PR summary, that is `@lingtai/recipe`'s `DiscussAgent`, the subset of
 * `RuntimeId` this table's `tools: "none"` does not throw on (`#243`). A discussion asks for
 * `tools: 'discussion'` and is bounded by `DiscussionAgent` instead (#1614).
 */
export function createRuntime(id: RuntimeId, options?: RuntimeOptions): Runtime {
  return RUNTIMES[id](options)
}

/**
 * Every runtime, one of each — for asking all of them something.
 *
 * `projects.ts`'s sign-in probe is the caller, and its own docstring is *"every
 * runtime is asked, not only the one that runs today"*. Written out as a pair, it
 * was a list that would silently stop being every runtime; derived, the probe is
 * where a forgotten runtime would be **broken rather than invisible**.
 */
export function everyRuntime(options?: RuntimeOptions): Runtime[] {
  return Object.values(RUNTIMES).map((make) => make(options))
}
