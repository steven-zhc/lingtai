import { RuntimeId } from '@lingtai/domain'
/**
 * The `RuntimeId → factory` table, and the claim that it is the only place.
 *
 * **The ticket's box is "a test adds a fake third `RuntimeId` and asserts nothing
 * outside the enum and the table had to change".** A test cannot add a member to
 * a zod enum, so the claim is made structurally instead, which is what it actually
 * means: every list of runtimes in the system is *derived* from `RuntimeId.options`
 * or from `RUNTIMES`, and none is written out. The two assertions below fail on the
 * day somebody writes one by hand, which is the day the third runtime becomes
 * invisible somewhere rather than broken.
 *
 * The exhaustiveness half is a *type* claim and not a runtime one:
 * `Record<RuntimeId, …>` makes a missing row a `tsc` error at the table, which is
 * better than an `undefined` at whichever call site reached for it first. The
 * `satisfies` line below is what pins that, and `pnpm typecheck` is where it
 * fails.
 */
import { describe, expect, it } from 'vitest'

import { AUTH_PROBES } from '../src/auth.ts'
import type { Runtime } from '../src/runtime.ts'
import { RUNTIMES, ToolsCannotBeDenied, createRuntime, everyRuntime } from '../src/runtimes.ts'

describe('the table', () => {
  it('has a row for every RuntimeId and no row for anything else', () => {
    expect(Object.keys(RUNTIMES).sort()).toEqual([...RuntimeId.options].sort())
  })

  /**
   * **A key that disagrees with its row is the silent pick 0046 §3 forbids**, one
   * level below where `agentRefusal` catches it: `conduct.ts` constructs from
   * `runtime.agent` and then compares `capabilities.id` against the same field, so
   * a row filed under the wrong key would make that comparison pass while the
   * wrong binary ran.
   */
  it('builds, for each id, a runtime that says it is that id', () => {
    for (const id of RuntimeId.options) {
      expect(createRuntime(id).capabilities.id).toBe(id)
      expect(RUNTIMES[id]().capabilities.id).toBe(id)
    }
  })

  it('is exhaustive as a type, so a new enum member is a tsc error here', () => {
    // Not a runtime assertion — it is the `satisfies` that carries the claim, and
    // `pnpm typecheck` is where it fails. Written down because the guarantee is
    // the reason there is no `undefined` branch in `createRuntime`.
    const exhaustive = RUNTIMES satisfies Record<RuntimeId, (o?: never) => Runtime>
    expect(Object.keys(exhaustive)).toHaveLength(RuntimeId.options.length)
  })
})

/**
 * **The second table, and why it is allowed to exist.**
 *
 * `RUNTIMES[id]().checkAuth` is the same probe `AUTH_PROBES` holds, so this looks
 * like duplication to delete. It is not: `lingtai init` asks which agent a machine
 * has *before there is a log*, and reaching the factory table loads
 * `claude-code.ts` → `hook-socket.ts` → `@lingtai/event-store`, whose client is
 * built at module scope and throws without a database URL. `auth.ts` exists for
 * exactly that reason (see its header).
 *
 * What keeps the two from drifting is the type, not vigilance: both are
 * `Record<RuntimeId, …>`, so a third runtime is a `tsc` error in both. These
 * assertions write that down where somebody counting the places a runtime is
 * named would look.
 */
describe('the auth probe table, which init reads before there is a log', () => {
  it('has the same keys as the factory table, because both are total over the enum', () => {
    expect(Object.keys(AUTH_PROBES).sort()).toEqual(Object.keys(RUNTIMES).sort())
    expect(Object.keys(AUTH_PROBES).sort()).toEqual([...RuntimeId.options].sort())
  })

  it('answers every id with a function, so no id is probed by position', () => {
    // It was `Promise.all([claudeCodeAuth(…), codexAuth(…)])` indexed against a
    // written-out list of ids — one insertion from reporting Codex's answer under
    // Claude Code's name.
    for (const id of RuntimeId.options) expect(AUTH_PROBES[id]).toBeTypeOf('function')
  })
})

describe('what a caller may ask of any runtime', () => {
  /**
   * 0054 applied one ticket early: the caller says what the agent is *for*, and
   * each row translates into its own vocabulary. A table typed on
   * `ClaudeCodeOptions` would make every other row translate `permissionMode`, a
   * word it does not have.
   */
  it('takes runtime-neutral options every row can answer', () => {
    for (const id of RuntimeId.options) {
      expect(createRuntime(id, { tools: 'full' }).capabilities.id).toBe(id)
      expect(createRuntime(id, { binary: '/nowhere/stand-in' }).capabilities.id).toBe(id)
    }
  })

  /**
   * **`tools: "none"` is a promise and not a preference, so a row that cannot
   * keep it refuses by name.**
   *
   * Codex's row translated it to `-s read-only`, which forbids writes and forbids
   * nothing else — measured on `codex-cli 0.155.1`, a Codex agent in an empty
   * directory under `-s read-only` was asked to `ls /Users/steven` and printed
   * it. `answerDiscussion`'s containment is a Claude Code settings file whose
   * docstring is *"Every tool, denied"*, and Codex reads no such file:
   * `codexHookArgs` looks for a `hooks` key, finds none, returns `[]`, and
   * nothing reported that the deny list had been dropped. That is 0007's
   * *"never silently downgrades"* one layer along.
   */
  it('refuses a runtime that has no way to be given no tools, by name', () => {
    expect(createRuntime('claude-code', { tools: 'none' }).capabilities.id).toBe('claude-code')
    expect(() => createRuntime('codex', { tools: 'none' })).toThrow(ToolsCannotBeDenied)
    expect(() => createRuntime('codex', { tools: 'none' })).toThrow(/read-only/)
    expect(
      createRuntime('codex', {
        tools: 'none',
        codexText: {
          config: {
            apiKey: 'test',
            model: 'test-model',
            maxOutputTokens: 32,
            maxUsd: 1,
            inputUsdPerMillion: 1,
            outputUsdPerMillion: 1,
          },
        },
      }).capabilities.enforces,
    ).toEqual(['turns', 'wall', 'usd'])
    // `full` is unaffected: a Codex *implementer* is what the sandbox is for.
    expect(createRuntime('codex', { tools: 'full' }).capabilities.id).toBe('codex')
    expect(createRuntime('codex').capabilities.id).toBe('codex')
  })
})

describe('every runtime, for asking all of them something', () => {
  /**
   * `projects.ts`'s sign-in probe is the caller, and the probe is the one place a
   * forgotten runtime is **invisible rather than broken**: detection is allowed
   * only when exactly one is signed in (0046 §3), so a missing row makes *the only
   * runtime signed in* a reason that is false.
   */
  it("is the table's own values, so a row is all a third runtime needs", () => {
    expect(
      everyRuntime()
        .map((r) => r.capabilities.id)
        .sort(),
    ).toEqual([...RuntimeId.options].sort())
    expect(everyRuntime()).toHaveLength(Object.keys(RUNTIMES).length)
  })

  it('gives each one a checkAuth, so the probe can ask', () => {
    // `signedInProbe` reads `checkAuth?.()`; a runtime that cannot be asked is
    // reported as not signed in, which for a runtime that *is* would be wrong.
    for (const runtime of everyRuntime()) expect(runtime.checkAuth).toBeTypeOf('function')
  })

  /**
   * Both adapters answer `invocation()` now, which is what `RunStarted.invocation`
   * records before a run happens. A runtime that cannot say must not pretend — the
   * field is optional for that reason — but neither of these two is that runtime.
   */
  it('gives each one an invocation, so RunStarted records how it was spawned', () => {
    for (const runtime of everyRuntime()) expect(runtime.invocation).toBeTypeOf('function')
  })
})

describe('the preference order, where more than one is signed in', () => {
  /**
   * The old recipe proposal picked among ids *already signed in* — it constructs nothing, so
   * it does not read `RUNTIMES` — and what it needs is an order. The enum has one,
   * and it is the same order the ternary hardcoded.
   */
  it("is the enum's own, with claude-code first", () => {
    expect(RuntimeId.options[0]).toBe('claude-code')
    const prefer = (signedIn: readonly string[]) => RuntimeId.options.find((id) => signedIn.includes(id)) ?? null
    expect(prefer(['codex', 'claude-code'])).toBe('claude-code')
    expect(prefer(['codex'])).toBe('codex')
    expect(prefer([])).toBeNull()
  })
})

describe("the claude-code row's setting sources (#1628)", () => {
  const request = {
    runId: 'pass-1',
    cwd: '/tmp/tree',
    settingsPath: '/state/runs/run-1/settings.json',
    env: {},
    limits: { turns: 150, wallMs: 3_600_000 },
  }
  const argsOf = (options?: Parameters<(typeof RUNTIMES)['claude-code']>[0]) =>
    RUNTIMES['claude-code'](options).invocation!(request).args

  it('reads no user-level settings or MCP servers where tools is none', () => {
    const args = argsOf({ tools: 'none' })
    const i = args.indexOf('--setting-sources')
    expect(args[i + 1]).toBe('project,local')
    expect(args).toContain('--strict-mcp-config')
    expect(args).toContain('--settings')
  })

  it('leaves a full run and a default run alone', () => {
    for (const args of [argsOf({ tools: 'full' }), argsOf()]) {
      expect(args).not.toContain('--setting-sources')
      expect(args).not.toContain('--strict-mcp-config')
    }
  })
})

describe('the claude-code row asked for no tools at all (#1724)', () => {
  const request = {
    runId: 'pass-1',
    cwd: '/tmp/tree',
    settingsPath: '/state/runs/run-1/settings.json',
    env: {},
    limits: { wallMs: 120_000 },
  }
  const argsOf = (noTools?: boolean) =>
    RUNTIMES['claude-code']().invocation!({ ...request, ...(noTools === undefined ? {} : { noTools }) }).args

  it('removes every built-in tool and every MCP server, whatever the permission mode', () => {
    const args = argsOf(true)
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
    expect(args).not.toContain('--mcp-config')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('project,local')
  })

  it('leaves an ordinary run alone', () => {
    for (const args of [argsOf(), argsOf(false)]) {
      expect(args).not.toContain('--tools')
      expect(args).not.toContain('--strict-mcp-config')
    }
  })
})

describe('the claude-code row reading one directory (#1643)', () => {
  const request = {
    runId: 'pass-1',
    cwd: '/tmp/tree',
    settingsPath: '/state/runs/run-1/settings.json',
    env: {},
    limits: { turns: 150, wallMs: 3_600_000 },
  }
  const argsOf = (options?: Parameters<(typeof RUNTIMES)['claude-code']>[0]) =>
    RUNTIMES['claude-code'](options).invocation!(request).args

  it('is a default-mode run with the same setting sources as none and exactly one --add-dir', () => {
    const args = argsOf({ tools: { read: '/r' } })
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('default')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('project,local')
    expect(args).toContain('--strict-mcp-config')
    expect(args.filter((a) => a === '--add-dir')).toHaveLength(1)
    expect(args[args.indexOf('--add-dir') + 1]).toBe('/r')
  })

  it('leaves tools none exactly as it was, with no --add-dir', () => {
    expect(argsOf({ tools: 'none' })).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--settings',
      '/state/runs/run-1/settings.json',
      '--permission-mode',
      'default',
      '--session-id',
      expect.any(String),
      '--max-turns',
      '150',
      '--setting-sources',
      'project,local',
      '--strict-mcp-config',
    ])
  })

  it('leaves full and default with no --add-dir and bypassPermissions', () => {
    for (const args of [argsOf({ tools: 'full' }), argsOf()]) {
      expect(args).not.toContain('--add-dir')
      expect(args[args.indexOf('--permission-mode') + 1]).toBe('bypassPermissions')
    }
  })

  it('is refused by name by every other runtime', () => {
    for (const id of ['copilot', 'antigravity', 'codex'] as const) {
      expect(() => RUNTIMES[id]({ tools: { read: '/r' } })).toThrow(ToolsCannotBeDenied)
    }
  })
})
