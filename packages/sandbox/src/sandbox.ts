/**
 * `hostCanSandbox` and `wrap` (#1146). Wraps nothing yet: no caller imports this package.
 *
 * **srt's `env` is never read.** `wrapWithSandboxArgv` returns `process.env`, which in the daemon holds
 * `LINGTAI_DATABASE_URL`; the port does not surface it, and the `env` returned here is the caller's filtered
 * environment plus the policy's variables.
 */
import { randomBytes } from 'node:crypto'

import { Context, Duration, Effect, Layer, type Scope } from 'effect'

import {
  customConfigFor,
  instanceConfig,
  policyVariables,
  runDomains,
  resolvedPolicy,
  policyFingerprint,
  type CallerAdditions,
  type HostFacts,
  type PolicyInputs,
  type ProjectAdditions,
  cacheDir,
  pathsToResolve,
  withRealPaths,
} from './policy.ts'
import {
  Host,
  SandboxFs,
  type SrtPort,
  SandboxPolicyRefused,
  SandboxUnavailable,
  SandboxWrapFailed,
  Srt,
} from './port.ts'
import { refuseProtected } from './protect.ts'
import { quoteArgv } from './quote.ts'
import { groupViolations, isComplete, type RefusedRead } from './refusals.ts'

export interface WrapInput {
  readonly project: string
  readonly worktree: string
  readonly mirror: string
  /** The command as an argv. `run:` text is `['/bin/sh', '-c', run]`. */
  readonly command: readonly string[]
  /** The caller's already-filtered environment (`runnableEnv`). */
  readonly env: Readonly<Record<string, string>>
  readonly project_additions?: ProjectAdditions | undefined
  readonly caller_additions?: CallerAdditions | undefined
}

export interface Wrapped {
  readonly argv: readonly string[]
  /** The caller's environment plus the policy's variables. Spawn with this and `shell: false`. */
  readonly env: Readonly<Record<string, string>>
  readonly commandId: string
  /**
   * srt's store total when `wrap` began, or undefined when it could not be read, in which case the read says
   * `unreadable` rather than guess. Only `refusedConnections` uses it.
   */
  readonly violationsBefore?: number | undefined
  /**
   * Whether this command may reach its own local services (#1819), and the ports it was denied. `open: false` carries
   * a fixed sentence: the listing failed or came back empty, and the profile is the one without loopback. Absent on a
   * host that is not darwin, where nothing was asked.
   */
  readonly loopback?: LoopbackState | undefined
}

export type LoopbackState =
  | { readonly open: true; readonly denied: readonly number[] }
  | { readonly open: false; readonly why: string }

export interface SandboxApi {
  readonly hostCanSandbox: Effect.Effect<void, SandboxUnavailable>
  readonly wrap: (
    input: WrapInput,
  ) => Effect.Effect<Wrapped, SandboxUnavailable | SandboxWrapFailed | SandboxPolicyRefused, Scope.Scope>
  /**
   * The connections srt refused this invocation, read from its process-wide 100-entry store. **Call it after the
   * child exits and before the scope `wrap` ran in closes**: closing it cleans up srt's per-command state. Never
   * fails: a read that cannot be made is `unreadable`, never an empty list. A deny srt records without a command
   * (`recordOutboundDeny`) is in no read by id and moves no count we can attribute.
   */
  readonly refusedConnections: (wrapped: Wrapped) => Effect.Effect<RefusedRead>
  /** The policy `wrap` would hand srt for this input, as a value, using this service's own host. */
  readonly policyOf: (input: PolicyInputs) => ReturnType<typeof resolvedPolicy>
  /** A stable fingerprint of that policy, the run's worktree left out, using this service's own host. */
  readonly fingerprintOf: (input: PolicyInputs) => string
}

export class Sandbox extends Context.Service<Sandbox, SandboxApi>()('@lingtai/sandbox/Sandbox') {}

const sentenceOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** A per-process answer lives this long, as `signedInProbe` caches sign-in. */
export const HOST_CHECK_TTL = Duration.minutes(1)

const abs = (name: string, path: string | undefined): string | undefined =>
  path && path.startsWith('/') ? undefined : `${name} is unset or not absolute`

/** Refuses by name when a host fact a policy is built on is missing or relative: a relative path protects nothing. */
const checkFacts = (host: HostFacts): Effect.Effect<void, SandboxUnavailable> => {
  const bad = [abs('HOME', host.home), abs('TMPDIR', host.tmpdir), abs('stateDir', host.stateDir)].filter(
    (s): s is string => s !== undefined,
  )
  return bad.length === 0 ? Effect.void : Effect.fail(new SandboxUnavailable({ reason: bad.join('; '), sentences: [] }))
}

/** Whether this host can run srt: the one question the resolver and `wrap` both ask, so they cannot disagree about *can*. */
export const checkHost = (srt: SrtPort, host: HostFacts): Effect.Effect<void, SandboxUnavailable> =>
  Effect.gen(function* () {
    if (host.platform !== 'darwin' && host.platform !== 'linux') {
      return yield* new SandboxUnavailable({ reason: `platform ${host.platform} cannot be sandboxed`, sentences: [] })
    }
    yield* checkFacts(host)
    const supported = yield* srt.isSupportedPlatform.pipe(
      // A thrown exception's message is never a sentence here: it can carry a temp path that varies per failure.
      Effect.mapError(() => new SandboxUnavailable({ reason: 'srt could not tell the platform', sentences: [] })),
    )
    if (!supported) {
      return yield* new SandboxUnavailable({ reason: 'srt does not support this platform', sentences: [] })
    }
    const check = yield* srt.checkDependencies.pipe(
      Effect.mapError(() => new SandboxUnavailable({ reason: 'checkDependencies failed', sentences: [] })),
    )
    if (check.errors.length > 0) {
      return yield* new SandboxUnavailable({ reason: 'host dependencies are missing', sentences: check.errors })
    }
  })

/** 128 random bits, never derived from the command, the run or the clock. Also the id of an invocation that was not wrapped (#1164). */
export const newCommandId = (): string => randomBytes(16).toString('base64url')

export const makeSandbox = Effect.gen(function* () {
  const srt = yield* Srt
  const host = yield* Host
  const fs = yield* SandboxFs

  yield* Effect.addFinalizer(() => srt.reset.pipe(Effect.ignore))

  const hostCanSandbox = yield* Effect.cachedWithTTL(checkHost(srt, host), HOST_CHECK_TTL)

  // One initialisation per process, shared by concurrent first callers. A failed one is cached too: a daemon
  // restart is the retry, since a second `initialize` after a failure is not a path srt documents.
  const init = yield* Effect.cached(
    srt
      .initialize(instanceConfig(host))
      .pipe(
        Effect.mapError((e) => new SandboxUnavailable({ reason: 'initialize failed', sentences: [sentenceOf(e)] })),
      ),
  )

  const wrap = (input: WrapInput) =>
    Effect.gen(function* () {
      const project = input.project_additions
      const refusals = refuseProtected([...(project?.write ?? []), ...(project?.deny ?? [])], host, {
        mirror: input.mirror,
      })
      if (refusals.length > 0) return yield* new SandboxPolicyRefused({ refusals })

      yield* init
      yield* hostCanSandbox
      yield* fs
        .ensureDir(cacheDir(host, input.project))
        .pipe(
          Effect.mapError(
            (e) =>
              new SandboxUnavailable({ reason: 'the project cache could not be created', sentences: [sentenceOf(e)] }),
          ),
        )

      // Before anything of this invocation's can reach the store.
      const violationsBefore = yield* srt.violationTotal.pipe(Effect.orElseSucceed(() => undefined))

      // 128 random bits, never derived from the command, the run or the clock.
      const commandId = yield* Effect.sync(newCommandId)
      yield* Effect.acquireRelease(
        srt
          .registerCommandNetworkLists(commandId, { allowedDomains: runDomains(input) })
          .pipe(Effect.mapError((cause) => new SandboxWrapFailed({ cause }))),
        () => srt.unregisterCommandNetworkLists(commandId).pipe(Effect.ignore),
      )

      // Each path's real spelling beside it (#1741): a path that will not resolve is kept as named, never a failed wrap.
      const custom = customConfigFor(host, input)
      const resolved = yield* Effect.forEach(
        pathsToResolve(custom.filesystem),
        (p) =>
          fs.realPath(p).pipe(
            Effect.map((r) => [p, r] as const),
            Effect.orElseSucceed(() => [p, p] as const),
          ),
        { concurrency: 8 },
      )

      // Loopback opens only with a list of what must stay closed, read now (#1819), and only when that list is whole.
      // srt's own proxies are listening by here, so a listing that does not show every one of them left sockets out
      // (or saw nothing) and is a failure too. The proxy ports are then taken out: `denied` is what the profile
      // denies, never the scan as it came. Not in `customConfigFor`: the fingerprint hashes it.
      const loopback: LoopbackState | undefined =
        host.platform === 'darwin'
          ? yield* Effect.all([fs.listeningTcpPorts, srt.proxyPorts]).pipe(
              Effect.map(([ports, proxies]): LoopbackState => {
                const seen = new Set(ports)
                return proxies.length > 0 && proxies.every((p) => seen.has(p))
                  ? { open: true, denied: ports.filter((p) => !proxies.includes(p)) }
                  : { open: false, why: 'the listing of ports was not complete, so loopback stays closed' }
              }),
              // A fixed text, never the caught message: it can carry a temp path.
              Effect.orElseSucceed((): LoopbackState => ({
                open: false,
                why: 'the listening ports could not be read, so loopback stays closed',
              })),
            )
          : undefined
      const config = {
        ...custom,
        filesystem: withRealPaths(custom.filesystem, new Map(resolved)),
        ...(loopback?.open === true ? { network: { loopback: { denyPorts: loopback.denied } } } : {}),
      }

      // Only a wrap that succeeded owes a cleanup: srt undoes its own count when one throws.
      const wrapped = yield* Effect.acquireRelease(
        srt
          .wrapWithSandboxArgv(quoteArgv(input.command), config, { commandId })
          .pipe(Effect.mapError((cause) => new SandboxWrapFailed({ cause }))),
        () => srt.cleanupAfterCommand.pipe(Effect.ignore),
      )

      return {
        argv: wrapped.argv,
        env: { ...input.env, ...policyVariables(host, input.project) },
        commandId,
        violationsBefore,
        loopback,
      } satisfies Wrapped
    })

  const refusedConnections = (wrapped: Wrapped): Effect.Effect<RefusedRead> =>
    Effect.gen(function* () {
      // Fixed texts, never the caught message: it can carry a temp path.
      if (wrapped.violationsBefore === undefined) {
        return { kind: 'unreadable', reason: 'the violation count could not be read at wrap' } as const
      }
      const before = wrapped.violationsBefore
      const violations = yield* srt.violationsFor(wrapped.commandId)
      const after = yield* srt.violationTotal
      return { kind: 'entries', entries: groupViolations(violations), complete: isComplete(before, after) } as const
    }).pipe(
      Effect.catch(() => Effect.succeed({ kind: 'unreadable', reason: 'srt violations could not be read' } as const)),
    )

  const policyOf = (input: PolicyInputs) => resolvedPolicy(host, input)

  const fingerprintOf = (input: PolicyInputs) => policyFingerprint(host, input)

  return { hostCanSandbox, wrap, refusedConnections, policyOf, fingerprintOf } satisfies SandboxApi
})

/** Needs `Srt`, `Host` and `SandboxFs`; resets the instance when its scope closes. */
export const SandboxLayer: Layer.Layer<Sandbox, never, Srt | Host | SandboxFs> = Layer.effect(Sandbox, makeSandbox)
