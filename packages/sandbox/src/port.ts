/** The seams: srt, the host's facts, and the one directory this package creates. Unit tests hand in fakes of all three. */
import { Context, Data, type Effect } from 'effect'

import type { HostFacts } from './policy.ts'
import type { Refusal } from './protect.ts'

/** The host cannot sandbox, or srt would not start. `sentences` are srt's own, never parsed. */
export class SandboxUnavailable extends Data.TaggedError('SandboxUnavailable')<{
  readonly reason: string
  readonly sentences: readonly string[]
}> {}

/** `wrapWithSandboxArgv` failed. The command is never returned unwrapped. */
export class SandboxWrapFailed extends Data.TaggedError('SandboxWrapFailed')<{
  readonly cause: unknown
}> {}

/** A project's `write` or `deny` named a protected path. */
export class SandboxPolicyRefused extends Data.TaggedError('SandboxPolicyRefused')<{
  readonly refusals: readonly Refusal[]
}> {}

export interface SrtDependencyCheck {
  readonly warnings: readonly string[]
  readonly errors: readonly string[]
}

/** The part of an srt violation this package reads. */
export interface SrtViolation {
  readonly line: string
  readonly timestamp: Date
}

/** What `srt`'s `SandboxManager` is asked, and only that. Failures arrive as `unknown` and are classified by the caller. */
export interface SrtPort {
  /** `config` is an `initialize` configuration: see `instanceConfig`. */
  initialize(config: unknown): Effect.Effect<void, unknown>
  isSupportedPlatform: Effect.Effect<boolean, unknown>
  checkDependencies: Effect.Effect<SrtDependencyCheck, unknown>
  registerCommandNetworkLists(commandId: string, lists: { allowedDomains: string[] }): Effect.Effect<void, unknown>
  unregisterCommandNetworkLists(commandId: string): Effect.Effect<void, unknown>
  /** Resolves `argv` only. srt's own `env` is `process.env` and is never surfaced through this port. */
  wrapWithSandboxArgv(
    command: string,
    customConfig: unknown,
    options: { commandId: string },
  ): Effect.Effect<{ readonly argv: readonly string[] }, unknown>
  /**
   * Every violation srt's store holds for `commandId` (`getViolationsForCommand`). The store is process-wide and
   * keeps the newest 100 across every command, so a result is never proof that nothing else was refused.
   */
  violationsFor(commandId: string): Effect.Effect<readonly SrtViolation[], unknown>
  /** `getTotalCount()`: every violation ever added to the store, evicted or not. Shared by every command. */
  violationTotal: Effect.Effect<number, unknown>
  cleanupAfterCommand: Effect.Effect<void, unknown>
  /**
   * The ports srt's own proxies listen on (#1819): the HTTP and the SOCKS one, whichever are up. Loopback is denied
   * for every other listening port and never for these, so what is recorded as denied is what the profile denies.
   */
  proxyPorts: Effect.Effect<readonly number[], unknown>
  reset: Effect.Effect<void, unknown>
}

export class Srt extends Context.Service<Srt, SrtPort>()('@lingtai/sandbox/Srt') {}

export class Host extends Context.Service<Host, HostFacts>()('@lingtai/sandbox/Host') {}

export interface SandboxFsPort {
  /** `mkdir -p`. */
  ensureDir(path: string): Effect.Effect<void, unknown>
  /**
   * The path with every symlink resolved (#1741). A path that does not exist yet resolves through its deepest
   * existing ancestor, the rest re-appended, so a deny on a file not yet written still names its real spelling.
   * Fails only when no ancestor resolves; the caller keeps the path as named then.
   */
  realPath(path: string): Effect.Effect<string, unknown>
  /**
   * The TCP ports listening on this machine now, whoever owns them, from outside the sandbox (#1819). Read once per
   * wrapped command, never at `initialize`. Fails when the listing cannot be made; a listing that leaves out another
   * user's sockets is not an answer, so the live reader uses one that reads every socket. An empty list is the
   * caller's to distrust.
   */
  listeningTcpPorts: Effect.Effect<readonly number[], unknown>
}

export class SandboxFs extends Context.Service<SandboxFs, SandboxFsPort>()('@lingtai/sandbox/SandboxFs') {}
